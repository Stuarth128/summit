-- Summit account sync: a signed-out session must stop working at once.
-- Second migration. The first (20261225000000) is frozen and is not edited; this one builds on it.
-- Design and limits: dev/SYNC-SESSIONS.md. Contains no data and no secrets.
--
-- Why: an access token stays valid until it expires (an hour by default) even after the user signs out. The
-- platform documents that every access token carries a `session_id` claim equal to the primary key of
-- auth.sessions, and that signing out removes that row. So the sync functions now refuse a token whose session
-- row is gone. The existing functions are kept unchanged under new names and are no longer callable from the API;
-- two thin functions with the original names check the session first and then call them.

begin;

-- Stop before changing anything if the platform does not look the way this relies on.
do $$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'auth' and table_name = 'sessions' and column_name in ('id', 'user_id', 'not_after')) <> 3 then
    raise exception 'auth.sessions does not have the columns id, user_id and not_after; nothing was changed';
  end if;
  if to_regprocedure('auth.jwt()') is null or to_regprocedure('auth.uid()') is null then
    raise exception 'auth.jwt() or auth.uid() is missing; nothing was changed';
  end if;
  if not has_table_privilege(current_user, 'auth.sessions', 'select') then
    raise exception 'the role running this migration cannot read auth.sessions; nothing was changed';
  end if;
end $$;

-- The signed-in user, but only while the session named in the token still exists, belongs to that user and has
-- not passed its end time. Anything else is "not signed in". No detail is given to the caller.
create function public.sync_session_uid() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid text := auth.jwt() ->> 'session_id';
begin
  if uid is null or sid is null
     or sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     or not exists (select 1 from auth.sessions s
                     where s.id = sid::uuid and s.user_id = uid and (s.not_after is null or s.not_after > now())) then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  return uid;
end $$;

-- Keep the tested bodies exactly as they are, under internal names that the API roles cannot call.
alter function public.sync_push(jsonb)       rename to sync_push_inner;
alter function public.sync_pull(bigint, int) rename to sync_pull_inner;
revoke all on function public.sync_push_inner(jsonb)       from public, anon, authenticated;
revoke all on function public.sync_pull_inner(bigint, int) from public, anon, authenticated;

create function public.sync_push(records jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_session_uid();
  return public.sync_push_inner(records);
end $$;

create function public.sync_pull(after bigint default 0, max_rows int default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.sync_session_uid();
  return public.sync_pull_inner(after, max_rows);
end $$;

revoke all on function public.sync_session_uid()     from public, anon, authenticated;
revoke all on function public.sync_push(jsonb)       from public, anon, authenticated;
revoke all on function public.sync_pull(bigint, int) from public, anon, authenticated;
grant execute on function public.sync_push(jsonb)       to authenticated;
grant execute on function public.sync_pull(bigint, int) to authenticated;

commit;
