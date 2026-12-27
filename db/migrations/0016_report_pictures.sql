-- Zia 0016: a report can also be about a photo (a moment) or a drawing (a note). As with a message, only what is reported
-- is copied here, and only for 90 days. Neither needs words with it.

alter table app.reports add column picture bytea check (length(picture) <= 600000);
alter table app.reports add column drawing text check (length(drawing) <= 100000); -- its strokes, as JSON
alter table app.reports drop constraint reports_text_check;
alter table app.reports add constraint reports_text_check check (length(text) <= 4000 and (length(text) > 0 or picture is not null or drawing is not null));

drop function app.report_message(uuid, uuid, uuid, text, bigint);
create function app.report_message(p_space uuid, p_message uuid, p_about uuid, p_text text, p_said_at bigint, p_picture bytea, p_drawing text) returns void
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
  insert into app.reports (space_id, message, about, by_user, text, said_at, picture, drawing)
  values (p_space, p_message, p_about, app.uid(), p_text, to_timestamp(p_said_at / 1000.0), p_picture, p_drawing)
  on conflict (message, by_user) do nothing; -- pressing twice is one report
end $$;
revoke execute on function app.report_message(uuid, uuid, uuid, text, bigint, bytea, text) from public;
grant execute on function app.report_message(uuid, uuid, uuid, text, bigint, bytea, text) to app_user;
