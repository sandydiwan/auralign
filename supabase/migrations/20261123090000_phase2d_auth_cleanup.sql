-- Phase 2D: preserve anonymous palm ownership through session rotation,
-- attach temporary results transactionally, and install trusted hourly cleanup.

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
     or v_old.expires_at <= now() or v_old.created_at + interval '24 hours' <= now()
     or v_old.last_activity_at + interval '24 hours' <= now() then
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

  -- Transfer only still-live, unattached reports together with the cookie rotation.
  update public.temporary_palm_analyses
     set session_token_hash = p_new_token_hash
   where session_token_hash = p_old_token_hash
     and attached_user_id is null and expires_at > now();
  return v_new_id;
end;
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
     or jsonb_typeof(p_analysis) <> 'object'
     or (p_analysis - array['rule_set_id','language_code','hand_side','full_reading','observations','matches','timeline']) <> '{}'::jsonb
     or jsonb_typeof(p_analysis->'full_reading') <> 'object'
     or jsonb_typeof(p_analysis->'observations') <> 'array'
     or jsonb_typeof(p_analysis->'matches') <> 'array'
     or jsonb_typeof(p_analysis->'timeline') <> 'array'
     or p_analysis->>'hand_side' not in ('left','right')
     or length(p_analysis::text) > 500000 then
    raise exception using errcode='PZ006', message='Invalid temporary analysis';
  end if;
  delete from public.temporary_palm_analyses where expires_at <= now();
  insert into public.temporary_palm_analyses(session_token_hash,analysis_hash,analysis,expires_at)
  values (p_session_token_hash,p_analysis_hash,p_analysis,now()+interval '24 hours') returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.get_temporary_palm_analysis(
  p_session_token_hash text,p_analysis_id uuid,p_analysis_hash text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare v_analysis jsonb;
begin
  select analysis into v_analysis from public.temporary_palm_analyses
   where id=p_analysis_id and session_token_hash=p_session_token_hash
     and analysis_hash=p_analysis_hash and expires_at>now() and attached_user_id is null;
  if not found then raise exception using errcode='PZ002',message='Temporary analysis unavailable'; end if;
  return v_analysis;
end;
$$;

-- Narrow, read-only lookup for the signed session_id claim. This avoids granting
-- application roles direct access to the sensitive auth.sessions relation.
create or replace function public.is_authenticated_session_active(
  p_user_id uuid,
  p_auth_session_id uuid
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and p_auth_session_id is not null and exists (
    select 1 from auth.sessions s where s.id = p_auth_session_id and s.user_id = p_user_id
  );
$$;

create or replace function public.attach_temporary_palm_analysis(
  p_session_token_hash text,p_analysis_id uuid,p_analysis_hash text,p_user_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_analysis jsonb;
  v_scan_id uuid;
  v_reading_id uuid;
begin
  if p_user_id is null then raise exception using errcode='PZ001',message='Authenticated user required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,1));
  if exists(select 1 from public.palm_readings where user_id=p_user_id and status='completed')
     or exists(select 1 from public.palm_scans where user_id=p_user_id and scan_status in ('processing','completed')) then
    raise exception using errcode='PZ005',message='Palm scan already reserved or completed';
  end if;
  select analysis into v_analysis from public.temporary_palm_analyses
   where id=p_analysis_id and session_token_hash=p_session_token_hash
     and analysis_hash=p_analysis_hash and expires_at>now() and attached_user_id is null
   for update;
  if not found then raise exception using errcode='PZ002',message='Temporary analysis unavailable'; end if;

  v_scan_id := public.reserve_palm_scan(p_user_id,v_analysis->>'hand_side',false,'temporary-attach');
  v_reading_id := public.complete_palm_scan(
    p_user_id,v_scan_id,(v_analysis->>'rule_set_id')::uuid,
    v_analysis->>'language_code',v_analysis->'full_reading',
    v_analysis->'observations',v_analysis->'matches',v_analysis->'timeline',null
  );
  delete from public.temporary_palm_analyses where id=p_analysis_id;
  return pg_catalog.jsonb_build_object('reading_id',v_reading_id,'full_reading',v_analysis->'full_reading');
exception when unique_violation then
  raise exception using errcode='PZ005',message='Palm analysis is already attached or completed';
end;
$$;

create or replace function public.run_phase2_hourly_cleanup()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_step text := 'aura_reservations';
  v_aura integer;
  v_sessions integer;
  v_palm integer;
  v_predictions integer;
  v_api_logs integer;
  v_security_logs integer;
  v_rate_limits integer;
  v_sqlstate text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('auralign_phase2_hourly_cleanup',90));
  v_aura := public.cleanup_expired_reservations();
  v_step := 'sessions';
  v_sessions := public.cleanup_expired_sessions();
  v_step := 'temporary_palm';
  v_palm := public.cleanup_temporary_palm_analyses();
  v_step := 'abandoned_predictions';
  v_predictions := public.cleanup_abandoned_predictions();
  v_step := 'retention_logs';
  select api_usage_deleted,security_events_deleted,rate_buckets_deleted
    into v_api_logs,v_security_logs,v_rate_limits from public.cleanup_phase2_logs();
  return pg_catalog.jsonb_build_object(
    'aura_reservations_released',v_aura,'sessions_deleted',v_sessions,
    'temporary_palm_results_deleted',v_palm,'abandoned_predictions_failed',v_predictions,
    'api_logs_deleted',v_api_logs,'security_logs_deleted',v_security_logs,
    'rate_limit_buckets_deleted',v_rate_limits
  );
exception when others then
  get stacked diagnostics v_sqlstate = returned_sqlstate;
  raise log 'auralign_phase2_hourly_cleanup failed step=% sqlstate=%',v_step,v_sqlstate;
  raise exception using errcode='PZ008',message='Phase 2 cleanup failed at step '||v_step||' ('||v_sqlstate||')';
end;
$$;

create extension if not exists pg_cron with schema pg_catalog;

revoke all on function public.get_temporary_palm_analysis(text,uuid,text) from public,anon,authenticated;
revoke all on function public.is_authenticated_session_active(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.run_phase2_hourly_cleanup() from public,anon,authenticated,service_role;
grant execute on function public.get_temporary_palm_analysis(text,uuid,text) to service_role;
grant execute on function public.is_authenticated_session_active(uuid,uuid) to service_role;
grant execute on function public.run_phase2_hourly_cleanup() to postgres;

-- Supabase's named schedule call upserts by job name, so migration retries do
-- not create duplicates. pg_cron serializes overlapping runs of this job.
select cron.schedule(
  'auralign_phase2_hourly_cleanup',
  '0 * * * *',
  'select public.run_phase2_hourly_cleanup();'
);
