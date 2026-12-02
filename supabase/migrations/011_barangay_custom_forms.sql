-- =============================================================================
-- DocuDash — Phase 11: Barangay-Exclusive Custom Request Forms &
-- Customizable Requirement Types (Attachment / Requirement Note / Custom Form)
-- =============================================================================
-- 1. Creates `public.barangay_custom_forms` (strictly exclusive per barangay).
--    Placement modes supported per form:
--      - 'via_requirement' : Attached/appended automatically through the
--                            barangay's Requirements Matrix (inline in the
--                            Requirements step or as its own dedicated step)
--      - 'extra_step'      : Appended as its own paginated step in the wizard
--      - 'before_submit'   : Appended into the final Review & Submit page
--      - 'replace_form'    : Replaces standard Purpose (and optionally
--                            Requirements) steps with this custom form
--      - 'after_document'  : Legacy alias kept for compatibility
-- 2. Extends `public.barangay_requirements` with:
--      - `requirement_kind`: 'attachment' | 'note' | 'custom_form'
--      - `custom_form_id`  : FK to `public.barangay_custom_forms(id)` (verified
--                            by trigger to belong strictly to the same barangay)
-- 3. Adds immutable `custom_form_responses` JSONB snapshot array on
--    `public.requests` so submitted answers remain preserved forever.
--
-- Safe to run multiple times (idempotent).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. public.barangay_custom_forms (strictly per-barangay)
-- -----------------------------------------------------------------------------
create table if not exists public.barangay_custom_forms (
  id                            uuid primary key default gen_random_uuid(),
  barangay_id                   uuid not null references public.barangays (id) on delete cascade,
  title                         text not null,
  description                   text not null default '',
  placement_mode                text not null default 'via_requirement',
  step_position                 text not null default 'inline_requirements',
  target_document_ids           uuid[] not null default '{}'::uuid[],
  include_standard_requirements boolean not null default false,
  fields                        jsonb not null default '[]'::jsonb,
  is_active                     boolean not null default true,
  sort_order                    integer not null default 0,
  created_by                    uuid references public.profiles (id) on delete set null,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

alter table public.barangay_custom_forms
  alter column placement_mode set default 'via_requirement',
  alter column step_position set default 'inline_requirements';

alter table public.barangay_custom_forms
  drop constraint if exists barangay_custom_forms_title_length,
  drop constraint if exists barangay_custom_forms_desc_length,
  drop constraint if exists barangay_custom_forms_placement_mode_valid,
  drop constraint if exists barangay_custom_forms_step_position_valid,
  drop constraint if exists barangay_custom_forms_fields_array,
  drop constraint if exists barangay_custom_forms_fields_size;

alter table public.barangay_custom_forms
  add constraint barangay_custom_forms_title_length
    check (char_length(btrim(title)) between 2 and 120),
  add constraint barangay_custom_forms_desc_length
    check (char_length(btrim(description)) <= 500),
  add constraint barangay_custom_forms_placement_mode_valid
    check (placement_mode in ('via_requirement', 'after_document', 'extra_step', 'before_submit', 'replace_form')),
  add constraint barangay_custom_forms_step_position_valid
    check (step_position in ('inline_requirements', 'after_document', 'after_purpose', 'after_requirements', 'before_review')),
  add constraint barangay_custom_forms_fields_array
    check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 50),
  add constraint barangay_custom_forms_fields_size
    check (pg_column_size(fields) <= 65536);

comment on table public.barangay_custom_forms is
  'Barangay-exclusive custom request forms created by Barangay Admins. Never visible to or shared with other barangays.';

create index if not exists barangay_custom_forms_barangay_order_idx
  on public.barangay_custom_forms (barangay_id, is_active, sort_order, created_at);

drop trigger if exists barangay_custom_forms_set_updated_at on public.barangay_custom_forms;
create trigger barangay_custom_forms_set_updated_at
  before update on public.barangay_custom_forms
  for each row execute function private.set_updated_at();

-- Enforce strict barangay exclusivity and verify any targeted document types
-- belong either to global defaults (barangay_id is null) or to THIS barangay.
create or replace function private.enforce_barangay_custom_form_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller_brgy    uuid;
  v_invalid_target uuid;
