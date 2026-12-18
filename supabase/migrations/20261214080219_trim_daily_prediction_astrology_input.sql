create or replace function public.advance_today_prediction(
  p_user_id uuid,p_id uuid,p_token uuid,p_action text,p_input jsonb default null,
  p_prediction jsonb default null,p_prompt_version integer default null,p_model text default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_action='fail' then
    update public.daily_predictions set status='failed'
      where id=p_id and user_id=p_user_id and generation_token=p_token and status='processing';
  elsif p_action='openai' and jsonb_typeof(p_input)='object' and p_prompt_version>0 and length(p_model)>0
    and public.today_daily_plan(p_user_id) is not null then
    update public.daily_predictions
      set generation_stage='openai',
          astrology_input=p_input - 'dasha_valid_until'
            #- '{dasha,praana_antar_dasa}'
            #- '{dasha,sookshma_antar_dasa}',
          running_dashas=p_input->'dasha',
          prompt_version=p_prompt_version,ai_model=p_model
      where id=p_id and user_id=p_user_id and generation_token=p_token and status='processing'
        and generation_stage='dashas' and created_at>now()-interval '2 minutes'
        and exists(select 1 from public.birth_details b where b.id=birth_detail_id and b.user_id=p_user_id and b.is_current);
  elsif p_action='complete' and jsonb_typeof(p_prediction)='object' and length(p_model)>0
    and public.today_daily_plan(p_user_id) is not null then
    update public.daily_predictions
      set generation_stage='finished',generation_token=null,status='completed',prediction=p_prediction,
          ai_model=p_model,completed_at=now()
      where id=p_id and user_id=p_user_id and generation_token=p_token
        and status='processing' and generation_stage='openai';
  else return false;
  end if;
  return found;
end $$;
