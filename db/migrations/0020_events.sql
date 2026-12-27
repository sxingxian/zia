-- Zia 0020: events. An event is a space of its own that ends by itself: guests join by a code, see each other on the map
-- until then, and for 7 more days they can read what was written and shown. Then all of it is deleted. It is never part of
-- a family's space, so nobody at an event learns anything about the families of the others.
--
-- Agreed rules: only adults start one. A child comes along only where one of their guardians is, and leaves with them.
-- An SOS goes to families, never to an event (apps/api/src/room.ts).

alter table app.spaces
  add column ends_at    timestamptz,              -- null: a family, which does not end
  add column place_name text check (length(btrim(place_name)) between 1 and 80), -- where it is; the spot itself is home_lon, home_lat
  add column code_round int not null default 0;   -- counts up when the owner wants a new code
create index spaces_ends on app.spaces (ends_at) where ends_at is not null;

-- one code for everyone (event_code below)
alter table app.invites drop constraint invites_uses_left_check, add constraint invites_uses_left_check check (uses_left between 0 and 50);

-- Who was taken out of an event does not come back with the same code
create table app.event_out (
  space_id uuid not null references app.spaces (id) on delete cascade,
  user_id  uuid not null references app.users (id) on delete cascade,
  primary key (space_id, user_id)
);
create index event_out_user on app.event_out (user_id);
alter table app.event_out enable row level security; -- no policy: only the functions below

create function app.is_event(p_space uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.spaces where id = p_space and ends_at is not null)
$$;
-- Does this grown-up look after this child in a family?
create function app.looks_after(p_adult uuid, p_child uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.space_members c join app.space_members a using (space_id) join app.spaces s on s.id = c.space_id
    where s.ends_at is null and c.user_id = p_child and c.role = 'child' and a.user_id = p_adult and a.role in ('owner', 'guardian'))
$$;
create function app.is_child(p_user uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.space_members where user_id = p_user and role = 'child')
$$;

