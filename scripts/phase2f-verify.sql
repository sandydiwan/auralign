with tables as (
  select c.oid, c.relname, c.relrowsecurity
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
), knowledge as (
  select relname
  from tables
  where relname in ('palm_rule_sets', 'palm_rule_sources', 'palm_features', 'palm_rules',
                    'palm_timing_scales', 'palm_timing_rules', 'palm_compound_rules',
                    'palm_compound_conditions')
), fingerprints as (
  select relname, (xpath('/table/row/hash/text()', query_to_xml(
    format('select md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) order by id), '''')) as hash from public.%I t', relname),
    false, false, ''
  )))[1]::text as hash
  from knowledge
)
select jsonb_build_object(
  'server_version', current_setting('server_version'),
  'migrations', (select jsonb_agg(version order by version) from supabase_migrations.schema_migrations),
  'row_counts', (select jsonb_object_agg(relname, (xpath('/table/row/n/text()', query_to_xml(
    format('select count(*) as n from public.%I', relname), false, false, ''
  )))[1]::text::bigint) from tables),
  'palm_fingerprints', (select jsonb_object_agg(relname, hash) from fingerprints),
  'rls', (select jsonb_object_agg(relname, relrowsecurity) from tables),
  'constraints', (
    select jsonb_agg(jsonb_build_object(
      'relation', t.relname, 'name', c.conname, 'type', c.contype,
      'validated', c.convalidated, 'definition', pg_catalog.pg_get_constraintdef(c.oid)
    ) order by t.relname, c.conname)
    from pg_catalog.pg_constraint c join tables t on t.oid = c.conrelid
    where c.contype in ('c', 'f', 'p', 'u', 'x')
  ),
  'auth_users', (select count(*) from auth.users),
  'storage_buckets', (select count(*) from storage.buckets),
  'storage_objects', (select count(*) from storage.objects),
  'managed_schema_policies', (select count(*) from pg_catalog.pg_policies
    where schemaname in ('auth', 'storage')),
  'managed_app_triggers', (
    select count(*)
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
    join pg_catalog.pg_namespace pn on pn.oid = p.pronamespace
    where n.nspname in ('auth', 'storage') and pn.nspname = 'public' and not t.tgisinternal
  ),
  'large_objects', (select count(*) from pg_catalog.pg_largeobject_metadata)
);
