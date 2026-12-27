-- Zia 0012: what the live room of a family needs for an SOS (apps/api/src/sos.ts): everyone's name and role, and
-- where alarms for their phones go. The room gets them with the rules, so an SOS does not wait for this database.
-- The SOS itself, who answered it and the place are only in the room, never here.

-- An address is Expo's name for one app on one phone. Whoever has it could send that phone notifications, so it is
-- handled like a secret: no policies, and only the server reads it, through rules_of. It goes with the sign-in.
create table app.push_phones (
  session_id uuid primary key references app.sessions (id) on delete cascade,
  user_id    uuid not null references app.users (id) on delete cascade,
  address    text not null unique check (address ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  at         timestamptz not null default now()
);
create index push_phones_user on app.push_phones (user_id);
alter table app.push_phones enable row level security;

-- as in 0004, with name, role and the five newest phones
create or replace function app.rules_of(p_space uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('rev', s.rules_rev, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.user_id, 'sharing', m.sharing_at is not null,
      'pausedUntil', floor(extract(epoch from m.paused_until) * 1000),
      'name', u.display_name, 'role', m.role,
      'phones', array(select p.address from app.push_phones p where p.user_id = m.user_id order by p.at desc limit 5)))
      from app.space_members m join app.users u on u.id = m.user_id where m.space_id = s.id), '[]'))
    from app.spaces s where s.id = p_space
$$;

-- a new name, or a phone that comes or goes, is a change to the rules of every family of that person
create function app.bump_rules_of_person() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_person uuid;
begin
  if tg_table_name = 'users' then v_person := new.id; elsif tg_op = 'DELETE' then v_person := old.user_id; else v_person := new.user_id; end if;
  update app.spaces set rules_rev = rules_rev + 1 where id in (select space_id from app.space_members where user_id = v_person);
  return null;
end $$;
create trigger users_bump after update of display_name on app.users
  for each row when (old.display_name is distinct from new.display_name) execute function app.bump_rules_of_person();
create trigger push_phones_bump after insert or delete on app.push_phones
  for each row execute function app.bump_rules_of_person();

-- Where alarms for this sign-in go; null: nowhere, because notifications are off on that phone.
-- Returns every family of the caller with its rules, for their rooms.
create function app.set_phone(p_token_hash bytea, p_address text) returns table (space uuid, rules jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_session uuid;
begin
  select s.id into v_session from app.sessions s where s.token_hash = p_token_hash and s.user_id = app.uid() and s.revoked_at is null for update;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not exists (select 1 from app.push_phones p where p.session_id = v_session and p.address = p_address) then
    -- the same phone may have been someone else's before
    delete from app.push_phones p where p.session_id = v_session or p.address = p_address;
    if p_address is not null then insert into app.push_phones (session_id, user_id, address) values (v_session, app.uid(), p_address); end if;
  end if;
  return query select m.space_id, app.rules_of(m.space_id) from app.space_members m where m.user_id = app.uid();
end $$;

create or replace function app.auth_sign_out(p_token_hash bytea) returns void
language sql security definer set search_path = app, pg_temp as $$
  delete from app.push_phones where session_id in (select id from app.sessions where token_hash = p_token_hash);
  update app.sessions set revoked_at = now() where token_hash = p_token_hash and revoked_at is null
$$;

revoke execute on function app.set_phone(bytea, text), app.bump_rules_of_person() from public;
grant execute on function app.set_phone(bytea, text) to app_user;

-- rooms that are there already ask for names and roles at the next visit
update app.spaces set rules_rev = rules_rev + 1;
