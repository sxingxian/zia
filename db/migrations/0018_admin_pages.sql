-- Zia 0018: what the admin portal shows and decides besides keys and bus times: counts, the list of spaces, and
-- reports. Admins never get a place, a chat, a note or a photo from here, only what a family reported itself. The
-- messages are in the live room of each family, so removing one is asked of that room (apps/admin/src/index.ts).

alter table app.users add column blocked_at timestamptz; -- an admin closed this account
create index users_blocked on app.users (blocked_at) where blocked_at is not null;

-- as in 0007, but a closed account gets no new sign-in. Only someone who has the right code hears that it is closed.
create or replace function app.auth_verify_code(p_email text, p_code_hash bytea, p_token_hash bytea, p_device text)
returns table (status text, user_id uuid, is_new boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_email text := lower(btrim(p_email)); v_status text := app.use_code(v_email, p_code_hash, 'sign_in'); v_user uuid; v_new boolean := false;
begin
  if v_status <> 'ok' then return query select v_status, null::uuid, false; return; end if;
  -- for share: closing an account waits for this sign-in and then ends it too
  select id into v_user from app.users where email = v_email for share;
  if exists (select 1 from app.users where id = v_user and blocked_at is not null) then return query select 'closed'::text, null::uuid, false; return; end if;
  if v_user is null then
    insert into app.users (email, email_verified_at) values (v_email, now()) returning id into v_user;
    v_new := true;
  else
    update app.users set email_verified_at = now() where id = v_user and email_verified_at is null;
  end if;
  insert into app.sessions (user_id, token_hash, device, expires_at)
  values (v_user, p_token_hash, left(p_device, 80), now() + interval '30 days');
  perform app.audit(v_user, null, 'auth.sign_in', jsonb_build_object('new_user', v_new));
  return query select 'ok'::text, v_user, v_new;
end $$;

-- ---------- Overview and Spaces ----------

create function app.admin_counts() returns table (spaces int, active int, new_spaces int, people int, new_people int, plus int, reports int)
language sql stable security definer set search_path = app, pg_temp as $$
  select (select count(*) from app.spaces)::int,
         (select count(distinct m.space_id) from app.space_members m where exists (select 1 from app.sessions s where s.user_id = m.user_id and s.last_seen_at > now() - interval '7 days'))::int,
         (select count(*) from app.spaces where created_at > now() - interval '7 days')::int,
         (select count(*) from app.users)::int,
         (select count(*) from app.users where created_at > now() - interval '7 days')::int,
         (select count(*) from app.plus p where app.has_plus(p.user_id))::int,
         (select count(distinct message) from app.reports where done_at is null)::int
$$;

-- one row for each of the last days in Singapore, also those without a new space
create function app.admin_new_spaces(p_days int) returns table (day date, n int)
language sql stable security definer set search_path = app, pg_temp as $$
  select d::date, count(s.id)::int
    from generate_series((now() at time zone 'Asia/Singapore')::date - (least(p_days, 60) - 1), (now() at time zone 'Asia/Singapore')::date, interval '1 day') d
    left join app.spaces s on (s.created_at at time zone 'Asia/Singapore')::date = d::date
   group by 1 order by 1
$$;

-- Newest first. Words are looked for in names; an email address only finds its own person, so nobody can list them.
create function app.admin_spaces(p_find text, p_skip int, p_limit int) returns table (id uuid, name text, owner text, people int, plus boolean, started timestamptz, seen timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select s.id, s.name, u.display_name,
         (select count(*) from app.space_members m where m.space_id = s.id)::int, app.has_plus(s.owner_id), s.created_at,
         (select max(x.last_seen_at) from app.space_members m join app.sessions x on x.user_id = m.user_id where m.space_id = s.id)
    from app.spaces s join app.users u on u.id = s.owner_id
   where coalesce(btrim(p_find), '') = '' or strpos(lower(s.name), lower(btrim(p_find))) > 0 or strpos(lower(u.display_name), lower(btrim(p_find))) > 0
      or exists (select 1 from app.space_members m join app.users p on p.id = m.user_id where m.space_id = s.id and p.email = lower(btrim(p_find)))
   order by s.created_at desc, s.id offset greatest(p_skip, 0) limit least(p_limit, 100)
$$;
create index spaces_created on app.spaces (created_at desc);

-- ---------- Reports ----------

-- One row for each reported message, however many people reported it. The picture is asked for by itself.
create function app.admin_reports() returns table (message uuid, space_id uuid, space text, about uuid, name text, child boolean, by text, times int, text text, said_at timestamptz, at timestamptz, photo boolean, drawing text)
language sql stable security definer set search_path = app, pg_temp as $$
  select r.message, r.space_id, s.name, r.about, u.display_name,
         exists (select 1 from app.space_members m where m.space_id = r.space_id and m.user_id = r.about and m.role = 'child'),
         b.display_name, (select count(*) from app.reports n where n.message = r.message and n.done_at is null)::int,
         r.text, r.said_at, r.at, r.picture is not null, r.drawing
    from (select distinct on (message) * from app.reports where done_at is null order by message, at) r
    join app.spaces s on s.id = r.space_id join app.users u on u.id = r.about join app.users b on b.id = r.by_user
   order by r.at limit 50
$$;
create function app.admin_report_photo(p_message uuid) returns text -- hex
language sql stable security definer set search_path = app, pg_temp as $$
  select encode(picture, 'hex') from app.reports where message = p_message and picture is not null and done_at is null limit 1
$$;

-- What was decided, once. The history says that it was done and by whom, never about whom or what: it is never deleted.
create function app.decide_report(p_message uuid, p_what text, p_by text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_by, '') = '' or p_what not in ('report_kept', 'report_removed', 'account_closed') then raise exception 'forbidden' using errcode = '42501'; end if;
  -- the copy has done its work
  update app.reports set done_at = now(), text = '-', picture = null, drawing = null where message = p_message and done_at is null;
  if found then perform app.audit(null, null, p_what, jsonb_build_object('name', 'report', 'by', p_by)); end if;
end $$;

-- Closes the account of who wrote a reported message: signed out everywhere, no more notifications, no way back in.
-- Only while the report is open, so nobody can be closed without one. Twice is the same as once.
-- Returns every family of that person with its rules, for their live rooms.
create function app.close_account(p_message uuid) returns table (person uuid, space uuid, rules jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_who uuid;
begin
  select r.about into v_who from app.reports r where r.message = p_message and r.done_at is null limit 1;
  if not found then return; end if;
  update app.users u set blocked_at = coalesce(u.blocked_at, now()) where u.id = v_who;
  update app.sessions x set revoked_at = now() where x.user_id = v_who and x.revoked_at is null;
  delete from app.push_phones p where p.user_id = v_who;
  delete from app.niko_links l where l.user_id = v_who;
  delete from app.invites i where i.created_by = v_who;
  return query select v_who, m.space_id, app.rules_of(m.space_id) from app.space_members m where m.user_id = v_who;
end $$;

create function app.admin_closed() returns table (id uuid, name text, email text, at timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select id, display_name, email, blocked_at from app.users where blocked_at is not null order by blocked_at desc limit 100
$$;
create function app.open_account(p_user uuid, p_by text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_by, '') = '' then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.users set blocked_at = null where id = p_user and blocked_at is not null;
  if found then perform app.audit(null, null, 'account_opened', jsonb_build_object('name', 'account', 'by', p_by)); end if;
end $$;

-- Once a day, by the clock of the portal: reports older than 90 days, and sign-ins that ended a month ago
create function app.tidy() returns void
language sql security definer set search_path = app, pg_temp as $$
  delete from app.reports where at < now() - interval '90 days';
  delete from app.sessions where expires_at < now() - interval '30 days' or revoked_at < now() - interval '30 days'
$$;

create or replace function app.admin_history(p_limit int) returns table (at timestamptz, action text, name text, by text)
language sql stable security definer set search_path = app, pg_temp as $$
  select at, action, detail->>'name', detail->>'by' from app.audit_log
   where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off', 'report_kept', 'report_removed', 'account_closed', 'account_opened') order by id desc limit least(p_limit, 200)
$$;
drop index app.audit_log_admin;
create index audit_log_admin on app.audit_log (id) where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off', 'report_kept', 'report_removed', 'account_closed', 'account_opened');

revoke execute on all functions in schema app from public;
grant execute on function app.admin_counts(), app.admin_new_spaces(int), app.admin_spaces(text, int, int), app.admin_reports(), app.admin_report_photo(uuid),
  app.decide_report(uuid, text, text), app.close_account(uuid), app.admin_closed(), app.open_account(uuid, text), app.tidy() to app_admin;
