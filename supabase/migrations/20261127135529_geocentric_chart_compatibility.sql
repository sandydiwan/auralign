begin;

-- Keep each report tied to the chart that produced it, including legacy reports.
alter table public.cosmic_reports
  drop constraint cosmic_reports_birth_detail_id_locale_key,
  add constraint cosmic_reports_birth_chart_locale_key unique (birth_detail_id,natal_chart_id,locale);

-- Completed Today snapshots are served before chart lookup, regardless of chart version.
create or replace function public.reserve_today_prediction(
  p_user_id uuid,p_timezone text,p_claim boolean,p_retry boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  instant timestamptz;
  zone text := p_timezone;
  local_day date;
  plan text;
  profile public.profiles%rowtype;
  birth public.birth_details%rowtype;
  chart uuid;
  latest public.daily_predictions%rowtype;
  existing public.daily_predictions%rowtype;
begin
  if p_user_id is null or not exists(select 1 from pg_catalog.pg_timezone_names z where z.name=zone)
    then raise exception using errcode='PZ006',message='Invalid Today request'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('today:'||p_user_id::text,0));
  instant := clock_timestamp();
  plan := public.today_daily_plan(p_user_id);
  if plan is null then return jsonb_build_object('status','ineligible'); end if;
  select * into profile from public.profiles where id=p_user_id;
  if not found then return jsonb_build_object('status','unavailable'); end if;

  select * into latest from public.daily_predictions d where d.user_id=p_user_id
   order by d.prediction_date desc,d.created_at desc,d.id desc limit 1;
  if found and zone<>latest.prediction_timezone and (
    (instant at time zone latest.prediction_timezone)::date<=latest.prediction_date
    or (instant at time zone zone)::date<=latest.prediction_date
    or instant<latest.created_at+interval '24 hours'
  ) then zone:=latest.prediction_timezone; end if;
  local_day := (instant at time zone zone)::date;

  select * into existing from public.daily_predictions d
   where d.user_id=p_user_id and d.prediction_date=local_day
   order by (d.status='completed') desc,d.created_at desc,d.id desc limit 1 for update;
  if found then
    if existing.status='completed' then
      return jsonb_build_object('status','completed','prediction',existing.prediction,'date',local_day,
        'display_name',profile.display_name,'aura_pro',plan='aura_pro');
    end if;
    if existing.status in ('processing','pending') and existing.created_at>instant-interval '2 minutes' then
      return jsonb_build_object('status','pending');
    end if;
    if existing.generation_stage is distinct from 'dashas' then
      return jsonb_build_object('status','attempt_used');
    end if;
    if existing.created_at>instant-interval '30 seconds' then
      return jsonb_build_object('status','limited');
    end if;
    if not p_retry then return jsonb_build_object('status','retry_available'); end if;
  end if;

  select * into birth from public.birth_details b where b.user_id=p_user_id and b.is_current;
  if not found or birth.birth_date>local_day then return jsonb_build_object('status','missing_birth'); end if;
  if not birth.birth_time_known then return jsonb_build_object('status','unknown_time'); end if;
  select a.id into chart from public.astrology_charts a where a.birth_detail_id=birth.id
    and a.chart_type='D1' and a.api_provider='free_astrology_api'
    and a.calculation_version='vedic-lahiri-geocentric-v1'
    and a.calculation_settings @> '{"observation_point":"geocentric","ayanamsha":"lahiri","language":"en"}'
    order by a.created_at desc,a.id desc limit 1;
  if chart is null then return jsonb_build_object('status','missing_chart'); end if;

  if not p_claim then return jsonb_build_object('status','ready','chart_id',chart); end if;
  -- Preserve a completed prediction across birth or locale edits. A pre-provider failure may
  -- be retried on the same row only while its original birth snapshot still applies.
  if existing.id is not null and (existing.birth_detail_id<>birth.id or existing.natal_chart_id<>chart) then
    return jsonb_build_object('status','attempt_used');
  end if;
  if existing.id is null then
    insert into public.daily_predictions(user_id,birth_detail_id,natal_chart_id,prediction_date,prediction_timezone,
      prompt_version,ai_model,locale,status,created_at,generation_token,generation_stage)
    values(p_user_id,birth.id,chart,local_day,zone,1,'pending',profile.locale,'processing',instant,gen_random_uuid(),'dashas')
    returning * into existing;
  else
    update public.daily_predictions set created_at=instant,status='processing',generation_token=gen_random_uuid()
      where id=existing.id returning * into existing;
  end if;
  return jsonb_build_object('status','claimed','id',existing.id,'token',existing.generation_token,'reference',instant,
    'timezone',zone,'date',local_day,'birth_id',birth.id,'chart_id',chart,
    'display_name',profile.display_name,'aura_pro',plan='aura_pro');
end $$;

commit;
