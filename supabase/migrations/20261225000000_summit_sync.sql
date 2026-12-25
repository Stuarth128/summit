-- Summit account sync, M2: tables, access rules and the push/pull functions.
-- Contract: dev/SYNC.md. Setup and tests: dev/SYNC-M2.md. Contains no data and no secrets.
--
-- Access model, in one paragraph: the two tables have row-level security switched on and NO policies, and no
-- privileges are granted on them to the anon or authenticated roles. So nothing can be read or written directly,
-- by anyone using the public API. The only way in is the two functions at the end, which an authenticated user may
-- execute. They take the account from auth.uid() alone; there is no argument that names a user.

begin;

-- ---------- tables ----------
create table public.sync_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  rev        bigint not null default 0,          -- the last version number issued for this account
  created_at timestamptz not null default now()
);

create table public.sync_records (
  user_id    uuid   not null references auth.users (id) on delete cascade,
  k          text   not null check (char_length(k) between 1 and 200),
  t          bigint not null check (t >= 0),                               -- time of the change, ms
  d          text   not null default '' check (d ~ '^[A-Za-z0-9._-]{0,64}$'),  -- device id (plain ASCII, so it sorts the same everywhere)
  v          jsonb,                                                        -- null = deleted; the row is kept
  rev        bigint not null,                                              -- per-account version, issued on every accepted change
  updated_at timestamptz not null default now(),
  primary key (user_id, k),
  check (v is null or jsonb_typeof(v) <> 'null')
);
create unique index sync_records_user_rev on public.sync_records (user_id, rev);

-- ---------- deny by default ----------
alter table public.sync_accounts enable row level security;
alter table public.sync_records  enable row level security;
-- No policies are created on purpose: with row-level security on and no policy, every row is hidden.
revoke all on table public.sync_accounts from public, anon, authenticated;
revoke all on table public.sync_records  from public, anon, authenticated;

-- ---------- the merge rule (must match compare() in js/sync-core.js) ----------
-- Canonical JSON text: object keys in byte order, no spaces. Same text as canon() in the app for the same value.
create function public.sync_canon(j jsonb) returns text
language plpgsql immutable strict set search_path = '' as $$
declare out text;
begin
  case jsonb_typeof(j)
    when 'object' then
      select coalesce(string_agg(to_jsonb(e.key)::text || ':' || public.sync_canon(e.value), ',' order by e.key collate "C"), '')
        into out from jsonb_each(j) e;
      return '{' || out || '}';
    when 'array' then
      select coalesce(string_agg(public.sync_canon(e.value), ',' order by e.ord), '')
        into out from jsonb_array_elements(j) with ordinality as e(value, ord);
      return '[' || out || ']';
    else return j::text;
  end case;
end $$;

-- > 0: the first record wins. < 0: the second. 0: the same change.
-- 1. later time; 2. larger device id; 3. a deletion over a value, then the larger canonical text.
create function public.sync_compare(at bigint, ad text, av jsonb, bt bigint, bd text, bv jsonb) returns int
language plpgsql immutable set search_path = '' as $$
declare ac text; bc text;
begin
  if at <> bt then return case when at > bt then 1 else -1 end; end if;
  if ad <> bd then return case when ad collate "C" > bd collate "C" then 1 else -1 end; end if;
  if (av is null) <> (bv is null) then return case when av is null then 1 else -1 end; end if;
  if av is null then return 0; end if;
  ac := public.sync_canon(av); bc := public.sync_canon(bv);
  if ac = bc then return 0; end if;
  return case when ac collate "C" > bc collate "C" then 1 else -1 end;
end $$;

