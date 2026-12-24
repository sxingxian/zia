-- Zia 0005: own photos as markers. Small (256 x 256, at most 40 kB) and only for people you share a space with,
-- so they live here behind row-level security instead of in a file store.
-- A photo gets its name from its content, so phones can keep it and a new photo has a new name.

alter table app.users drop constraint users_avatar_check;
alter table app.users add constraint users_avatar_check
  check (avatar ~ '^((pal|hobby):[a-z0-9-]{1,32}|photo:[0-9a-f]{32})$');

create table app.photos (
  user_id uuid primary key references app.users (id) on delete cascade,
  name    text not null check (name ~ '^[0-9a-f]{32}$'),
  jpeg    bytea not null check (octet_length(jpeg) <= 40000),
  at      timestamptz not null default now()
);
create index photos_name on app.photos (name);
alter table app.photos enable row level security;
create policy photos_read on app.photos for select to app_user
  using (user_id = app.uid() or app.shares_space(user_id));
grant select on app.photos to app_user;

-- The API has checked that it is a plain 256 x 256 JPEG without hidden details (apps/api/src/jpeg.ts)
create function app.set_photo(p_jpeg bytea) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_name text := left(encode(sha256(p_jpeg), 'hex'), 32);
begin
  if app.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  insert into app.photos (user_id, name, jpeg) values (app.uid(), v_name, p_jpeg)
  on conflict (user_id) do update set name = excluded.name, jpeg = excluded.jpeg, at = now();
  update app.users set avatar = 'photo:' || v_name where id = app.uid();
  return 'photo:' || v_name;
end $$;

-- Choosing an animal or a hobby again deletes the photo
create function app.drop_photo() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from app.photos where user_id = new.id and 'photo:' || name is distinct from new.avatar;
  return null;
end $$;
create trigger users_drop_photo after update of avatar on app.users
  for each row when (old.avatar is distinct from new.avatar) execute function app.drop_photo();

revoke execute on all functions in schema app from public;
grant execute on function app.set_photo(bytea) to app_user;
