create or replace function public.save_temporary_palm_analysis(
  p_session_token_hash text, p_analysis_hash text, p_analysis jsonb
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if p_session_token_hash !~ '^[0-9a-f]{64}$' or p_analysis_hash !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(p_analysis) <> 'object'
     or p_analysis->>'engineVersion' <> 'gemini-palm-v1'
     or jsonb_typeof(p_analysis->'presentation') <> 'object'
     or length(p_analysis::text) > 300000 then
    raise exception using errcode='PZ006', message='Invalid Gemini palm reading';
  end if;
  delete from public.temporary_palm_analyses where expires_at <= now();
  insert into public.temporary_palm_analyses(session_token_hash,analysis_hash,analysis,expires_at)
  values (p_session_token_hash,p_analysis_hash,p_analysis - 'sessionHash',now()+interval '24 hours') returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.save_temporary_palm_analysis(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_temporary_palm_analysis(text,text,jsonb) to service_role;

create or replace function public.create_application_session(
  p_user_id uuid, p_auth_session_id uuid, p_token_hash text,
  p_ip_hash text default null, p_user_agent text default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_now timestamptz := now();
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or (p_user_id is null and p_auth_session_id is not null)
     or (p_user_id is not null and p_auth_session_id is null) then
    raise exception using errcode='PZ006', message='Invalid session input';
  end if;
  insert into public.user_sessions (
    user_id,auth_session_id,session_token_hash,onboarding_stage,last_screen,
    ip_hash,user_agent,created_at,last_activity_at,expires_at
  ) values (
    p_user_id,p_auth_session_id,p_token_hash,'welcome','/',p_ip_hash,
    left(p_user_agent,512),v_now,v_now,
    case when p_user_id is null then v_now+interval '24 hours' else v_now+interval '30 days' end
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.bind_authenticated_session(
  p_old_token_hash text,p_new_token_hash text,p_user_id uuid,p_auth_session_id uuid
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_old public.user_sessions%rowtype; v_new_id uuid;
begin
  if p_old_token_hash !~ '^[0-9a-f]{64}$' or p_new_token_hash !~ '^[0-9a-f]{64}$'
     or p_user_id is null or p_auth_session_id is null then
    raise exception using errcode='PZ006', message='Invalid session binding';
  end if;
  select * into v_old from public.user_sessions where session_token_hash=p_old_token_hash for update;
  if not found or v_old.user_id is not null or v_old.revoked_at is not null
     or v_old.expires_at<=now() or v_old.created_at+interval '24 hours'<=now()
     or v_old.last_activity_at+interval '24 hours'<=now() then
    raise exception using errcode='PZ002', message='Session cannot be bound';
  end if;
  update public.user_sessions set revoked_at=now() where id=v_old.id;
  insert into public.user_sessions (
    user_id,auth_session_id,session_token_hash,onboarding_stage,last_screen,
    ip_hash,user_agent,created_at,last_activity_at,expires_at
  ) values (
    p_user_id,p_auth_session_id,p_new_token_hash,v_old.onboarding_stage,v_old.last_screen,
    v_old.ip_hash,v_old.user_agent,now(),now(),now()+interval '24 hours'
  ) returning id into v_new_id;
  update public.temporary_palm_analyses set session_token_hash=p_new_token_hash
   where session_token_hash=p_old_token_hash and expires_at>now();
  return v_new_id;
end;
$$;

create or replace function public.cleanup_temporary_palm_analyses()
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_count integer;
begin
  delete from public.temporary_palm_analyses where expires_at<=now();
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

drop function if exists public.attach_temporary_palm_analysis(text,uuid,text,uuid);
drop function if exists public.complete_palm_scan_v5(uuid,uuid,jsonb);
drop function if exists public.save_temporary_palm_analysis_v5(text,text,jsonb);
drop function if exists public.attach_temporary_palm_analysis_v5(uuid,text,uuid,text);
drop function if exists public.reserve_palm_scan(uuid,text,boolean,text);
drop function if exists public.complete_palm_scan(uuid,uuid,uuid,text,jsonb,jsonb,jsonb,jsonb,text);
drop function if exists public.release_palm_scan(uuid,uuid);
drop function if exists public.revoke_palm_image_retention(uuid,uuid);
drop function if exists public.mark_palm_image_deleted(text);

alter table public.user_sessions drop column if exists palm_scan_count;
drop index if exists public.temporary_palm_analyses_one_attached_per_user_idx;
alter table public.temporary_palm_analyses drop column if exists attached_user_id;
alter table public.temporary_palm_analyses drop column if exists attached_at;
drop function if exists public.save_temporary_palm_reading(text,text,jsonb,text);
drop function if exists public.assert_palm_v5_envelope(jsonb);

drop table if exists public.palm_timeline_events cascade;
drop table if exists public.palm_reading_matches cascade;
drop table if exists public.palm_observations cascade;
drop table if exists public.palm_readings cascade;
drop table if exists public.palm_scans cascade;
drop table if exists public.palm_compound_conditions cascade;
drop table if exists public.palm_compound_rules cascade;
drop table if exists public.palm_timing_rules cascade;
drop table if exists public.palm_timing_scales cascade;
drop table if exists public.palm_rules cascade;
drop table if exists public.palm_rule_sources cascade;
drop table if exists public.palm_features cascade;
drop table if exists public.palm_rule_sets cascade;
