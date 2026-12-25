-- Read-only. Run this on the DEVELOPMENT project BEFORE the second migration, and send back the one JSON value.
-- It checks that the platform has what the session check relies on. It changes nothing and shows no data.
-- Needed to proceed: sessions_columns = 3, jwt_function and uid_function true, owner_can_read true,
-- api_roles_can_read false. session_rows and a sample of claim names are for information.
select jsonb_build_object(
  'sessions_columns', (select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'sessions' and column_name in ('id', 'user_id', 'not_after')),
  'sessions_pk', (select string_agg(a.attname, ',') from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = 'auth.sessions'::regclass and i.indisprimary),
  'jwt_function', to_regprocedure('auth.jwt()') is not null,
  'uid_function', to_regprocedure('auth.uid()') is not null,
  'owner', current_user,
  'owner_can_read', has_table_privilege(current_user, 'auth.sessions', 'select'),
  'api_roles_can_read', has_table_privilege('authenticated', 'auth.sessions', 'select') or has_table_privilege('anon', 'auth.sessions', 'select'),
  'session_rows', (select count(*) from auth.sessions),
  'first_migration_functions', (select coalesce(jsonb_agg(proname order by proname), '[]'::jsonb) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'sync\_%')
) as summit_sessions_probe;
