import type { VercelRequest, VercelResponse } from '@vercel/node';

import type { DeleteAccountResponse } from '../types/database';
import { purgeAttachmentsAndRetainRecordsForDeletion } from './_lib/accountDeletion';
import { isConfiguredAppManagerEmail, requireAuthenticatedUser } from './_lib/auth';
import {
  applyCors,
  handleRouteError,
  HttpError,
  parseJsonBody,
  requireMethod,
  sendJson,
} from './_lib/http';
import { getSupabaseAdmin } from './_lib/supabaseAdmin';

/**
 * POST /api/delete-account
 *
 * Self-service account deletion endpoint for resident accounts:
 * 1. Verifies the caller's Supabase JWT and requires `confirmation: "DELETE"`.
 * 2. Prevents staff/admin/App Manager self-deletion so administrative audit trails stay intact.
 * 3. Permanently purges all private Storage requirement IDs and payment proof files plus
 *    `request_attachments` rows.
 * 4. Snapshots resident details on retained `requests` rows, releases any open pickup slots,
 *    and archives non-attachment profile details in `deleted_account_records`.
 * 5. Writes an `account_deleted` entry to `audit_logs`.
 * 6. Deletes the Supabase Auth user (deleting `profiles` and setting `requests.resident_id = null`).
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (applyCors(req, res, ['POST', 'OPTIONS'])) {
    return;
  }

  try {
    requireMethod(req, 'POST');
    const caller = await requireAuthenticatedUser(req);
    const body = parseJsonBody<{ confirmation?: unknown }>(req);

    if (body.confirmation !== 'DELETE') {
      throw new HttpError(
        400,
        'confirmation_required',
        'Confirmation must equal "DELETE" to permanently delete your account.'
      );
    }

    if (isConfiguredAppManagerEmail(caller.email)) {
      throw new HttpError(
        403,
        'manager_self_delete_forbidden',
        'The App Manager platform account cannot be self-deleted.'
      );
    }

    if (caller.role === 'staff' || caller.role === 'admin') {
      throw new HttpError(
        403,
        'staff_self_delete_forbidden',
        'Staff and administrator accounts cannot be self-deleted. Contact your Barangay System Administrator to revoke staff access.'
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { data: callerProfile } = await supabaseAdmin
      .from('profiles')
      .select('barangay_id')
      .eq('id', caller.userId)
      .maybeSingle();

    const { retainedRequestsCount, deletedAttachmentsCount, archivedRecordSaved } =
      await purgeAttachmentsAndRetainRecordsForDeletion({
        supabaseAdmin,
        userId: caller.userId,
        email: caller.email,
        deletedBy: 'self',
      });

    // Write append-only audit entry before removing the Auth account.
    let auditLogged = false;
    const { error: auditError } = await supabaseAdmin.from('audit_logs').insert({
      actor_id: null,
      action: 'account_deleted',
      request_id: null,
      metadata: {
        role: caller.role,
        ...(callerProfile?.barangay_id ? { barangay_id: callerProfile.barangay_id } : {}),
        retained_requests_count: retainedRequestsCount,
        deleted_attachments_count: deletedAttachmentsCount,
        record_archived: archivedRecordSaved,
      },
    });

    if (auditError) {
      console.error('[DocuDash delete-account] Audit insert failed:', {
        code: auditError.code,
        message: auditError.message,
      });
    } else {
      auditLogged = true;
    }

    // Delete Auth user (deletes profiles & push tokens; retains requests with resident_id = null).
    const { error: deleteUserError } = await supabaseAdmin.auth.admin.deleteUser(caller.userId);
    if (deleteUserError) {
      console.error('[DocuDash delete-account] auth.admin.deleteUser failed:', {
        message: deleteUserError.message,
      });
      throw new HttpError(
        500,
        'account_delete_failed',
        'Unable to delete your account right now. Please try again.'
      );
    }

    const response: DeleteAccountResponse = {
      ok: true,
      deletedRequestsCount: 0,
      retainedRequestsCount,
      deletedAttachmentsCount,
      auditLogged,
    };
    sendJson(res, 200, response);
  } catch (error) {
    handleRouteError(res, error);
  }
}
