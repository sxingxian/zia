-- Zia 0023: signing in with a fingerprint, a face or the screen lock (passkeys). The phone keeps the secret half and
-- we keep the public one, so a copy of this table signs nobody in. The API checks what a phone signed
-- (apps/api/src/passkeys.ts) before it calls the functions here.

create table app.passkeys (
  id         bytea primary key check (octet_length(id) between 16 and 1023),
  user_id    uuid not null references app.users (id) on delete cascade,
  public_key bytea not null check (octet_length(public_key) between 32 and 2000),
  counter    bigint not null default 0,
  name       text not null check (length(name) between 1 and 60), -- of the phone it was made on
  created_at timestamptz not null default now(),
  used_at    timestamptz not null default now()
);
create index passkeys_user_idx on app.passkeys (user_id);
alter table app.passkeys enable row level security;
create policy passkeys_own on app.passkeys for select to app_user using (user_id = app.uid());
grant select on app.passkeys to app_user;

-- which passkey a sign-in belongs to: removing it ends that sign-in as well
alter table app.sessions add column passkey_id bytea references app.passkeys (id) on delete set null;
create index sessions_passkey_idx on app.sessions (passkey_id) where passkey_id is not null;

-- questions that were answered: each counts once. An answer is good for minutes only, so they are soon forgotten
create table app.passkey_answers (
  ask     bytea primary key check (octet_length(ask) = 32),
  at      timestamptz not null default now()
);
create index passkey_answers_at on app.passkey_answers (at);
alter table app.passkey_answers enable row level security;

create function app.first_answer(p_ask bytea) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from app.passkey_answers where at < now() - interval '1 hour';
  insert into app.passkey_answers (ask) values (p_ask) on conflict do nothing;
  return found;
end $$;

-- What the API needs to check an answer. Nobody is signed in yet. Whoever asks knows the id already, and learns no name.
create function app.passkey(p_id bytea) returns table (user_id uuid, public_key bytea, counter bigint)
language sql stable security definer set search_path = app, pg_temp as $$
  select k.user_id, k.public_key, k.counter from app.passkeys k where k.id = p_id
$$;

-- the one that a sign-in of the caller belongs to
create function app.passkey_of(p_token_hash bytea) returns setof bytea
language sql stable security definer set search_path = app, pg_temp as $$
  select s.passkey_id from app.sessions s where s.token_hash = p_token_hash and s.user_id = app.uid() and s.passkey_id is not null
$$;

-- after the check: a new sign-in, or the reason why not
create function app.auth_passkey(p_id bytea, p_counter bigint, p_ask bytea, p_token_hash bytea, p_device text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_user uuid;
begin
  if not app.first_answer(p_ask) then return 'expired'; end if;
  -- for share: as in 0018, closing an account waits for this sign-in and then ends it too
  select u.id into v_user from app.users u join app.passkeys k on k.user_id = u.id where k.id = p_id for share of u;
  if not found then return 'unknown'; end if;
  if exists (select 1 from app.users where id = v_user and blocked_at is not null) then return 'closed'; end if;
  -- a counter that does not go up means a copy; phones that share their passkeys always say 0
  update app.passkeys set counter = p_counter, used_at = now() where id = p_id and (counter < p_counter or (counter = 0 and p_counter = 0));
  if not found then return 'unknown'; end if;
  insert into app.sessions (user_id, token_hash, device, expires_at, passkey_id)
  values (v_user, p_token_hash, left(p_device, 80), now() + interval '30 days', p_id);
  perform app.audit(v_user, null, 'auth.sign_in', jsonb_build_object('passkey', true));
  return 'ok';
end $$;

-- acts as app.uid(), whose sign-in is p_token_hash
create function app.add_passkey(p_id bytea, p_public_key bytea, p_counter bigint, p_name text, p_ask bytea, p_token_hash bytea) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid();
begin
  perform 1 from app.users where id = v_me for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not app.first_answer(p_ask) then raise exception 'ask_over' using errcode = 'P0001'; end if;
  if (select count(*) from app.passkeys where user_id = v_me) >= 10 then raise exception 'too_many_passkeys' using errcode = 'P0001'; end if;
  insert into app.passkeys (id, user_id, public_key, counter, name) values (p_id, v_me, p_public_key, p_counter, left(btrim(p_name), 60));
  update app.sessions set passkey_id = p_id where token_hash = p_token_hash and user_id = v_me and revoked_at is null;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform app.audit(v_me, null, 'passkey.add');
end $$;

-- Takes one away and ends what was signed in with it, but not the sign-in that asks. Returns the hashes of those
-- sign-ins, for the live rooms.
create function app.remove_passkey(p_id bytea, p_token_hash bytea) returns table (token_hash bytea)
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.passkeys k where k.id = p_id and k.user_id = app.uid()) then return; end if;
  return query update app.sessions s set revoked_at = now()
    where s.passkey_id = p_id and s.revoked_at is null and s.token_hash <> p_token_hash returning s.token_hash;
  delete from app.push_phones p using app.sessions s where s.id = p.session_id and s.passkey_id = p_id and s.revoked_at is not null;
  delete from app.passkeys k where k.id = p_id;
  perform app.audit(app.uid(), null, 'passkey.remove');
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.passkey(bytea), app.passkey_of(bytea), app.auth_passkey(bytea, bigint, bytea, bytea, text), app.add_passkey(bytea, bytea, bigint, text, bytea, bytea), app.remove_passkey(bytea, bytea) to app_user;
