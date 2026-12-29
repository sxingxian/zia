-- Zia 0025: the privacy policy and the terms are edited in the admin portal. People agree to them, so every version
-- that was published stays, with the day it starts to apply; nothing here can change or delete one.

create table app.text_versions (
  name   text not null check (name in ('privacy', 'terms')), -- packages/shared/src/texts.ts
  n      int  not null check (n > 0),
  text   text not null check (length(text) between 1 and 60000),
  base   text not null, -- our own wording then (packages/shared/src/texts/), to show later what is new in it
  starts date not null,
  at     timestamptz not null default now(),
  primary key (name, n)
);
create table app.text_drafts (
  name text primary key check (name in ('privacy', 'terms')),
  text text not null check (length(text) between 1 and 60000),
  at   timestamptz not null default now()
);
alter table app.text_versions enable row level security;
alter table app.text_drafts enable row level security;
create policy text_versions_admin on app.text_versions for select to app_admin using (true);
create policy text_drafts_admin on app.text_drafts for select to app_admin using (true);

-- null throws the draft away
create function app.save_text_draft(p_name text, p_text text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p_text is null then delete from app.text_drafts where name = p_name; return; end if;
  insert into app.text_drafts (name, text) values (p_name, p_text) on conflict (name) do update set text = excluded.text, at = now();
end $$;

-- Publishes the draft, but only the very one that was looked at (p_mark, md5 of it). False: it is another one by now.
create function app.publish_text(p_name text, p_mark text, p_starts date, p_base text, p_by text) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_text text; v_n int; v_today date := (now() at time zone 'Asia/Singapore')::date;
begin
  if coalesce(p_by, '') = '' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_starts is null or p_starts < v_today or p_starts > v_today + 366 then raise exception 'bad_day' using errcode = '22023'; end if;
  delete from app.text_drafts where name = p_name and md5(text) = p_mark returning text into v_text;
  if not found then return false; end if;
  insert into app.text_versions (name, n, text, base, starts)
  select p_name, coalesce(max(n), 0) + 1, v_text, p_base, p_starts from app.text_versions where name = p_name
  returning n into v_n;
  perform app.audit(null, null, 'text_published', jsonb_build_object('name', p_name, 'n', v_n, 'starts', p_starts, 'by', p_by));
  return true;
end $$;

-- For the website: the newest version that applies today, and a newer one that is announced
create function app.site_text(p_name text) returns table (text text, starts text, now boolean)
language sql stable security definer set search_path = app, pg_temp as $$
  with v as (select t.n, t.text, t.starts, t.starts <= (now() at time zone 'Asia/Singapore')::date as applies from app.text_versions t where t.name = p_name),
       c as (select coalesce(max(n), 0) as n from v where applies)
  select v.text, v.starts::text, v.applies from v, c
   where v.n = c.n or v.n = (select max(x.n) from v x where not x.applies and x.n > c.n)
$$;

create or replace function app.admin_history(p_limit int) returns table (at timestamptz, action text, name text, by text)
language sql stable security definer set search_path = app, pg_temp as $$
  select at, action, detail->>'name', detail->>'by' from app.audit_log
   where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off', 'report_kept', 'report_removed', 'account_closed', 'account_opened', 'text_published') order by id desc limit least(p_limit, 200)
$$;
drop index app.audit_log_admin;
create index audit_log_admin on app.audit_log (id) where action in ('key_added', 'key_replaced', 'key_works', 'key_refused', 'bus_on', 'bus_off', 'report_kept', 'report_removed', 'account_closed', 'account_opened', 'text_published');

revoke execute on function app.save_text_draft(text, text), app.publish_text(text, text, date, text, text), app.site_text(text) from public;
grant select on app.text_versions, app.text_drafts to app_admin;
grant execute on function app.save_text_draft(text, text), app.publish_text(text, text, date, text, text) to app_admin;
grant execute on function app.site_text(text) to app_user;
