import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../../types/database';
import { HttpError } from './http';

const REQUIREMENTS_BUCKET = 'requirements';
const STORAGE_REMOVE_BATCH_SIZE = 100;
const STORAGE_LIST_LIMIT = 1000;

export interface AccountDeletionPurgeResult {
  retainedRequestsCount: number;
  deletedAttachmentsCount: number;
  archivedRecordSaved: boolean;
}

/**
 * Lists any files remaining under `{userId}/` inside the private `requirements`
 * bucket so orphaned uploads are removed alongside tracked `request_attachments`.
 */
async function listUserBucketPaths(
  supabaseAdmin: SupabaseClient<Database>,
  userId: string
): Promise<string[]> {
  const paths: string[] = [];
  const { data: topEntries, error: listError } = await supabaseAdmin.storage
    .from(REQUIREMENTS_BUCKET)
    .list(userId, { limit: STORAGE_LIST_LIMIT });

  if (listError || !topEntries) {
    return paths;
  }

  for (const entry of topEntries) {
    if (!entry.name) continue;
    const entryPath = `${userId}/${entry.name}`;
    if (entry.id) {
      paths.push(entryPath);
    } else {
      const { data: nestedEntries } = await supabaseAdmin.storage
        .from(REQUIREMENTS_BUCKET)
        .list(entryPath, { limit: STORAGE_LIST_LIMIT });

      for (const nested of nestedEntries ?? []) {
        if (nested.name && nested.id) {
          paths.push(`${entryPath}/${nested.name}`);
        }
      }
    }
  }

  return paths;
}

/**
 * Permanently erases all private requirement/payment-proof attachments for a
 * user while preserving their non-attachment barangay records (name, address,
 * contact details, request history, and archived account snapshot) before the
 * Supabase Auth account is deleted.
 */
