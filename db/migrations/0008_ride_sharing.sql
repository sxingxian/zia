-- Zia 0008: a guardian can have a child's bus rides shared without asking the child each time.
-- Only this choice lives here. The child's phone works out the bus by itself, the ride goes to the family's live room
-- under the same rules as the place (0004_live_location.sql), and no list of rides is kept anywhere.
-- What adults choose for themselves stays on their phone.

alter table app.space_members
  add column share_rides boolean not null default false, -- only ever true for a child, who sees that it is on
  add constraint share_rides_is_for_children check (not share_rides or role = 'child');

create function app.share_rides(p_space uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me app.space_members := app.my_membership(p_space);
begin
  if v_me.role not in ('owner', 'guardian') or p_on is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update app.space_members set share_rides = p_on where space_id = p_space and user_id = p_user and role = 'child';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.audit(v_me.user_id, p_space, 'rides.share', jsonb_build_object('person', p_user, 'on', p_on));
end $$;

revoke execute on function app.share_rides(uuid, uuid, boolean) from public;
grant execute on function app.share_rides(uuid, uuid, boolean) to app_user;
