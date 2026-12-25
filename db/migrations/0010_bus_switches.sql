-- Zia 0010: an admin can turn bus times off for a country, a state or a city, for every family.
-- Only places that are off have a row, so a new place is on. Who did it is only in the audit log.

create table app.bus_switches (
  place  text primary key check (place ~ '^[A-Z]{2}(\.[a-z-]{2,30}){0,2}$'), -- packages/shared/src/places.ts
  why    text not null check (why in ('off', 'timetable', 'service')), -- what families are told
  off_at timestamptz not null default now()
);
alter table app.bus_switches enable row level security;
create policy bus_switches_admin on app.bus_switches for select to app_admin using (true);

create function app.set_bus_switch(p_place text, p_on boolean, p_why text, p_by text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_by, '') = '' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_on then
    delete from app.bus_switches where place = p_place;
  else
    insert into app.bus_switches (place, why) values (p_place, p_why)
    on conflict (place) do update set why = excluded.why where bus_switches.why <> excluded.why;
  end if;
  if found then -- pressing twice is one change
    perform app.audit(null, null, case when p_on then 'bus_on' else 'bus_off' end, jsonb_build_object('name', p_place, 'by', p_by));
  end if;
end $$;

create function app.bus_switches_off() returns table (place text, why text)
language sql stable security definer set search_path = app, pg_temp as $$
  select place, why from app.bus_switches
$$;

-- What admins did, keys and switches together. service_key_history stays until no older portal runs.
create function app.admin_history(p_limit int) returns table (at timestamptz, action text, name text, by text)
language sql stable security definer set search_path = app, pg_temp as $$
  select at, action, detail->>'name', detail->>'by' from app.audit_log
   where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off') order by id desc limit least(p_limit, 200)
$$;
create index audit_log_admin on app.audit_log (id) where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off');

revoke execute on function app.set_bus_switch(text, boolean, text, text), app.bus_switches_off(), app.admin_history(int) from public;
grant select on app.bus_switches to app_admin;
grant execute on function app.set_bus_switch(text, boolean, text, text), app.admin_history(int) to app_admin;
grant execute on function app.bus_switches_off() to app_user;
