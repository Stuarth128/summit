-- Access and behaviour tests for the sync migration, against local PostgreSQL with shim.sql loaded.
\set ON_ERROR_STOP on
\set ana '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated","session_id":"aaaaaaaa-0000-4000-8000-000000000001"}'
\set ben '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated","session_id":"bbbbbbbb-0000-4000-8000-000000000001"}'
\set A '''00000000-0000-4000-8000-00000000000a''::uuid'
\set B '''00000000-0000-4000-8000-00000000000b''::uuid'
select (floor(extract(epoch from clock_timestamp()) * 1000)::bigint - 60000) as now_ms \gset

-- ---- the shape of the lock-down
select t.is('row security is on for sync_records', (select relrowsecurity from pg_class where oid = 'public.sync_records'::regclass), true);
select t.is('row security is on for sync_accounts', (select relrowsecurity from pg_class where oid = 'public.sync_accounts'::regclass), true);
select t.is('no policies exist (deny by default)', (select count(*) from pg_policies where schemaname = 'public' and tablename like 'sync_%'), 0::bigint);
select t.is('API roles hold no table privilege', (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'sync_%' and grantee in ('anon', 'authenticated', 'PUBLIC')), 0::bigint);
select t.is('only push and pull are executable, and only when signed in',
  (select string_agg(p.proname || ':' || r.rolname, ',' order by p.proname, r.rolname) from pg_proc p cross join pg_roles r
    where p.pronamespace = 'public'::regnamespace and p.proname like 'sync_%' and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute')),
  'sync_pull:authenticated,sync_push:authenticated');
select t.is('the inner functions and the session check exist and are not callable from the API', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('sync_push_inner', 'sync_pull_inner', 'sync_session_uid')), 3::bigint);
select t.is('every function pins its search path', (select bool_and(array_to_string(proconfig, ',') like '%search_path=%') from pg_proc where pronamespace = 'public'::regnamespace and proname like 'sync_%'), true);

