-- LOCAL TESTS ONLY. Never run this on a hosted project.
-- A plain PostgreSQL has none of the things Supabase provides, so this file stands in for them: the three API
-- roles, the auth schema with a users table, and auth.uid() reading the signed-in user from the request claims.
-- It also switches on "grant everything on new tables to the API roles", the looser of the two project settings,
-- so the tests show the migration closes access by itself and does not depend on that setting being off.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- two ordinary signed-in test identities and nothing else
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'ana@example.test'),
  ('00000000-0000-4000-8000-00000000000b', 'ben@example.test');

-- test helpers: run one statement as an API role with given claims, and report what happened
create schema t;
create function t.try(role_name text, claims text, stmt text) returns text language plpgsql as $$
declare out text;
begin
  perform set_config('request.jwt.claims', claims, true);
  execute format('set local role %I', role_name);
  begin execute stmt; out := 'ok'; exception when others then out := sqlstate; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
create function t.call(role_name text, claims text, stmt text) returns jsonb language plpgsql as $$
declare out jsonb;
begin
  perform set_config('request.jwt.claims', claims, true);
  execute format('set local role %I', role_name);
  execute stmt into out;
  reset role; perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
create function t.is(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL % | got % | want %', label, got, want; end if;
  raise notice 'ok - %', label;
end $$;
