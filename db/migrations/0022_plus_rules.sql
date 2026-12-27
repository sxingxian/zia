-- Zia 0022: what Zia Plus means inside a space, and handing a space over.
-- The plan is that of the person who owns the space, for everyone in it: photos in full size where the owner allows
-- them, and a chat that is kept for 2 years instead of 6 months. When it ends, or when the space goes to someone
-- without it, nothing new is in full size any more, and what is there is left alone for 30 days (packages/shared: PLUS).
-- The live room is told until when, and looks at the clock by itself (apps/api/src/things.ts).

alter table app.spaces
  add column full_photos boolean not null default true, -- the owner's switch. It counts only with Zia Plus
  add column kept_until  timestamptz;                   -- handed over by someone with Zia Plus: old things stay until then

-- How long this person had Zia Plus, whatever became of the purchase
alter table app.plus add column paid_until timestamptz;
update app.plus set paid_until = until where state <> 'pending';
create function app.note_paid() returns trigger
language plpgsql set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' then new.paid_until := old.paid_until; end if;
  if new.state in ('on', 'unpaid') then new.paid_until := greatest(new.paid_until, new.until);
  elsif new.paid_until > now() then new.paid_until := now(); end if; -- given back
  return new;
end $$;
create trigger plus_paid before insert or update on app.plus for each row execute function app.note_paid();

-- Until when the owner's plan lets old things stay
create function app.keeps_until(p_user uuid) returns timestamptz
language sql stable set search_path = app, pg_temp as $$
  select paid_until + interval '30 days' from app.plus where user_id = p_user
$$;

-- Does the owner's plan count in the space? A day longer than paid, because Google renews at the last moment and we ask every few hours
create function app.plan_on(p_user uuid) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select exists (select 1 from app.plus where user_id = p_user and state in ('on', 'unpaid') and until > now() - interval '1 day')
$$;

-- What the rules hold otherwise is asked of the function as it was. This one only adds the plan.
alter function app.rules_of(uuid) rename to rules_before_plan;
create function app.rules_of(p_space uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select app.rules_before_plan(p_space) || jsonb_build_object('plan', jsonb_build_object(
    'plus', case when app.plan_on(s.owner_id) then (select floor(extract(epoch from p.until + interval '1 day') * 1000) from app.plus p where p.user_id = s.owner_id) end,
    'keep', floor(extract(epoch from greatest(app.keeps_until(s.owner_id), s.kept_until)) * 1000),
    'full', s.full_photos)) from app.spaces s where s.id = p_space
$$;

-- a purchase, a renewal or an end is a change to the rules of every space of that person
create function app.bump_rules_of_plan() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.spaces set rules_rev = rules_rev + 1 where owner_id = new.user_id;
  return null;
end $$;
create trigger plus_bump after insert or update of state, until on app.plus for each row execute function app.bump_rules_of_plan();
create function app.my_space_rules() returns table (space uuid, rules jsonb)
language sql stable security definer set search_path = app, pg_temp as $$
  select s.id, app.rules_of(s.id) from app.spaces s where s.owner_id = app.uid()
$$;

-- ---------- a new owner ----------

-- The owner asks one adult. Nothing changes until that person says yes.
create table app.handovers (
  space_id uuid primary key references app.spaces (id) on delete cascade,
  user_id  uuid not null references app.users (id) on delete cascade,
  at       timestamptz not null default now(),
  foreign key (space_id, user_id) references app.space_members (space_id, user_id) on delete cascade
);
create index handovers_user on app.handovers (user_id);
alter table app.handovers enable row level security;
create policy handovers_read on app.handovers for select to app_user using (user_id = app.uid() or exists (select 1 from app.spaces s where s.id = space_id and s.owner_id = app.uid()));
grant select on app.handovers to app_user;

-- However a space changes hands (here, or when its owner deletes the account): the plan of the one before stays for 30
-- days for what is there, and whoever was asked is asked no longer.
create function app.new_owner() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  new.kept_until := greatest(old.kept_until, least(app.keeps_until(old.owner_id), now() + interval '30 days'));
  new.rules_rev := new.rules_rev + 1;
  delete from app.handovers where space_id = old.id;
  return new;
end $$;
create trigger spaces_new_owner before update of owner_id on app.spaces for each row when (old.owner_id <> new.owner_id) execute function app.new_owner();

-- The caller's own space. An event (0020) is nobody else's: it ends by itself. Read this way because that column may come later.
create function app.own_space(p_space uuid) returns app.spaces
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces;
begin
  if app.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into v_s from app.spaces where id = p_space and owner_id = app.uid() for update;
  if not found or to_jsonb(v_s) ->> 'ends_at' is not null then raise exception 'forbidden' using errcode = '42501'; end if;
  return v_s;
end $$;

create function app.set_full_photos(p_space uuid, p_on boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.own_space(p_space);
  update app.spaces set full_photos = p_on, rules_rev = rules_rev + 1 where id = p_space and full_photos <> p_on;
end $$;

-- p_user null: asks nobody any more
create function app.offer_space(p_space uuid, p_user uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_s app.spaces := app.own_space(p_space);
begin
  delete from app.handovers where space_id = p_space;
  if p_user is null then return; end if;
  if p_user = v_s.owner_id or not exists (select 1 from app.space_members where space_id = p_space and user_id = p_user and role in ('guardian', 'adult')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into app.handovers (space_id, user_id) values (p_space, p_user);
  perform app.audit(v_s.owner_id, p_space, 'space.offer', jsonb_build_object('person', p_user));
end $$;

-- The person who was asked says yes or no. The owner before stays as a guardian. The same limits as for starting a space.
create function app.answer_offer(p_space uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_before uuid; v_own int;
begin
  perform 1 from app.users where id = v_me for update; -- one at a time
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select owner_id into v_before from app.spaces where id = p_space for update;
  delete from app.handovers where space_id = p_space and user_id = v_me and at > now() - interval '30 days';
  if not found then raise exception 'offer_over' using errcode = 'P0001'; end if;
  if not coalesce(p_yes, false) then return; end if;
  select count(*) into v_own from app.spaces s where s.owner_id = v_me and to_jsonb(s) ->> 'ends_at' is null;
  if v_own >= 10 then raise exception 'too_many_spaces' using errcode = 'P0001'; end if;
  if v_own >= 1 and not app.has_plus(v_me) then raise exception 'plan_required' using errcode = 'P0001'; end if;
  update app.space_members set role = 'guardian' where space_id = p_space and user_id = v_before;
  update app.space_members set role = 'owner' where space_id = p_space and user_id = v_me and role in ('guardian', 'adult');
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.spaces set owner_id = v_me where id = p_space;
  perform app.audit(v_me, p_space, 'space.owner', jsonb_build_object('person', v_me));
end $$;

-- What a member may know of the plan of a space: not who pays, or how
create function app.space_plan(p_space uuid) returns table (plus boolean, keep timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select app.plan_on(s.owner_id), case when not app.plan_on(s.owner_id) then greatest(app.keeps_until(s.owner_id), s.kept_until) end from app.spaces s where s.id = p_space and app.is_member(p_space)
$$;

revoke execute on all functions in schema app from public;
grant execute on function app.my_space_rules(), app.set_full_photos(uuid, boolean), app.offer_space(uuid, uuid), app.answer_offer(uuid, boolean), app.space_plan(uuid) to app_user;
