create or replace function public.reserve_airwallex_checkout(p_user_id uuid, p_price_id text)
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
  values (v_plan_id, 'USD', 1999, 'month', 30, p_price_id)
  on conflict (airwallex_price_id) do nothing;
  select id into strict v_price_id from public.plan_prices
    where plan_id = v_plan_id and airwallex_price_id = p_price_id and is_active
      and currency = 'USD' and amount_minor = 1999 and billing_interval = 'month' and trial_days = 30;
  insert into public.airwallex_checkouts(user_id, plan_price_id, price_id, trial_end)
  values (p_user_id, v_price_id, p_price_id,
    case when v_trial_used is null then date_trunc('second', now()) + interval '720 hours' end)
  returning * into v_attempt;
  return to_jsonb(v_attempt);
end;
$$;
