-- Phase 2 core. This migration is intentionally local-only until reviewed.
-- User identity arguments are accepted only through server-only RPC grants;
-- TypeScript handlers must derive them from a verified Supabase JWT.

alter table public.palm_scans
  add column if not exists reservation_expires_at timestamptz;

create table if not exists public.phase2_rate_limit_buckets (
  operation text not null,
  subject_hash text not null,
  window_start timestamptz not null,
  hit_count integer not null default 0 check (hit_count >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (operation, subject_hash, window_start)
);

create table if not exists public.temporary_palm_analyses (
  id uuid primary key default gen_random_uuid(),
  session_token_hash text not null,
  analysis_hash text not null,
  analysis jsonb not null,
  expires_at timestamptz not null,
  attached_user_id uuid references auth.users(id) on delete set null,
  attached_at timestamptz,
  created_at timestamptz not null default now(),
  constraint temporary_palm_analyses_hashes check (
    session_token_hash ~ '^[0-9a-f]{64}$' and analysis_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint temporary_palm_analyses_object check (jsonb_typeof(analysis) = 'object')
);

create index if not exists phase2_rate_limit_expiry_idx
  on public.phase2_rate_limit_buckets (expires_at);
create index if not exists temporary_palm_analyses_expiry_idx
  on public.temporary_palm_analyses (expires_at);
create index if not exists user_sessions_user_id_idx
  on public.user_sessions (user_id);
create index if not exists birth_details_user_current_idx
  on public.birth_details (user_id, is_current, version desc);
-- The linked schema already has birth_details_one_current_per_user with this
-- predicate; do not create a redundant duplicate unique index.
create index if not exists palm_scans_user_status_idx
  on public.palm_scans (user_id, scan_status, created_at desc);
create index if not exists palm_scans_reservation_expiry_idx
  on public.palm_scans (reservation_expires_at)
  where scan_status = 'processing';
-- Replace production's unconditional one-row-per-user constraints so failed attempts can retry.
alter table public.palm_scans drop constraint if exists palm_scans_user_id_key;
alter table public.palm_readings drop constraint if exists palm_readings_user_id_key;
drop index if exists public.palm_scans_one_row_per_user_idx;
create unique index if not exists palm_scans_one_active_or_completed_per_user_idx
  on public.palm_scans (user_id)
  where scan_status in ('processing', 'completed');
create unique index if not exists palm_readings_one_completed_per_user_idx
  on public.palm_readings (user_id) where status = 'completed';
create unique index if not exists temporary_palm_analyses_one_attached_per_user_idx
  on public.temporary_palm_analyses (attached_user_id) where attached_user_id is not null;
create index if not exists palm_readings_user_status_idx
  on public.palm_readings (user_id, status, created_at desc);
create index if not exists palm_observations_scan_id_idx
  on public.palm_observations (scan_id);
create index if not exists palm_reading_matches_reading_id_idx
  on public.palm_reading_matches (reading_id);
create index if not exists palm_timeline_events_reading_id_idx
  on public.palm_timeline_events (reading_id);

create or replace function public.save_birth_details(
  p_user_id uuid,
  p_birth_date date,
  p_birth_time time,
  p_birth_time_known boolean,
  p_birth_city text,
  p_birth_country text,
  p_latitude numeric,
  p_longitude numeric,
  p_birth_timezone text,
  p_utc_offset_minutes integer
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current public.birth_details%rowtype;
  v_next_version integer;
  v_birth_time time;
  v_id uuid;
begin
  if p_user_id is null then
    raise exception using errcode = 'PZ001', message = 'Authenticated user required';
  end if;
  if p_birth_date is null or p_birth_date > (now() at time zone 'UTC')::date
     or p_birth_city is null or length(btrim(p_birth_city)) not between 1 and 160
     or p_birth_country is null or length(btrim(p_birth_country)) not between 1 and 100
     or p_latitude is null or p_latitude < -90 or p_latitude > 90
     or p_longitude is null or p_longitude < -180 or p_longitude > 180
     or p_birth_timezone is null or not exists (
       select 1 from pg_catalog.pg_timezone_names z where z.name = p_birth_timezone
     )
     or p_utc_offset_minutes is null or p_utc_offset_minutes not between -840 and 840 then
    raise exception using errcode = 'PZ006', message = 'Invalid birth details';
  end if;
  if p_birth_time_known is null then
    raise exception using errcode = 'PZ006', message = 'Birth time certainty is required';
  end if;
  if p_birth_time_known and p_birth_time is null then
    raise exception using errcode = 'PZ006', message = 'Birth time is required';
  end if;
  v_birth_time := case when p_birth_time_known then p_birth_time else time '12:00:00' end;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  select * into v_current
    from public.birth_details b
   where b.user_id = p_user_id and b.is_current
   order by b.version desc limit 1 for update;

  if found
     and v_current.birth_date is not distinct from p_birth_date
     and v_current.birth_time is not distinct from v_birth_time
     and v_current.birth_time_known is not distinct from p_birth_time_known
     and v_current.birth_city is not distinct from btrim(p_birth_city)
     and v_current.birth_country is not distinct from btrim(p_birth_country)
     and v_current.latitude is not distinct from p_latitude
     and v_current.longitude is not distinct from p_longitude
     and v_current.birth_timezone is not distinct from p_birth_timezone
     and v_current.utc_offset_minutes is not distinct from p_utc_offset_minutes then
    return v_current.id;
  end if;

  v_next_version := coalesce(v_current.version, 0) + 1;
  update public.birth_details
     set is_current = false
   where user_id = p_user_id and is_current;

  insert into public.birth_details (
    user_id, birth_date, birth_time, birth_time_known, birth_city, birth_country,
    latitude, longitude, api_request, version, is_current, birth_timezone, utc_offset_minutes
  ) values (
    p_user_id, p_birth_date, v_birth_time, p_birth_time_known, btrim(p_birth_city),
    btrim(p_birth_country), p_latitude, p_longitude,
    pg_catalog.jsonb_build_object(
      'birth_date',p_birth_date,'birth_time',v_birth_time,'birth_time_known',p_birth_time_known,
      'birth_city',btrim(p_birth_city),'birth_country',btrim(p_birth_country),
      'latitude',p_latitude,'longitude',p_longitude,'timezone',p_birth_timezone,
      'utc_offset_minutes',p_utc_offset_minutes
    ), v_next_version, true,
    p_birth_timezone, p_utc_offset_minutes
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.complete_onboarding(p_user_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_birth_id uuid;
begin
  if p_user_id is null then
    raise exception using errcode = 'PZ001', message = 'Authenticated user required';
  end if;
  select id into v_birth_id
    from public.birth_details
   where user_id = p_user_id and is_current
   order by version desc limit 1;
  if v_birth_id is null then
    raise exception using errcode = 'PZ006', message = 'Current birth details are required';
  end if;
  insert into public.profiles (id, locale, onboarding_stage, onboarding_completed_at)
  values (p_user_id, 'en', 'completed', now())
  on conflict (id) do update
    set onboarding_stage = 'completed', onboarding_completed_at = now(), updated_at = now();
  return v_birth_id;
end;
$$;

create or replace function public.create_application_session(
  p_user_id uuid,
  p_auth_session_id uuid,
  p_token_hash text,
  p_ip_hash text default null,
  p_user_agent text default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_now timestamptz := now();
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or (p_user_id is null and p_auth_session_id is not null)
     or (p_user_id is not null and p_auth_session_id is null) then
    raise exception using errcode = 'PZ006', message = 'Invalid session input';
  end if;
  insert into public.user_sessions (
    user_id, auth_session_id, session_token_hash, onboarding_stage, last_screen,
    palm_scan_count, ip_hash, user_agent, created_at, last_activity_at, expires_at
  ) values (
    p_user_id, p_auth_session_id, p_token_hash, 'welcome', '/', 0, p_ip_hash,
    left(p_user_agent, 512), v_now, v_now,
    case when p_user_id is null then v_now + interval '24 hours'
         else v_now + interval '30 days' end
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.validate_application_session(
  p_token_hash text,
  p_expected_user_id uuid default null,
  p_expected_auth_session_id uuid default null
) returns table (
  session_id uuid,
  user_id uuid,
  auth_session_id uuid,
  expires_at timestamptz,
  onboarding_stage text,
  last_screen text
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'PZ001', message = 'Invalid session';
  end if;
  return query
    update public.user_sessions s
       set last_activity_at = now(),
           expires_at = case when s.user_id is null then s.expires_at
                             else least(s.created_at + interval '30 days', now() + interval '24 hours') end
     where s.session_token_hash = p_token_hash
       and s.revoked_at is null
       and s.expires_at > now()
       and s.created_at + interval '30 days' > now()
       and (s.last_activity_at + interval '24 hours') > now()
       and s.user_id is not distinct from p_expected_user_id
       and s.auth_session_id is not distinct from p_expected_auth_session_id
    returning s.id, s.user_id, s.auth_session_id, s.expires_at, s.onboarding_stage, s.last_screen;
  if not found then
    raise exception using errcode = 'PZ001', message = 'Invalid session';
  end if;
end;
$$;

create or replace function public.bind_authenticated_session(
  p_old_token_hash text,
  p_new_token_hash text,
  p_user_id uuid,
  p_auth_session_id uuid
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old public.user_sessions%rowtype;
  v_new_id uuid;
begin
  if p_old_token_hash !~ '^[0-9a-f]{64}$' or p_new_token_hash !~ '^[0-9a-f]{64}$'
     or p_user_id is null or p_auth_session_id is null then
    raise exception using errcode = 'PZ006', message = 'Invalid session binding';
  end if;
  select * into v_old from public.user_sessions
   where session_token_hash = p_old_token_hash for update;
  if not found or v_old.user_id is not null or v_old.revoked_at is not null
     or v_old.expires_at <= now() or v_old.created_at + interval '24 hours' <= now() then
    raise exception using errcode = 'PZ002', message = 'Session cannot be bound';
  end if;
  update public.user_sessions set revoked_at = now() where id = v_old.id;
  insert into public.user_sessions (
    user_id, auth_session_id, session_token_hash, onboarding_stage, last_screen,
    palm_scan_count, ip_hash, user_agent, created_at, last_activity_at, expires_at
  ) values (
    p_user_id, p_auth_session_id, p_new_token_hash, v_old.onboarding_stage,
    v_old.last_screen, v_old.palm_scan_count, v_old.ip_hash, v_old.user_agent,
    now(), now(), now() + interval '24 hours'
  ) returning id into v_new_id;
  return v_new_id;
end;
$$;

create or replace function public.revoke_application_session(p_token_hash text)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with revoked as (
    update public.user_sessions
       set revoked_at = coalesce(revoked_at, now())
     where session_token_hash = p_token_hash and revoked_at is null
     returning id
  ) select exists(select 1 from revoked);
$$;

create or replace function public.cleanup_expired_sessions()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v_count integer;
begin
  delete from public.user_sessions
   where expires_at <= now() or last_activity_at + interval '24 hours' <= now()
      or created_at + interval '30 days' <= now()
      or (revoked_at is not null and revoked_at + interval '30 days' <= now());
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.consume_rate_limit(
  p_operation text,
  p_subject_hash text,
  p_limit integer,
  p_window_seconds integer
) returns table (allowed boolean, hit_count integer, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_operation is null or length(p_operation) not between 1 and 80
     or p_subject_hash !~ '^[0-9a-f]{64}$'
     or p_limit not between 1 and 10000
     or p_window_seconds not between 1 and 86400 then
    raise exception using errcode = 'PZ006', message = 'Invalid rate limit input';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.phase2_rate_limit_buckets(operation, subject_hash, window_start, hit_count, expires_at)
  values (p_operation, p_subject_hash, v_window, 1, v_window + make_interval(secs => p_window_seconds))
  on conflict (operation, subject_hash, window_start) do update
    set hit_count = public.phase2_rate_limit_buckets.hit_count + 1
    where public.phase2_rate_limit_buckets.hit_count < p_limit
  returning phase2_rate_limit_buckets.hit_count into v_count;
  if v_count is null then
    select b.hit_count into v_count from public.phase2_rate_limit_buckets b
     where b.operation = p_operation and b.subject_hash = p_subject_hash and b.window_start = v_window;
    return query select false, v_count, greatest(1, ceil(extract(epoch from (v_window + make_interval(secs => p_window_seconds) - now())))::integer);
  else
    return query select true, v_count, greatest(1, ceil(extract(epoch from (v_window + make_interval(secs => p_window_seconds) - now())))::integer);
  end if;
end;
$$;

create or replace function public.reserve_palm_scan(
  p_user_id uuid,
  p_hand_side text,
  p_retention_consent boolean default false,
  p_vision_model text default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_user_id is null then raise exception using errcode = 'PZ001', message = 'Authenticated user required'; end if;
  if p_hand_side not in ('left','right') then raise exception using errcode = 'PZ006', message = 'Invalid hand side'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 1));
  if exists (select 1 from public.palm_readings r where r.user_id=p_user_id and r.status='completed')
     or exists (select 1 from public.palm_scans s where s.user_id=p_user_id and s.scan_status='completed') then
    raise exception using errcode = 'PZ005', message = 'Palm reading already completed';
  end if;
  if exists (select 1 from public.temporary_palm_analyses t where t.attached_user_id=p_user_id) then
    raise exception using errcode = 'PZ005', message = 'Palm analysis is already attached';
  end if;
  update public.palm_scans set scan_status='failed', reservation_expires_at=null
   where user_id=p_user_id and scan_status='processing' and reservation_expires_at <= now();
  if exists (select 1 from public.palm_scans s where s.user_id=p_user_id and s.scan_status='processing') then
    raise exception using errcode = 'PZ005', message = 'Palm scan is already processing';
  end if;
  insert into public.palm_scans (
    user_id, hand_side, scan_status, consent_at, image_retention_consent,
    retention_consent_at, vision_model, created_at, reservation_expires_at
  ) values (
    p_user_id, p_hand_side, 'processing', now(), coalesce(p_retention_consent,false),
    case when p_retention_consent then now() else null end, left(p_vision_model,120), now(), now()+interval '30 minutes'
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.complete_palm_scan(
  p_user_id uuid,
  p_scan_id uuid,
  p_rule_set_id uuid,
  p_language_code text,
  p_full_reading jsonb,
  p_observations jsonb default '[]'::jsonb,
  p_matches jsonb default '[]'::jsonb,
  p_timeline jsonb default '[]'::jsonb,
  p_retained_image_path text default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_scan public.palm_scans%rowtype;
  v_reading_id uuid := gen_random_uuid();
  v_item jsonb;
  v_observation_id uuid;
begin
  if p_user_id is null then raise exception using errcode = 'PZ001', message = 'Authenticated user required'; end if;
  if jsonb_typeof(p_full_reading) <> 'object'
     or jsonb_typeof(p_observations) <> 'array'
     or jsonb_typeof(p_matches) <> 'array'
     or jsonb_typeof(p_timeline) <> 'array'
     or length(p_language_code) not between 2 and 16 then
    raise exception using errcode = 'PZ006', message = 'Invalid palm report';
  end if;
  select * into v_scan from public.palm_scans where id=p_scan_id and user_id=p_user_id for update;
  if not found or v_scan.scan_status <> 'processing' or v_scan.reservation_expires_at <= now() then
    raise exception using errcode = 'PZ005', message = 'Palm reservation is no longer active';
  end if;
  if p_retained_image_path is not null and not v_scan.image_retention_consent then
    raise exception using errcode = 'PZ006', message = 'Image retention consent is required';
  end if;
  insert into public.palm_readings (
    id,user_id,scan_id,rule_set_id,language_code,status,engine_version,full_reading,created_at,updated_at
  ) values (
    v_reading_id,p_user_id,p_scan_id,p_rule_set_id,p_language_code,'completed','phase2-v1',p_full_reading,now(),now()
  );
  for v_item in select value from jsonb_array_elements(p_observations) loop
    v_observation_id := (v_item->>'id')::uuid;
    insert into public.palm_observations (
      id,scan_id,feature_id,confidence,location,geometry,detection_details,detection_method,verification_status,created_at
    ) values (
      v_observation_id,p_scan_id,(v_item->>'feature_id')::uuid,
      greatest(0,least(1,(v_item->>'confidence')::numeric)),
      v_item->'location',v_item->'geometry',jsonb_build_object('evidence',left(coalesce(v_item->>'evidence',''),1000)),
      'ai','detected',now()
    );
  end loop;
  for v_item in select value from jsonb_array_elements(p_matches) loop
    insert into public.palm_reading_matches (
      id,reading_id,rule_set_id,rule_id,compound_rule_id,observation_ids,match_confidence,applied_interpretation,source_snapshot,created_at
    ) values (
      gen_random_uuid(),v_reading_id,p_rule_set_id,nullif(v_item->>'rule_id','')::uuid,
      nullif(v_item->>'compound_rule_id','')::uuid,
      array(select jsonb_array_elements_text(coalesce(v_item->'observation_ids','[]'::jsonb))::uuid),
      nullif(v_item->>'confidence','')::numeric,left(coalesce(v_item->>'interpretation',''),12000),
      coalesce(v_item->'source_snapshot','{}'::jsonb),now()
    );
  end loop;
  for v_item in select value from jsonb_array_elements(p_timeline) loop
    insert into public.palm_timeline_events (
      id,reading_id,rule_set_id,timing_rule_id,compound_rule_id,timing_scale_id,observation_ids,
      event_category,event_title,age_from,age_to,life_stage,estimated_year_from,estimated_year_to,
      detailed_prediction,opportunities,challenges,guidance,detection_confidence,timing_quality,source_basis,created_at
    ) values (
      gen_random_uuid(),v_reading_id,p_rule_set_id,nullif(v_item->>'timing_rule_id','')::uuid,
      nullif(v_item->>'compound_rule_id','')::uuid,nullif(v_item->>'timing_scale_id','')::uuid,
      array(select jsonb_array_elements_text(coalesce(v_item->'observation_ids','[]'::jsonb))::uuid),
      left(coalesce(v_item->>'event_category','reflection'),80),left(coalesce(v_item->>'event_title',''),240),
      nullif(v_item->>'age_from','')::integer,nullif(v_item->>'age_to','')::integer,
      left(v_item->>'life_stage',120),nullif(v_item->>'estimated_year_from','')::integer,
      nullif(v_item->>'estimated_year_to','')::integer,left(coalesce(v_item->>'detailed_prediction',''),12000),
      coalesce(v_item->'opportunities','[]'::jsonb),coalesce(v_item->'challenges','[]'::jsonb),
      left(v_item->>'guidance',4000),nullif(v_item->>'confidence','')::numeric,
      left(v_item->>'timing_quality',80),left(v_item->>'source_basis',2000),now()
    );
  end loop;
  update public.palm_scans set scan_status='completed', reservation_expires_at=null,
    image_path=p_retained_image_path,
    image_deleted_at=case when p_retained_image_path is null then now() else image_deleted_at end
   where id=p_scan_id and user_id=p_user_id;
  return v_reading_id;
end;
$$;

create or replace function public.release_palm_scan(p_user_id uuid,p_scan_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare v_count integer;
begin
  update public.palm_scans set scan_status='failed', reservation_expires_at=null
   where id=p_scan_id and user_id=p_user_id and scan_status='processing';
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.revoke_palm_image_retention(p_user_id uuid,p_scan_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare v_path text;
begin
  update public.palm_scans set image_retention_consent=false,
    retention_consent_revoked_at=coalesce(retention_consent_revoked_at,now())
   where id=p_scan_id and user_id=p_user_id
   returning image_path into v_path;
  if not found then raise exception using errcode='PZ002', message='Scan unavailable'; end if;
  return v_path;
end;
$$;

create or replace function public.mark_palm_image_deleted(p_user_id uuid,p_scan_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with changed as (
    update public.palm_scans set image_path=null,image_deleted_at=now()
     where id=p_scan_id and user_id=p_user_id and retention_consent_revoked_at is not null
     returning id
  ) select exists(select 1 from changed);
$$;

create or replace function public.save_temporary_palm_analysis(
  p_session_token_hash text,p_analysis_hash text,p_analysis jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare v_id uuid;
begin
  if p_session_token_hash !~ '^[0-9a-f]{64}$' or p_analysis_hash !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(p_analysis) <> 'object' then
    raise exception using errcode='PZ006', message='Invalid temporary analysis';
  end if;
  insert into public.temporary_palm_analyses(session_token_hash,analysis_hash,analysis,expires_at)
  values (p_session_token_hash,p_analysis_hash,p_analysis,now()+interval '24 hours') returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.attach_temporary_palm_analysis(
  p_session_token_hash text,p_analysis_id uuid,p_analysis_hash text,p_user_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare v_report jsonb;
begin
  if p_user_id is null then raise exception using errcode='PZ001', message='Authenticated user required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,1));
  if exists(select 1 from public.palm_readings where user_id=p_user_id and status='completed')
     or exists(select 1 from public.palm_scans where user_id=p_user_id and scan_status in ('processing','completed')) then
    raise exception using errcode='PZ005', message='Palm scan already reserved or completed';
  end if;
  update public.temporary_palm_analyses set attached_user_id=p_user_id,attached_at=now()
   where id=p_analysis_id and session_token_hash=p_session_token_hash
     and analysis_hash=p_analysis_hash and expires_at>now() and attached_user_id is null
   returning analysis into v_report;
  if not found then raise exception using errcode='PZ002', message='Temporary analysis unavailable'; end if;
  return v_report;
exception when unique_violation then
  raise exception using errcode='PZ005', message='Palm analysis is already attached';
end;
$$;

create or replace function public.cleanup_temporary_palm_analyses()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v_count integer;
begin
  delete from public.temporary_palm_analyses where expires_at<=now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- These records are accessed through authenticated server functions only.
alter table public.phase2_rate_limit_buckets enable row level security;
alter table public.temporary_palm_analyses enable row level security;
revoke all on public.phase2_rate_limit_buckets, public.temporary_palm_analyses from anon, authenticated;

revoke all on function public.save_birth_details(uuid,date,time,boolean,text,text,numeric,numeric,text,integer) from public,anon,authenticated;
revoke all on function public.complete_onboarding(uuid) from public,anon,authenticated;
revoke all on function public.create_application_session(uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.validate_application_session(text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.bind_authenticated_session(text,text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.revoke_application_session(text) from public,anon,authenticated;
revoke all on function public.cleanup_expired_sessions() from public,anon,authenticated;
revoke all on function public.consume_rate_limit(text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.reserve_palm_scan(uuid,text,boolean,text) from public,anon,authenticated;
revoke all on function public.complete_palm_scan(uuid,uuid,uuid,text,jsonb,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
revoke all on function public.release_palm_scan(uuid,uuid) from public,anon,authenticated;
revoke all on function public.revoke_palm_image_retention(uuid,uuid) from public,anon,authenticated;
revoke all on function public.mark_palm_image_deleted(uuid,uuid) from public,anon,authenticated;
revoke all on function public.save_temporary_palm_analysis(text,text,jsonb) from public,anon,authenticated;
revoke all on function public.attach_temporary_palm_analysis(text,uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.cleanup_temporary_palm_analyses() from public,anon,authenticated;
