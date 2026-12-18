create table public.aura_chat_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version between 1 and 4),
  messages jsonb not null check (
    jsonb_typeof(messages) = 'array' and jsonb_array_length(messages) = version * 2
  )
);

create index aura_chat_history_user_created_idx
  on public.aura_chat_history (user_id, created_at desc);

alter table public.aura_chat_history enable row level security;
revoke all on public.aura_chat_history from public, anon, authenticated;
grant select, insert, update on public.aura_chat_history to service_role;
