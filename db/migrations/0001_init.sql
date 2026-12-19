-- Zia 0001: accounts, sessions, spaces, members, invites, audit log.
-- Every family row hangs off a space. The API connects as a login role that is a member of
-- app_user; row-level security reads the signed-in user from app.user_id, which the API sets
-- for each transaction (set_config(..., true)). Sign-in, sessions and invites go through the
-- SECURITY DEFINER functions below, so app_user never reads email codes or session hashes.

create schema if not exists app;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end $$;

-- the signed-in user for this transaction, or null
create function app.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create table app.users (
  id                uuid primary key default gen_random_uuid(),
  email             text not null check (email = lower(email) and length(email) between 3 and 254),
  email_verified_at timestamptz,
  display_name      text check (length(display_name) between 1 and 60),
  avatar            text check (avatar ~ '^(pal|hobby):[a-z0-9-]{1,32}$'),
  created_at        timestamptz not null default now()
);
create unique index users_email_key on app.users (email);

create table app.email_codes (
  id          uuid primary key default gen_random_uuid(),
  email       text not null,
  code_hash   bytea not null,
  ip_hash     bytea,
  attempts    int not null default 0,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index email_codes_email_idx on app.email_codes (email, created_at desc);
create index email_codes_ip_idx on app.email_codes (ip_hash, created_at desc);

create table app.sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references app.users (id) on delete cascade,
  token_hash   bytea not null unique,
  device       text check (length(device) <= 80),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz
);
create index sessions_user_idx on app.sessions (user_id);

create type app.member_role as enum ('owner', 'guardian', 'adult', 'child');

create table app.spaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 40),
  owner_id   uuid not null references app.users (id),
  plan       text not null default 'free' check (plan in ('free', 'plus')),
  created_at timestamptz not null default now()
);
create index spaces_owner_idx on app.spaces (owner_id);

create table app.space_members (
  space_id    uuid not null references app.spaces (id) on delete cascade,
  user_id     uuid not null references app.users (id) on delete cascade,
  role        app.member_role not null,
  guardian_id uuid references app.users (id),
  joined_at   timestamptz not null default now(),
  consent_at  timestamptz not null,
  primary key (space_id, user_id),
  check (role <> 'child' or guardian_id is not null)
);
create index space_members_user_idx on app.space_members (user_id);

