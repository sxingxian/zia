-- Zia 0004: who may see whom on the map. Only the rules live here.
-- Live positions never touch this database: they sit in one Durable Object per space (apps/api/src/room.ts),
-- latest only. Constant writes would keep the database awake and use up its free hours.
--
-- Agreed rules: sharing starts with a clear yes. Adults may pause for up to 8 hours; the family sees that and
-- until when, and it starts again by itself. A guardian can lock pausing for a child.

alter table app.space_members
  add column sharing_at   timestamptz,                    -- said yes to sharing in this space; null: not shared
  add column paused_until timestamptz,
  add column pause_locked boolean not null default false, -- only ever true for a child
  add constraint pause_lock_is_for_children check (not pause_locked or role = 'child');

-- Counts every change to a space's members and their rules. The live room ignores rules older than what it
-- has, so two changes that arrive in the wrong order can never undo a pause.
alter table app.spaces
  add column rules_rev bigint not null default 1,
  add column home_lon  double precision check (home_lon between -180 and 180),
  add column home_lat  double precision check (home_lat between -85 and 85),
  add constraint home_is_whole check ((home_lon is null) = (home_lat is null));

create function app.bump_rules() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.spaces set rules_rev = rules_rev + 1 where id = coalesce(new.space_id, old.space_id);
  return null;
end $$;
create trigger space_members_bump after insert or update or delete on app.space_members
  for each row execute function app.bump_rules();

-- Who opened whose place on the map: one row per pair and hour, kept for 30 days
create table app.location_looks (
  space_id  uuid not null references app.spaces (id) on delete cascade,
  viewer_id uuid not null references app.users (id) on delete cascade,
  person_id uuid not null references app.users (id) on delete cascade,
  hour      timestamptz not null,
  at        timestamptz not null default now(),
  primary key (person_id, space_id, viewer_id, hour)
);
create index location_looks_space on app.location_looks (space_id);
alter table app.location_looks enable row level security;
-- your own looks, and only from families you are still in
create policy looks_read on app.location_looks for select to app_user
  using (person_id = app.uid() and app.is_member(space_id));
grant select on app.location_looks to app_user;

-- the caller's own row, locked; raises when the caller is not in the space
create function app.my_membership(p_space uuid) returns app.space_members
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_m app.space_members;
begin
  if app.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into v_m from app.space_members where space_id = p_space and user_id = app.uid() for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  return v_m;
end $$;

-- What the live room needs to know, read in one go so the count always fits the people. Times in ms.
create function app.rules_of(p_space uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('rev', s.rules_rev, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.user_id, 'sharing', m.sharing_at is not null,
      'pausedUntil', floor(extract(epoch from m.paused_until) * 1000)))
      from app.space_members m where m.space_id = s.id), '[]'))
    from app.spaces s where s.id = p_space
$$;
create function app.room_rules(p_space uuid) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if app.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not app.is_member(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  return app.rules_of(p_space);
end $$;

-- the yes on the "Share where you are" screen
create function app.start_sharing(p_space uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.my_membership(p_space);
  update app.space_members set sharing_at = now(), paused_until = null
   where space_id = p_space and user_id = app.uid() and sharing_at is null;
  if found then perform app.audit(app.uid(), p_space, 'location.start'); end if;
end $$;

-- p_hours 0 ends a pause. For yourself, or for a child when you are an owner or guardian.
create function app.pause_sharing(p_space uuid, p_user uuid, p_hours int) returns timestamptz
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space); v_them app.space_members; v_until timestamptz;
begin
  if p_hours is null or p_hours not between 0 and 8 then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_them from app.space_members where space_id = p_space and user_id = p_user for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user = v_me.user_id then
    if v_me.pause_locked then raise exception 'pause_locked' using errcode = '42501'; end if;
  elsif v_them.role <> 'child' or v_me.role not in ('owner', 'guardian') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_hours > 0 then v_until := now() + make_interval(hours => p_hours); end if;
  update app.space_members set paused_until = v_until where space_id = p_space and user_id = p_user;
  perform app.audit(v_me.user_id, p_space, 'location.pause', jsonb_build_object('person', p_user, 'hours', p_hours));
  return v_until;
end $$;

-- Locking also ends a pause the child had started
create function app.lock_pause(p_space uuid, p_user uuid, p_locked boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space);
begin
  if v_me.role not in ('owner', 'guardian') or p_locked is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.space_members set pause_locked = p_locked, paused_until = case when p_locked then null else paused_until end
   where space_id = p_space and user_id = p_user and role = 'child';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.audit(v_me.user_id, p_space, 'location.lock', jsonb_build_object('person', p_user, 'locked', p_locked));
end $$;

create function app.set_home(p_space uuid, p_lon double precision, p_lat double precision) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if (app.my_membership(p_space)).role not in ('owner', 'guardian') then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.spaces set home_lon = p_lon, home_lat = p_lat where id = p_space;
end $$;

-- Note that the caller opened someone's place
create function app.note_look(p_space uuid, p_user uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.my_membership(p_space);
  if p_user = app.uid() then return; end if;
  if not exists (select 1 from app.space_members where space_id = p_space and user_id = p_user) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into app.location_looks (space_id, viewer_id, person_id, hour)
  values (p_space, app.uid(), p_user, date_trunc('hour', now()))
  on conflict (person_id, space_id, viewer_id, hour) do update set at = now();
  delete from app.location_looks where person_id = p_user and at < now() - interval '30 days';
end $$;

-- Leave a space, or take someone out of it. The owner stays: a space always has one.
-- A child can't leave alone; an owner can remove anyone else, a guardian adults and children.
-- Returns the rules that are left, because someone who has left can't ask for them.
create function app.remove_member(p_space uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space); v_role app.member_role;
begin
  select role into v_role from app.space_members where space_id = p_space and user_id = p_user for update;
  if not found or v_role = 'owner'
     or (p_user = v_me.user_id and v_role = 'child')
     or (p_user <> v_me.user_id and not (v_me.role = 'owner' or (v_me.role = 'guardian' and v_role in ('adult', 'child'))))
  then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from app.space_members where space_id = p_space and user_id = p_user;
  delete from app.location_looks where space_id = p_space and p_user in (viewer_id, person_id);
  perform app.audit(v_me.user_id, p_space, 'member.remove', jsonb_build_object('person', p_user));
  return app.rules_of(p_space);
end $$;

revoke execute on all functions in schema app from public;
grant execute on function
  app.room_rules(uuid), app.start_sharing(uuid), app.pause_sharing(uuid, uuid, int), app.lock_pause(uuid, uuid, boolean),
  app.set_home(uuid, double precision, double precision), app.note_look(uuid, uuid), app.remove_member(uuid, uuid)
to app_user;