-- The live room learns with the rules when an event ends. What the rules hold otherwise stays in rules_in.
alter function app.rules_of(uuid) rename to rules_in;
create function app.rules_of(p_space uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select app.rules_in(p_space) || (select case when s.ends_at is null then '{}'::jsonb
    else jsonb_build_object('ends', floor(extract(epoch from s.ends_at) * 1000)) end from app.spaces s where s.id = p_space)
$$;

-- ---------- starting and ending ----------

create function app.create_event(p_name text, p_ends timestamptz, p_place text, p_lon double precision, p_lat double precision) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_space uuid;
begin
  perform 1 from app.users where id = v_me and blocked_at is null for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if app.is_child(v_me) then raise exception 'adults_only' using errcode = '42501'; end if;
  if p_ends is null or p_ends < now() + interval '10 minutes' or p_ends > now() + interval '8 days' then raise exception 'bad_end' using errcode = 'P0001'; end if;
  if (select count(*) from app.spaces where owner_id = v_me and ends_at > now()) >= 3
     or (select count(*) from app.spaces where owner_id = v_me and ends_at is not null) >= 20 then
    raise exception 'too_many_events' using errcode = 'P0001';
  end if;
  insert into app.spaces (name, owner_id, ends_at, place_name, home_lon, home_lat)
  values (btrim(p_name), v_me, p_ends, case when p_lon is not null then nullif(btrim(p_place), '') end, p_lon, p_lat) returning id into v_space;
  insert into app.space_members (space_id, user_id, role, consent_at) values (v_space, v_me, 'owner', now());
  perform app.audit(v_me, v_space, 'event.create');
  return v_space;
end $$;

-- The caller's own event, as long as it is on
create function app.own_event(p_space uuid) returns app.spaces
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces;
begin
  if app.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into v_s from app.spaces where id = p_space and owner_id = app.uid() and ends_at is not null for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_s.ends_at <= now() then raise exception 'event_over' using errcode = 'P0001'; end if;
  return v_s;
end $$;

-- p_ends null: now. Later is possible too, up to 14 days after it began. What has ended stays ended.
create function app.end_event(p_space uuid, p_ends timestamptz) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces := app.own_event(p_space);
begin
  if p_ends < now() + interval '10 minutes' or p_ends > least(now() + interval '8 days', v_s.created_at + interval '14 days') then raise exception 'bad_end' using errcode = 'P0001'; end if;
  update app.spaces set ends_at = coalesce(p_ends, now()), rules_rev = rules_rev + 1 where id = p_space;
  if p_ends is null then delete from app.invites where space_id = p_space; else update app.invites set expires_at = p_ends where space_id = p_space; end if;
  perform app.audit(v_s.owner_id, p_space, 'event.end');
  return app.rules_of(p_space);
end $$;

-- The code is worked out from the event and this number (apps/api/src/app.ts), so it can be shown again and is still not kept
create function app.event_round(p_space uuid, p_new boolean) returns table (round int, ends timestamptz)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces := app.own_event(p_space);
begin
  if p_new then
    delete from app.invites where space_id = p_space;
    update app.spaces set code_round = code_round + 1 where id = p_space;
    perform app.audit(v_s.owner_id, p_space, 'invite.create', '{"event": true}');
  end if;
  return query select s.code_round, s.ends_at from app.spaces s where s.id = p_space;
end $$;
create function app.event_code(p_space uuid, p_code_hash bytea) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces := app.own_event(p_space);
begin
  insert into app.invites (space_id, code_hash, role, created_by, uses_left, expires_at)
  values (p_space, p_code_hash, 'adult', v_s.owner_id, 50, v_s.ends_at) on conflict (code_hash) do nothing;
end $$;

-- ---------- joining ----------

create or replace function app.create_invite(p_space uuid, p_code_hash bytea, p_role app.member_role, p_uses int)
returns timestamptz language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_role app.member_role; v_exp timestamptz := now() + interval '7 days';
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select role into v_role from app.space_members where space_id = p_space and user_id = v_me;
  if v_role is null or v_role not in ('owner', 'guardian') or app.is_event(p_space) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role = 'owner' or (p_role = 'guardian' and v_role <> 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (select count(*) from app.invites where space_id = p_space and expires_at > now() and uses_left > 0) >= 10 then
    raise exception 'too_many_invites' using errcode = 'P0001';
  end if;
  insert into app.invites (space_id, code_hash, role, created_by, uses_left, expires_at)
  values (p_space, p_code_hash, p_role, v_me, least(greatest(p_uses, 1), 20), v_exp);
  perform app.audit(v_me, p_space, 'invite.create', jsonb_build_object('role', p_role));
  return v_exp;
end $$;

-- A code that still works, or null. Wrong ones count, for looking as well as for joining.
create function app.find_invite(p_code_hash bytea) returns app.invites
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_inv app.invites;
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if (select count(*) from app.invite_attempts where user_id = v_me and at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select i.* into v_inv from app.invites i where i.code_hash = p_code_hash and i.expires_at > now() and i.uses_left > 0
     and not exists (select 1 from app.event_out o where o.space_id = i.space_id and o.user_id = v_me) for update;
  -- recorded, not raised: an exception would roll back the attempt and defeat the limit
  if not found then insert into app.invite_attempts (user_id) values (v_me); return null; end if;
  return v_inv;
end $$;

-- What a code leads to, before someone says yes. No row: it does not work
create function app.look_at_invite(p_code_hash bytea) returns table (name text, ends timestamptz, role app.member_role, inside boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_inv app.invites := app.find_invite(p_code_hash);
begin
  if v_inv.id is null then return; end if;
  return query select s.name, s.ends_at, v_inv.role, app.is_member(s.id) from app.spaces s where s.id = v_inv.space_id;
end $$;

create or replace function app.accept_invite(p_code_hash bytea) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_inv app.invites := app.find_invite(p_code_hash); v_role app.member_role; v_guardian uuid; v_event boolean;
begin
  if v_inv.id is null then return null; end if;
  if exists (select 1 from app.space_members where space_id = v_inv.space_id and user_id = v_me) then
    return v_inv.space_id;
  end if;
  v_role := v_inv.role; v_event := app.is_event(v_inv.space_id);
  if v_role = 'child' then v_guardian := v_inv.created_by; end if;
  if v_event then
    if (select count(*) from app.space_members where space_id = v_inv.space_id) >= 50 then raise exception 'event_full' using errcode = 'P0001'; end if;
    if app.is_child(v_me) then
      select m.user_id into v_guardian from app.space_members m where m.space_id = v_inv.space_id and app.looks_after(m.user_id, v_me) order by m.joined_at limit 1;
      if not found then raise exception 'child_with_guardian' using errcode = '42501'; end if;
      v_role := 'child';
    end if;
  end if;
  insert into app.space_members (space_id, user_id, role, guardian_id, consent_at) values (v_inv.space_id, v_me, v_role, v_guardian, now());
  if not v_event then update app.invites set uses_left = uses_left - 1 where id = v_inv.id; end if; -- at an event the people count, not the code
  perform app.audit(v_me, v_inv.space_id, 'invite.accept', jsonb_build_object('role', v_role));
  return v_inv.space_id;
end $$;

-- ---------- being there ----------

-- A child leaves an event with the last grown-up who looks after them, however that one goes
create function app.leave_together() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.is_event(old.space_id) then
    delete from app.space_members c where c.space_id = old.space_id and c.role = 'child'
       and not exists (select 1 from app.space_members a where a.space_id = c.space_id and a.role <> 'child' and app.looks_after(a.user_id, c.user_id));
  end if;
  return null;
end $$;
create trigger space_members_together after delete on app.space_members for each row when (old.role <> 'child') execute function app.leave_together();

-- As in 0004. At an event nobody decides about someone else's child: only who looks after them in a family.
create or replace function app.pause_sharing(p_space uuid, p_user uuid, p_hours int) returns timestamptz
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space); v_them app.space_members; v_until timestamptz;
begin
  if p_hours is null or p_hours not between 0 and 8 then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_them from app.space_members where space_id = p_space and user_id = p_user for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user = v_me.user_id then
    if v_me.pause_locked then raise exception 'pause_locked' using errcode = '42501'; end if;
  elsif v_them.role <> 'child' or not (case when app.is_event(p_space) then app.looks_after(v_me.user_id, p_user) else v_me.role in ('owner', 'guardian') end) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_hours > 0 then v_until := now() + make_interval(hours => p_hours); end if;
  update app.space_members set paused_until = v_until where space_id = p_space and user_id = p_user;
  perform app.audit(v_me.user_id, p_space, 'location.pause', jsonb_build_object('person', p_user, 'hours', p_hours));
  return v_until;
end $$;

create or replace function app.lock_pause(p_space uuid, p_user uuid, p_locked boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space);
begin
  if v_me.role not in ('owner', 'guardian') or p_locked is null or app.is_event(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.space_members set pause_locked = p_locked, paused_until = case when p_locked then null else paused_until end
   where space_id = p_space and user_id = p_user and role = 'child';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.audit(v_me.user_id, p_space, 'location.lock', jsonb_build_object('person', p_user, 'locked', p_locked));
end $$;

create or replace function app.remove_member(p_space uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space); v_role app.member_role;
begin
  select role into v_role from app.space_members where space_id = p_space and user_id = p_user for update;
  if not found or v_role = 'owner'
     or (p_user = v_me.user_id and v_role = 'child')
     or (p_user <> v_me.user_id and not (v_me.role = 'owner' or (v_me.role = 'guardian' and v_role in ('adult', 'child'))
         or (v_role = 'child' and app.is_event(p_space) and app.looks_after(v_me.user_id, p_user))))
  then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from app.space_members where space_id = p_space and user_id = p_user;
  delete from app.location_looks where space_id = p_space and p_user in (viewer_id, person_id);
  if v_me.role = 'owner' and app.is_event(p_space) then insert into app.event_out values (p_space, p_user) on conflict do nothing; end if;
  perform app.audit(v_me.user_id, p_space, 'member.remove', jsonb_build_object('person', p_user));
  return app.rules_of(p_space);
end $$;

-- ---------- what counts families does not count events ----------

create or replace function app.create_space(p_name text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_space uuid; v_own int;
begin
  perform 1 from app.users where id = v_me for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select count(*) into v_own from app.spaces where owner_id = v_me and ends_at is null;
  if v_own >= 10 then raise exception 'too_many_spaces' using errcode = 'P0001'; end if;
  if v_own >= 1 and not app.has_plus(v_me) then raise exception 'plan_required' using errcode = 'P0001'; end if;
  insert into app.spaces (name, owner_id) values (btrim(p_name), v_me) returning id into v_space;
  insert into app.space_members (space_id, user_id, role, consent_at) values (v_space, v_me, 'owner', now());
  perform app.audit(v_me, v_space, 'space.create');
  return v_space;
end $$;

-- As in 0007. An event goes with whoever started it; nobody is asked who takes it over.
create or replace function app.delete_me(p_code_hash bytea, p_heirs jsonb) returns table (status text, rooms jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_email text; v_status text; v_space app.spaces; v_heir uuid; v_mine uuid[]; v_id uuid; v_rooms jsonb := '[]';
begin
  select u.email into v_email from app.users u where u.id = v_me for update;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  v_status := app.use_code(v_email, p_code_hash, 'delete');
  if v_status <> 'ok' then return query select v_status, null::jsonb; return; end if;

  for v_space in select * from app.spaces where owner_id = v_me order by id for update loop
    if v_space.ends_at is null and not coalesce(p_heirs, '{}') ? v_space.id::text then raise exception 'heir_needed' using errcode = 'P0001'; end if;
    v_heir := case when v_space.ends_at is null then (p_heirs ->> v_space.id::text)::uuid end;
    if v_heir is null then
      delete from app.spaces where id = v_space.id;
      perform app.audit(v_me, v_space.id, 'space.delete');
      v_rooms := v_rooms || jsonb_build_object('space', v_space.id, 'rules', jsonb_build_object('rev', v_space.rules_rev + 1, 'people', '[]'::jsonb));
    else
      update app.space_members m set role = 'owner'
       where m.space_id = v_space.id and m.user_id = v_heir and m.role in ('guardian', 'adult');
      if not found then raise exception 'heir_needed' using errcode = 'P0001'; end if;
      update app.spaces set owner_id = v_heir where id = v_space.id;
      perform app.audit(v_me, v_space.id, 'space.owner', jsonb_build_object('person', v_heir));
    end if;
  end loop;

  -- every child needs a guardian: the owner of the family steps in
  update app.space_members m set guardian_id = s.owner_id from app.spaces s where s.id = m.space_id and m.guardian_id = v_me;
  delete from app.invites where created_by = v_me;
  delete from app.email_codes c where c.email = v_email;
  v_mine := array(select m.space_id from app.space_members m where m.user_id = v_me order by 1);
  delete from app.users where id = v_me; -- and with it sessions, memberships, photo, looks and tries
  foreach v_id in array v_mine loop
    perform app.audit(v_me, v_id, 'member.remove', jsonb_build_object('person', v_me));
    v_rooms := v_rooms || jsonb_build_object('space', v_id, 'rules', app.rules_of(v_id));
  end loop;
  perform app.audit(v_me, null, 'account.delete');
  return query select 'ok'::text, v_rooms;
end $$;

-- By the clock of the API: events that ended 7 days ago. Their rooms empty themselves; the ids are for making sure.
create function app.clear_events() returns setof uuid
language sql security definer set search_path = app, pg_temp as $$
  delete from app.spaces where ends_at < now() - interval '7 days' returning id
$$;

create or replace function app.admin_counts() returns table (spaces int, active int, new_spaces int, people int, new_people int, plus int, reports int)
language sql stable security definer set search_path = app, pg_temp as $$
  select (select count(*) from app.spaces where ends_at is null)::int,
         (select count(distinct m.space_id) from app.space_members m join app.spaces p on p.id = m.space_id and p.ends_at is null where exists (select 1 from app.sessions s where s.user_id = m.user_id and s.last_seen_at > now() - interval '7 days'))::int,
         (select count(*) from app.spaces where ends_at is null and created_at > now() - interval '7 days')::int,
         (select count(*) from app.users)::int,
         (select count(*) from app.users where created_at > now() - interval '7 days')::int,
         (select count(*) from app.plus p where app.has_plus(p.user_id))::int,
         (select count(distinct message) from app.reports where done_at is null)::int
$$;

revoke execute on all functions in schema app from public;
revoke execute on function app.is_event(uuid), app.looks_after(uuid, uuid), app.is_child(uuid), app.own_event(uuid), app.find_invite(bytea) from public;
grant execute on function app.create_event(text, timestamptz, text, double precision, double precision), app.end_event(uuid, timestamptz),
  app.event_round(uuid, boolean), app.event_code(uuid, bytea), app.look_at_invite(bytea), app.clear_events() to app_user;
