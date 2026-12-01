import type { AuditAction, AuditLog, DeletedAccountRecord, Json } from '@/types/database';

import { getSupabaseClient, requireAuthenticatedUserId, toServiceError } from './supabase';

export interface AppendAuditLogInput {
  action: AuditAction;
  requestId?: string | null;
  barangayId?: string | null;
  metadata?: Record<string, Json | undefined>;
}

export interface ListAuditLogsFilters {
  requestId?: string;
  actorId?: string;
  action?: AuditAction;
  limit?: number;
  offset?: number;
}

/**
 * Appends an immutable entry to `public.audit_logs`.
 *
 * Only staff/admin users may insert directly from the client (enforced by RLS
 * `audit_logs_staff_insert`, requiring `actor_id = auth.uid()`). Request
 * lifecycle transitions and slot bookings are logged automatically by database
 * triggers and RPCs, so use this for client-side staff actions such as
 * `attachment_viewed`.
 */
export async function appendAuditLog(input: AppendAuditLogInput): Promise<void> {
  const actorId = await requireAuthenticatedUserId();
  const supabase = getSupabaseClient();
  const metadata = {
    ...(input.metadata ?? {}),
    ...(input.barangayId ? { barangay_id: input.barangayId } : {}),
  };

  const { error } = await supabase.from('audit_logs').insert({
    actor_id: actorId,
    action: input.action,
    request_id: input.requestId ?? null,
    metadata,
  });

  if (error) {
    throw toServiceError(error, 'Unable to write audit log entry.');
  }
}

/**
 * Reads the append-only audit trail (staff/admin only; RLS blocks residents).
 */
export async function listAuditLogs(filters: ListAuditLogsFilters = {}): Promise<AuditLog[]> {
  const supabase = getSupabaseClient();
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);

  let query = supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters.requestId) {
    query = query.eq('request_id', filters.requestId);
  }
  if (filters.actorId) {
    query = query.eq('actor_id', filters.actorId);
  }
  if (filters.action) {
    query = query.eq('action', filters.action);
  }

  const { data, error } = await query;
  if (error) {
    throw toServiceError(error, 'Unable to load audit logs.');
  }

  return data ?? [];
}

/**
 * Lists archived non-attachment records of deleted accounts (staff/admin only).
 * Returns an empty array cleanly if migration `009_retain_deleted_account_records.sql`
 * has not yet been applied in Supabase.
 */
export async function listDeletedAccountRecords(limit = 100): Promise<DeletedAccountRecord[]> {
  const supabase = getSupabaseClient();
  const capped = Math.min(Math.max(limit, 1), 300);

  const { data, error } = await supabase
    .from('deleted_account_records')
    .select('*')
    .order('deleted_at', { ascending: false })
    .limit(capped);

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === '42P01' || code === 'PGRST205') {
      return [];
    }
    throw toServiceError(error, 'Unable to load retained deleted-account records.');
  }

  return data ?? [];
}

/**
 * Subscribes to live `INSERT` events on `public.audit_logs` (staff/admin only;
 * Supabase Realtime enforces RLS on delivered events).
 */
export function subscribeToAuditLogs(
  onChange: () => void,
  options: { requestId?: string } = {}
): () => void {
  const supabase = getSupabaseClient();
  const filter = options.requestId ? `request_id=eq.${options.requestId}` : undefined;
  const channel = supabase
    .channel(`audit-logs-${options.requestId ?? 'all'}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'audit_logs',
        ...(filter ? { filter } : {}),
      },
      () => {
        onChange();
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
