create table public.user_sessions (
id uuid primary key default gen_random_uuid(),
user_id uuid references auth.users(id) on delete cascade,
auth_session_id uuid,
session_token_hash text not null unique check (session_token_hash ~ '^[0-9a-f]{64}$'),
onboarding_stage text not null default 'welcome' check (onboarding_stage in ('welcome','palm_pending','palm_completed','palm_skipped','signed_in','birth_completed','cosmic_completed','completed')),
last_screen text not null default '/welcome' check (last_screen in ('/','/welcome','/palm-scan','/palm-analysis','/sign-in','/birth-details','/cosmic','/today','/aura','/history','/profile','/help','/aura-pro','/pay')),
palm_scan_count integer not null default 0 check (palm_scan_count >= 0),
ip_hash text,
user_agent text,
created_at timestamptz not null default now(),
last_activity_at timestamptz not null default now(),
expires_at timestamptz not null default (now() + interval '24 hours'),
revoked_at timestamptz,
check ((user_id is null) = (auth_session_id is null)),
check (last_activity_at >= created_at),
check (expires_at > created_at),
check (revoked_at is null or revoked_at >= created_at)
);
create index user_sessions_user_id_idx on public.user_sessions(user_id);
create index user_sessions_auth_session_id_idx on public.user_sessions(auth_session_id);
create index user_sessions_expires_at_idx on public.user_sessions(expires_at);
create index user_sessions_ip_created_idx on public.user_sessions(ip_hash,created_at);
alter table public.user_sessions enable row level security;
revoke all on public.user_sessions from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.user_sessions to service_role;
comment on table public.user_sessions is 'Backend-only application session metadata; Supabase Auth remains authoritative for identity. No direct client access.';
comment on column public.user_sessions.auth_session_id is 'Verified JWT session_id; server must validate live authentication and ownership independently.';
comment on column public.user_sessions.ip_hash is 'Optional keyed HMAC of IP, not raw IP; use a server-held secret.';
comment on column public.user_sessions.session_token_hash is 'Lowercase hexadecimal SHA-256 of a cryptographically random application credential; never store raw token.';
comment on column public.user_sessions.onboarding_stage is 'Navigation hint only; not an authorization entitlement.';;
