create unique index if not exists usage_periods_subscription_bounds_unique_idx
  on public.usage_periods (subscription_id, period_start, period_end);
create index if not exists usage_periods_active_period_idx
  on public.usage_periods (subscription_id, period_end desc);
create unique index if not exists aura_conversations_user_idempotency_unique_idx
  on public.aura_conversations (user_id, idempotency_key);
create index if not exists aura_conversations_expiry_idx
  on public.aura_conversations (reservation_expires_at)
  where quota_status = 'reserved';
create unique index if not exists aura_messages_conversation_sequence_unique_idx
  on public.aura_messages (conversation_id, sequence_number);
create index if not exists aura_messages_conversation_created_idx
  on public.aura_messages (conversation_id, created_at);
create index if not exists api_usage_logs_created_at_idx
  on public.api_usage_logs (created_at);
create index if not exists security_events_created_at_idx
  on public.security_events (created_at);
create unique index if not exists daily_predictions_cache_key_unique_idx
  on public.daily_predictions (user_id, birth_detail_id, prediction_date, locale);
create index if not exists daily_predictions_generation_expiry_idx
  on public.daily_predictions (created_at)
  where status in ('pending','processing');
create index if not exists subscriptions_user_period_idx
  on public.subscriptions (user_id, status, current_period_end desc);
create index if not exists birth_details_user_created_idx
  on public.birth_details (user_id, created_at desc);
create index if not exists astrology_charts_birth_type_idx
  on public.astrology_charts (birth_detail_id, chart_type);
create index if not exists cosmic_reports_birth_chart_idx
  on public.cosmic_reports (birth_detail_id, natal_chart_id);
create index if not exists user_dashas_birth_idx
  on public.user_dashas (birth_detail_id);
create index if not exists palm_timeline_events_rule_set_idx
  on public.palm_timeline_events (rule_set_id, timing_rule_id);
create index if not exists palm_reading_matches_rule_set_idx
  on public.palm_reading_matches (rule_set_id, rule_id);

alter table public.aura_conversations
  add column if not exists reservation_renewals integer not null default 0;

