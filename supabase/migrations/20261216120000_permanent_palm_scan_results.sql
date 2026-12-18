-- Keep the anonymous 24-hour handoff while preserving the output on the account
-- when the anonymous app session is bound to a verified Supabase identity.
create table if not exists public.palm_scan_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_temporary_analysis_id uuid not null unique,
  hand_side text not null check (hand_side in ('left', 'right')),
  engine_version text not null check (engine_version = 'gemini-palm-v1'),
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists palm_scan_results_user_created_idx
  on public.palm_scan_results (user_id, created_at desc);

alter table public.palm_scan_results enable row level security;
revoke all on table public.palm_scan_results from public, anon, authenticated;
grant all on table public.palm_scan_results to service_role;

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

  select * into v_old
    from public.user_sessions
   where session_token_hash = p_old_token_hash
   for update;
  if not found or v_old.user_id is not null or v_old.revoked_at is not null
     or v_old.expires_at <= now() or v_old.created_at + interval '24 hours' <= now()
     or v_old.last_activity_at + interval '24 hours' <= now() then
    raise exception using errcode = 'PZ002', message = 'Session cannot be bound';
  end if;

  update public.user_sessions set revoked_at = now() where id = v_old.id;
  insert into public.user_sessions (
    user_id, auth_session_id, session_token_hash, onboarding_stage, last_screen,
    ip_hash, user_agent, created_at, last_activity_at, expires_at
  ) values (
    p_user_id, p_auth_session_id, p_new_token_hash, v_old.onboarding_stage,
    v_old.last_screen, v_old.ip_hash, v_old.user_agent,
    now(), now(), now() + interval '24 hours'
  ) returning id into v_new_id;

  -- Copy every still-live result atomically with account binding. Keeping the
  -- temporary row lets the current browser finish loading it during its TTL.
  insert into public.palm_scan_results (
    user_id, source_temporary_analysis_id, hand_side, engine_version, result
  )
  select p_user_id, t.id, t.analysis->>'handSide', t.analysis->>'engineVersion',
         t.analysis->'presentation'
    from public.temporary_palm_analyses t
   where t.session_token_hash = p_old_token_hash
     and t.expires_at > now()
     and t.analysis->>'handSide' in ('left', 'right')
     and t.analysis->>'engineVersion' = 'gemini-palm-v1'
     and jsonb_typeof(t.analysis->'presentation') = 'object'
  on conflict (source_temporary_analysis_id) do nothing;

  update public.temporary_palm_analyses
     set session_token_hash = p_new_token_hash
   where session_token_hash = p_old_token_hash and expires_at > now();
  return v_new_id;
end;
$$;

revoke all on function public.bind_authenticated_session(text, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.bind_authenticated_session(text, text, uuid, uuid)
  to service_role;
