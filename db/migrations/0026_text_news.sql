-- Zia 0026: what is new in a version of the privacy policy or the terms, in a few words, so that the app can tell people.
-- Without them nobody is told: a small correction. The publish_text of 0025 stays, as the portal before this one uses it.

alter table app.text_versions add column news text check (length(news) between 1 and 400);

create function app.publish_text(p_name text, p_mark text, p_starts date, p_base text, p_by text, p_news text) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not app.publish_text(p_name, p_mark, p_starts, p_base, p_by) then return false; end if;
  update app.text_versions set news = nullif(btrim(p_news), '') where name = p_name and n = (select max(v.n) from app.text_versions v where v.name = p_name);
  return true;
end $$;

-- For the app, the same for everyone. A version that another one overtook before its day never applied, so nobody hears of it
create function app.text_news() returns table (name text, n int, starts text, now boolean, news text)
language sql stable security definer set search_path = app, pg_temp as $$
  select v.name, v.n, v.starts::text, v.starts <= (now() at time zone 'Asia/Singapore')::date, v.news from app.text_versions v
   where v.news is not null and not exists (select 1 from app.text_versions w where w.name = v.name and w.n > v.n and w.starts < v.starts)
   order by v.at desc, v.n desc limit 20
$$;

revoke execute on function app.publish_text(text, text, date, text, text, text), app.text_news() from public;
grant execute on function app.publish_text(text, text, date, text, text, text) to app_admin;
grant execute on function app.text_news() to app_user;