create or replace function public.check_subscription_entitlement(p_user_id uuid)
returns table (
  eligible boolean,
  subscription_id uuid,
  period_start timestamptz,
  period_end timestamptz,
  question_limit integer,
  questions_used integer,
  questions_reserved integer
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_period public.usage_periods%rowtype;
  v_start timestamptz;
  v_end timestamptz;
begin
  eligible := false;
  if p_user_id is null then
    return query select false,null::uuid,null::timestamptz,null::timestamptz,0,0,0;
    return;
  end if;
  select * into v_subscription from public.subscriptions s
   where s.user_id=p_user_id
     and ((s.status='active' and s.current_period_start<=now() and s.current_period_end>now())
       or (s.status='trialing' and s.trial_start<=now() and s.trial_end>now()))
   order by greatest(coalesce(s.current_period_end,'-infinity'::timestamptz),coalesce(s.trial_end,'-infinity'::timestamptz)) desc
   limit 1;
  if not found then
    return query select false,null::uuid,null::timestamptz,null::timestamptz,0,0,0;
    return;
  end if;
  v_start := case when v_subscription.status='trialing' then v_subscription.trial_start else v_subscription.current_period_start end;
  v_end := case when v_subscription.status='trialing' then v_subscription.trial_end else v_subscription.current_period_end end;
  select * into v_period from public.usage_periods u
   where u.subscription_id=v_subscription.id and u.period_start=v_start and u.period_end=v_end;
  return query select true,v_subscription.id,v_start,v_end,
    coalesce(v_period.question_limit,10),coalesce(v_period.questions_used,0),coalesce(v_period.questions_reserved,0);
end;
$$;

create or replace function public.initialize_usage_period(p_user_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entitlement record;
  v_period_id uuid;
begin
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then
    raise exception using errcode='PZ003', message='Subscription entitlement required';
  end if;
  insert into public.usage_periods (
    subscription_id,period_start,period_end,question_limit,questions_used,questions_reserved,created_at
  ) values (
    v_entitlement.subscription_id,v_entitlement.period_start,v_entitlement.period_end,10,0,0,now()
  ) on conflict (subscription_id,period_start,period_end) do update set subscription_id=excluded.subscription_id
  returning id into v_period_id;
  return v_period_id;
end;
$$;

drop function if exists public.activate_free_trial(uuid,uuid);

-- Called only after a trusted Stripe event has confirmed the trialing subscription.
create or replace function public.activate_free_trial(
  p_user_id uuid,p_plan_price_id uuid,p_stripe_customer_id text,
  p_stripe_subscription_id text,p_trial_start timestamptz,p_trial_end timestamptz
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_price public.plan_prices%rowtype;
  v_id uuid;
begin
  if p_user_id is null then raise exception using errcode='PZ001',message='Authenticated user required'; end if;
  if nullif(btrim(p_stripe_customer_id),'') is null
     or nullif(btrim(p_stripe_subscription_id),'') is null
     or p_trial_start is null or p_trial_end-p_trial_start<>interval '30 days' then
    raise exception using errcode='PZ006',message='A verified thirty-day Stripe trial is required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,2));
  select id into v_id from public.subscriptions
   where user_id=p_user_id and stripe_subscription_id=p_stripe_subscription_id;
  if found then return v_id; end if;
  select * into v_profile from public.profiles where id=p_user_id for update;
  if not found then raise exception using errcode='PZ002',message='Profile unavailable'; end if;
  if v_profile.free_trial_used_at is not null then
    raise exception using errcode='PZ005',message='Free trial already used';
  end if;
  if exists(select 1 from public.subscriptions s where s.user_id=p_user_id and s.status in ('active','trialing')) then
    raise exception using errcode='PZ005',message='An active subscription already exists';
  end if;
  select * into v_price from public.plan_prices where id=p_plan_price_id and is_active and trial_days=30 for share;
  if not found then raise exception using errcode='PZ006',message='Invalid trial plan'; end if;
  if p_trial_start>now() or p_trial_end<=now() then
    raise exception using errcode='PZ003',message='Stripe trial is not currently active';
  end if;
  insert into public.subscriptions (
    user_id,plan_price_id,stripe_customer_id,stripe_subscription_id,status,
    trial_start,trial_end,current_period_start,current_period_end,cancel_at_period_end,created_at,updated_at
  ) values (
    p_user_id,p_plan_price_id,p_stripe_customer_id,p_stripe_subscription_id,'trialing',p_trial_start,p_trial_end,
    p_trial_start,p_trial_end,false,now(),now()
  ) returning id into v_id;
  update public.profiles set free_trial_used_at=now(),updated_at=now() where id=p_user_id;
  insert into public.usage_periods(subscription_id,period_start,period_end,question_limit,questions_used,questions_reserved,created_at)
  values (v_id,p_trial_start,p_trial_end,10,0,0,now());
  return v_id;
end;
$$;

create or replace function public.reserve_aura_question(
  p_user_id uuid,
  p_idempotency_key uuid,
  p_birth_detail_id uuid,
  p_source_screen text,
  p_source_section text,
  p_user_message text,
  p_daily_prediction_id uuid default null,
  p_cosmic_report_id uuid default null
) returns table(conversation_id uuid,usage_period_id uuid,quota_status text,available_questions integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_existing public.aura_conversations%rowtype;
  v_entitlement record;
  v_period public.usage_periods%rowtype;
  v_period_id uuid;
  v_conversation_id uuid;
  v_available integer;
begin
  if p_user_id is null or p_idempotency_key is null
     or p_source_screen not in ('today','aura','cosmic')
     or length(btrim(coalesce(p_user_message,''))) not between 1 and 12000 then
    raise exception using errcode='PZ006',message='Invalid Aura request';
  end if;
  if not exists(select 1 from public.birth_details b where b.id=p_birth_detail_id and b.user_id=p_user_id and b.is_current) then
    raise exception using errcode='PZ002',message='Birth details unavailable';
  end if;
  if p_daily_prediction_id is not null and not exists(
    select 1 from public.daily_predictions d where d.id=p_daily_prediction_id and d.user_id=p_user_id and d.birth_detail_id=p_birth_detail_id
  ) then raise exception using errcode='PZ002',message='Prediction unavailable'; end if;
  if p_cosmic_report_id is not null and not exists(
    select 1 from public.cosmic_reports c join public.astrology_charts a on a.id=c.natal_chart_id
    where c.id=p_cosmic_report_id and a.birth_detail_id=p_birth_detail_id
  ) then raise exception using errcode='PZ002',message='Chart report unavailable'; end if;

  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then raise exception using errcode='PZ003',message='Entitlement required'; end if;

  select * into v_existing from public.aura_conversations c
   where c.user_id=p_user_id and c.idempotency_key=p_idempotency_key for update;
  if found then
    return query select v_existing.id,v_existing.usage_period_id,v_existing.quota_status,
      case when v_existing.usage_period_id is null then 0 else (
        select greatest(0,u.question_limit-u.questions_used-u.questions_reserved)
          from public.usage_periods u where u.id=v_existing.usage_period_id
      ) end;
    return;
  end if;

  v_period_id := public.initialize_usage_period(p_user_id);
  select * into v_period from public.usage_periods where id=v_period_id for update;
  -- Recheck after the serialized period lock so simultaneous idempotent retries
  -- return the winner's reservation instead of creating a duplicate row.
  select * into v_existing from public.aura_conversations c
   where c.user_id=p_user_id and c.idempotency_key=p_idempotency_key for update;
  if found then
    return query select v_existing.id,v_existing.usage_period_id,v_existing.quota_status,
      greatest(0,v_period.question_limit-v_period.questions_used-v_period.questions_reserved);
    return;
  end if;
  v_available := v_period.question_limit-v_period.questions_used-v_period.questions_reserved;
  if v_available <= 0 then raise exception using errcode='PZ004',message='Quota exhausted'; end if;
  update public.usage_periods set questions_reserved=questions_reserved+1 where id=v_period_id;
  insert into public.aura_conversations (
    user_id,birth_detail_id,title,source_screen,source_section,daily_prediction_id,cosmic_report_id,
    usage_period_id,idempotency_key,quota_status,status,clarification_count,reservation_expires_at,
    reservation_renewals,created_at
  ) values (
    p_user_id,p_birth_detail_id,left(p_user_message,160),p_source_screen,left(p_source_section,120),
    p_daily_prediction_id,p_cosmic_report_id,v_period_id,p_idempotency_key,'reserved','processing',0,
    now()+interval '30 minutes',0,now()
  ) returning id into v_conversation_id;
  -- Message ownership is derived from its owning conversation.
  insert into public.aura_messages(conversation_id,role,message_type,content,sequence_number,created_at)
  values(v_conversation_id,'user','question',p_user_message,1,now());
  return query select v_conversation_id,v_period_id,'reserved',v_available-1;
end;
$$;

create or replace function public.record_aura_clarification(
  p_user_id uuid,p_conversation_id uuid,p_user_message text,p_assistant_message text
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_conversation public.aura_conversations%rowtype;
  v_entitlement record;
  v_period_id uuid;
  v_next integer;
begin
  select * into v_conversation from public.aura_conversations
   where id=p_conversation_id and user_id=p_user_id for update;
  if not found then raise exception using errcode='PZ002',message='Conversation unavailable'; end if;
  if v_conversation.status not in ('processing','clarifying') or v_conversation.quota_status<>'reserved'
     or v_conversation.reservation_expires_at<=now() then
    raise exception using errcode='PZ005',message='Conversation reservation expired';
  end if;
  if not exists(select 1 from public.birth_details b
    where b.id=v_conversation.birth_detail_id and b.user_id=p_user_id) then
    raise exception using errcode='PZ002',message='Birth details unavailable';
  end if;
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then
    raise exception using errcode='PZ003',message='Subscription entitlement required';
  end if;
  select u.id into v_period_id
    from public.usage_periods u join public.subscriptions s on s.id=u.subscription_id
   where u.id=v_conversation.usage_period_id and s.user_id=p_user_id
     and s.id=v_entitlement.subscription_id
     and u.period_start=v_entitlement.period_start and u.period_end=v_entitlement.period_end
   for update of u;
  if v_period_id is null then
    raise exception using errcode='PZ003',message='Conversation usage period is no longer active';
  end if;
  if v_conversation.clarification_count>=2 then raise exception using errcode='PZ005',message='Clarification limit reached'; end if;
  if v_conversation.reservation_renewals>=2 then raise exception using errcode='PZ005',message='Reservation renewal limit reached'; end if;
  if length(btrim(coalesce(p_user_message,''))) not between 1 and 4000
     or length(btrim(coalesce(p_assistant_message,''))) not between 1 and 12000 then
    raise exception using errcode='PZ006',message='Invalid clarification';
  end if;
  update public.aura_conversations set status='clarifying',clarification_count=clarification_count+1,
    reservation_expires_at=now()+interval '30 minutes',reservation_renewals=reservation_renewals+1
   where id=p_conversation_id;
  select coalesce(max(sequence_number),0)+1 into v_next from public.aura_messages where conversation_id=p_conversation_id;
  insert into public.aura_messages(conversation_id,role,message_type,content,sequence_number,created_at)
  values (p_conversation_id,'user','clarification',p_user_message,v_next,now()),
         (p_conversation_id,'assistant','clarification',p_assistant_message,v_next+1,now());
  return v_conversation.clarification_count+1;
end;
$$;

create or replace function public.renew_aura_question_reservation(p_user_id uuid,p_conversation_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_expires timestamptz;
  v_conversation public.aura_conversations%rowtype;
  v_entitlement record;
  v_period_id uuid;
begin
  select * into v_conversation from public.aura_conversations
   where id=p_conversation_id and user_id=p_user_id for update;
  if not found then raise exception using errcode='PZ002',message='Conversation unavailable'; end if;
  if v_conversation.status not in ('processing','clarifying') or v_conversation.quota_status<>'reserved'
     or v_conversation.reservation_expires_at<=now() or v_conversation.reservation_renewals>=2 then
    raise exception using errcode='PZ005',message='Reservation cannot be renewed';
  end if;
  if not exists(select 1 from public.birth_details b where b.id=v_conversation.birth_detail_id and b.user_id=p_user_id) then
    raise exception using errcode='PZ002',message='Birth details unavailable';
  end if;
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then
    raise exception using errcode='PZ003',message='Subscription entitlement required';
  end if;
  select u.id into v_period_id from public.usage_periods u
    join public.subscriptions s on s.id=u.subscription_id
   where u.id=v_conversation.usage_period_id and s.user_id=p_user_id
     and s.id=v_entitlement.subscription_id
     and u.period_start=v_entitlement.period_start and u.period_end=v_entitlement.period_end
   for update of u;
  if v_period_id is null then raise exception using errcode='PZ003',message='Conversation usage period is no longer active'; end if;
  update public.aura_conversations set reservation_expires_at=now()+interval '30 minutes',
    reservation_renewals=reservation_renewals+1
   where id=p_conversation_id returning reservation_expires_at into v_expires;
  return v_expires;
end;
$$;

create or replace function public.complete_aura_question(
  p_user_id uuid,p_conversation_id uuid,p_final_answer text,p_model text default null,
  p_input_tokens integer default null,p_output_tokens integer default null
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_conversation public.aura_conversations%rowtype;
  v_entitlement record;
  v_period_id uuid;
  v_next integer;
begin
  select * into v_conversation from public.aura_conversations
   where id=p_conversation_id and user_id=p_user_id for update;
  if not found then raise exception using errcode='PZ002',message='Conversation unavailable'; end if;
  if v_conversation.status='completed' and v_conversation.quota_status='consumed' then return true; end if;
  if v_conversation.status not in ('processing','clarifying') or v_conversation.quota_status<>'reserved'
     or v_conversation.reservation_expires_at<=now() then
    raise exception using errcode='PZ005',message='Conversation reservation expired';
  end if;
  if not exists(select 1 from public.birth_details b
    where b.id=v_conversation.birth_detail_id and b.user_id=p_user_id) then
    raise exception using errcode='PZ002',message='Birth details unavailable';
  end if;
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  select u.id into v_period_id
    from public.usage_periods u join public.subscriptions s on s.id=u.subscription_id
   where u.id=v_conversation.usage_period_id and s.user_id=p_user_id
     and s.id=v_entitlement.subscription_id
     and u.period_start=v_entitlement.period_start and u.period_end=v_entitlement.period_end
   for update of u;
  if not coalesce(v_entitlement.eligible,false) or v_period_id is null then
    perform public.release_aura_question(p_user_id,p_conversation_id);
    return false;
  end if;
  if length(btrim(coalesce(p_final_answer,''))) not between 1 and 20000 then
    raise exception using errcode='PZ006',message='Final answer is required';
  end if;
  update public.usage_periods set questions_reserved=greatest(0,questions_reserved-1),
    questions_used=questions_used+1 where id=v_conversation.usage_period_id;
  update public.aura_conversations set status='completed',quota_status='consumed',completed_at=now(),reservation_expires_at=null
   where id=p_conversation_id;
  select coalesce(max(sequence_number),0)+1 into v_next from public.aura_messages where conversation_id=p_conversation_id;
  insert into public.aura_messages(conversation_id,role,message_type,content,sequence_number,ai_model,input_tokens,output_tokens,created_at)
  values(p_conversation_id,'assistant','answer',p_final_answer,v_next,left(p_model,120),p_input_tokens,p_output_tokens,now());
  return true;
end;
$$;

create or replace function public.release_aura_question(p_user_id uuid,p_conversation_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare v_period uuid; v_changed boolean; v_period_rows integer;
begin
  update public.aura_conversations set quota_status='released',status='failed',reservation_expires_at=null
   where id=p_conversation_id and user_id=p_user_id and quota_status='reserved'
   returning usage_period_id into v_period;
  v_changed := found;
  if v_changed then
    update public.usage_periods u set questions_reserved=greatest(0,u.questions_reserved-1)
      from public.subscriptions s
     where u.id=v_period and s.id=u.subscription_id and s.user_id=p_user_id;
    get diagnostics v_period_rows = row_count;
    if v_period_rows<>1 then raise exception using errcode='PZ002',message='Usage period unavailable'; end if;
  end if;
  return coalesce(v_changed,false);
end;
$$;

create or replace function public.cleanup_expired_reservations()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v_count integer;
begin
  with released as (
    update public.aura_conversations set quota_status='released',status='failed',reservation_expires_at=null
     where quota_status='reserved' and reservation_expires_at<=now()
     returning usage_period_id
  ), totals as (select usage_period_id,count(*)::integer as amount from released group by usage_period_id)
  update public.usage_periods u set questions_reserved=greatest(0,u.questions_reserved-t.amount)
    from totals t where u.id=t.usage_period_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.reserve_daily_prediction(
  p_user_id uuid,p_birth_detail_id uuid,p_natal_chart_id uuid,p_locale text
) returns table(prediction_id uuid,status text,is_cached boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_birth public.birth_details%rowtype;
  v_prediction_date date;
  v_existing public.daily_predictions%rowtype;
  v_entitlement record;
  v_id uuid;
begin
  if p_user_id is null then raise exception using errcode='PZ001',message='Authenticated user required'; end if;
  select * into v_profile from public.profiles where id=p_user_id;
  if not found or v_profile.timezone is null or length(btrim(v_profile.timezone))=0
     or not exists(select 1 from pg_catalog.pg_timezone_names z where z.name=v_profile.timezone) then
    raise exception using errcode='PZ006',message='A valid profile timezone is required';
  end if;
  if p_locale is distinct from v_profile.locale or length(p_locale) not between 2 and 16 then
    raise exception using errcode='PZ006',message='Use the saved profile locale';
  end if;
  select * into v_birth from public.birth_details b
   where b.id=p_birth_detail_id and b.user_id=p_user_id and b.is_current;
  if not found then raise exception using errcode='PZ002',message='Birth details unavailable'; end if;
  if not exists(select 1 from public.astrology_charts a where a.id=p_natal_chart_id and a.birth_detail_id=p_birth_detail_id and a.chart_type='D1') then
    raise exception using errcode='PZ002',message='A D1 natal chart is required';
  end if;
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then
    raise exception using errcode='PZ003',message='Entitlement required';
  end if;
  v_prediction_date := (now() at time zone v_profile.timezone)::date;
  insert into public.daily_predictions (
    user_id,birth_detail_id,natal_chart_id,prediction_date,prediction_timezone,
    prompt_version,ai_model,locale,status,created_at
  ) values (
    p_user_id,p_birth_detail_id,p_natal_chart_id,v_prediction_date,v_profile.timezone,
    1,'pending',p_locale,'processing',now()
  ) on conflict (user_id,birth_detail_id,prediction_date,locale) do nothing
  returning id into v_id;
  if found then return query select v_id,'processing',false; return; end if;

  -- A simultaneous insert won the cache key. Lock and return its result, or
  -- take over a failed/abandoned job after the 30-minute lease expires.
  select * into v_existing from public.daily_predictions d
   where d.user_id=p_user_id and d.birth_detail_id=p_birth_detail_id
     and d.prediction_date=v_prediction_date and d.locale=p_locale for update;
  if not found then raise exception using errcode='PZ005',message='Prediction reservation could not be recovered'; end if;
  if v_existing.status='completed' then return query select v_existing.id,v_existing.status,true; return; end if;
  if v_existing.status in ('pending','processing') and v_existing.created_at>now()-interval '30 minutes' then
    return query select v_existing.id,v_existing.status,false; return;
  end if;
  update public.daily_predictions set status='processing',created_at=now(),completed_at=null,
    prediction_timezone=v_profile.timezone,natal_chart_id=p_natal_chart_id,ai_model='pending'
   where id=v_existing.id returning id into v_id;
  return query select v_id,'processing',false;
end;
$$;

create or replace function public.complete_daily_prediction(
  p_user_id uuid,p_prediction_id uuid,p_prediction jsonb,p_running_dashas jsonb default null,p_dasha_text text default null
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare v_prediction public.daily_predictions%rowtype; v_entitlement record;
begin
  if jsonb_typeof(p_prediction)<>'object' then raise exception using errcode='PZ006',message='Prediction must be an object'; end if;
  select * into v_prediction from public.daily_predictions where id=p_prediction_id and user_id=p_user_id for update;
  if not found then raise exception using errcode='PZ002',message='Prediction unavailable'; end if;
  if v_prediction.status='completed' then return true; end if;
  if v_prediction.status<>'processing' then raise exception using errcode='PZ005',message='Prediction is not reserved'; end if;
  if v_prediction.created_at<=now()-interval '30 minutes' then
    update public.daily_predictions set status='failed' where id=p_prediction_id;
    return false;
  end if;
  select * into v_entitlement from public.check_subscription_entitlement(p_user_id);
  if not coalesce(v_entitlement.eligible,false) then
    update public.daily_predictions set status='failed' where id=p_prediction_id;
    return false;
  end if;
  update public.daily_predictions set prediction=p_prediction,running_dashas=p_running_dashas,
    dasha_text=left(p_dasha_text,4000),status='completed',completed_at=now()
   where id=p_prediction_id and user_id=p_user_id;
  return true;
end;
$$;

create or replace function public.log_api_usage(
  p_user_id uuid,p_session_id uuid,p_provider text,p_operation text,p_model text,
  p_request_id text,p_input_tokens integer,p_output_tokens integer,p_estimated_cost_usd numeric,
  p_duration_ms integer,p_http_status integer,p_status text,p_error_code text
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.api_usage_logs(user_id,session_id,provider,operation,model,request_id,
    input_tokens,output_tokens,estimated_cost_usd,duration_ms,http_status,status,error_code,created_at)
  values(p_user_id,p_session_id,left(p_provider,80),left(p_operation,120),left(p_model,120),
    left(p_request_id,160),greatest(0,p_input_tokens),greatest(0,p_output_tokens),
    greatest(0,p_estimated_cost_usd),greatest(0,p_duration_ms),p_http_status,left(p_status,40),left(p_error_code,120),now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.log_security_event(
  p_user_id uuid,p_session_id uuid,p_event_type text,p_severity text,p_request_path text,
  p_ip_hash text,p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare v_id uuid;
begin
  if p_metadata is null or jsonb_typeof(p_metadata)<>'object' then
    raise exception using errcode='PZ006',message='Metadata must be a JSON object';
  end if;
  insert into public.security_events(user_id,session_id,event_type,severity,request_path,ip_hash,metadata,created_at)
  values(p_user_id,p_session_id,left(p_event_type,100),left(p_severity,30),left(p_request_path,300),left(p_ip_hash,128),p_metadata,now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.cleanup_phase2_logs()
returns table(api_usage_deleted integer,security_events_deleted integer,rate_buckets_deleted integer)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.api_usage_logs where created_at < now()-interval '90 days';
  get diagnostics api_usage_deleted = row_count;
  delete from public.security_events where created_at < now()-interval '180 days';
  get diagnostics security_events_deleted = row_count;
  delete from public.phase2_rate_limit_buckets where expires_at<=now();
  get diagnostics rate_buckets_deleted = row_count;
  return next;
end;
$$;

create or replace function public.cleanup_abandoned_predictions()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v_count integer;
begin
  update public.daily_predictions set status='failed'
   where status in ('pending','processing') and created_at<=now()-interval '30 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Preserve existing SELECT grants and policies. Revoke browser writes only for
-- records that must be created or transitioned by trusted backend operations.
do $$
declare v_table text; v_columns text;
begin
  foreach v_table in array array[
    'birth_details','subscriptions','usage_periods','user_sessions','aura_conversations','aura_messages',
    'daily_predictions','cosmic_reports','astrology_charts','user_dashas','palm_scans','palm_readings',
    'palm_observations','palm_reading_matches','palm_timeline_events','payment_transactions',
    'payment_webhook_events','ai_prompt_templates','palm_rule_sets','palm_features','palm_rules',
    'palm_rule_sources','palm_timing_rules','palm_timing_scales','palm_compound_rules',
    'palm_compound_conditions','api_usage_logs','security_events'
  ] loop
    execute pg_catalog.format('alter table public.%I enable row level security',v_table);
    execute pg_catalog.format('revoke insert, update, delete on table public.%I from public, anon, authenticated',v_table);
    select string_agg(pg_catalog.quote_ident(column_name),',') into v_columns
      from information_schema.columns where table_schema='public' and table_name=v_table;
    if v_columns is not null then
      execute pg_catalog.format('revoke insert (%s) on table public.%I from public, anon, authenticated',v_columns,v_table);
      execute pg_catalog.format('revoke update (%s) on table public.%I from public, anon, authenticated',v_columns,v_table);
    end if;
  end loop;
  execute 'revoke insert, update, delete on table public.profiles from public, anon, authenticated';
  select string_agg(pg_catalog.quote_ident(column_name),',') into v_columns
    from information_schema.columns where table_schema='public' and table_name='profiles';
  if v_columns is not null then
    execute pg_catalog.format('revoke insert (%s) on table public.profiles from public, anon, authenticated',v_columns);
    execute pg_catalog.format('revoke update (%s) on table public.profiles from public, anon, authenticated',v_columns);
  end if;
  execute 'grant update (display_name, locale, timezone) on table public.profiles to authenticated';
end;
$$;

-- Helper state is private to the trusted server; no client reads or writes it.
revoke all on table public.phase2_rate_limit_buckets,public.temporary_palm_analyses from public,anon,authenticated;

revoke all on function public.check_subscription_entitlement(uuid) from public,anon,authenticated;
revoke all on function public.initialize_usage_period(uuid) from public,anon,authenticated;
revoke all on function public.activate_free_trial(uuid,uuid,text,text,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function public.reserve_aura_question(uuid,uuid,uuid,text,text,text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.record_aura_clarification(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.renew_aura_question_reservation(uuid,uuid) from public,anon,authenticated;
revoke all on function public.complete_aura_question(uuid,uuid,text,text,integer,integer) from public,anon,authenticated;
revoke all on function public.release_aura_question(uuid,uuid) from public,anon,authenticated;
revoke all on function public.cleanup_expired_reservations() from public,anon,authenticated;
revoke all on function public.reserve_daily_prediction(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.complete_daily_prediction(uuid,uuid,jsonb,jsonb,text) from public,anon,authenticated;
revoke all on function public.log_api_usage(uuid,uuid,text,text,text,text,integer,integer,numeric,integer,integer,text,text) from public,anon,authenticated;
revoke all on function public.log_security_event(uuid,uuid,text,text,text,text,jsonb) from public,anon,authenticated;
revoke all on function public.cleanup_phase2_logs() from public,anon,authenticated;
revoke all on function public.cleanup_abandoned_predictions() from public,anon,authenticated;

-- Runtime grants are restricted to the trusted server role. The migration does
-- not schedule any cleanup or touch existing application data.
grant execute on function public.save_birth_details(uuid,date,time,boolean,text,text,numeric,numeric,text,integer) to service_role;
grant execute on function public.complete_onboarding(uuid) to service_role;
grant execute on function public.create_application_session(uuid,uuid,text,text,text) to service_role;
grant execute on function public.validate_application_session(text,uuid,uuid) to service_role;
grant execute on function public.bind_authenticated_session(text,text,uuid,uuid) to service_role;
grant execute on function public.revoke_application_session(text) to service_role;
grant execute on function public.cleanup_expired_sessions() to service_role;
grant execute on function public.consume_rate_limit(text,text,integer,integer) to service_role;
grant execute on function public.reserve_palm_scan(uuid,text,boolean,text) to service_role;
grant execute on function public.complete_palm_scan(uuid,uuid,uuid,text,jsonb,jsonb,jsonb,jsonb,text) to service_role;
grant execute on function public.release_palm_scan(uuid,uuid) to service_role;
grant execute on function public.revoke_palm_image_retention(uuid,uuid) to service_role;
grant execute on function public.mark_palm_image_deleted(uuid,uuid) to service_role;
grant execute on function public.save_temporary_palm_analysis(text,text,jsonb) to service_role;
grant execute on function public.attach_temporary_palm_analysis(text,uuid,text,uuid) to service_role;
grant execute on function public.cleanup_temporary_palm_analyses() to service_role;
grant execute on function public.check_subscription_entitlement(uuid) to service_role;
grant execute on function public.initialize_usage_period(uuid) to service_role;
grant execute on function public.activate_free_trial(uuid,uuid,text,text,timestamptz,timestamptz) to service_role;
grant execute on function public.reserve_aura_question(uuid,uuid,uuid,text,text,text,uuid,uuid) to service_role;
grant execute on function public.record_aura_clarification(uuid,uuid,text,text) to service_role;
grant execute on function public.renew_aura_question_reservation(uuid,uuid) to service_role;
grant execute on function public.complete_aura_question(uuid,uuid,text,text,integer,integer) to service_role;
grant execute on function public.release_aura_question(uuid,uuid) to service_role;
grant execute on function public.cleanup_expired_reservations() to service_role;
grant execute on function public.reserve_daily_prediction(uuid,uuid,uuid,text) to service_role;
grant execute on function public.complete_daily_prediction(uuid,uuid,jsonb,jsonb,text) to service_role;
grant execute on function public.log_api_usage(uuid,uuid,text,text,text,text,integer,integer,numeric,integer,integer,text,text) to service_role;
grant execute on function public.log_security_event(uuid,uuid,text,text,text,text,jsonb) to service_role;
grant execute on function public.cleanup_phase2_logs() to service_role;
grant execute on function public.cleanup_abandoned_predictions() to service_role;
