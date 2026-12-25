-- A signed-out session must stop working at once (migration 20261226000000), on local PostgreSQL with shim.sql.
\set ON_ERROR_STOP on
\set A '00000000-0000-4000-8000-00000000000a'
\set B '00000000-0000-4000-8000-00000000000b'
\set s1 'aaaaaaaa-0000-4000-8000-000000000001'
\set s2 'aaaaaaaa-0000-4000-8000-000000000002'
\set sb 'bbbbbbbb-0000-4000-8000-000000000001'
select format('{"sub":"%s","role":"authenticated","session_id":"%s"}', :'A', :'s1') as a1,
       format('{"sub":"%s","role":"authenticated","session_id":"%s"}', :'A', :'s2') as a2,
       format('{"sub":"%s","role":"authenticated","session_id":"%s"}', :'B', :'sb') as b1,
       format('{"sub":"%s","role":"authenticated","session_id":"%s"}', :'B', :'s1') as b_with_a_session,
       format('{"sub":"%s","role":"authenticated"}', :'A') as a_none,
       format('{"sub":"%s","role":"authenticated","session_id":"not-a-uuid"}', :'A') as a_junk,
       format('{"sub":"%s","role":"authenticated","session_id":"cccccccc-0000-4000-8000-000000000009"}', :'A') as a_unknown,
       (floor(extract(epoch from clock_timestamp()) * 1000)::bigint - 60000) as now_ms \gset
delete from public.sync_records; delete from public.sync_accounts;
insert into auth.sessions (id, user_id) values (:'s2', :'A');      -- the same user signed in on a second device

select t.is('a live session can push', t.call('authenticated', :'a1', format($$select public.sync_push('[{"k":"s:1","t":%s,"d":"dev-a","v":1}]')$$, :now_ms)) #>> '{results,0,status}', 'accepted');
select t.is('and pull', jsonb_array_length(t.call('authenticated', :'a1', 'select public.sync_pull(0, 10)') -> 'records'), 1);
select t.is('the same user''s second session works too', jsonb_array_length(t.call('authenticated', :'a2', 'select public.sync_pull(0, 10)') -> 'records'), 1);
select t.is('a token with no session in it is not signed in', t.try('authenticated', :'a_none', 'select public.sync_pull(0, 10)'), '28000');
select t.is('a session id that is not a uuid is not signed in (and is not an error that leaks)', t.try('authenticated', :'a_junk', 'select public.sync_pull(0, 10)'), '28000');
select t.is('a session id that does not exist is not signed in', t.try('authenticated', :'a_unknown', $$select public.sync_push('[]')$$), '28000');
select t.is('another user''s live session id does not work for me', t.try('authenticated', :'b_with_a_session', 'select public.sync_pull(0, 10)'), '28000');
select t.is('nor for writing', t.try('authenticated', :'b_with_a_session', format($$select public.sync_push('[{"k":"s:1","t":%s,"d":"dev-b","v":9}]')$$, :now_ms + 1000)), '28000');

-- sign-out removes the session row
delete from auth.sessions where id = :'s1';
select t.is('after sign-out the same token cannot pull', t.try('authenticated', :'a1', 'select public.sync_pull(0, 10)'), '28000');
select t.is('nor push', t.try('authenticated', :'a1', format($$select public.sync_push('[{"k":"s:2","t":%s,"d":"dev-a","v":1}]')$$, :now_ms)), '28000');
select t.is('nothing was written by the signed-out token', (select count(*) from public.sync_records), 1::bigint);
select t.is('the user''s other session keeps working (sign-out of one device only)', t.call('authenticated', :'a2', format($$select public.sync_push('[{"k":"s:3","t":%s,"d":"dev-a2","v":1}]')$$, :now_ms)) #>> '{results,0,status}', 'accepted');
select t.is('another user is unaffected', t.call('authenticated', :'b1', 'select public.sync_pull(0, 10)') -> 'records', '[]'::jsonb);

-- a session with an end time
update auth.sessions set not_after = now() + interval '1 hour' where id = :'s2';
select t.is('a session that has not reached its end time works', jsonb_array_length(t.call('authenticated', :'a2', 'select public.sync_pull(0, 10)') -> 'records'), 2);
update auth.sessions set not_after = now() - interval '1 second' where id = :'s2';
select t.is('a session past its end time is not signed in', t.try('authenticated', :'a2', 'select public.sync_pull(0, 10)'), '28000');
update auth.sessions set not_after = null where id = :'s2';

-- renewal keeps the session id, so a renewed token keeps working; signing in again is a new session
select t.is('a renewed token (same session id) works', jsonb_array_length(t.call('authenticated', :'a2', 'select public.sync_pull(0, 10)') -> 'records'), 2);
insert into auth.sessions (id, user_id) values (:'s1', :'A');
select t.is('signing in again makes the device work again', jsonb_array_length(t.call('authenticated', :'a1', 'select public.sync_pull(0, 10)') -> 'records'), 2);

-- removing the user removes sessions and data together
delete from auth.users where id = :'A';
select t.is('a deleted user''s token is not signed in', t.try('authenticated', :'a2', 'select public.sync_pull(0, 10)'), '28000');

-- the lock-down still has the same shape
select t.is('only push and pull are callable, only when signed in',
  (select string_agg(p.proname || ':' || r.rolname, ',' order by p.proname, r.rolname) from pg_proc p cross join pg_roles r
    where p.pronamespace = 'public'::regnamespace and p.proname like 'sync\_%' and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute')),
  'sync_pull:authenticated,sync_push:authenticated');
select t.is('all five owner-run functions pin their search path', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('sync_push', 'sync_pull', 'sync_push_inner', 'sync_pull_inner', 'sync_session_uid') and prosecdef and array_to_string(proconfig, ',') like '%search_path=%'), 5::bigint);
select t.is('the API roles cannot read the sessions table', t.try('authenticated', :'b1', 'select * from auth.sessions'), '42501');
