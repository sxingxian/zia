-- Zia 0003: keep the R2 map cache under its limit one file at a time.
-- 0002 dropped whole countries. Indonesia alone (13.6 GB) is bigger than R2's free 10 GB, so a
-- busy country could overflow it. Now every cached file is recorded with when it was last served,
-- and the least recently served files go first, whatever country they belong to.
-- No family data here. app_user can't touch the table directly, only through the functions.

create table app.map_files (
  country   text not null references app.map_packs (country) on delete cascade,
  version   text not null,
  file      text not null check (file ~ '^[a-z0-9_.-]{1,80}$'),
  bytes     bigint not null check (bytes between 0 and 4294967296),
  last_used timestamptz not null default now(),
  primary key (country, version, file)
);
create index map_files_last_used on app.map_files (last_used);
alter table app.map_files enable row level security;

-- per-country byte counts now live in map_files
drop function app.map_pack_get(text);
drop function app.map_pack_add_bytes(text, text, bigint);
drop function app.map_pack_evict(bigint, text);
alter table app.map_packs drop column bytes;

create function app.map_pack_get(p_country text)
returns table (version text, checked_at timestamptz)
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  return query select m.version, m.checked_at from app.map_packs m where m.country = p_country;
end $$;

-- record the newest version found on GitHub; returns the old version if it changed (to delete from R2)
create or replace function app.map_pack_set_version(p_country text, p_version text)
returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v_old text;
begin
  perform app.map_require_user();
  select version into v_old from app.map_packs where country = p_country for update;
  insert into app.map_packs (country, version) values (p_country, p_version)
  on conflict (country) do update set checked_at = now(), version = excluded.version;
  if v_old is distinct from p_version then
    delete from app.map_files where country = p_country and version = v_old;
    return v_old;
  end if;
  return null;
end $$;

-- a file of the current version was copied into R2 (a second copy of the same file counts once)
create function app.map_file_add(p_country text, p_version text, p_file text, p_bytes bigint)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  insert into app.map_files (country, version, file, bytes)
  select p_country, p_version, p_file, p_bytes
   where exists (select 1 from app.map_packs m where m.country = p_country and m.version = p_version)
  on conflict (country, version, file) do update set bytes = excluded.bytes, last_used = now();
end $$;

-- a cached file was served (at most one write per file per hour)
create function app.map_file_touch(p_country text, p_version text, p_file text)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  update app.map_files f set last_used = now()
   where f.country = p_country and f.version = p_version and f.file = p_file
     and f.last_used < now() - interval '1 hour';
end $$;

-- least recently served files to drop until the total fits under p_limit. Forgets them here; the
-- caller deletes them from R2. The file just copied in (p_country, p_version, p_file) stays.
create function app.map_file_evict(p_limit bigint, p_country text, p_version text, p_file text)
returns table (country text, version text, file text)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_total bigint; r record;
begin
  perform app.map_require_user();
  perform pg_advisory_xact_lock(hashtext('app.map_file_evict'));
  select coalesce(sum(f.bytes), 0) into v_total from app.map_files f;
  if v_total <= p_limit then return; end if;
  for r in select f.country, f.version, f.file, f.bytes from app.map_files f
            where (f.country, f.version, f.file) <> (p_country, p_version, p_file)
            order by f.last_used loop
    exit when v_total <= p_limit;
    delete from app.map_files f where (f.country, f.version, f.file) = (r.country, r.version, r.file);
    v_total := v_total - r.bytes;
    country := r.country; version := r.version; file := r.file;
    return next;
  end loop;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function
  app.map_pack_get(text), app.map_pack_set_version(text, text),
  app.map_file_add(text, text, text, bigint), app.map_file_touch(text, text, text),
  app.map_file_evict(bigint, text, text, text)
to app_user;
