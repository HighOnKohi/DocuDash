-- =============================================================================
-- DocuDash | 010_barangay_document_customization.sql
-- 1. Per-barangay document customization (`barangay_document_configs`) and
--    barangay-exclusive custom document types (`document_types.barangay_id` +
--    `processing_days`).
-- 2. Per-barangay requirement catalog (`barangay_requirements`) so barangay
--    admins can add custom requirements (e.g. Mayor's Permit) and toggle which
--    documents require each item.
-- 3. Automatic `estimated_pickup_date` (business-day calculation from
--    processing_days), `processing_days_snapshot`, and `required_docs_snapshot`
--    on `public.requests`.
-- 4. Strict per-barangay isolation on `public.audit_logs` (and
--    `deleted_account_records`) for Barangay Admins/Staff while preserving full
--    PII-free platform visibility for the App Manager (`service_role`).
-- Depends on 001_schema.sql through 009_retain_deleted_account_records.sql.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helper functions: caller's barangay & Manila business-day date math
-- -----------------------------------------------------------------------------
create or replace function public.current_user_barangay_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.barangay_id
  from public.profiles p
  where p.id = (select auth.uid())
  limit 1;
$$;

comment on function public.current_user_barangay_id() is
  'Returns the authenticated user''s assigned barangay_id (SECURITY DEFINER so RLS policies avoid recursion).';

revoke all on function public.current_user_barangay_id() from public, anon;
grant execute on function public.current_user_barangay_id() to authenticated, service_role;

create or replace function private.add_business_days(
  p_start date,
  p_days  integer
)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_date      date := p_start;
  v_remaining integer := greatest(coalesce(p_days, 0), 0);
begin
  -- For same-day (0 business days), if submitted on Saturday/Sunday move to Monday.
  if v_remaining = 0 then
    while extract(isodow from v_date) in (6, 7) loop
      v_date := v_date + 1;
    end loop;
    return v_date;
  end if;

  while v_remaining > 0 loop
    v_date := v_date + 1;
    if extract(isodow from v_date) between 1 and 5 then
      v_remaining := v_remaining - 1;
    end if;
  end loop;

  return v_date;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Extend public.document_types for barangay-exclusive custom docs & timing
-- -----------------------------------------------------------------------------
alter table public.document_types
  add column if not exists barangay_id     uuid references public.barangays (id) on delete cascade,
  add column if not exists processing_days integer not null default 1;

alter table public.document_types
  drop constraint if exists document_types_processing_days_range;
alter table public.document_types
  add constraint document_types_processing_days_range
  check (processing_days >= 0 and processing_days <= 60);

-- Replace global UNIQUE(name) with scoped uniqueness so different barangays can
-- independently create custom document types with the same name.
alter table public.document_types
  drop constraint if exists document_types_name_key;

create unique index if not exists document_types_global_name_uidx
  on public.document_types (lower(btrim(name)))
  where barangay_id is null;

create unique index if not exists document_types_barangay_name_uidx
  on public.document_types (barangay_id, lower(btrim(name)))
  where barangay_id is not null;

create index if not exists document_types_barangay_idx
  on public.document_types (barangay_id)
  where barangay_id is not null;

-- Seed sensible default processing times for existing default documents.
update public.document_types
set processing_days = 3
where barangay_id is null
  and lower(btrim(name)) = 'business clearance'
  and processing_days = 1;

-- RLS for document_types:
-- * Global defaults (barangay_id IS NULL): readable by everyone when active (or
--   by staff); mutated only via App Manager (`service_role`).
-- * Barangay-custom types (barangay_id IS NOT NULL): strictly visible & mutable
--   only within that barangay!
drop policy if exists document_types_select on public.document_types;
create policy document_types_select on public.document_types
  for select to authenticated
  using (
    (barangay_id is null and (is_active or (select public.is_staff())))
    or (
      barangay_id is not null
      and barangay_id = (select public.current_user_barangay_id())
      and (is_active or (select public.is_staff()))
    )
  );

drop policy if exists document_types_admin_insert on public.document_types;
create policy document_types_admin_insert on public.document_types
  for insert to authenticated
  with check (
    (select public.is_staff())
    and barangay_id is not null
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists document_types_admin_update on public.document_types;
create policy document_types_admin_update on public.document_types
  for update to authenticated
  using (
    (select public.is_staff())
    and barangay_id is not null
    and barangay_id = (select public.current_user_barangay_id())
  )
  with check (
    (select public.is_staff())
    and barangay_id is not null
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists document_types_admin_delete on public.document_types;
create policy document_types_admin_delete on public.document_types
  for delete to authenticated
  using (
    (select public.is_staff())
    and barangay_id is not null
    and barangay_id = (select public.current_user_barangay_id())
  );

-- -----------------------------------------------------------------------------
-- 3. public.barangay_document_configs (per-barangay overrides of global defaults)
-- -----------------------------------------------------------------------------
create table if not exists public.barangay_document_configs (
  id                  uuid primary key default gen_random_uuid(),
  barangay_id         uuid not null references public.barangays (id) on delete cascade,
  document_type_id    uuid not null references public.document_types (id) on delete cascade,
  is_enabled          boolean not null default true,
  custom_name         text,
  custom_description  text,
  fee                 numeric(10, 2),
  processing_days     integer,
  required_docs       jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint barangay_document_configs_unique unique (barangay_id, document_type_id),
  constraint barangay_document_configs_name_length
    check (custom_name is null or char_length(btrim(custom_name)) between 3 and 120),
  constraint barangay_document_configs_desc_length
    check (custom_description is null or char_length(btrim(custom_description)) <= 600),
  constraint barangay_document_configs_fee_range
    check (fee is null or (fee >= 0 and fee <= 100000)),
  constraint barangay_document_configs_processing_days_range
    check (processing_days is null or (processing_days >= 0 and processing_days <= 60)),
  constraint barangay_document_configs_required_docs_array
    check (required_docs is null or jsonb_typeof(required_docs) = 'array')
);

comment on table public.barangay_document_configs is
  'Per-barangay overrides for global default document types (availability, fee, processing days, description, required_docs).';

create index if not exists barangay_document_configs_barangay_idx
  on public.barangay_document_configs (barangay_id);

drop trigger if exists barangay_document_configs_set_updated_at on public.barangay_document_configs;
create trigger barangay_document_configs_set_updated_at
  before update on public.barangay_document_configs
  for each row execute function private.set_updated_at();

alter table public.barangay_document_configs enable row level security;

revoke all on public.barangay_document_configs from anon, authenticated;
grant select, insert, update, delete on public.barangay_document_configs to authenticated;
grant all on public.barangay_document_configs to service_role;

drop policy if exists barangay_document_configs_select on public.barangay_document_configs;
create policy barangay_document_configs_select on public.barangay_document_configs
  for select to authenticated
  using (barangay_id = (select public.current_user_barangay_id()));

drop policy if exists barangay_document_configs_staff_insert on public.barangay_document_configs;
create policy barangay_document_configs_staff_insert on public.barangay_document_configs
  for insert to authenticated
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_document_configs_staff_update on public.barangay_document_configs;
create policy barangay_document_configs_staff_update on public.barangay_document_configs
  for update to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  )
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_document_configs_staff_delete on public.barangay_document_configs;
create policy barangay_document_configs_staff_delete on public.barangay_document_configs
  for delete to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

-- -----------------------------------------------------------------------------
-- 4. public.barangay_requirements (per-barangay custom requirement items)
-- -----------------------------------------------------------------------------
create table if not exists public.barangay_requirements (
  id           uuid primary key default gen_random_uuid(),
  barangay_id  uuid not null references public.barangays (id) on delete cascade,
  key          text not null,
  label        text not null,
  description  text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint barangay_requirements_unique unique (barangay_id, key),
  constraint barangay_requirements_key_format check (key ~ '^[a-z0-9_]{2,64}$'),
  constraint barangay_requirements_label_length check (char_length(btrim(label)) between 2 and 120),
  constraint barangay_requirements_desc_length check (char_length(btrim(description)) <= 400)
);

comment on table public.barangay_requirements is
  'Barangay-exclusive custom requirement definitions (e.g., Mayor''s Permit) that admins can assign across their documents.';

create index if not exists barangay_requirements_barangay_idx
  on public.barangay_requirements (barangay_id);

drop trigger if exists barangay_requirements_set_updated_at on public.barangay_requirements;
create trigger barangay_requirements_set_updated_at
  before update on public.barangay_requirements
  for each row execute function private.set_updated_at();

alter table public.barangay_requirements enable row level security;

revoke all on public.barangay_requirements from anon, authenticated;
grant select, insert, update, delete on public.barangay_requirements to authenticated;
grant all on public.barangay_requirements to service_role;

drop policy if exists barangay_requirements_select on public.barangay_requirements;
create policy barangay_requirements_select on public.barangay_requirements
  for select to authenticated
  using (barangay_id = (select public.current_user_barangay_id()));

drop policy if exists barangay_requirements_staff_insert on public.barangay_requirements;
create policy barangay_requirements_staff_insert on public.barangay_requirements
  for insert to authenticated
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_requirements_staff_update on public.barangay_requirements;
create policy barangay_requirements_staff_update on public.barangay_requirements
  for update to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  )
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_requirements_staff_delete on public.barangay_requirements;
create policy barangay_requirements_staff_delete on public.barangay_requirements
  for delete to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

-- -----------------------------------------------------------------------------
-- 5. Extend public.requests with automatic estimated_pickup_date & snapshots
-- -----------------------------------------------------------------------------
alter table public.requests
  add column if not exists estimated_pickup_date     date,
  add column if not exists processing_days_snapshot  integer not null default 1,
  add column if not exists required_docs_snapshot    jsonb;

alter table public.requests
  drop constraint if exists requests_processing_days_snapshot_range;
alter table public.requests
  add constraint requests_processing_days_snapshot_range
  check (processing_days_snapshot >= 0 and processing_days_snapshot <= 60);

alter table public.requests
  drop constraint if exists requests_required_docs_snapshot_array;
alter table public.requests
  add constraint requests_required_docs_snapshot_array
  check (required_docs_snapshot is null or jsonb_typeof(required_docs_snapshot) = 'array');

create index if not exists requests_estimated_pickup_idx
  on public.requests (estimated_pickup_date)
  where estimated_pickup_date is not null;

-- Backfill estimated_pickup_date and required_docs_snapshot for pre-existing requests
update public.requests r
set processing_days_snapshot = coalesce(d.processing_days, 1),
    estimated_pickup_date = coalesce(
      r.estimated_pickup_date,
      (select ps.slot_date from public.pickup_slots ps where ps.id = r.pickup_slot_id),
      private.add_business_days((r.created_at at time zone 'Asia/Manila')::date, coalesce(d.processing_days, 1))
    ),
    required_docs_snapshot = coalesce(r.required_docs_snapshot, d.required_docs)
from public.document_types d
where d.id = r.document_type_id
  and (r.estimated_pickup_date is null or r.required_docs_snapshot is null);

-- Update BEFORE INSERT trigger to resolve per-barangay fee, processing days,
-- automatic estimated_pickup_date, and required_docs_snapshot!
create or replace function private.init_request_payment_and_barangay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_barangay_id     uuid;
  v_doc_fee         numeric(10, 2);
  v_doc_days        integer;
  v_doc_docs        jsonb;
  v_doc_barangay_id uuid;
  v_cfg_fee         numeric(10, 2);
  v_cfg_days        integer;
  v_cfg_docs        jsonb;
  v_effective_fee   numeric(10, 2);
  v_effective_days  integer;
  v_effective_docs  jsonb;
  v_today_manila    date := (now() at time zone 'Asia/Manila')::date;
begin
  select p.barangay_id into v_barangay_id
  from public.profiles p
  where p.id = new.resident_id;

  v_barangay_id := coalesce(v_barangay_id, new.barangay_id);
  new.barangay_id := v_barangay_id;

  select d.fee, d.processing_days, d.required_docs, d.barangay_id
  into v_doc_fee, v_doc_days, v_doc_docs, v_doc_barangay_id
  from public.document_types d
  where d.id = new.document_type_id;

  if v_barangay_id is not null and v_doc_barangay_id is null then
    select c.fee, c.processing_days, c.required_docs
    into v_cfg_fee, v_cfg_days, v_cfg_docs
    from public.barangay_document_configs c
    where c.barangay_id = v_barangay_id
      and c.document_type_id = new.document_type_id
    limit 1;
  end if;

  v_effective_fee  := coalesce(v_cfg_fee, v_doc_fee, 0);
  v_effective_days := coalesce(v_cfg_days, v_doc_days, 1);
  v_effective_docs := coalesce(v_cfg_docs, v_doc_docs, '[]'::jsonb);

  new.payment_amount := v_effective_fee;
  new.processing_days_snapshot := v_effective_days;
  new.estimated_pickup_date := private.add_business_days(v_today_manila, v_effective_days);
  new.required_docs_snapshot := v_effective_docs;

  if new.payment_amount <= 0 then
    new.payment_method := 'cash';
    new.payment_timing := 'pay_on_pickup';
    new.payment_status := 'waived';
  else
    if new.payment_method = 'cash' then
      new.payment_timing := 'pay_on_pickup';
    end if;
    new.payment_status := 'unpaid';
  end if;

  new.payment_reference := null;
  new.payment_proof_path := null;
  new.payment_notes := null;
  new.payment_verified_by := null;
  new.payment_verified_at := null;

  return new;
end;
$$;

-- Protect estimated_pickup_date, processing_days_snapshot, and required_docs_snapshot from client tampering
create or replace function private.guard_request_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if current_user in ('authenticated', 'anon') then
    if new.id is distinct from old.id
       or new.resident_id is distinct from old.resident_id
       or new.created_at is distinct from old.created_at
       or new.qr_token is distinct from old.qr_token
       or new.pickup_slot_id is distinct from old.pickup_slot_id
       or new.completed_at is distinct from old.completed_at
       or new.barangay_id is distinct from old.barangay_id
       or new.estimated_pickup_date is distinct from old.estimated_pickup_date
       or new.processing_days_snapshot is distinct from old.processing_days_snapshot
       or new.required_docs_snapshot is distinct from old.required_docs_snapshot
       or new.payment_method is distinct from old.payment_method
       or new.payment_timing is distinct from old.payment_timing
       or new.payment_status is distinct from old.payment_status
       or new.payment_amount is distinct from old.payment_amount
       or new.payment_reference is distinct from old.payment_reference
       or new.payment_proof_path is distinct from old.payment_proof_path
       or new.payment_notes is distinct from old.payment_notes
       or new.payment_verified_by is distinct from old.payment_verified_by
       or new.payment_verified_at is distinct from old.payment_verified_at then
      raise exception 'These request fields are managed by the system'
        using errcode = '42501';
    end if;

    if not public.is_staff() then
      if old.status <> 'pending'
         or new.status is distinct from old.status
         or new.reviewed_by is distinct from old.reviewed_by
         or new.rejection_reason is distinct from old.rejection_reason
         or new.document_type_id is distinct from old.document_type_id then
        raise exception 'Residents may only edit the purpose of a pending request'
          using errcode = '42501';
      end if;
      return new;
    end if;

    if old.resident_id = v_uid then
      raise exception 'Staff cannot process their own requests'
        using errcode = '42501';
    end if;

    if new.document_type_id is distinct from old.document_type_id
       or new.purpose is distinct from old.purpose then
      raise exception 'Resident-submitted details cannot be altered by staff'
        using errcode = '42501';
    end if;

    if new.status = old.status then
      if new.rejection_reason is distinct from old.rejection_reason
         or new.reviewed_by is distinct from old.reviewed_by then
        raise exception 'Request is already %; no workflow change requested', old.status
          using errcode = '22023';
      end if;
      return new;
    end if;

    if not (
         (old.status = 'pending'   and new.status in ('reviewing', 'rejected'))
      or (old.status = 'reviewing' and new.status in ('ready', 'rejected'))
    ) then
      raise exception 'Invalid status transition from % to %', old.status, new.status
        using errcode = '22023';
    end if;

    new.reviewed_by := v_uid;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'ready' then
      new.qr_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
    end if;
    if new.status = 'completed' then
      new.completed_at := now();
    end if;
    if new.status = 'rejected' then
      new.pickup_slot_id := null;
    end if;
  end if;

  if new.status not in ('ready', 'completed') then
    new.qr_token := null;
  end if;
  if new.status <> 'completed' then
    new.completed_at := null;
  end if;
  if new.status <> 'rejected' then
    new.rejection_reason := null;
  end if;

  return new;
end;
$$;

-- Update requests INSERT policy to honor per-barangay enabled flags & custom docs
drop policy if exists requests_insert_own_pending on public.requests;
create policy requests_insert_own_pending on public.requests
  for insert to authenticated
  with check (
    resident_id = (select auth.uid())
    and status = 'pending'
    and rejection_reason is null
    and pickup_slot_id is null
    and qr_token is null
    and reviewed_by is null
    and completed_at is null
    and exists (
      select 1
      from public.document_types d
      left join public.barangay_document_configs cfg
        on cfg.document_type_id = d.id
       and cfg.barangay_id = (select public.current_user_barangay_id())
      where d.id = document_type_id
        and d.is_active
        and (
          (d.barangay_id is null and coalesce(cfg.is_enabled, true))
          or (d.barangay_id is not null and d.barangay_id = (select public.current_user_barangay_id()))
        )
    )
  );

-- Update request_attachments INSERT policy so barangay-customized required_docs
-- (stored in requests.required_docs_snapshot) are accepted cleanly.
drop policy if exists request_attachments_insert_own_pending on public.request_attachments;
create policy request_attachments_insert_own_pending on public.request_attachments
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.requests r
      join public.document_types d on d.id = r.document_type_id
      where r.id = request_id
        and r.resident_id = (select auth.uid())
        and r.status = 'pending'
        and storage_path like ((select auth.uid())::text || '/' || r.id::text || '/%')
        and coalesce(r.required_docs_snapshot, d.required_docs) @> jsonb_build_array(jsonb_build_object('key', doc_type))
    )
  );

