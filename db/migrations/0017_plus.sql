-- Zia 0017: Zia Plus, for people who want more than one space of their own. It is bought in Google Play; our server asks
-- Google what a purchase is worth (apps/api/src/plus.ts) and keeps only the answer. When it ends nobody loses
-- anything: all spaces stay as they are, only a new one is not possible.

alter table app.spaces drop column plan; -- never used: it is the person who has Zia Plus, not a space

create table app.plus (
  user_id    uuid primary key references app.users (id) on delete cascade,
  token_hash bytea not null unique, -- one purchase is good for one person
  iv         bytea not null,        -- Google's name for the purchase, sealed like the keys of 0006, to ask again
  sealed     bytea not null check (octet_length(sealed) <= 2100),
  state      text not null check (state in ('pending', 'on', 'unpaid', 'ended')),
  until      timestamptz,           -- paid until then; with 'unpaid' the time Google still gives, or gave
  renews     boolean not null,
  told       boolean not null,      -- Google knows that we have it. Without that it gives the money back after 3 days
  checked_at timestamptz not null default now()
);
create index plus_open on app.plus (checked_at) where state <> 'ended';
alter table app.plus enable row level security; -- no policy: only the functions below

create function app.has_plus(p_user uuid) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select exists (select 1 from app.plus where user_id = p_user and state in ('on', 'unpaid') and until > now())
$$;

create function app.my_plus() returns table (state text, until timestamptz, renews boolean, checked_at timestamptz, iv bytea, sealed bytea)
language sql stable security definer set search_path = app, pg_temp as $$
  select p.state, p.until, p.renews, p.checked_at, p.iv, p.sealed from app.plus p where p.user_id = app.uid()
$$;

create function app.save_plus(p_token_hash bytea, p_iv bytea, p_sealed bytea, p_state text, p_until timestamptz, p_renews boolean, p_told boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_was app.plus;
begin
  perform 1 from app.users where id = v_me for update;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if exists (select 1 from app.plus where token_hash = p_token_hash and user_id <> v_me) then raise exception 'not_yours' using errcode = 'P0001'; end if;
  select * into v_was from app.plus where user_id = v_me;
  -- an old purchase that comes late does not end a newer one
  if v_was.token_hash <> p_token_hash and app.has_plus(v_me) and p_state <> 'on' then return; end if;
  insert into app.plus (user_id, token_hash, iv, sealed, state, until, renews, told) values (v_me, p_token_hash, p_iv, p_sealed, p_state, p_until, p_renews, p_told)
  on conflict (user_id) do update set token_hash = excluded.token_hash, iv = excluded.iv, sealed = excluded.sealed, state = excluded.state,
    until = excluded.until, renews = excluded.renews, told = excluded.told, checked_at = now();
  if v_was.state is distinct from p_state then perform app.audit(v_me, null, 'plus.' || p_state); end if;
end $$;

-- Purchases to ask Google about again, by the clock: what ran out may have been renewed, or a payment gone through
create function app.plus_due(p_limit int) returns table (user_id uuid, until timestamptz, iv bytea, sealed bytea)
language sql stable security definer set search_path = app, pg_temp as $$
  select user_id, until, iv, sealed from app.plus
   where state <> 'ended' and checked_at < now() - interval '1 hour' and (until < now() or not told or state in ('pending', 'unpaid'))
   order by random() limit least(p_limit, 200) -- so that some that fail each time never hold up the others
$$;

-- as in 0001, with up to ten for those with Zia Plus
create or replace function app.create_space(p_name text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_space uuid; v_own int;
begin
  perform 1 from app.users where id = v_me for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select count(*) into v_own from app.spaces where owner_id = v_me;
  if v_own >= 10 then raise exception 'too_many_spaces' using errcode = 'P0001'; end if;
  if v_own >= 1 and not app.has_plus(v_me) then raise exception 'plan_required' using errcode = 'P0001'; end if;
  insert into app.spaces (name, owner_id) values (btrim(p_name), v_me) returning id into v_space;
  insert into app.space_members (space_id, user_id, role, consent_at) values (v_space, v_me, 'owner', now());
  perform app.audit(v_me, v_space, 'space.create');
  return v_space;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.my_plus(), app.save_plus(bytea, bytea, bytea, text, timestamptz, boolean, boolean), app.plus_due(int) to app_user;

-- the key for Google Play is longer than the others (0006)
alter table app.service_keys drop constraint service_keys_sealed_check;
alter table app.service_keys add constraint service_keys_sealed_check check (octet_length(sealed) between 17 and 4000);