begin
  if current_user in ('authenticated', 'anon') then
    v_caller_brgy := public.current_user_barangay_id();
    if v_caller_brgy is null then
      raise exception 'Your account must be assigned to a barangay to manage custom forms'
        using errcode = '42501';
    end if;

    if tg_op = 'INSERT' then
      new.barangay_id := v_caller_brgy;
      new.created_by := (select auth.uid());
    else
      if old.barangay_id <> v_caller_brgy or new.barangay_id is distinct from old.barangay_id then
        raise exception 'Custom forms are exclusive to their own barangay and cannot be moved'
          using errcode = '42501';
      end if;
      new.created_by := old.created_by;
    end if;
  end if;

  if new.target_document_ids is null then
    new.target_document_ids := '{}'::uuid[];
  end if;

  if coalesce(array_length(new.target_document_ids, 1), 0) > 0 then
    select t_id into v_invalid_target
    from unnest(new.target_document_ids) as t_id
    where not exists (
      select 1
      from public.document_types d
      where d.id = t_id
        and (d.barangay_id is null or d.barangay_id = new.barangay_id)
    )
    limit 1;

    if v_invalid_target is not null then
      raise exception 'Targeted document type % does not belong to this barangay', v_invalid_target
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists barangay_custom_forms_enforce_scope on public.barangay_custom_forms;
create trigger barangay_custom_forms_enforce_scope
  before insert or update on public.barangay_custom_forms
  for each row execute function private.enforce_barangay_custom_form_scope();

alter table public.barangay_custom_forms enable row level security;

revoke all on public.barangay_custom_forms from anon, authenticated;
grant select, insert, update, delete on public.barangay_custom_forms to authenticated;
grant all on public.barangay_custom_forms to service_role;

drop policy if exists barangay_custom_forms_select on public.barangay_custom_forms;
create policy barangay_custom_forms_select on public.barangay_custom_forms
  for select to authenticated
  using (
    barangay_id = (select public.current_user_barangay_id())
    and (
      (select public.is_staff())
      or is_active = true
    )
  );

drop policy if exists barangay_custom_forms_staff_insert on public.barangay_custom_forms;
create policy barangay_custom_forms_staff_insert on public.barangay_custom_forms
  for insert to authenticated
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_custom_forms_staff_update on public.barangay_custom_forms;
create policy barangay_custom_forms_staff_update on public.barangay_custom_forms
  for update to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  )
  with check (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

drop policy if exists barangay_custom_forms_staff_delete on public.barangay_custom_forms;
create policy barangay_custom_forms_staff_delete on public.barangay_custom_forms
  for delete to authenticated
  using (
    (select public.is_staff())
    and barangay_id = (select public.current_user_barangay_id())
  );

-- -----------------------------------------------------------------------------
-- 2. Extend public.barangay_requirements with customizable kinds & form links
-- -----------------------------------------------------------------------------
alter table public.barangay_requirements
  add column if not exists requirement_kind text not null default 'attachment',
  add column if not exists custom_form_id   uuid references public.barangay_custom_forms (id) on delete set null;

alter table public.barangay_requirements
  drop constraint if exists barangay_requirements_kind_valid,
  drop constraint if exists barangay_requirements_custom_form_check;

alter table public.barangay_requirements
  add constraint barangay_requirements_kind_valid
    check (requirement_kind in ('attachment', 'note', 'custom_form')),
  add constraint barangay_requirements_custom_form_check
    check (requirement_kind <> 'custom_form' or custom_form_id is not null);

create index if not exists barangay_requirements_custom_form_idx
  on public.barangay_requirements (custom_form_id)
  where custom_form_id is not null;

-- Ensure a linked custom_form_id ALWAYS belongs to the exact same barangay
create or replace function private.enforce_barangay_requirement_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_form_brgy uuid;
begin
  if new.requirement_kind <> 'custom_form' then
    new.custom_form_id := null;
  elsif new.custom_form_id is not null then
    select f.barangay_id into v_form_brgy
    from public.barangay_custom_forms f
    where f.id = new.custom_form_id;

    if v_form_brgy is null or v_form_brgy <> new.barangay_id then
      raise exception 'Linked custom form must belong exclusively to the same barangay'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists barangay_requirements_enforce_scope on public.barangay_requirements;
create trigger barangay_requirements_enforce_scope
  before insert or update on public.barangay_requirements
  for each row execute function private.enforce_barangay_requirement_scope();

-- -----------------------------------------------------------------------------
-- 3. Extend public.requests to store immutable custom form response snapshots
-- -----------------------------------------------------------------------------
alter table public.requests
  add column if not exists custom_form_responses jsonb not null default '[]'::jsonb;

alter table public.requests
  drop constraint if exists requests_custom_form_responses_array;
alter table public.requests
  add constraint requests_custom_form_responses_array
  check (
    jsonb_typeof(custom_form_responses) = 'array'
    and pg_column_size(custom_form_responses) <= 65536
  );

comment on column public.requests.custom_form_responses is
  'Immutable snapshot array of resident answers to barangay-exclusive custom forms submitted with this request.';

-- Protect custom_form_responses from post-submission client tampering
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
       or new.custom_form_responses is distinct from old.custom_form_responses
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

-- -----------------------------------------------------------------------------
-- 4. Publish public.barangay_custom_forms to Supabase Realtime
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'barangay_custom_forms'
    ) then
      alter publication supabase_realtime add table public.barangay_custom_forms;
    end if;
  end if;
end
$$;

commit;
