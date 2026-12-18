-- PHASE 17I.1 APPROVAL DRAFT. Do not apply before explicit approval.
begin;

-- Preserve the existing policies and remove direct Data API access to internal result content.
revoke select on public.palm_readings, public.palm_observations,
  public.palm_reading_matches, public.palm_timeline_events from public, anon, authenticated;

-- Validate the trusted application envelope at the SQL boundary as well.
-- The application validates the full nested versioned contract before calling this RPC.
create function public.assert_palm_v5_envelope(p_envelope jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_rule_set uuid;
  v_sets integer;
  v_feature_count integer;
  v_observations jsonb;
  v_decisions jsonb;
  v_individual jsonb;
  v_positive uuid[];
  v_negative uuid[];
  v_ids uuid[];
  v_expected_ids uuid[];
  v_item jsonb;
  v_kind text;
  v_source jsonb;
  v_fields text[];
  v_support jsonb;
  v_confidence numeric;
  v_id text;
  v_sources jsonb := '{}'::jsonb;
  v_public jsonb;
  v_main jsonb := '[]'::jsonb;
  v_stage jsonb := '[]'::jsonb;
begin
  select min(id::text)::uuid, count(*) into v_rule_set, v_sets
  from public.palm_rule_sets where version=5;
  if v_sets<>1 or not exists (
    select 1 from public.palm_rule_sets where id=v_rule_set
      and status in ('draft','published') and status=p_envelope#>>'{ruleSet,status}'
  ) then
    raise exception using errcode='PZ006', message='Canonical v5 rule set unavailable';
  end if;
  if jsonb_typeof(p_envelope) is distinct from 'object'
    or p_envelope - array['storageVersion','engineVersion','ruleSet','upstreamPolicies',
      'synthesisPolicyVersion','readingStatus','handSide','languageCode','presentation','internal'] <> '{}'::jsonb
    or p_envelope->'storageVersion' is distinct from '1'::jsonb
    or p_envelope->>'engineVersion' is distinct from 'palm-v5'
    or p_envelope#>>'{ruleSet,id}' is distinct from v_rule_set::text
    or p_envelope#>'{ruleSet,version}' is distinct from '5'::jsonb
    or p_envelope->'upstreamPolicies' is distinct from
      '{"validation":"v5-17d.1","individual":"v5-17e.1","compound":"v5-17f.1","timing":"v5-17g.1"}'::jsonb
    or p_envelope->>'synthesisPolicyVersion' is distinct from 'v5-17h.1'
    or p_envelope->>'readingStatus' is distinct from 'eligible'
    or coalesce(p_envelope->>'handSide','') not in ('left','right')
    or coalesce(length(p_envelope->>'languageCode'),0) not between 2 and 16
    or jsonb_typeof(p_envelope->'presentation') is distinct from 'object'
    or jsonb_typeof(p_envelope#>'{internal,assessment,observations}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,validation,acceptedPositiveIds}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,validation,acceptedNegativeIds}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,validation,decisions}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,candidates,individual}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,candidates,compound}') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,candidates,symbolicStage}') is distinct from 'array'
    or p_envelope#>'{internal,diagnostics,synthesis,numericalTimingScalesUsed}' is distinct from '0'::jsonb
    or octet_length(p_envelope::text) > 4194304
    or not exists (select 1 from public.palm_rule_sets where id=v_rule_set and version=5)
  then
    raise exception using errcode='PZ006', message='Invalid v5 palm reading envelope';
  end if;
  v_observations := p_envelope#>'{internal,assessment,observations}';
  v_decisions := p_envelope#>'{internal,validation,decisions}';
  v_individual := p_envelope#>'{internal,candidates,individual}';
  select array(select value::uuid from jsonb_array_elements_text(
    p_envelope#>'{internal,validation,acceptedPositiveIds}')) into v_positive;
  select array(select value::uuid from jsonb_array_elements_text(
    p_envelope#>'{internal,validation,acceptedNegativeIds}')) into v_negative;

  if jsonb_array_length(v_observations)=0 or cardinality(v_positive)=0
    or cardinality(v_positive)<>(select count(distinct id) from unnest(v_positive) x(id))
    or cardinality(v_negative)<>(select count(distinct id) from unnest(v_negative) x(id))
    or v_positive && v_negative or jsonb_array_length(v_individual)=0
    or jsonb_array_length(v_observations)<>jsonb_array_length(v_decisions)
    or jsonb_array_length(v_observations)<>(
      select count(distinct (o->>'id')::uuid) from jsonb_array_elements(v_observations) x(o))
    or jsonb_array_length(v_decisions)<>(
      select count(distinct (d->>'observationId')::uuid) from jsonb_array_elements(v_decisions) x(d))
  then
    raise exception using errcode='PZ006', message='Incomplete or duplicate v5 evidence';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_observations) x(o)
    left join jsonb_array_elements(v_decisions) y(d) on (d->>'observationId')::uuid=(o->>'id')::uuid
    where d is null or coalesce(d->>'decision','') not in ('accepted','unresolved','rejected','duplicate')
      or coalesce(o->>'state','') not in ('present','absent','uncertain','not_visible')
      or jsonb_typeof(o->'confidence') is distinct from 'number'
      or (o->>'confidence')::numeric not between 0 and 1
      or ((o->>'id')::uuid=any(v_positive)) is distinct from (d->>'decision'='accepted' and o->>'state'='present')
      or ((o->>'id')::uuid=any(v_negative)) is distinct from (d->>'decision'='accepted' and o->>'state'='absent')
      or (d->>'decision'='accepted' and o->>'state' not in ('present','absent'))
      or not exists (
        select 1 from public.palm_features f
        join public.palm_rules r on r.feature_id=f.id and r.rule_set_id=v_rule_set and r.is_active
        where f.id=(o->>'feature_id')::uuid and f.is_active and f.feature_code=o->>'feature_code'
          and f.palm_region=o->>'region' and r.rule_code=f.feature_code)
  ) or exists (
    select 1 from unnest(v_positive||v_negative) x(id)
    where not exists (select 1 from jsonb_array_elements(v_observations) x2(o) where (o->>'id')::uuid=x.id)
  ) then
    raise exception using errcode='PZ006', message='Contradictory v5 evidence decisions';
  end if;

  select count(distinct (o->>'feature_id')::uuid) into v_feature_count
  from jsonb_array_elements(v_observations) x(o) where (o->>'id')::uuid=any(v_positive);
  if jsonb_array_length(v_individual)<>v_feature_count or jsonb_array_length(v_individual)<>(
    select count(distinct (c->>'featureId')::uuid) from jsonb_array_elements(v_individual) x(c)
  ) then
    raise exception using errcode='PZ006', message='Incomplete individual candidate set';
  end if;

  foreach v_kind in array array['individual','compound','symbolicStage']
  loop
    for v_item in select value from jsonb_array_elements(p_envelope#>array['internal','candidates',v_kind])
    loop
      if jsonb_typeof(v_item->'supportingObservationIds') is distinct from 'array'
        or jsonb_typeof(v_item->'content') is distinct from 'object'
      then
        raise exception using errcode='PZ006', message='Invalid v5 canonical candidate';
      end if;
      select array(select value::uuid from jsonb_array_elements_text(v_item->'supportingObservationIds'))
        into v_ids;
      if cardinality(v_ids)=0 or not (v_ids <@ v_positive)
        or cardinality(v_ids)<>(select count(distinct id) from unnest(v_ids) x(id))
        or v_item#>>'{ruleSetId}' is distinct from v_rule_set::text
        or v_item->'ruleSetVersion' is distinct from '5'::jsonb
      then
        raise exception using errcode='PZ006', message='Invalid v5 candidate observation membership';
      end if;

      if v_kind='individual' then
        select to_jsonb(r) into v_source from public.palm_rules r
          where r.id=(v_item->>'ruleId')::uuid and r.rule_set_id=v_rule_set and r.is_active
            and r.feature_id=(v_item->>'featureId')::uuid and r.rule_code=v_item->>'ruleCode'
            and r.rule_code=v_item->>'featureCode' for share;
        v_fields := array['title','category','interpretation','positive_aspects','potential_developments','challenges','guidance','priority','source_references'];
        select array_agg((o->>'id')::uuid order by (o->>'id')::uuid), max((o->>'confidence')::numeric)
          into v_expected_ids, v_confidence from jsonb_array_elements(v_observations) x(o)
          where (o->>'id')::uuid=any(v_positive) and o->>'feature_id'=v_item->>'featureId';
        if v_expected_ids is null or not (v_expected_ids <@ v_ids and v_ids <@ v_expected_ids)
          or v_confidence is distinct from (v_item->>'maximumOriginalConfidence')::numeric
        then
          raise exception using errcode='PZ006', message='Incomplete individual candidate support';
        end if;
        v_id := v_item->>'ruleId';
      elsif v_kind='compound' then
        select to_jsonb(r) into v_source from public.palm_compound_rules r
          where r.id=(v_item->>'compoundId')::uuid and r.rule_set_id=v_rule_set and r.is_active
            and r.compound_code=v_item->>'compoundCode' and r.timing_method='none' for share;
        v_fields := array['title','category','interpretation','opportunities','challenges','guidance','synthesis_type','timing_method','priority','source_references'];
        if not exists (select 1 from public.palm_compound_conditions where compound_rule_id=(v_item->>'compoundId')::uuid)
          or exists (
            select 1 from public.palm_compound_conditions cc
            where cc.compound_rule_id=(v_item->>'compoundId')::uuid
              and (cc.condition_type<>'required' or cc.condition_group<>0 or cc.location_constraint is not null
                or not exists (select 1 from jsonb_array_elements(v_observations) x(o)
                  where (o->>'id')::uuid=any(v_ids) and (o->>'feature_id')::uuid=cc.feature_id
                    and (o->>'confidence')::numeric>=cc.minimum_confidence)))
          or exists (
            select 1 from jsonb_array_elements(v_observations) x(o)
            where (o->>'id')::uuid=any(v_positive)
              and ((o->>'id')::uuid=any(v_ids)) is distinct from (exists (
                select 1 from public.palm_compound_conditions cc
                where cc.compound_rule_id=(v_item->>'compoundId')::uuid and cc.feature_id=(o->>'feature_id')::uuid
                  and (o->>'confidence')::numeric>=cc.minimum_confidence)))
        then
          raise exception using errcode='PZ006', message='Invalid compound candidate support';
        end if;
        select jsonb_agg(c->'ruleId' order by c->>'ruleId') into v_support
        from jsonb_array_elements(v_individual) x(c) where exists (
          select 1 from public.palm_compound_conditions cc
          where cc.compound_rule_id=(v_item->>'compoundId')::uuid and cc.feature_id=(c->>'featureId')::uuid);
        if jsonb_typeof(v_item->'supportingIndividualRuleIds') is distinct from 'array'
          or v_support is distinct from (select jsonb_agg(value order by value)
            from jsonb_array_elements(v_item->'supportingIndividualRuleIds'))
        then
          raise exception using errcode='PZ006', message='Invalid compound individual relationships';
        end if;
        select min(best) into v_confidence from (
          select max((o->>'confidence')::numeric) best from jsonb_array_elements(v_observations) x(o)
          where (o->>'id')::uuid=any(v_ids) group by o->>'feature_id'
        ) strengths;
        if v_confidence is distinct from (v_item->>'weakestConditionMaximumOriginalConfidence')::numeric then
          raise exception using errcode='PZ006', message='Invalid compound confidence';
        end if;
        v_id := v_item->>'compoundId';
      else
        select to_jsonb(t) into v_source from public.palm_timing_rules t
          join public.palm_rules r on r.id=t.rule_id and r.rule_set_id=t.rule_set_id and r.is_active
          join public.palm_features f on f.id=r.feature_id and f.is_active
          where t.id=(v_item->>'timingRuleId')::uuid and t.rule_set_id=v_rule_set and t.is_active
            and t.timing_type='stage' and t.life_stage='later_life' and t.timing_scale_id is null
            and t.age_from is null and t.age_to is null and f.feature_code='v5.fate.from_heart'
            and f.id=(v_item->>'featureId')::uuid and v_item->>'featureCode'=f.feature_code
            and v_item->'supportingIndividualRuleIds'=jsonb_build_array(r.id)
          for share of t,r,f;
        v_fields := array['event_title','event_category','detailed_prediction','opportunities','challenges',
          'guidance','source_basis','source_references','timing_type','life_stage','timing_scale_id','age_from','age_to'];
        select c->'supportingObservationIds', (c->>'maximumOriginalConfidence')::numeric
          into v_support, v_confidence from jsonb_array_elements(v_individual) x(c)
          where c->>'ruleId'=v_source->>'rule_id';
        if jsonb_array_length(p_envelope#>'{internal,candidates,symbolicStage}')<>1
          or v_support is null
          or (select jsonb_agg(value order by value) from jsonb_array_elements(v_support))
            is distinct from (select jsonb_agg(value order by value)
              from jsonb_array_elements(v_item->'supportingObservationIds'))
          or v_confidence is distinct from (v_item->>'maximumOriginalConfidence')::numeric
        then
          raise exception using errcode='PZ006', message='Invalid symbolic stage support';
        end if;
        v_id := v_item->>'timingRuleId';
      end if;
      if v_source is null or v_sources ? v_id
        or ((v_item->'content') - v_fields) <> '{}'::jsonb
        or exists (select 1 from unnest(v_fields) x(field)
          where field<>'source_references' and v_item->'content'->field is distinct from v_source->field)
        or jsonb_typeof(v_item#>'{content,source_references}') is distinct from 'array'
        or jsonb_typeof(v_source->'source_references') is distinct from 'array'
      then
        raise exception using errcode='PZ006', message='Invalid or changed v5 catalogue content';
      end if;
      if (select jsonb_agg(value order by value) from jsonb_array_elements(v_item#>'{content,source_references}'))
        is distinct from (select jsonb_agg(value order by value) from jsonb_array_elements(v_source->'source_references'))
      then
        raise exception using errcode='PZ006', message='Invalid or changed v5 source references';
      end if;
      v_sources := v_sources || jsonb_build_object(v_id,jsonb_build_object('kind',v_kind,'content',v_item->'content'));
    end loop;
  end loop;

  -- Public items omit internal observations, UUIDs and diagnostic fields.
  v_public := p_envelope->'presentation';
  if v_public - array['headline','highlights','sections','symbolicStages','coverage','limitations'] <> '{}'::jsonb
    or coalesce(jsonb_typeof(v_public->'headline'),'missing') not in ('null','object')
    or jsonb_typeof(v_public->'highlights') is distinct from 'array'
    or jsonb_typeof(v_public->'sections') is distinct from 'array'
    or jsonb_typeof(v_public->'coverage') is distinct from 'object'
    or (v_public->'coverage')-array['imageQuality','regions'] <> '{}'::jsonb
    or v_public#>'{coverage,imageQuality}' is distinct from p_envelope#>'{internal,assessment,image_quality}'
    or jsonb_typeof(v_public#>'{coverage,imageQuality}') is distinct from 'object'
    or (v_public#>'{coverage,imageQuality}')-array['status','palm_visible','orientation','limitations'] <> '{}'::jsonb
    or v_public#>'{coverage,regions}' is null
    or jsonb_typeof(v_public#>'{coverage,regions}') is distinct from 'array'
    or jsonb_typeof(v_public->'limitations') is distinct from 'array'
    or jsonb_typeof(p_envelope#>'{internal,presentationDecisions}') is distinct from 'array'
    or (v_public ? 'symbolicStages' and jsonb_typeof(v_public->'symbolicStages') is distinct from 'array')
  then
    raise exception using errcode='PZ006', message='Invalid v5 public presentation';
  end if;
  if jsonb_array_length(v_public->'highlights')>3 or jsonb_array_length(coalesce(v_public->'symbolicStages','[]'))>1
    or jsonb_array_length(v_public#>'{coverage,regions}')<>13
    or 13<>(select count(distinct value->>'region') from jsonb_array_elements(v_public#>'{coverage,regions}'))
    or v_public->'limitations' is distinct from '["Palmistry interpretations are traditional symbolic associations.","Palmistry interpretations are not scientifically established predictions.","Visual detection may be incomplete or inaccurate.","Missing observations do not establish feature absence.","Symbolic life stages do not forecast numerical timing.","This reading is not medical, legal or financial advice."]'::jsonb
  then
    raise exception using errcode='PZ006', message='Invalid v5 public presentation metadata';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_public#>'{coverage,regions}') x(region)
    where jsonb_typeof(region) is distinct from 'object'
      or region-array['region','visibility','assessment','limitations','catalogueGrouping','acceptedPositive',
        'acceptedNegative','unresolved','rejected','duplicate','matchedIndividuals']<>'{}'::jsonb
      or not exists (
        select 1 from jsonb_array_elements(p_envelope#>'{internal,assessment,region_coverage}') y(original)
        where original-'evidence'=region-array['catalogueGrouping','acceptedPositive','acceptedNegative',
          'unresolved','rejected','duplicate','matchedIndividuals'])
  ) then
    raise exception using errcode='PZ006', message='Invalid v5 regional coverage';
  end if;
  for v_item in select value from jsonb_array_elements(v_public->'sections')
  loop
    if jsonb_typeof(v_item) is distinct from 'object' or v_item-array['category','items']<>'{}'::jsonb
      or coalesce(v_item->>'category','') not in ('career','personality','relationships','wellbeing')
      or jsonb_typeof(v_item->'items') is distinct from 'array'
    then
      raise exception using errcode='PZ006', message='Invalid v5 category section';
    end if;
    if jsonb_array_length(v_item->'items')=0 or exists (select 1 from jsonb_array_elements(v_item->'items') x(i)
      where i->>'category' is distinct from v_item->>'category') then
      raise exception using errcode='PZ006', message='Empty or inconsistent v5 category section';
    end if;
    v_main := v_main || (v_item->'items');
  end loop;
  for v_item in select value from jsonb_array_elements(coalesce(v_public->'symbolicStages','[]'))
  loop
    if jsonb_typeof(v_item) is distinct from 'object' or v_item-array['category','lifeStage','items']<>'{}'::jsonb
      or v_item->>'lifeStage' is distinct from 'later_life' or jsonb_typeof(v_item->'items') is distinct from 'array'
    then
      raise exception using errcode='PZ006', message='Invalid v5 public symbolic stage';
    end if;
    if jsonb_array_length(v_item->'items')=0 or exists (select 1 from jsonb_array_elements(v_item->'items') x(i)
      where i->>'category' is distinct from v_item->>'category') then
      raise exception using errcode='PZ006', message='Empty or inconsistent v5 symbolic stage';
    end if;
    v_stage := v_stage || (v_item->'items');
  end loop;
  if not exists (select 1 from jsonb_array_elements(v_main||v_stage) x(i)
     where i->>'field' in ('interpretation','detailed_prediction','positive_aspects','potential_developments',
      'opportunities','challenges','guidance'))
    or not (v_public->'highlights' <@ v_main)
    or exists (select 1 from jsonb_array_elements(v_public->'highlights') x(i) where i->>'field' is distinct from 'interpretation')
    or (v_public->'headline'<>'null'::jsonb and (
      v_public#>>'{headline,field}' is distinct from 'title' or not (v_main @> jsonb_build_array(v_public->'headline'))))
  then
    raise exception using errcode='PZ006', message='Eligible reading requires presented source content';
  end if;

  for v_item, v_kind in
    select value,'main' from jsonb_array_elements(v_main)
    union all select value,'symbolicStage' from jsonb_array_elements(v_stage)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
      or v_item-array['category','field','value']<>'{}'::jsonb
      or jsonb_typeof(v_item->'value') is distinct from 'string' or btrim(v_item->>'value')=''
      or coalesce(v_item->>'field','') not in ('title','interpretation','positive_aspects','potential_developments',
        'challenges','guidance','opportunities','event_title','detailed_prediction','source_basis')
    then
      raise exception using errcode='PZ006', message='Invalid v5 presented item';
    end if;
    if not exists (
      select 1 from jsonb_array_elements(p_envelope#>'{internal,presentationDecisions}') x(d)
      cross join lateral jsonb_array_elements(d->'fields') y(f)
      join lateral (select v_sources->(d#>>'{identity,id}') as source) z on true
      where (z.source->>'kind'='symbolicStage')=(v_kind='symbolicStage')
        and coalesce(z.source#>>'{content,category}',z.source#>>'{content,event_category}')=v_item->>'category'
        and f->>'treatment'='presented' and f->>'field'=v_item->>'field' and f->'value'=v_item->'value'
        and case when jsonb_typeof(z.source->'content'->(f->>'field'))='array'
          then z.source->'content'->(f->>'field')->((f->>'index')::integer)=f->'value'
          else z.source->'content'->(f->>'field')=f->'value' and f->'index'='null'::jsonb end
    ) then
      raise exception using errcode='PZ006', message='Presented item lacks canonical reviewed source';
    end if;
  end loop;
  return v_rule_set;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
  raise exception using errcode='PZ006', message='Invalid v5 palm evidence metadata';
end;
$$;

create function public.complete_palm_scan_v5(p_user_id uuid, p_scan_id uuid, p_envelope jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_set uuid;
  v_scan public.palm_scans%rowtype;
  v_reading_id uuid;
  v_item jsonb;
  v_disposition text;
  v_ids uuid[];
  v_kind text;
begin
  if p_user_id is null then
    raise exception using errcode='PZ001', message='Authenticated user required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,1));
  select * into v_scan from public.palm_scans
  where id=p_scan_id and user_id=p_user_id for update;
  if not found or v_scan.scan_status <> 'processing'
    or v_scan.reservation_expires_at is null or v_scan.reservation_expires_at <= clock_timestamp()
    or v_scan.hand_side is distinct from p_envelope->>'handSide'
    or v_scan.image_retention_consent or v_scan.image_path is not null
    or exists (select 1 from public.palm_readings where user_id=p_user_id and status='completed')
  then
    raise exception using errcode='PZ005', message='Palm reservation unavailable';
  end if;

  v_set := public.assert_palm_v5_envelope(p_envelope);

  -- The shared validator already checked the complete payload and current canonical source.
  for v_item in select value from jsonb_array_elements(p_envelope#>'{internal,assessment,observations}')
  loop
    select d->>'decision' into strict v_disposition
    from jsonb_array_elements(p_envelope#>'{internal,validation,decisions}') x(d)
    where (d->>'observationId')::uuid=(v_item->>'id')::uuid;
    insert into public.palm_observations
      (id,scan_id,feature_id,confidence,location,detection_details,detection_method,verification_status)
    values ((v_item->>'id')::uuid,p_scan_id,(v_item->>'feature_id')::uuid,
      (v_item->>'confidence')::numeric,v_item->'location',
      jsonb_build_object('state',v_item->'state','evidence',v_item->'evidence',
        'line_instance',v_item->'line_instance','feature_code',v_item->'feature_code',
        'region',v_item->'region','validation_disposition',v_disposition),
      'ai',case when v_disposition='rejected' then 'rejected' else 'detected' end);
  end loop;

  insert into public.palm_readings
    (user_id,scan_id,rule_set_id,language_code,status,engine_version,full_reading)
  values (p_user_id,p_scan_id,v_set,p_envelope->>'languageCode','completed','palm-v5',p_envelope)
  returning id into v_reading_id;

  foreach v_kind in array array['individual','compound']
  loop
    for v_item in select value from jsonb_array_elements(p_envelope#>array['internal','candidates',v_kind])
    loop
      select array(select value::uuid from jsonb_array_elements_text(v_item->'supportingObservationIds'))
        into v_ids;
      -- Check the inserted relational membership as well as the shared envelope evidence check.
      if cardinality(v_ids)<>(select count(*) from public.palm_observations
        where scan_id=p_scan_id and id=any(v_ids)
          and detection_details->>'state'='present'
          and detection_details->>'validation_disposition'='accepted')
      then
        raise exception using errcode='PZ006', message='Invalid v5 relational match membership';
      end if;
      insert into public.palm_reading_matches
        (reading_id,rule_set_id,rule_id,compound_rule_id,observation_ids,match_confidence,applied_interpretation,source_snapshot)
      values (v_reading_id,v_set,
        case when v_kind='individual' then (v_item->>'ruleId')::uuid end,
        case when v_kind='compound' then (v_item->>'compoundId')::uuid end,
        v_ids,case when v_kind='individual' then (v_item->>'maximumOriginalConfidence')::numeric
          else (v_item->>'weakestConditionMaximumOriginalConfidence')::numeric end,
        v_item#>>'{content,interpretation}',v_item->'content');
    end loop;
  end loop;

  update public.palm_scans set scan_status='completed', reservation_expires_at=null,
    detection_version='palm-v5', image_deleted_at=now()
  where id=p_scan_id and user_id=p_user_id;
  return v_reading_id;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception using errcode='PZ006', message='Invalid v5 palm evidence metadata';
end;
$$;

create function public.save_temporary_palm_analysis_v5(
  p_session_token_hash text, p_analysis_hash text, p_envelope jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
  if coalesce(p_session_token_hash,'') !~ '^[0-9a-f]{64}$'
    or coalesce(p_analysis_hash,'') !~ '^[0-9a-f]{64}$'
  then
    raise exception using errcode='PZ006', message='Invalid temporary analysis authorization';
  end if;
  perform public.assert_palm_v5_envelope(p_envelope);
  insert into public.temporary_palm_analyses(session_token_hash,analysis_hash,analysis,expires_at)
  values (p_session_token_hash,p_analysis_hash,p_envelope,now()+interval '24 hours')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.attach_temporary_palm_analysis_v5(
  p_session_token_hash text, p_analysis_id uuid, p_analysis_hash text, p_user_id uuid
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_envelope jsonb;
  v_scan_id uuid;
  v_reading_id uuid;
begin
  if p_user_id is null then
    raise exception using errcode='PZ001', message='Authenticated user required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,1));
  select analysis into v_envelope from public.temporary_palm_analyses
  where id=p_analysis_id and session_token_hash=p_session_token_hash and analysis_hash=p_analysis_hash
    and expires_at>clock_timestamp() and attached_user_id is null
  for update;
  if not found then
    raise exception using errcode='PZ002', message='Temporary analysis unavailable';
  end if;
  -- This check is repeated by completion after taking the scan row lock.
  -- A catalogue drift failure rolls back the reservation and retains the temporary row.
  v_scan_id := public.reserve_palm_scan(p_user_id,v_envelope->>'handSide',false,'temporary-attach');
  v_reading_id := public.complete_palm_scan_v5(p_user_id,v_scan_id,v_envelope);
  delete from public.temporary_palm_analyses where id=p_analysis_id;
  return v_reading_id;
exception when unique_violation then
  raise exception using errcode='PZ005', message='Palm analysis already attached or completed';
end;
$$;

revoke all on function public.assert_palm_v5_envelope(jsonb),
  public.complete_palm_scan_v5(uuid,uuid,jsonb),
  public.save_temporary_palm_analysis_v5(text,text,jsonb),
  public.attach_temporary_palm_analysis_v5(text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.assert_palm_v5_envelope(jsonb),
  public.complete_palm_scan_v5(uuid,uuid,jsonb),
  public.save_temporary_palm_analysis_v5(text,text,jsonb),
  public.attach_temporary_palm_analysis_v5(text,uuid,text,uuid) to service_role;

commit;

