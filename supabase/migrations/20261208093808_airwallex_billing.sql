alter table public.plan_prices
  alter column stripe_price_id drop not null,
  add column airwallex_price_id text unique,
  add constraint plan_prices_billing_provider check (num_nonnulls(stripe_price_id, airwallex_price_id) = 1);

alter table public.subscriptions
  alter column stripe_customer_id drop not null,
  alter column stripe_subscription_id drop not null,
  add column airwallex_customer_id text,
  add column airwallex_subscription_id text unique,
  add column airwallex_updated_at timestamptz,
  add constraint subscriptions_billing_provider check (
    (stripe_customer_id is not null and stripe_subscription_id is not null
      and airwallex_customer_id is null and airwallex_subscription_id is null)
    or (stripe_customer_id is null and stripe_subscription_id is null
      and airwallex_customer_id is not null and airwallex_subscription_id is not null)
  );

create table public.airwallex_checkouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_price_id uuid not null references public.plan_prices(id),
  price_id text not null,
  checkout_id text unique,
  trial_end timestamptz,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index airwallex_one_open_checkout
  on public.airwallex_checkouts(user_id) where closed_at is null;
alter table public.airwallex_checkouts enable row level security;
revoke all on public.airwallex_checkouts from public, anon, authenticated;
grant select, insert, update on public.airwallex_checkouts to service_role;

create function public.reserve_airwallex_checkout(p_user_id uuid, p_price_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_trial_used timestamptz;
  v_attempt public.airwallex_checkouts;
  v_plan_id uuid;
  v_price_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 2));
  select free_trial_used_at into strict v_trial_used from public.profiles where id = p_user_id for update;
  if exists (select 1 from public.subscriptions where user_id = p_user_id
    and (status in ('active', 'trialing', 'past_due', 'unpaid')
      or (airwallex_subscription_id is not null and status = 'incomplete'))) then
    return null;
  end if;
  select * into v_attempt from public.airwallex_checkouts where user_id = p_user_id and closed_at is null;
  if found then return to_jsonb(v_attempt); end if;
  select id into strict v_plan_id from public.plans where code = 'aura_pro' and is_active;
  insert into public.plan_prices(plan_id, currency, amount_minor, billing_interval, trial_days, airwallex_price_id)
  values (v_plan_id, 'USD', 999, 'month', 30, p_price_id)
  on conflict (airwallex_price_id) do nothing;
  select id into strict v_price_id from public.plan_prices
    where plan_id = v_plan_id and airwallex_price_id = p_price_id and is_active
      and currency = 'USD' and amount_minor = 999 and billing_interval = 'month' and trial_days = 30;
  insert into public.airwallex_checkouts(user_id, plan_price_id, price_id, trial_end)
  values (p_user_id, v_price_id, p_price_id,
    case when v_trial_used is null then date_trunc('second', now()) + interval '720 hours' end)
  returning * into v_attempt;
  return to_jsonb(v_attempt);
end;
$$;

create function public.get_airwallex_checkout(p_attempt_id uuid, p_user_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select to_jsonb(c) from public.airwallex_checkouts c
  where c.id = p_attempt_id and (p_user_id is null or c.user_id = p_user_id);
$$;

create function public.save_airwallex_checkout(p_attempt_id uuid, p_checkout_id text, p_closed boolean)
returns void language sql security invoker set search_path = '' as $$
  update public.airwallex_checkouts
    set checkout_id = p_checkout_id,
      closed_at = case when p_closed then coalesce(closed_at, now()) else closed_at end
    where id = p_attempt_id and (checkout_id is null or checkout_id = p_checkout_id);
$$;

create function public.sync_airwallex_subscription(p_attempt_id uuid, p_state jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_attempt public.airwallex_checkouts;
  v_subscription_id text := p_state->>'id';
  v_trial_start timestamptz := (p_state->>'trial_start')::timestamptz;
  v_trial_end timestamptz := (p_state->>'trial_end')::timestamptz;
  v_saved_id uuid;
begin
  select * into strict v_attempt from public.airwallex_checkouts where id = p_attempt_id;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_attempt.user_id::text, 2));
  if v_attempt.trial_end is distinct from v_trial_end then
    raise exception using errcode = 'PZ005', message = 'Airwallex trial dates do not match checkout';
  end if;
  insert into public.subscriptions (
    user_id, plan_price_id, airwallex_customer_id, airwallex_subscription_id, airwallex_updated_at,
    status, trial_start, trial_end, current_period_start, current_period_end, cancel_at_period_end, cancelled_at
  ) values (
    v_attempt.user_id, v_attempt.plan_price_id, p_state->>'customer_id', v_subscription_id,
    (p_state->>'updated_at')::timestamptz, p_state->>'status', v_trial_start, v_trial_end,
    (p_state->>'period_start')::timestamptz, (p_state->>'period_end')::timestamptz,
    (p_state->>'cancel_at_period_end')::boolean, (p_state->>'cancelled_at')::timestamptz
  )
  on conflict (airwallex_subscription_id) do update set
    airwallex_updated_at = excluded.airwallex_updated_at, status = excluded.status,
    trial_start = excluded.trial_start, trial_end = excluded.trial_end,
    current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, cancelled_at = excluded.cancelled_at,
    updated_at = now()
  where subscriptions.user_id = excluded.user_id and subscriptions.plan_price_id = excluded.plan_price_id
    and subscriptions.airwallex_updated_at <= excluded.airwallex_updated_at
  returning id into v_saved_id;

  if v_saved_id is not null and v_trial_start is not null then
    update public.profiles set free_trial_used_at = v_trial_start, updated_at = now()
    where id = v_attempt.user_id and free_trial_used_at is null;
  end if;
  update public.airwallex_checkouts set closed_at = coalesce(closed_at, now()) where id = p_attempt_id;
end;
$$;

revoke all on function public.reserve_airwallex_checkout(uuid, text),
  public.get_airwallex_checkout(uuid, uuid), public.save_airwallex_checkout(uuid, text, boolean),
  public.sync_airwallex_subscription(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_airwallex_checkout(uuid, text),
  public.get_airwallex_checkout(uuid, uuid), public.save_airwallex_checkout(uuid, text, boolean),
  public.sync_airwallex_subscription(uuid, jsonb) to service_role;
