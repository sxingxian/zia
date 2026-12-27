-- Zia 0015: before an SOS is needed (apps/mobile/app/(app)/ready.tsx): would the alarm ring on each phone of the family,
-- a number to call each other, and a guardian's switch for the alarms of a child.

-- Only the family reads it (users_read), and only its owner writes it (users_update_self).
alter table app.users add column number text check (number ~ '^\+[1-9][0-9]{6,14}$');
grant update (number) on app.users to app_user;

-- What the phone itself said when it last opened Zia. loud: rings, also on silent. sound: rings, but not on silent.
-- off: stays quiet; then it has no address either.
alter table app.push_phones alter column address drop not null;
alter table app.push_phones add column alarm text not null default 'loud' check (alarm in ('loud', 'sound', 'off'));
alter table app.push_phones alter column alarm drop default;
alter table app.push_phones add constraint off_has_no_address check ((alarm = 'off') = (address is null));

alter table app.space_members
  add column alarms_off boolean not null default false, -- only ever true for a child
  add constraint alarms_off_is_for_children check (not alarms_off or role = 'child');

-- as in 0012, without phones that stay quiet, and with the children for whom no SOS rings
create or replace function app.rules_of(p_space uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('rev', s.rules_rev, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.user_id, 'sharing', m.sharing_at is not null,
      'pausedUntil', floor(extract(epoch from m.paused_until) * 1000),
      'name', u.display_name, 'role', m.role, 'quiet', m.alarms_off,
      'phones', array(select p.address from app.push_phones p where p.user_id = m.user_id and p.address is not null order by p.at desc limit 5)))
      from app.space_members m join app.users u on u.id = m.user_id where m.space_id = s.id), '[]'))
    from app.spaces s where s.id = p_space
$$;

drop function app.set_phone(bytea, text);
create function app.set_phone(p_token_hash bytea, p_address text, p_alarm text) returns table (space uuid, rules jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_session uuid;
begin
  select s.id into v_session from app.sessions s where s.token_hash = p_token_hash and s.user_id = app.uid() and s.revoked_at is null for update;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  update app.push_phones p set alarm = p_alarm where p.session_id = v_session and p.address is not distinct from p_address;
  if not found then
    -- the same phone may have been someone else's before
    delete from app.push_phones p where p.session_id = v_session or p.address = p_address;
    insert into app.push_phones (session_id, user_id, address, alarm) values (v_session, app.uid(), p_address, p_alarm);
  end if;
  return query select m.space_id, app.rules_of(m.space_id) from app.space_members m where m.user_id = app.uid();
end $$;

-- How the best phone of someone in the caller's families would ring; null: no phone has said so yet
create function app.alarm_of(p_user uuid) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select p.alarm from app.push_phones p
   where p.user_id = p_user and (p_user = app.uid() or app.shares_space(p_user))
   order by array_position(array['loud', 'sound', 'off'], p.alarm) limit 1
$$;

create function app.child_alarms(p_space uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space);
begin
  if v_me.role not in ('owner', 'guardian') or p_on is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.space_members set alarms_off = not p_on where space_id = p_space and user_id = p_user and role = 'child';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.audit(v_me.user_id, p_space, 'sos.child_alarms', jsonb_build_object('person', p_user, 'on', p_on));
end $$;

revoke execute on function app.set_phone(bytea, text, text), app.alarm_of(uuid), app.child_alarms(uuid, uuid, boolean) from public;
grant execute on function app.set_phone(bytea, text, text), app.alarm_of(uuid), app.child_alarms(uuid, uuid, boolean) to app_user;