-- ---------- push ----------
-- records: a JSON array of { k, t, d, v }. Returns { results: [ { k, status, rec? } ] } in the same order.
-- status: accepted | same | stale | adjusted | invalid.  Sending the same batch again changes nothing.
create function public.sync_push(records jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid      uuid := auth.uid();
  r        jsonb;
  cur      public.sync_records%rowtype;
  have     boolean;
  k_       text; t_ bigint; d_ text; v_ jsonb; st text; c int;
  next_rev bigint;
  lim      bigint;
  results  jsonb := '[]'::jsonb;
  max_skew  constant bigint := 300000;        -- five minutes, as MAX_SKEW in the app
  max_value constant int := 65536;            -- bytes of a value's canonical text, as MAX_VALUE in the app
begin
  if uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if records is null or jsonb_typeof(records) <> 'array' then raise exception 'records must be an array' using errcode = '22023'; end if;
  if jsonb_array_length(records) > 500 then raise exception 'too many records in one call' using errcode = '22023'; end if;

  -- One writer per account at a time. The account row is locked until this transaction ends, so version
  -- numbers become visible in the order they were issued and a reader can never skip one.
  insert into public.sync_accounts (user_id) values (uid) on conflict (user_id) do nothing;
  select a.rev into next_rev from public.sync_accounts a where a.user_id = uid for update;
  lim := floor(extract(epoch from clock_timestamp()) * 1000)::bigint + max_skew;

  for r in select e.value from jsonb_array_elements(records) with ordinality as e(value, ord) order by e.ord loop
    -- shape checks; anything else in the object (a user id, for example) is ignored
    if jsonb_typeof(r) <> 'object'
       or jsonb_typeof(r -> 'k') is distinct from 'string' or char_length(r ->> 'k') not between 1 and 200
       or jsonb_typeof(r -> 't') is distinct from 'number'
       or (r ->> 't') !~ '^[0-9]{1,15}$'
       or (r ? 'd' and (jsonb_typeof(r -> 'd') <> 'string' or (r ->> 'd') !~ '^[A-Za-z0-9._-]{0,64}$'))
       or octet_length(public.sync_canon(coalesce(r -> 'v', 'null'::jsonb))) > max_value then
      results := results || jsonb_build_object('k', r -> 'k', 'status', 'invalid');
      continue;
    end if;
    k_ := r ->> 'k'; t_ := (r ->> 't')::bigint; d_ := coalesce(r ->> 'd', '');
    v_ := case when r -> 'v' is null or jsonb_typeof(r -> 'v') = 'null' then null else r -> 'v' end;
    st := 'accepted';

    select * into cur from public.sync_records s where s.user_id = uid and s.k = k_;
    have := found;
    -- a time too far ahead is pulled back, but never to at or before the record it replaces from the same device
    if t_ > lim then
      t_ := greatest(lim, case when have and cur.d = d_ then cur.t + 1 else 0 end);
      st := 'adjusted';
    end if;
    if have then
      c := public.sync_compare(t_, d_, v_, cur.t, cur.d, cur.v);
      if c = 0 then
        results := results || jsonb_build_object('k', k_, 'status', case when st = 'adjusted' then 'adjusted' else 'same' end,
          'rec', jsonb_build_object('k', cur.k, 't', cur.t, 'd', cur.d, 'v', cur.v));
        continue;
      elsif c < 0 then
        results := results || jsonb_build_object('k', k_, 'status', 'stale',
          'rec', jsonb_build_object('k', cur.k, 't', cur.t, 'd', cur.d, 'v', cur.v));
        continue;
      end if;
    end if;

    next_rev := next_rev + 1;
    insert into public.sync_records as s (user_id, k, t, d, v, rev) values (uid, k_, t_, d_, v_, next_rev)
      on conflict (user_id, k) do update set t = excluded.t, d = excluded.d, v = excluded.v, rev = excluded.rev, updated_at = now();
    if st = 'adjusted' then
      results := results || jsonb_build_object('k', k_, 'status', st, 'rec', jsonb_build_object('k', k_, 't', t_, 'd', d_, 'v', v_));
    else
      results := results || jsonb_build_object('k', k_, 'status', st);
    end if;
  end loop;

  update public.sync_accounts a set rev = next_rev where a.user_id = uid;
  return jsonb_build_object('results', results);
end $$;

-- ---------- pull ----------
-- Records with a version after `after`, oldest first. Returns { records, cursor, more }.
create function public.sync_pull(after bigint default 0, max_rows int default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  n    int := least(greatest(coalesce(max_rows, 500), 1), 1000);
  a    bigint := greatest(coalesce(after, 0), 0);
  recs jsonb; last_rev bigint; total int;
begin
  if uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('k', p.k, 't', p.t, 'd', p.d, 'v', p.v) order by p.rev), '[]'::jsonb), max(p.rev), count(*)
    into recs, last_rev, total
    from (select s.k, s.t, s.d, s.v, s.rev from public.sync_records s where s.user_id = uid and s.rev > a order by s.rev limit n + 1) p;
  if total > n then
    -- one row too many was read to learn that more exist; drop it
    recs := recs - n;
    select max(q.rev) into last_rev from (select s.rev from public.sync_records s where s.user_id = uid and s.rev > a order by s.rev limit n) q;
  end if;
  return jsonb_build_object('records', recs, 'cursor', coalesce(last_rev, a), 'more', total > n);
end $$;

-- ---------- who may call what ----------
revoke all on function public.sync_canon(jsonb)                                  from public, anon, authenticated;
revoke all on function public.sync_compare(bigint, text, jsonb, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.sync_push(jsonb)                                   from public, anon, authenticated;
revoke all on function public.sync_pull(bigint, int)                             from public, anon, authenticated;
grant execute on function public.sync_push(jsonb)       to authenticated;
grant execute on function public.sync_pull(bigint, int) to authenticated;

commit;
