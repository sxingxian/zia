-- Zia 0027: map files are not copied into a store of ours any more. They pass through from their release, and
-- Cloudflare's own cache keeps what is asked for often. So nobody has to note which copies there are.

drop function app.map_file_evict(bigint, text, text, text);
drop function app.map_file_touch(text, text, text);
drop function app.map_file_add(text, text, text, bigint);
drop function app.map_pack_set_version(text, text);
drop table app.map_files;

-- record the newest version found on GitHub
create function app.map_pack_set_version(p_country text, p_version text)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.map_require_user();
  insert into app.map_packs (country, version) values (p_country, p_version)
  on conflict (country) do update set checked_at = now(), version = excluded.version;
end $$;

revoke execute on function app.map_pack_set_version(text, text) from public;
grant execute on function app.map_pack_set_version(text, text) to app_user;
