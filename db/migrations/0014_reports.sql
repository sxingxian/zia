-- Zia 0014: messages that someone reported, for the admins of Zia. The chat itself is not here but in the live room
-- of each family (apps/api/src/things.ts); only what is reported is copied, and only for 90 days.

create table app.reports (
  id        uuid primary key default gen_random_uuid(),
  space_id  uuid not null references app.spaces (id) on delete cascade,
  message   uuid not null,
  about     uuid not null references app.users (id) on delete cascade, -- who wrote it
  by_user   uuid not null references app.users (id) on delete cascade, -- who reported it
  text      text not null check (length(text) between 1 and 4000),
  said_at   timestamptz not null,
  at        timestamptz not null default now(),
  done_at   timestamptz,
  unique (message, by_user)
);
create index reports_open on app.reports (at) where done_at is null;
create index reports_about on app.reports (about);
create index reports_by on app.reports (by_user, at);
alter table app.reports enable row level security; -- no policy: families cannot read it

create function app.report_message(p_space uuid, p_message uuid, p_about uuid, p_text text, p_said_at bigint) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not app.is_member(p_space) or p_about = app.uid()
     or not exists (select 1 from app.space_members where space_id = p_space and user_id = p_about) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (select count(*) from app.reports where by_user = app.uid() and at > now() - interval '1 day') >= 20 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  delete from app.reports where at < now() - interval '90 days';
  insert into app.reports (space_id, message, about, by_user, text, said_at)
  values (p_space, p_message, p_about, app.uid(), p_text, to_timestamp(p_said_at / 1000.0))
  on conflict (message, by_user) do nothing; -- pressing twice is one report
end $$;
revoke execute on function app.report_message(uuid, uuid, uuid, text, bigint) from public;
grant execute on function app.report_message(uuid, uuid, uuid, text, bigint) to app_user;
