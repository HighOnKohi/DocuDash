-- =============================================================================
-- DocuDash | 009_retain_deleted_account_records.sql
-- Preserves barangay transaction records (resident name, address, contact,
-- request details, and history) when a user deletes their account, while still
-- permanently purging all uploaded requirement/payment-proof attachments.
-- Also adds operational tables to `supabase_realtime` so Barangay Admin and
-- App Manager portals receive live updates without manual refresh.
-- Depends on 001_schema.sql through 008_oauth_profile_onboarding.sql.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Preserve public.requests when a resident's auth/profile account is deleted
-- -----------------------------------------------------------------------------
alter table public.requests
  alter column resident_id drop not null,
  add column if not exists resident_full_name       text,
  add column if not exists resident_address         text,
  add column if not exists resident_contact_number  text,
  add column if not exists resident_account_deleted boolean not null default false;

-- Replace ON DELETE CASCADE with ON DELETE SET NULL on requests.resident_id
alter table public.requests
  drop constraint if exists requests_resident_id_fkey;

alter table public.requests
  add constraint requests_resident_id_fkey
  foreign key (resident_id)
  references public.profiles (id)
  on delete set null;

-- Backfill resident snapshot details on existing requests
update public.requests r
set resident_full_name      = coalesce(r.resident_full_name, p.full_name),
    resident_address        = coalesce(r.resident_address, p.address),
    resident_contact_number = coalesce(r.resident_contact_number, p.contact_number)
from public.profiles p
where p.id = r.resident_id
  and (
    r.resident_full_name is null
    or r.resident_address is null
    or r.resident_contact_number is null
  );

-- Snapshot resident identity details onto each newly submitted request
create or replace function private.snapshot_request_resident()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile record;
begin
  if new.resident_id is not null then
    select p.full_name, p.address, p.contact_number
    into v_profile
    from public.profiles p
    where p.id = new.resident_id;

    if found then
      new.resident_full_name      := coalesce(nullif(btrim(new.resident_full_name), ''), v_profile.full_name);
      new.resident_address        := coalesce(nullif(btrim(new.resident_address), ''), v_profile.address);
      new.resident_contact_number := coalesce(nullif(btrim(new.resident_contact_number), ''), v_profile.contact_number);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists requests_snapshot_resident on public.requests;
create trigger requests_snapshot_resident
  before insert on public.requests
  for each row execute function private.snapshot_request_resident();

-- Keep resident snapshots synchronized while the account remains active
create or replace function private.sync_request_resident_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name is distinct from old.full_name
     or new.address is distinct from old.address
     or new.contact_number is distinct from old.contact_number then
    update public.requests
    set resident_full_name      = new.full_name,
        resident_address        = new.address,
        resident_contact_number = new.contact_number
    where resident_id = new.id
      and resident_account_deleted = false;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_sync_request_snapshot on public.profiles;
create trigger profiles_sync_request_snapshot
  after update of full_name, address, contact_number on public.profiles
  for each row execute function private.sync_request_resident_snapshot();

-- -----------------------------------------------------------------------------
-- 2. Deleted account archive (retains non-attachment profile details)
-- -----------------------------------------------------------------------------
create table if not exists public.deleted_account_records (
  id                       uuid primary key default gen_random_uuid(),
  original_user_id         uuid not null,
  full_name                text not null,
  email                    text,
  address                  text not null default '',
  contact_number           text not null default '',
  role                     public.user_role not null default 'resident',
  barangay_id              uuid references public.barangays (id) on delete set null,
  barangay_name            text,
  city_municipality        text,
  province                 text,
  region                   text,
  privacy_consent_at       timestamptz,
  account_created_at       timestamptz,
  deleted_by               text not null default 'self',
  retained_requests_count  integer not null default 0,
  purged_attachments_count integer not null default 0,
  deleted_at               timestamptz not null default now(),

  constraint deleted_account_records_deleted_by_check
    check (deleted_by in ('self', 'app_manager')),
  constraint deleted_account_records_counts_non_negative
    check (retained_requests_count >= 0 and purged_attachments_count >= 0)
);

comment on table public.deleted_account_records is
  'Archived account identity details retained for barangay records after account deletion (uploaded IDs and attachments are always excluded/purged).';

create index if not exists deleted_account_records_deleted_at_idx
  on public.deleted_account_records (deleted_at desc);
create index if not exists deleted_account_records_barangay_idx
  on public.deleted_account_records (barangay_id) where barangay_id is not null;

alter table public.deleted_account_records enable row level security;

revoke all on public.deleted_account_records from anon, authenticated;
grant select on public.deleted_account_records to authenticated;
grant all on public.deleted_account_records to service_role;

drop policy if exists deleted_account_records_staff_select on public.deleted_account_records;
create policy deleted_account_records_staff_select on public.deleted_account_records
  for select to authenticated
  using ((select public.is_staff()));

-- -----------------------------------------------------------------------------
-- 3. Update verify_pickup() to safely handle nullable resident_id / deleted accounts
-- -----------------------------------------------------------------------------
create or replace function public.verify_pickup(
  p_qr_token  text,
  p_staff_id  uuid
)
returns public.requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_role  public.user_role;
  v_request     public.requests%rowtype;
  v_updated     public.requests%rowtype;
begin
  if p_qr_token is null or char_length(btrim(p_qr_token)) < 43 then
    raise exception 'Invalid QR pickup token'
      using errcode = '22023';
  end if;

  select role
  into v_staff_role
  from public.profiles
  where id = p_staff_id;

  if v_staff_role is null or v_staff_role not in ('staff', 'admin') then
    raise exception 'Only barangay staff or administrators can verify pickups'
      using errcode = '42501';
  end if;

  select *
  into v_request
  from public.requests
  where qr_token = btrim(p_qr_token)
  for update;

  if not found then
    raise exception 'Pickup pass not found'
      using errcode = 'P0002';
  end if;

  if v_request.resident_account_deleted or v_request.resident_id is null then
    raise exception 'This request belongs to a deleted resident account'
      using errcode = '22023';
  end if;

  if v_request.resident_id = p_staff_id then
    raise exception 'Staff cannot verify pickup of their own request'
      using errcode = '42501';
  end if;

  if v_request.status = 'completed' then
    raise exception 'This pickup pass has already been claimed'
      using errcode = '22023';
  end if;

  if v_request.status <> 'ready' then
    raise exception 'Request is not ready for pickup (current status: %)', v_request.status
      using errcode = '22023';
  end if;

  update public.requests
  set status = 'completed',
      reviewed_by = p_staff_id,
      completed_at = now()
  where id = v_request.id
  returning * into v_updated;

  insert into public.audit_logs (actor_id, action, request_id, metadata)
  values (
    p_staff_id,
    'pickup_verified',
    v_updated.id,
    jsonb_build_object(
      'resident_id', v_updated.resident_id,
      'pickup_slot_id', v_updated.pickup_slot_id,
      'completed_at', v_updated.completed_at
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.verify_pickup(text, uuid) from public, anon, authenticated;
grant execute on function public.verify_pickup(text, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Realtime publication expansion for live Barangay Admin & App Manager views
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
  v_tables text[] := array[
    'requests',
    'pickup_slots',
    'audit_logs',
    'profiles',
    'barangays',
    'barangay_admin_requests',
    'document_types',
    'request_attachments',
    'deleted_account_records'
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
