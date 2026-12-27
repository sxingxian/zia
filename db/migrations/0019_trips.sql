-- Zia 0019: a trip shared by a link (Home Safe link). What the link shows lives in an object of its own, away from the
-- family's room (apps/api/src/trips.ts), and never comes here. This table only knows which links a person has, by their
-- hash, so that all of them end when that person signs out, takes a break, or goes.

create table app.trips (
  hash    bytea primary key check (octet_length(hash) = 32),
  user_id uuid not null references app.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index trips_user on app.trips (user_id, at desc);
alter table app.trips enable row level security; -- no policy: only the functions below

-- A new link. Children cannot make one, in whatever family they are a child: anyone who gets the link can follow it.
-- Three at a time; an older one gives way. Returns the name to show, and the links that end now.
create function app.start_trip(p_hash bytea) returns table (name text, gone text[])
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_name text; v_gone text[];
begin
  select u.display_name into v_name from app.users u where u.id = v_me and u.blocked_at is null for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if exists (select 1 from app.space_members m where m.user_id = v_me and m.role = 'child') then raise exception 'child_no_link' using errcode = '42501'; end if;
  delete from app.trips t where t.at < now() - interval '9 hours'; -- everyone's: no link lasts longer than 8
  with old as (delete from app.trips t where t.user_id = v_me and t.hash not in (select n.hash from app.trips n where n.user_id = v_me order by n.at desc limit 2) returning t.hash)
    select coalesce(array_agg(encode(old.hash, 'hex')), '{}') into v_gone from old;
  insert into app.trips (hash, user_id) values (p_hash, v_me);
  perform app.audit(v_me, null, 'trip.share');
  return query select v_name, v_gone;
end $$;

create function app.my_trips() returns setof text
language sql stable security definer set search_path = app, pg_temp as $$
  select encode(hash, 'hex') from app.trips where user_id = app.uid()
$$;

-- For the portal, after it closed the account behind a report (0018) and before the report is closed: that person's links end too
create function app.trips_of(p_message uuid) returns setof text
language sql stable security definer set search_path = app, pg_temp as $$
  select encode(t.hash, 'hex') from app.trips t join app.users u on u.id = t.user_id
  where u.blocked_at is not null and t.user_id = (select r.about from app.reports r where r.message = p_message and r.done_at is null limit 1)
$$;

revoke execute on all functions in schema app from public;
grant execute on function app.start_trip(bytea), app.my_trips() to app_user;
grant execute on function app.trips_of(uuid) to app_admin;
