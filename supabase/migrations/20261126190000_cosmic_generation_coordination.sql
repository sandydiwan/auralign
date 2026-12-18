begin;

create table public.cosmic_generation_claims (
  work_key text primary key,
  lease_id uuid not null,
  retry_at timestamptz not null
);
alter table public.cosmic_generation_claims enable row level security;
revoke all on public.cosmic_generation_claims from public, anon, authenticated;

create table public.astrology_request_reservations (
  reserved_at timestamptz primary key
);
alter table public.astrology_request_reservations enable row level security;
revoke all on public.astrology_request_reservations from public, anon, authenticated;

create function public.claim_cosmic_generation(p_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_lease uuid;
begin
  if p_key is null or length(p_key) not between 1 and 180 then
    raise exception 'Invalid generation key';
  end if;
  insert into public.cosmic_generation_claims as claim(work_key, lease_id, retry_at)
  values (p_key, gen_random_uuid(), clock_timestamp() + interval '3 minutes')
  on conflict (work_key) do update
     set lease_id = excluded.lease_id, retry_at = excluded.retry_at
   where claim.retry_at <= clock_timestamp()
  returning lease_id into new_lease;
  return new_lease;
end;
$$;

create function public.finish_cosmic_generation(p_key text, p_lease uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_done then
    delete from public.cosmic_generation_claims where work_key = p_key and lease_id = p_lease;
  else
    update public.cosmic_generation_claims
       set retry_at = clock_timestamp() + interval '30 seconds'
     where work_key = p_key and lease_id = p_lease;
  end if;
end;
$$;

create function public.reserve_astrology_request(p_daily_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare at_time timestamptz;
begin
  if p_daily_limit is null or p_daily_limit not between 1 and 10000 then
    raise exception 'Invalid astrology limit';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('auralign-free-astrology-api', 0));
  at_time := clock_timestamp();
  delete from public.astrology_request_reservations where reserved_at <= at_time - interval '24 hours';
  if exists (select 1 from public.astrology_request_reservations where reserved_at > at_time - interval '1 second')
     or (select count(*) from public.astrology_request_reservations) >= p_daily_limit then
    return false;
  end if;
  insert into public.astrology_request_reservations values (at_time);
  return true;
end;
$$;

revoke all on function public.claim_cosmic_generation(text) from public, anon, authenticated;
revoke all on function public.finish_cosmic_generation(text,uuid,boolean) from public, anon, authenticated;
revoke all on function public.reserve_astrology_request(integer) from public, anon, authenticated;
grant execute on function public.claim_cosmic_generation(text) to service_role;
grant execute on function public.finish_cosmic_generation(text,uuid,boolean) to service_role;
grant execute on function public.reserve_astrology_request(integer) to service_role;

commit;