-- ---- two users write through the functions
select t.is('Ana pushes two records', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-a","v":{"text":"only for Ana"}},{"k":"done:2027-01-06:t1","t":%s,"d":"dev-a","v":1}]')$$, :now_ms, :now_ms)) #>> '{results,0,status}', 'accepted');
select t.is('Ben pulls nothing of Ana''s', t.call('authenticated', :'ben', 'select public.sync_pull(0, 100)') -> 'records', '[]'::jsonb);
select t.is('Ben pushes the same keys, naming Ana in the payload', t.call('authenticated', :'ben', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-b","v":{"text":"Ben own"},"user_id":"00000000-0000-4000-8000-00000000000a","account":"00000000-0000-4000-8000-00000000000a"},{"k":"done:2027-01-06:t1","t":%s,"d":"dev-b","v":null,"user_id":"00000000-0000-4000-8000-00000000000a"}]')$$, :now_ms + 5000, :now_ms + 5000)) #>> '{results,1,status}', 'accepted');
select t.is('Ana still has her own two values', (select jsonb_agg(v order by k) from public.sync_records where user_id = :A), '[1, {"text": "only for Ana"}]'::jsonb);
select t.is('Ben''s rows are his', (select count(*) from public.sync_records where user_id = :B), 2::bigint);
select t.is('Ana pulls only her rows', jsonb_array_length(t.call('authenticated', :'ana', 'select public.sync_pull(0, 100)') -> 'records'), 2);

-- ---- direct access is refused for everyone on the public API
select t.is('anon: ' || s, t.try('anon', '{"role":"anon"}', s), '42501') from unnest(array[
  'select * from public.sync_records', 'select * from public.sync_accounts',
  $$insert into public.sync_records (user_id, k, t, rev) values ('00000000-0000-4000-8000-00000000000a', 'x', 1, 99)$$,
  'update public.sync_records set v = ''0''', 'delete from public.sync_records', 'truncate public.sync_records',
  'update public.sync_accounts set rev = 0', 'delete from public.sync_accounts',
  $$select public.sync_push('[]')$$, 'select public.sync_pull(0, 10)']) s;
select t.is('signed in, direct: ' || s, t.try('authenticated', :'ben', s), '42501') from unnest(array[
  'select * from public.sync_records', 'select * from public.sync_accounts',
  $$select * from public.sync_records where user_id = '00000000-0000-4000-8000-00000000000b'$$,
  $$insert into public.sync_records (user_id, k, t, rev) values ('00000000-0000-4000-8000-00000000000a', 'x', 1, 99)$$,
  $$insert into public.sync_records (user_id, k, t, rev) values ('00000000-0000-4000-8000-00000000000b', 'x', 1, 99)$$,
  $$update public.sync_records set v = '0' where user_id = '00000000-0000-4000-8000-00000000000a'$$,
  $$delete from public.sync_records where user_id = '00000000-0000-4000-8000-00000000000a'$$,
  'truncate public.sync_records', 'update public.sync_accounts set rev = 0', 'delete from public.sync_accounts',
  $$insert into public.sync_accounts (user_id) values ('00000000-0000-4000-8000-00000000000a')$$,
  $$select public.sync_canon('{}')$$, $$select public.sync_compare(1, 'a', null, 1, 'b', null)$$,
  $$select public.sync_push_inner('[]')$$, 'select public.sync_pull_inner(0, 10)', 'select public.sync_session_uid()', 'select * from auth.sessions', 'delete from auth.sessions']) s;
select t.is('signed-in role with no user in the claims', t.try('authenticated', '{"role":"authenticated"}', $$select public.sync_push('[]')$$), '28000');
select t.is('signed-in role with empty claims, pull', t.try('authenticated', '', 'select public.sync_pull(0, 10)'), '28000');
select t.is('a user id that is not a real user is not signed in', t.try('authenticated', '{"sub":"00000000-0000-4000-8000-0000000000ff","role":"authenticated","session_id":"aaaaaaaa-0000-4000-8000-000000000001"}', $$select public.sync_push('[{"k":"x","t":1,"v":1}]')$$), '28000');
select t.is('nothing was written by any refused attempt', (select count(*) from public.sync_records), 4::bigint);

-- ---- retries, lost answers
select (select rev from public.sync_accounts where user_id = :A) as rev_before \gset
select t.is('the same batch again: same', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-a","v":{"text":"only for Ana"}},{"k":"done:2027-01-06:t1","t":%s,"d":"dev-a","v":1}]')$$, :now_ms, :now_ms)) #>> '{results,1,status}', 'same');
select t.is('and again', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"done:2027-01-06:t1","t":%s,"d":"dev-a","v":1}]')$$, :now_ms)) #>> '{results,0,status}', 'same');
select t.is('no new version was issued', (select rev from public.sync_accounts where user_id = :A), :rev_before::bigint);

-- ---- deletions are records
select t.is('a newer deletion is accepted', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-a","v":null}]')$$, :now_ms + 1000)) #>> '{results,0,status}', 'accepted');
select t.is('the row is kept with a null value', (select v is null from public.sync_records where user_id = :A and k = 'j:2027-01-06'), true);
select t.is('an older value cannot undo it', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-z","v":{"text":"stale"}}]')$$, :now_ms + 500)) #>> '{results,0,status}', 'stale');
select t.is('the stale answer carries the deletion', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-z","v":{"text":"stale"}}]')$$, :now_ms + 500)) #> '{results,0,rec,v}', 'null'::jsonb);
select t.is('a newer value brings it back', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"j:2027-01-06","t":%s,"d":"dev-a","v":{"text":"again"}}]')$$, :now_ms + 2000)) #>> '{results,0,status}', 'accepted');
select t.is('a record with no value is accepted', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"tmp","t":%s,"d":"dev-a"}]')$$, :now_ms)) #>> '{results,0,status}', 'accepted');
select t.is('and stored as a deletion', (select v is null from public.sync_records where user_id = :A and k = 'tmp'), true);

-- ---- equal times
select t.is('same time, larger device id wins', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"tie","t":%s,"d":"dev-a","v":1},{"k":"tie","t":%s,"d":"dev-b","v":2},{"k":"tie","t":%s,"d":"dev-a","v":3}]')$$, :now_ms, :now_ms, :now_ms)) #>> '{results}', '[{"k": "tie", "status": "accepted"}, {"k": "tie", "status": "accepted"}, {"k": "tie", "rec": {"d": "dev-b", "k": "tie", "t": ' || :now_ms || ', "v": 2}, "status": "stale"}]');
select t.is('same time and device: a deletion beats a value', public.sync_compare(5, 'a', null, 5, 'a', '2'), 1);
select t.is('key order in a value does not matter', public.sync_compare(5, 'a', '{"x":1,"y":2}', 5, 'a', '{"y":2,"x":1}'), 0);
select t.is('canonical text', public.sync_canon('{"b":[1,{"z":null,"a":"q\"x"}],"a":1.5,"aa":true}'), '{"a":1.5,"aa":true,"b":[1,{"a":"q\"x","z":null}]}');

-- ---- clock too far ahead
select t.is('a time a day ahead is pulled back', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"skew","t":%s,"d":"dev-f","v":1}]')$$, :now_ms + 86400000)) #>> '{results,0,status}', 'adjusted');
select t.is('to within five minutes of now', (select t between :now_ms + 300000 and :now_ms + 300000 + 120000 from public.sync_records where user_id = :A and k = 'skew'), true);
select (select t from public.sync_records where user_id = :A and k = 'skew') as skew_t \gset
select t.is('the next edit from that device is adjusted too', t.call('authenticated', :'ana', format($$select public.sync_push('[{"k":"skew","t":%s,"d":"dev-f","v":2}]')$$, :now_ms + 86400000 + 5)) #>> '{results,0,rec,v}', '2');
select t.is('and still lands after the first', (select t > :skew_t and v = '2' from public.sync_records where user_id = :A and k = 'skew'), true);

-- ---- bad input
select t.is('bad records are marked, good ones still land', (select string_agg(x ->> 'status', ',') from jsonb_array_elements(t.call('authenticated', :'ana', $$select public.sync_push('[{"k":"","t":1},{"k":"a","t":-1},{"k":"a","t":1.5},{"k":"a","t":"1"},{"k":"a","t":1,"d":"bad id!"},{"t":1},5,{"k":"a","t":1000000000000000},{"k":"good","t":1,"d":"dev-a","v":true}]')$$) -> 'results') x), 'invalid,invalid,invalid,invalid,invalid,invalid,invalid,invalid,accepted');
select t.is('a value over the size limit is refused, one just under it is taken', (select string_agg(x ->> 'status', ',') from jsonb_array_elements(t.call('authenticated', :'ana', $$select public.sync_push(jsonb_build_array(jsonb_build_object('k', 'big', 't', 2, 'v', repeat('x', 65536)), jsonb_build_object('k', 'fits', 't', 2, 'v', repeat('x', 65534))))$$) -> 'results') x), 'invalid,accepted');
select t.is('not an array', t.try('authenticated', :'ana', $$select public.sync_push('{"k":"a"}')$$), '22023');
select t.is('more than 500 in one call', t.try('authenticated', :'ana', $$select public.sync_push((select jsonb_agg(jsonb_build_object('k', 'n' || g, 't', 1)) from generate_series(1, 501) g))$$), '22023');

-- ---- paging
select t.is('seven records for Ben', jsonb_array_length(t.call('authenticated', :'ben', $$select public.sync_push((select jsonb_agg(jsonb_build_object('k', 'box:' || g, 't', 10 + g, 'd', 'dev-b', 'v', g)) from generate_series(1, 7) g))$$) -> 'results'), 7);
select (t.call('authenticated', :'ben', 'select public.sync_pull(0, 4)')) as p1 \gset
select t.is('page 1: four rows, more to come', (:'p1'::jsonb ->> 'more') || ':' || jsonb_array_length(:'p1'::jsonb -> 'records'), 'true:4');
select (t.call('authenticated', :'ben', format('select public.sync_pull(%s, 4)', :'p1'::jsonb ->> 'cursor'))) as p2 \gset
select (t.call('authenticated', :'ben', format('select public.sync_pull(%s, 4)', :'p2'::jsonb ->> 'cursor'))) as p3 \gset
select t.is('page 2 and 3: the rest, then the end', (:'p2'::jsonb ->> 'more') || ':' || jsonb_array_length(:'p2'::jsonb -> 'records') || ' ' || (:'p3'::jsonb ->> 'more') || ':' || jsonb_array_length(:'p3'::jsonb -> 'records'), 'true:4 false:1');
select t.is('every row exactly once across the pages', (select count(distinct x ->> 'k') || '/' || count(*) from jsonb_array_elements((:'p1'::jsonb -> 'records') || (:'p2'::jsonb -> 'records') || (:'p3'::jsonb -> 'records')) x), '9/9');
select t.is('a pull past the end returns nothing and keeps the cursor', t.call('authenticated', :'ben', format('select public.sync_pull(%s, 4)', :'p3'::jsonb ->> 'cursor')) - 'cursor', '{"more": false, "records": []}'::jsonb);
select t.is('the account counter equals the newest version of its rows', (select bool_and(a.rev = (select max(s.rev) from public.sync_records s where s.user_id = a.user_id)) from public.sync_accounts a), true);

-- ---- removing the sign-in removes the data
delete from auth.users where id = :B;
select t.is('deleting a user removes that user''s rows and nobody else''s', (select count(*) filter (where user_id = :B) || ':' || (count(*) filter (where user_id = :A) > 0) from public.sync_records), '0:true');
