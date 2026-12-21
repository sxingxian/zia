-- Zia 0002: the server-side cache of 3D map packs.
-- Packs are built monthly in sxingxian/zia-maps and published as GitHub Releases. The API
-- copies a country into R2 the first time a phone asks for it and serves it from there.
-- This table records which version is current, how much of it sits in R2, and when it was
-- last asked for, so the least-used countries can be dropped to stay under R2's free 10 GB.
-- No family data here. app_user can't touch the table directly, only through the functions.

create table app.map_packs (
  country    text primary key check (country ~ '^[A-Z]{2}$'),
  version    text not null check (version ~ '^\d{4}\.\d{2}\.\d{2}-\d+$'),
  checked_at timestamptz not null default now(), -- last time we asked GitHub for a newer version
  bytes      bigint not null default 0 check (bytes >= 0), -- bytes of this version now in R2
  last_used  timestamptz not null default now()
);
alter table app.map_packs enable row level security;

create function app.map_require_user() returns void
language plpgsql stable as $$
begin
  if app.uid() is null then raise exception 'not_signed_in'; end if;
end $$;

-- the current version, marking the country as used (at most one write per country per hour)
create function app.map_pack_get(p_country text)
returns table (version text, checked_at timestamptz, bytes bigint)
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  update app.map_packs m set last_used = now()
   where m.country = p_country and m.last_used < now() - interval '1 hour';
  return query select m.version, m.checked_at, m.bytes from app.map_packs m where m.country = p_country;
end $$;

-- record the newest version found on GitHub; returns the old version if it changed (to delete from R2)
create function app.map_pack_set_version(p_country text, p_version text)
returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v_old text;
begin
  perform app.map_require_user();
  select version into v_old from app.map_packs where country = p_country for update;
  insert into app.map_packs (country, version) values (p_country, p_version)
  on conflict (country) do update
    set checked_at = now(),
        version = excluded.version,
        bytes = case when app.map_packs.version = excluded.version then app.map_packs.bytes else 0 end;
  return case when v_old is distinct from p_version then v_old end;
end $$;

-- a file of this version was copied into R2
create function app.map_pack_add_bytes(p_country text, p_version text, p_bytes bigint)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  if p_bytes < 0 or p_bytes > 4294967296 then raise exception 'forbidden'; end if;
  update app.map_packs set bytes = bytes + p_bytes where country = p_country and version = p_version;
end $$;

-- least-recently-used countries to drop from R2 until the total fits under p_limit.
-- Marks them empty here; the caller deletes their files. p_keep (the country being filled) stays.
create function app.map_pack_evict(p_limit bigint, p_keep text)
returns table (country text, version text)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_total bigint; r record;
begin
  perform app.map_require_user();
  perform pg_advisory_xact_lock(hashtext('app.map_pack_evict'));
  select coalesce(sum(m.bytes), 0) into v_total from app.map_packs m;
  for r in select m.country, m.version, m.bytes from app.map_packs m
            where m.bytes > 0 and m.country <> p_keep order by m.last_used loop
    exit when v_total <= p_limit;
    update app.map_packs m set bytes = 0 where m.country = r.country;
    v_total := v_total - r.bytes;
    country := r.country; version := r.version;
    return next;
  end loop;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function
  app.map_pack_get(text), app.map_pack_set_version(text, text),
  app.map_pack_add_bytes(text, text, bigint), app.map_pack_evict(bigint, text)
to app_user;
