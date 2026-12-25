-- Zia 0006: keys for outside services (bus times, email, map updates), added in the admin portal.
-- They are encrypted before they get here (apps/api/src/keys.ts) with a secret that only the two Workers have, so a
-- copy of this database opens none of them. The portal connects as a member of app_admin, which can add a key and
-- see which ones there are, but reads neither a key nor anything about a family.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_admin') then
    create role app_admin nologin;
  end if;
end $$;

create table app.service_keys (
  name       text primary key check (name ~ '^[a-z]{2,20}$'),
  version    int not null default 1,
  iv         bytea not null check (octet_length(iv) = 12),
  sealed     bytea not null check (octet_length(sealed) between 17 and 400),
  ends       text not null check (length(ends) = 4),
  added_at   timestamptz not null default now(),
  refused_at timestamptz -- since when the service does not take it
);
alter table app.service_keys enable row level security;
create policy service_keys_admin on app.service_keys for select to app_admin using (true);

create function app.save_service_key(p_name text, p_iv bytea, p_sealed bytea, p_ends text, p_by text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_version int;
begin
  if coalesce(p_by, '') = '' then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into app.service_keys (name, iv, sealed, ends) values (p_name, p_iv, p_sealed, p_ends)
  on conflict (name) do update set version = service_keys.version + 1, iv = excluded.iv, sealed = excluded.sealed,
    ends = excluded.ends, added_at = now(), refused_at = null
  returning version into v_version;
  perform app.audit(null, null, case v_version when 1 then 'key_added' else 'key_replaced' end,
    jsonb_build_object('name', p_name, 'ends', p_ends, 'by', p_by));
end $$;

create function app.service_key(p_name text) returns table (version int, iv bytea, sealed bytea, refused boolean)
language sql stable security definer set search_path = app, pg_temp as $$
  select version, iv, sealed, refused_at is not null from app.service_keys where name = p_name
$$;

-- The API noticed that a service takes a key, or no longer does. Written down only when that changes.
create function app.service_key_works(p_name text, p_version int, p_works boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.service_keys set refused_at = case when p_works then null else now() end
    where name = p_name and version = p_version and (refused_at is null) <> p_works;
  if found then
    perform app.audit(null, null, case when p_works then 'key_works' else 'key_refused' end, jsonb_build_object('name', p_name));
  end if;
end $$;

create function app.service_key_history(p_limit int) returns table (at timestamptz, action text, name text, by text)
language sql stable security definer set search_path = app, pg_temp as $$
  select at, action, detail->>'name', detail->>'by' from app.audit_log
   where action in ('key_added', 'key_replaced', 'key_works', 'key_refused') order by id desc limit least(p_limit, 200)
$$;
create index audit_log_keys on app.audit_log (id) where action in ('key_added', 'key_replaced', 'key_works', 'key_refused');

revoke execute on all functions in schema app from public;
grant usage on schema app to app_admin;
grant select (name, ends, added_at, refused_at) on app.service_keys to app_admin;
grant execute on function app.save_service_key(text, bytea, bytea, text, text), app.service_key_history(int) to app_admin;
grant execute on function app.service_key(text), app.service_key_works(text, int, boolean) to app_user;