export async function purgeAttachmentsAndRetainRecordsForDeletion(params: {
  supabaseAdmin: SupabaseClient<Database>;
  userId: string;
  email: string | null;
  deletedBy: 'self' | 'app_manager';
}): Promise<AccountDeletionPurgeResult> {
  const { supabaseAdmin, userId, email, deletedBy } = params;

  const [profileResult, requestsResult] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select(
        'id, full_name, address, contact_number, role, barangay_id, barangay_name, city_municipality, province, region, privacy_consent_at, created_at'
      )
      .eq('id', userId)
      .maybeSingle(),
    supabaseAdmin
      .from('requests')
      .select('id, status, payment_proof_path')
      .eq('resident_id', userId),
  ]);

  if (requestsResult.error) {
    console.error('[DocuDash accountDeletion] Failed to load user requests:', {
      code: requestsResult.error.code,
      message: requestsResult.error.message,
    });
    throw new HttpError(500, 'request_lookup_failed', 'Unable to prepare account deletion.');
  }

  const profile = profileResult.data;
  const userRequests = requestsResult.data ?? [];
  const requestIds = userRequests.map((row) => row.id);
  const openRequestIds = userRequests
    .filter((row) => row.status === 'pending' || row.status === 'reviewing' || row.status === 'ready')
    .map((row) => row.id);

  const storagePaths = new Set<string>();
  for (const row of userRequests) {
    if (row.payment_proof_path) {
      storagePaths.add(row.payment_proof_path);
    }
  }

  if (requestIds.length > 0) {
    const { data: attachments, error: attachmentsError } = await supabaseAdmin
      .from('request_attachments')
      .select('storage_path')
      .in('request_id', requestIds);

    if (attachmentsError) {
      console.error('[DocuDash accountDeletion] Failed to load attachment paths:', {
        code: attachmentsError.code,
        message: attachmentsError.message,
      });
      throw new HttpError(
        500,
        'attachment_lookup_failed',
        'Unable to prepare uploaded files for removal.'
      );
    }

    for (const row of attachments ?? []) {
      if (row.storage_path) {
        storagePaths.add(row.storage_path);
      }
    }
  }

  for (const bucketPath of await listUserBucketPaths(supabaseAdmin, userId)) {
    storagePaths.add(bucketPath);
  }

  // 1. Permanently remove every uploaded ID/attachment/payment-proof from Storage.
  const uniqueStoragePaths = Array.from(storagePaths);
  for (let offset = 0; offset < uniqueStoragePaths.length; offset += STORAGE_REMOVE_BATCH_SIZE) {
    const batch = uniqueStoragePaths.slice(offset, offset + STORAGE_REMOVE_BATCH_SIZE);
    const { error: removeError } = await supabaseAdmin.storage
      .from(REQUIREMENTS_BUCKET)
      .remove(batch);

    if (removeError) {
      console.error('[DocuDash accountDeletion] Storage cleanup failed:', {
        batchSize: batch.length,
        message: removeError.message,
      });
      throw new HttpError(
        500,
        'storage_cleanup_failed',
        'Unable to erase uploaded requirement files. Please try again.'
      );
    }
  }

  // 2. Delete all `request_attachments` DB rows so no attachment records remain.
  if (requestIds.length > 0) {
    const { error: attDeleteError } = await supabaseAdmin
      .from('request_attachments')
      .delete()
      .in('request_id', requestIds);

    if (attDeleteError) {
      console.error('[DocuDash accountDeletion] Failed to delete attachment rows:', {
        code: attDeleteError.code,
        message: attDeleteError.message,
      });
      throw new HttpError(
        500,
        'attachment_delete_failed',
        'Unable to remove attachment metadata rows.'
      );
    }

    // 3. Snapshot resident details onto retained `requests` rows and clear `payment_proof_path`.
    const snapshotPatch = {
      payment_proof_path: null,
      ...(profile
        ? {
            resident_full_name: profile.full_name,
            resident_address: profile.address,
            resident_contact_number: profile.contact_number,
          }
        : {}),
      resident_account_deleted: true,
    };

    const { error: snapshotError } = await supabaseAdmin
      .from('requests')
      .update(snapshotPatch)
      .in('id', requestIds);

    if (snapshotError) {
      // Gracefully fall back if migration 009 has not been applied yet.
      if (snapshotError.code === '42703' || snapshotError.code === 'PGRST204') {
        await supabaseAdmin
          .from('requests')
          .update({ payment_proof_path: null })
          .in('id', requestIds);
      } else {
        console.error('[DocuDash accountDeletion] Failed to snapshot requests:', {
          code: snapshotError.code,
          message: snapshotError.message,
        });
      }
    }

    // 4. Close any open (pending/reviewing/ready) requests so reserved pickup slots
    //    are released automatically via `requests_release_slot_on_reject` and QR passes revoked.
    if (openRequestIds.length > 0) {
      const { error: closeOpenError } = await supabaseAdmin
        .from('requests')
        .update({
          status: 'rejected',
          rejection_reason: 'Resident account was deleted',
          pickup_slot_id: null,
          qr_token: null,
        })
        .in('id', openRequestIds);

      if (closeOpenError) {
        console.error('[DocuDash accountDeletion] Failed to close open requests:', {
          code: closeOpenError.code,
          message: closeOpenError.message,
        });
      }
    }
  }

  // 5. Archive non-attachment account identity record in `public.deleted_account_records`.
  let archivedRecordSaved = false;
  if (profile) {
    const { error: archiveError } = await supabaseAdmin.from('deleted_account_records').insert({
      original_user_id: userId,
      full_name: profile.full_name,
      email,
      address: profile.address,
      contact_number: profile.contact_number,
      role: profile.role,
      barangay_id: profile.barangay_id,
      barangay_name: profile.barangay_name,
      city_municipality: profile.city_municipality,
      province: profile.province,
      region: profile.region,
      privacy_consent_at: profile.privacy_consent_at,
      account_created_at: profile.created_at,
      deleted_by: deletedBy,
      retained_requests_count: requestIds.length,
      purged_attachments_count: uniqueStoragePaths.length,
    });

    if (archiveError) {
      if (archiveError.code !== '42P01' && archiveError.code !== 'PGRST205') {
        console.error('[DocuDash accountDeletion] Failed to archive deleted account record:', {
          code: archiveError.code,
          message: archiveError.message,
        });
      }
    } else {
      archivedRecordSaved = true;
    }
  }

  return {
    retainedRequestsCount: requestIds.length,
    deletedAttachmentsCount: uniqueStoragePaths.length,
    archivedRecordSaved,
  };
}