-- -----------------------------------------------------------------------------
-- 6. Strict per-barangay isolation on public.audit_logs & deleted_account_records
-- -----------------------------------------------------------------------------
alter table public.audit_logs
  add column if not exists barangay_id uuid references public.barangays (id) on delete set null;

create index if not exists audit_logs_barangay_created_idx
  on public.audit_logs (barangay_id, created_at desc)
  where barangay_id is not null;

-- Backfill barangay_id on existing historical audit entries safely inside this migration.
alter table public.audit_logs disable trigger audit_logs_no_update_delete;

update public.audit_logs a
set barangay_id = r.barangay_id
from public.requests r
where a.barangay_id is null
  and a.request_id = r.id
  and r.barangay_id is not null;

update public.audit_logs a
set barangay_id = (a.metadata ->> 'barangay_id')::uuid
where a.barangay_id is null
  and a.metadata ? 'barangay_id'
  and (a.metadata ->> 'barangay_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

update public.audit_logs a
set barangay_id = p.barangay_id
from public.profiles p
where a.barangay_id is null
  and a.actor_id = p.id
  and p.barangay_id is not null
  and a.action not like 'manager_%';

alter table public.audit_logs enable trigger audit_logs_no_update_delete;

-- Automatically resolve and enforce barangay_id on EVERY new audit_logs insert
-- (covers triggers, RPCs, client appendAuditLog, and Vercel /api routes).
create or replace function private.resolve_audit_log_barangay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resolved     uuid := new.barangay_id;
  v_meta_brgy    text;
  v_caller_brgy  uuid;
begin
  if v_resolved is null and new.request_id is not null then
    select r.barangay_id into v_resolved
    from public.requests r
    where r.id = new.request_id;
  end if;

  if v_resolved is null and new.metadata ? 'barangay_id' then
    v_meta_brgy := nullif(btrim(coalesce(new.metadata ->> 'barangay_id', '')), '');
    if v_meta_brgy ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      v_resolved := v_meta_brgy::uuid;
    end if;
  end if;

  if v_resolved is null and new.actor_id is not null and new.action not like 'manager_%' then
    select p.barangay_id into v_resolved
    from public.profiles p
    where p.id = new.actor_id;
  end if;

  if current_user in ('authenticated', 'anon') then
    v_caller_brgy := public.current_user_barangay_id();
    if v_caller_brgy is not null then
      if v_resolved is not null and v_resolved <> v_caller_brgy then
        raise exception 'Cannot write audit entries for another barangay'
          using errcode = '42501';
      end if;
      v_resolved := v_caller_brgy;
    end if;
  end if;

  new.barangay_id := v_resolved;
  return new;
end;
$$;

drop trigger if exists audit_logs_resolve_barangay on public.audit_logs;
create trigger audit_logs_resolve_barangay
  before insert on public.audit_logs
  for each row execute function private.resolve_audit_log_barangay();

-- Barangay admins/staff can ONLY read audit events belonging to their own barangay.
-- App Manager reads platform-wide sanitized logs via service_role (/api/app-manager).
drop policy if exists audit_logs_staff_select on public.audit_logs;
create policy audit_logs_staff_select on public.audit_logs
  for select to authenticated
  using (
    (select public.is_staff())
    and barangay_id is not null
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists audit_logs_staff_insert on public.audit_logs;
create policy audit_logs_staff_insert on public.audit_logs
  for insert to authenticated
  with check (
    (select public.is_staff())
    and actor_id = (select auth.uid())
    and (
      barangay_id is null
      or barangay_id = (select public.current_user_barangay_id())
    )
  );

-- Also isolate retained deleted_account_records to each barangay's staff.
do $$
begin
  if to_regclass('public.deleted_account_records') is not null then
    execute 'drop policy if exists deleted_account_records_staff_select on public.deleted_account_records';
    execute $pol$
      create policy deleted_account_records_staff_select on public.deleted_account_records
        for select to authenticated
        using (
          (select public.is_staff())
          and barangay_id is not null
          and barangay_id = (select public.current_user_barangay_id())
        )
    $pol$;
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 7. Publish new per-barangay customization tables to Supabase Realtime
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
  v_tables text[] := array[
    'barangay_document_configs',
    'barangay_requirements'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array v_tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end
$$;

commit;