create table app.invites (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references app.spaces (id) on delete cascade,
  code_hash  bytea not null unique,
  role       app.member_role not null check (role <> 'owner'),
  created_by uuid not null references app.users (id),
  uses_left  int not null check (uses_left between 0 and 20),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index invites_space_idx on app.invites (space_id);

create table app.invite_attempts (
  user_id uuid not null references app.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index invite_attempts_idx on app.invite_attempts (user_id, at desc);

-- append-only, hash-chained
create table app.audit_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor_id  uuid,
  space_id  uuid,
  action    text not null,
  detail    jsonb not null default '{}',
  prev_hash bytea,
  hash      bytea not null
);

create function app.audit(p_actor uuid, p_space uuid, p_action text, p_detail jsonb default '{}')
returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v_prev bytea; v_at timestamptz := clock_timestamp();
begin
  perform pg_advisory_xact_lock(hashtext('app.audit_log'));
  select hash into v_prev from app.audit_log order by id desc limit 1;
  insert into app.audit_log (at, actor_id, space_id, action, detail, prev_hash, hash)
  values (v_at, p_actor, p_space, p_action, p_detail, v_prev,
          sha256(coalesce(v_prev, '\x'::bytea) || convert_to(
            concat_ws('|', v_at::text, p_actor::text, p_space::text, p_action, p_detail::text), 'UTF8')));
end $$;

create function app.audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_no_change before update or delete on app.audit_log
  for each row execute function app.audit_log_immutable();

-- ---------- membership helpers (security definer, so policies do not recurse) ----------
create function app.is_member(p_space uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.space_members where space_id = p_space and user_id = app.uid())
$$;

create function app.role_in(p_space uuid) returns app.member_role
language sql stable security definer set search_path = app, pg_temp as $$
  select role from app.space_members where space_id = p_space and user_id = app.uid()
$$;

create function app.shares_space(p_user uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (
    select 1 from app.space_members a join app.space_members b using (space_id)
    where a.user_id = app.uid() and b.user_id = p_user)
$$;

-- ---------- row-level security ----------
alter table app.users enable row level security;
alter table app.spaces enable row level security;
alter table app.space_members enable row level security;
alter table app.invites enable row level security;
alter table app.email_codes enable row level security;
alter table app.sessions enable row level security;
alter table app.invite_attempts enable row level security;
alter table app.audit_log enable row level security;

create policy users_read on app.users for select to app_user
  using (id = app.uid() or app.shares_space(id));
create policy users_update_self on app.users for update to app_user
  using (id = app.uid()) with check (id = app.uid());

create policy spaces_read on app.spaces for select to app_user
  using (app.is_member(id));
create policy spaces_rename on app.spaces for update to app_user
  using (app.role_in(id) = 'owner') with check (app.role_in(id) = 'owner');

create policy members_read on app.space_members for select to app_user
  using (app.is_member(space_id));

create policy invites_read on app.invites for select to app_user
  using (app.role_in(space_id) in ('owner', 'guardian'));
create policy invites_revoke on app.invites for delete to app_user
  using (app.role_in(space_id) in ('owner', 'guardian'));

-- Row security binds app_user. The SECURITY DEFINER functions below run as the table owner,
-- which is not bound, so they can do the narrow checked work that app_user cannot.

grant usage on schema app to app_user;
grant select, update (display_name, avatar) on app.users to app_user;
grant select, update (name) on app.spaces to app_user;
grant select on app.space_members to app_user;
grant select, delete on app.invites to app_user;
grant execute on function app.uid(), app.is_member(uuid), app.role_in(uuid), app.shares_space(uuid) to app_user;
revoke execute on function app.audit(uuid, uuid, text, jsonb) from public;

-- ---------- sign-in ----------
-- The API sends HMAC-SHA256(pepper, code) and SHA-256(session token), never the raw values.

create function app.auth_issue_code(p_email text, p_code_hash bytea, p_ip_hash bytea)
returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v_email text := lower(btrim(p_email));
begin
  if (select count(*) from app.email_codes where email = v_email and created_at > now() - interval '1 hour') >= 5
     or (p_ip_hash is not null and
         (select count(*) from app.email_codes where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 20)
  then
    return 'rate_limited';
  end if;
  update app.email_codes set consumed_at = now() where email = v_email and consumed_at is null;
  insert into app.email_codes (email, code_hash, ip_hash, expires_at)
  values (v_email, p_code_hash, p_ip_hash, now() + interval '10 minutes');
  delete from app.email_codes where created_at < now() - interval '1 day';
  return 'sent';
end $$;

-- returns the new session's user, or a reason in status
create function app.auth_verify_code(p_email text, p_code_hash bytea, p_token_hash bytea, p_device text)
returns table (status text, user_id uuid, is_new boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_email text := lower(btrim(p_email)); v_code app.email_codes; v_user uuid; v_new boolean := false;
begin
  select * into v_code from app.email_codes
   where email = v_email and consumed_at is null and expires_at > now()
   order by created_at desc limit 1 for update;
  if not found then return query select 'expired'::text, null::uuid, false; return; end if;
  if v_code.attempts >= 5 then return query select 'locked'::text, null::uuid, false; return; end if;
  if v_code.code_hash <> p_code_hash then
    update app.email_codes set attempts = attempts + 1 where id = v_code.id;
    return query select 'wrong_code'::text, null::uuid, false; return;
  end if;
  update app.email_codes set consumed_at = now() where id = v_code.id;
  select id into v_user from app.users where email = v_email;
  if v_user is null then
    insert into app.users (email, email_verified_at) values (v_email, now()) returning id into v_user;
    v_new := true;
  else
    update app.users set email_verified_at = coalesce(email_verified_at, now()) where id = v_user;
  end if;
  insert into app.sessions (user_id, token_hash, device, expires_at)
  values (v_user, p_token_hash, left(p_device, 80), now() + interval '30 days');
  perform app.audit(v_user, null, 'auth.sign_in', jsonb_build_object('new_user', v_new));
  return query select 'ok'::text, v_user, v_new;
end $$;

-- the user behind a session token, sliding the last-seen time at most once an hour
create function app.session_user(p_token_hash bytea) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.sessions;
begin
  select * into v_s from app.sessions
   where token_hash = p_token_hash and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  if v_s.last_seen_at < now() - interval '1 hour' then
    update app.sessions set last_seen_at = now(), expires_at = greatest(expires_at, now() + interval '30 days')
     where id = v_s.id;
  end if;
  return v_s.user_id;
end $$;

create function app.auth_sign_out(p_token_hash bytea) returns void
language sql security definer set search_path = app, pg_temp as $$
  update app.sessions set revoked_at = now() where token_hash = p_token_hash and revoked_at is null
$$;

-- ---------- spaces and invites (act as app.uid()) ----------
create function app.create_space(p_name text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_space uuid;
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  -- one free owned space per user; more need a plan (subscriptions arrive with Stripe)
  if exists (select 1 from app.spaces where owner_id = v_me) then
    raise exception 'plan_required' using errcode = 'P0001';
  end if;
  insert into app.spaces (name, owner_id) values (btrim(p_name), v_me) returning id into v_space;
  insert into app.space_members (space_id, user_id, role, consent_at) values (v_space, v_me, 'owner', now());
  perform app.audit(v_me, v_space, 'space.create');
  return v_space;
end $$;

create function app.create_invite(p_space uuid, p_code_hash bytea, p_role app.member_role, p_uses int)
returns timestamptz language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_role app.member_role; v_exp timestamptz := now() + interval '7 days';
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select role into v_role from app.space_members where space_id = p_space and user_id = v_me;
  if v_role is null or v_role not in ('owner', 'guardian') then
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

-- the space joined, or null for an unknown, used-up or expired code
create function app.accept_invite(p_code_hash bytea) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_inv app.invites;
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if (select count(*) from app.invite_attempts where user_id = v_me and at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select * into v_inv from app.invites
   where code_hash = p_code_hash and expires_at > now() and uses_left > 0 for update;
  if not found then
    -- recorded, not raised: an exception would roll back the attempt and defeat the limit
    insert into app.invite_attempts (user_id) values (v_me);
    return null;
  end if;
  if exists (select 1 from app.space_members where space_id = v_inv.space_id and user_id = v_me) then
    return v_inv.space_id;
  end if;
  insert into app.space_members (space_id, user_id, role, guardian_id, consent_at)
  values (v_inv.space_id, v_me, v_inv.role, case when v_inv.role = 'child' then v_inv.created_by end, now());
  update app.invites set uses_left = uses_left - 1 where id = v_inv.id;
  perform app.audit(v_me, v_inv.space_id, 'invite.accept', jsonb_build_object('role', v_inv.role));
  return v_inv.space_id;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function
  app.uid(), app.is_member(uuid), app.role_in(uuid), app.shares_space(uuid),
  app.auth_issue_code(text, bytea, bytea), app.auth_verify_code(text, bytea, bytea, text),
  app.session_user(bytea), app.auth_sign_out(bytea),
  app.create_space(text), app.create_invite(uuid, bytea, app.member_role, int), app.accept_invite(bytea)
to app_user;
