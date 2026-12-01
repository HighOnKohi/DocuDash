import type {
  AppManagerActionPayload,
  AppManagerActionResponse,
  AppManagerDashboardResponse,
  RequiredDocSpec,
  UserRole,
} from '@/types/database';

import { callApi, getSupabaseClient, ServiceError } from './supabase';

/**
 * Fetches the strictly RA 10173–minimized App Manager dashboard snapshot
 * from Vercel `GET /api/app-manager`. Accessible only to the verified App Manager account.
 */
export async function getManagerDashboard(): Promise<AppManagerDashboardResponse> {
  return callApi<AppManagerDashboardResponse>('/api/app-manager', { method: 'GET' });
}

export async function runManagerAction(
  payload: AppManagerActionPayload
): Promise<AppManagerActionResponse> {
  return callApi<AppManagerActionResponse>('/api/app-manager', {
    method: 'POST',
    body: payload,
  });
}

export async function updateManagerUserRole(
  userId: string,
  role: UserRole
): Promise<AppManagerActionResponse> {
  return runManagerAction({ action: 'update_user_role', userId, role });
}

export async function assignManagerUserBarangay(
  userId: string,
  barangayId: string | null
): Promise<AppManagerActionResponse> {
  return runManagerAction({ action: 'assign_user_barangay', userId, barangayId });
}

export async function deleteManagerUser(
  userId: string,
  confirmation: string
): Promise<AppManagerActionResponse> {
  if (confirmation.trim() !== 'DELETE') {
    throw new ServiceError('Type DELETE in uppercase to confirm permanent account removal.', {
      code: 'confirmation_required',
    });
  }
  return runManagerAction({ action: 'delete_user', userId, confirmation: 'DELETE' });
}

export async function reviewBarangayAdminRequest(input: {
  requestId: string;
  decision: 'approved' | 'rejected';
  promoteApplicant?: boolean;
  notes?: string;
}): Promise<AppManagerActionResponse> {
  return runManagerAction({
    action: 'review_admin_request',
    requestId: input.requestId,
    decision: input.decision,
    promoteApplicant: input.promoteApplicant,
    notes: input.notes,
  });
}

export async function toggleBarangayActive(
  barangayId: string,
  isActive: boolean
): Promise<AppManagerActionResponse> {
  return runManagerAction({ action: 'toggle_barangay', barangayId, isActive });
}

export async function createDocumentTypeConfig(input: {
  name: string;
  description?: string;
  fee: number;
  processingDays: number;
  isActive?: boolean;
  requiredDocs: RequiredDocSpec[];
}): Promise<AppManagerActionResponse> {
  const trimmedName = input.name.trim();
  if (trimmedName.length < 3 || trimmedName.length > 120) {
    throw new ServiceError('Document name must be between 3 and 120 characters.', {
      code: 'invalid_name',
    });
  }
  if (!Number.isFinite(input.fee) || input.fee < 0 || input.fee > 100000) {
    throw new ServiceError('Fee must be between PHP 0 and PHP 100,000.', {
      code: 'invalid_fee',
    });
  }
  if (
    !Number.isInteger(input.processingDays) ||
    input.processingDays < 0 ||
    input.processingDays > 60
  ) {
    throw new ServiceError('Estimated processing time must be between 0 and 60 working days.', {
      code: 'invalid_processing_days',
    });
  }
  return runManagerAction({
    action: 'create_document_type',
    name: trimmedName,
    description: input.description?.trim() ?? '',
    fee: input.fee,
    processingDays: input.processingDays,
    isActive: input.isActive ?? true,
    requiredDocs: input.requiredDocs,
  });
}

export async function updateDocumentTypeConfig(input: {
  documentTypeId: string;
  fee: number;
  isActive: boolean;
  description?: string;
  processingDays?: number;
  requiredDocs?: RequiredDocSpec[];
}): Promise<AppManagerActionResponse> {
  if (!Number.isFinite(input.fee) || input.fee < 0 || input.fee > 100000) {
    throw new ServiceError('Fee must be between PHP 0 and PHP 100,000.', {
      code: 'invalid_fee',
    });
  }
  if (
    input.processingDays !== undefined &&
    (!Number.isInteger(input.processingDays) ||
      input.processingDays < 0 ||
      input.processingDays > 60)
  ) {
    throw new ServiceError('Estimated processing time must be between 0 and 60 working days.', {
      code: 'invalid_processing_days',
    });
  }
  return runManagerAction({
    action: 'update_document_type',
    documentTypeId: input.documentTypeId,
    fee: input.fee,
    isActive: input.isActive,
    description: input.description,
    processingDays: input.processingDays,
    requiredDocs: input.requiredDocs,
  });
}

export async function runManagerRetentionPurge(options?: {
  dryRun?: boolean;
  retentionDays?: number;
}): Promise<AppManagerActionResponse> {
  return runManagerAction({
    action: 'run_retention_purge',
    dryRun: options?.dryRun ?? true,
    retentionDays: options?.retentionDays,
  });
}

/**
 * Subscribes to live platform database events for the App Manager portal.
 * No PII is read from the Realtime event payloads — events merely trigger a
 * fresh RA 10173–minimized `/api/app-manager` snapshot fetch.
 */
export function subscribeToManagerLiveUpdates(onChange: () => void): () => void {
  const supabase = getSupabaseClient();
  const tables = [
    'requests',
    'profiles',
    'barangays',
    'barangay_admin_requests',
    'document_types',
    'audit_logs',
    'deleted_account_records',
  ] as const;

  let channel = supabase.channel(`manager-live-${Date.now()}`);
  for (const table of tables) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      () => {
        onChange();
      }
    );
  }

  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
