create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  timezone text,
  locale text not null default 'en',
  onboarding_stage text not null default 'birth_details',
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.birth_details (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  birth_date date not null,
  birth_time time(0) without time zone not null default '12:00:00',
  birth_time_known boolean not null default false,
  birth_city text not null check (length(btrim(birth_city)) > 0),
  birth_country text not null check (length(btrim(birth_country)) > 0),
  latitude numeric(9,6) not null check (latitude between -90 and 90),
  longitude numeric(9,6) not null check (longitude between -180 and 180),
  api_request jsonb not null check (jsonb_typeof(api_request) = 'object'),
  version integer not null default 1 check (version > 0),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  constraint birth_details_user_version_unique unique (user_id, version),
  constraint birth_details_unknown_time_noon check (birth_time_known or birth_time = time '12:00:00'),
  constraint birth_details_time_valid check (birth_time < time '24:00:00')
);
create unique index birth_details_one_current_per_user on public.birth_details(user_id) where is_current;
create function public.auralign_set_profile_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.auralign_set_profile_updated_at() from public, anon, authenticated;
create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.auralign_set_profile_updated_at();

alter table public.profiles enable row level security;
alter table public.birth_details enable row level security;
revoke all on table public.profiles, public.birth_details from public, anon, authenticated;
grant select on public.profiles, public.birth_details to authenticated;
grant insert (id, display_name, timezone, locale, onboarding_stage, onboarding_completed_at) on public.profiles to authenticated;
grant update (display_name, timezone, locale, onboarding_stage, onboarding_completed_at) on public.profiles to authenticated;
grant insert (user_id, birth_date, birth_time, birth_time_known, birth_city, birth_country, latitude, longitude, api_request, version, is_current) on public.birth_details to authenticated;
grant update (is_current) on public.birth_details to authenticated;
grant select, insert, update, delete on public.profiles, public.birth_details to service_role;

create policy profiles_select_own on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profiles_insert_own on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy profiles_update_own on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy birth_details_select_own on public.birth_details for select to authenticated using ((select auth.uid()) = user_id);
create policy birth_details_insert_own on public.birth_details for insert to authenticated with check ((select auth.uid()) = user_id);
create policy birth_details_update_own on public.birth_details for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
comment on column public.birth_details.api_request is 'Astrology API request based on the birth record; store historical birth timezone offset within this payload.';
comment on column public.birth_details.version is 'Version of a user birth record; insert a new version when birth inputs change.';
comment on column public.profiles.timezone is 'Current preferred timezone for daily predictions; distinct from the birth location timezone.';
;
