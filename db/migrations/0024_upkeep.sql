-- Zia 0024: Zia has no timer. What is due every few hours is done while someone uses it: the first request after six
-- hours is told so, and only that one (upkeep in apps/api/src/app.ts).
create table app.upkeep (
  one  boolean primary key default true check (one), -- one row
  at   timestamptz not null default now()
);
alter table app.upkeep enable row level security; -- no policies: only the function below touches it

create function app.upkeep_due() returns boolean
language sql security definer set search_path = app, pg_temp as $$
  insert into app.upkeep default values
  on conflict (one) do update set at = now() where upkeep.at < now() - interval '6 hours'
  returning true
$$;
revoke execute on function app.upkeep_due() from public;
-- tidy (0018) was called by the portal's own timer. It takes nothing and only deletes what is long over
grant execute on function app.upkeep_due(), app.tidy() to app_user;
