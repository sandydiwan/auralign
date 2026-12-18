create or replace function public.get_temporary_palm_analysis(
  p_session_token_hash text, p_analysis_id uuid, p_analysis_hash text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare v_analysis jsonb;
begin
  select analysis into v_analysis
    from public.temporary_palm_analyses
   where id = p_analysis_id
     and session_token_hash = p_session_token_hash
     and analysis_hash = p_analysis_hash
     and expires_at > now();
  if not found then
    raise exception using errcode = 'PZ002', message = 'Temporary analysis unavailable';
  end if;
  return v_analysis;
end;
$$;

revoke all on function public.get_temporary_palm_analysis(text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.get_temporary_palm_analysis(text, uuid, text)
  to service_role;
