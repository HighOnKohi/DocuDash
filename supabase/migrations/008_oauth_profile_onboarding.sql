-- =============================================================================
-- DocuDash | 008_oauth_profile_onboarding.sql
-- Supports Google OAuth sign-ups while enforcing mandatory resident
-- profile details, barangay assignment, and explicit RA 10173 consent before
-- entering the resident portal.
-- Depends on 001_schema.sql and 005_barangays_and_payments.sql.
-- =============================================================================

begin;

-- 1. Update private.handle_new_user() so first-time OAuth users (e.g. Google)
--    without RA 10173 metadata defer profile creation until they submit the
--    mandatory onboarding form via public.complete_oauth_profile().
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta         jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_provider     text := lower(coalesce(new.raw_app_meta_data ->> 'provider', 'email'));
  v_consent      timestamptz;
  v_brgy_code    text := nullif(btrim(coalesce(v_meta ->> 'barangay_code', '')), '');
  v_brgy_name    text := nullif(btrim(coalesce(v_meta ->> 'barangay_name', '')), '');
  v_city         text := nullif(btrim(coalesce(v_meta ->> 'city_municipality', '')), '');
  v_province     text := nullif(btrim(coalesce(v_meta ->> 'province', '')), '');
  v_region       text := nullif(btrim(coalesce(v_meta ->> 'region', '')), '');
  v_barangay_id  uuid;
begin
  begin
    v_consent := nullif(v_meta ->> 'privacy_consent_at', '')::timestamptz;
  exception when others then
    v_consent := null;
  end;

  if v_consent is null and v_provider <> 'email' then
    -- OAuth providers do not collect resident address, phone, or RA 10173
    -- consent during the provider redirect; client onboarding calls
    -- public.complete_oauth_profile() after the user fills all details.
    return new;
  end if;

  if v_consent is null then
    raise exception 'Data Privacy Act (RA 10173) consent is required to create an account'
      using errcode = '23514';
  end if;

  if v_brgy_name is not null and v_city is not null
     and to_regprocedure('private.resolve_or_create_barangay(text,text,text,text,text)') is not null then
    v_barangay_id := private.resolve_or_create_barangay(
      v_brgy_code,
      v_brgy_name,
      v_city,
      coalesce(v_province, ''),
      coalesce(v_region, '')
    );
  end if;

  insert into public.profiles (
    id,
    full_name,
    address,
    contact_number,
    role,
    privacy_consent_at,
    barangay_id,
    barangay_code,
    barangay_name,
    city_municipality,
    province,
    region
  )
  values (
    new.id,
    btrim(coalesce(v_meta ->> 'full_name', '')),
    btrim(coalesce(v_meta ->> 'address', '')),
    btrim(coalesce(v_meta ->> 'contact_number', '')),
    'resident',
    least(v_consent, now()),
    v_barangay_id,
    v_brgy_code,
    v_brgy_name,
    v_city,
    v_province,
    v_region
  );

  return new;
end;
$$;

-- 2. RPC invoked after an OAuth sign-up submits their mandatory resident details
--    and RA 10173 consent on the /complete-profile onboarding screen.
create or replace function public.complete_oauth_profile(
  p_full_name text,
  p_address text,
  p_contact_number text,
  p_barangay_code text default null,
  p_barangay_name text default null,
  p_city_municipality text default null,
  p_province text default null,
  p_region text default null,
  p_privacy_consent_accepted boolean default false
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_existing     public.profiles;
  v_full_name    text := btrim(coalesce(p_full_name, ''));
  v_address      text := btrim(coalesce(p_address, ''));
  v_contact      text := btrim(coalesce(p_contact_number, ''));
  v_brgy_code    text := nullif(btrim(coalesce(p_barangay_code, '')), '');
  v_brgy_name    text := nullif(btrim(coalesce(p_barangay_name, '')), '');
  v_city         text := nullif(btrim(coalesce(p_city_municipality, '')), '');
  v_province     text := nullif(btrim(coalesce(p_province, '')), '');
  v_region       text := nullif(btrim(coalesce(p_region, '')), '');
  v_barangay_id  uuid;
  v_created      public.profiles;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_existing
  from public.profiles
  where id = v_uid
  limit 1;

  if found then
    return v_existing;
  end if;

  if p_privacy_consent_accepted is not true then
    raise exception 'Data Privacy Act (RA 10173) consent is required to create an account'
      using errcode = '23514';
  end if;

  if char_length(v_full_name) < 2 or char_length(v_full_name) > 120 then
    raise exception 'Full name must be between 2 and 120 characters' using errcode = '22023';
  end if;

  if char_length(v_address) < 5 or char_length(v_address) > 300 then
    raise exception 'Address must be between 5 and 300 characters' using errcode = '22023';
  end if;

  if v_contact !~ '^\+?[0-9][0-9 -]{6,18}[0-9]$' then
    raise exception 'Enter a valid Philippine mobile or landline number' using errcode = '22023';
  end if;

  if v_brgy_name is not null and v_city is not null
     and to_regprocedure('private.resolve_or_create_barangay(text,text,text,text,text)') is not null then
    v_barangay_id := private.resolve_or_create_barangay(
      v_brgy_code,
      v_brgy_name,
      v_city,
      coalesce(v_province, ''),
      coalesce(v_region, '')
    );
  end if;

  insert into public.profiles (
    id,
    full_name,
    address,
    contact_number,
    role,
    privacy_consent_at,
    barangay_id,
    barangay_code,
    barangay_name,
    city_municipality,
    province,
    region
  )
  values (
    v_uid,
    v_full_name,
    v_address,
    v_contact,
    'resident',
    now(),
    v_barangay_id,
    v_brgy_code,
    v_brgy_name,
    v_city,
    v_province,
    v_region
  )
  on conflict (id) do nothing
  returning * into v_created;

  if v_created.id is null then
    select * into v_created
    from public.profiles
    where id = v_uid
    limit 1;
  end if;

  return v_created;
end;
$$;

revoke all on function public.complete_oauth_profile(text, text, text, text, text, text, text, text, boolean) from public;
grant execute on function public.complete_oauth_profile(text, text, text, text, text, text, text, text, boolean) to authenticated;

commit;
