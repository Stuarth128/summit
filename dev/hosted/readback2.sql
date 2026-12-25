-- Read-only check after BOTH migrations on the DEVELOPMENT project. Send back the one JSON value it returns.
-- Expected on an empty project:
-- {"rows": {"sync_accounts": 0, "sync_records": 0}, "policies": 0, "migration": "20261226000000",
--  "tables_rls": {"sync_accounts": true, "sync_records": true},
--  "api_executable": ["sync_pull:authenticated", "sync_push:authenticated"], "api_table_grants": 0,
--  "functions": ["sync_canon", "sync_compare", "sync_pull", "sync_pull_inner", "sync_push", "sync_push_inner", "sync_session_uid"],
--  "definer_with_path": 5}
select jsonb_build_object(
  'tables_rls', (select jsonb_object_agg(relname, relrowsecurity) from pg_class where oid in ('public.sync_records'::regclass, 'public.sync_accounts'::regclass)),
  'policies', (select count(*) from pg_policies where schemaname = 'public' and tablename like 'sync\_%'),
  'api_table_grants', (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'sync\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'api_executable', (select coalesce(jsonb_agg(p.proname || ':' || r.rolname order by p.proname, r.rolname), '[]'::jsonb) from pg_proc p cross join pg_roles r
     where p.pronamespace = 'public'::regnamespace and p.proname like 'sync\_%' and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute')),
  'functions', (select coalesce(jsonb_agg(proname order by proname), '[]'::jsonb) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'sync\_%'),
  'definer_with_path', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('sync_push', 'sync_pull', 'sync_push_inner', 'sync_pull_inner', 'sync_session_uid') and prosecdef and array_to_string(proconfig, ',') like '%search_path=%'),
  'rows', jsonb_build_object('sync_accounts', (select count(*) from public.sync_accounts), 'sync_records', (select count(*) from public.sync_records)),
  'migration', '20261226000000'
) as summit_sync_readback;
