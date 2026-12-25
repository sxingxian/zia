-- Zia 0011: Superior Niko (app.midnightpoetry.studio) may answer "Is Nora home yet?" for an adult who links it.
-- The adult makes a short code here and types it there; Superior Niko swaps it, once, for a token that can do three
-- things as that person: ask where people are, in words (apps/api/src/niko.ts), pause their own location, and end the
-- link. It is not a session: nothing else in the API takes it. A child can't link, and a link stops working if its
-- owner becomes a child in any family. No policies: only the functions below read or write the table.

create table app.niko_links (
  user_id         uuid primary key references app.users (id) on delete cascade,
  code_hash       bytea unique,
  code_expires_at timestamptz,
  token_hash      bytea unique,
  linked_at       timestamptz,
  hour            timestamptz, -- how often it asked in this hour
  asked           int not null default 0
);
alter table app.niko_links enable row level security;

-- grown up everywhere, and in a family at all
create function app.may_link(p_user uuid) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select coalesce(bool_and(role <> 'child'), false) from app.space_members where user_id = p_user
$$;

create function app.niko_code(p_code_hash bytea) returns timestamptz
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_until timestamptz := now() + interval '10 minutes';
begin
  if v_me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not app.may_link(v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into app.niko_links (user_id, code_hash, code_expires_at) values (v_me, p_code_hash, v_until)
  on conflict (user_id) do update set code_hash = excluded.code_hash, code_expires_at = excluded.code_expires_at;
  return v_until;
end $$;

-- Whether it worked. A new link replaces the old one. Nobody is signed in here and tries are not counted: a limit for
-- all would let anyone block everyone, and guessing one of 31^8 codes within its 10 minutes is hopeless.
create function app.niko_exchange(p_code_hash bytea, p_token_hash bytea) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_user uuid;
begin
  update app.niko_links set code_hash = null, code_expires_at = null, token_hash = p_token_hash, linked_at = now(), hour = null, asked = 0
   where code_hash = p_code_hash and code_expires_at > now() and app.may_link(user_id) returning user_id into v_user;
  if v_user is null then return false; end if;
  perform app.audit(v_user, null, 'niko.link');
  return true;
end $$;

-- whose token this is; null when it is nobody's, or no longer a grown-up's
create function app.niko_user(p_token_hash bytea) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_l app.niko_links;
begin
  update app.niko_links set asked = case when hour = date_trunc('hour', now()) then asked + 1 else 1 end, hour = date_trunc('hour', now())
   where token_hash = p_token_hash returning * into v_l;
  if not found or not app.may_link(v_l.user_id) then return null; end if;
  if v_l.asked > 120 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  return v_l.user_id;
end $$;

create function app.niko_link() returns table (linked_at timestamptz, may boolean)
language sql stable security definer set search_path = app, pg_temp as $$
  select (select l.linked_at from app.niko_links l where l.user_id = app.uid() and l.token_hash is not null), app.may_link(app.uid())
$$;

create function app.niko_end() returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from app.niko_links where user_id = app.uid() and token_hash is not null;
  if found then perform app.audit(app.uid(), null, 'niko.end'); end if;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.niko_code(bytea), app.niko_exchange(bytea, bytea), app.niko_user(bytea), app.niko_link(), app.niko_end() to app_user;
