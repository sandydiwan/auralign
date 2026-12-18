-- Preserve still-live palm scans that were already attached to authenticated
-- sessions before permanent scan results were introduced.
insert into public.palm_scan_results (
  user_id, source_temporary_analysis_id, hand_side, engine_version, result
)
select s.user_id, t.id, t.analysis->>'handSide', t.analysis->>'engineVersion',
       t.analysis->'presentation'
  from public.temporary_palm_analyses t
  join public.user_sessions s on s.session_token_hash = t.session_token_hash
 where s.user_id is not null
   and t.expires_at > now()
   and t.analysis->>'handSide' in ('left', 'right')
   and t.analysis->>'engineVersion' = 'gemini-palm-v1'
   and jsonb_typeof(t.analysis->'presentation') = 'object'
on conflict (source_temporary_analysis_id) do nothing;
