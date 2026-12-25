-- Zia 0007: deleting an account, for good and at once.
-- A code by email confirms it, because an unlocked phone is not proof of who holds it. Such a code is for deleting
-- only, and a sign-in code cannot be used for it. An owner first says who takes over each family, or that it goes too.
-- What stays is the audit log: times, actions and ids that no longer lead to anyone.

alter table app.email_codes
  add column purpose text not null default 'sign_in' check (purpose in ('sign_in', 'delete'));

-- What 0001 did for sign-in codes, now for both kinds. The limits count them together.
create function app.issue_code(p_email text, p_code_hash bytea, p_ip_hash bytea, p_purpose text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if (select count(*) from app.email_codes where email = p_email and created_at > now() - interval '1 hour') >= 5
     or (p_ip_hash is not null and
         (select count(*) from app.email_codes where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 20)
  then
    return 'rate_limited';
  end if;
  update app.email_codes set consumed_at = now() where email = p_email and purpose = p_purpose and consumed_at is null;
  insert into app.email_codes (email, code_hash, ip_hash, expires_at, purpose)
  values (p_email, p_code_hash, p_ip_hash, now() + interval '10 minutes', p_purpose);
  delete from app.email_codes where created_at < now() - interval '1 day';
  return 'sent';
end $$;

-- ok, expired, locked or wrong_code. Told, not raised: an exception would undo the counting of wrong codes.
create function app.use_code(p_email text, p_code_hash bytea, p_purpose text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_code app.email_codes;
begin
  select * into v_code from app.email_codes
   where email = p_email and purpose = p_purpose and consumed_at is null and expires_at > now()
   order by created_at desc limit 1 for update;
  if not found then return 'expired'; end if;
  if v_code.attempts >= 5 then return 'locked'; end if;
  if v_code.code_hash <> p_code_hash then
    update app.email_codes set attempts = attempts + 1 where id = v_code.id;
    return 'wrong_code';
  end if;
  update app.email_codes set consumed_at = now() where id = v_code.id;
  return 'ok';
end $$;

create or replace function app.auth_issue_code(p_email text, p_code_hash bytea, p_ip_hash bytea) returns text
language sql security definer set search_path = app, pg_temp as $$
  select app.issue_code(lower(btrim(p_email)), p_code_hash, p_ip_hash, 'sign_in')
$$;

create or replace function app.auth_verify_code(p_email text, p_code_hash bytea, p_token_hash bytea, p_device text)
returns table (status text, user_id uuid, is_new boolean)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_email text := lower(btrim(p_email)); v_status text := app.use_code(v_email, p_code_hash, 'sign_in'); v_user uuid; v_new boolean := false;
begin
  if v_status <> 'ok' then return query select v_status, null::uuid, false; return; end if;
  select id into v_user from app.users where email = v_email;
  if v_user is null then
    insert into app.users (email, email_verified_at) values (v_email, now()) returning id into v_user;
    v_new := true;
  else
    update app.users set email_verified_at = coalesce(email_verified_at, now()) where id = v_user;
  end if;
  insert into app.sessions (user_id, token_hash, device, expires_at)
  values (v_user, p_token_hash, left(p_device, 80), now() + interval '30 days');
  perform app.audit(v_user, null, 'auth.sign_in', jsonb_build_object('new_user', v_new));
  return query select 'ok'::text, v_user, v_new;
end $$;

-- A code for the caller's own address, which comes back so that the API can write to it
create function app.issue_delete_code(p_code_hash bytea, p_ip_hash bytea) returns table (status text, email text)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_email text;
begin
  select u.email into v_email from app.users u where u.id = app.uid();
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  return query select app.issue_code(v_email, p_code_hash, p_ip_hash, 'delete'), v_email;
end $$;

-- All or nothing. p_heirs names, for every family the caller owns, the adult who takes over, or null to delete it.
-- Returns what the live room of each family has to hear, because nobody can ask for it afterwards.
create function app.delete_me(p_code_hash bytea, p_heirs jsonb) returns table (status text, rooms jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uid(); v_email text; v_status text; v_space app.spaces; v_heir uuid; v_mine uuid[]; v_id uuid; v_rooms jsonb := '[]';
begin
  select u.email into v_email from app.users u where u.id = v_me for update;
  if not found then raise exception 'not_signed_in' using errcode = '28000'; end if;
  v_status := app.use_code(v_email, p_code_hash, 'delete');
  if v_status <> 'ok' then return query select v_status, null::jsonb; return; end if;

  for v_space in select * from app.spaces where owner_id = v_me order by id for update loop
    if not coalesce(p_heirs, '{}') ? v_space.id::text then raise exception 'heir_needed' using errcode = 'P0001'; end if;
    v_heir := (p_heirs ->> v_space.id::text)::uuid;
    if v_heir is null then
      delete from app.spaces where id = v_space.id;
      perform app.audit(v_me, v_space.id, 'space.delete');
      v_rooms := v_rooms || jsonb_build_object('space', v_space.id, 'rules', jsonb_build_object('rev', v_space.rules_rev + 1, 'people', '[]'::jsonb));
    else
      update app.space_members m set role = 'owner'
       where m.space_id = v_space.id and m.user_id = v_heir and m.role in ('guardian', 'adult');
      if not found then raise exception 'heir_needed' using errcode = 'P0001'; end if;
      update app.spaces set owner_id = v_heir where id = v_space.id;
      perform app.audit(v_me, v_space.id, 'space.owner', jsonb_build_object('person', v_heir));
    end if;
  end loop;

  -- every child needs a guardian: the owner of the family steps in
  update app.space_members m set guardian_id = s.owner_id from app.spaces s where s.id = m.space_id and m.guardian_id = v_me;
  delete from app.invites where created_by = v_me;
  delete from app.email_codes c where c.email = v_email;
  v_mine := array(select m.space_id from app.space_members m where m.user_id = v_me order by 1);
  delete from app.users where id = v_me; -- and with it sessions, memberships, photo, looks and tries
  foreach v_id in array v_mine loop
    perform app.audit(v_me, v_id, 'member.remove', jsonb_build_object('person', v_me));
    v_rooms := v_rooms || jsonb_build_object('space', v_id, 'rules', app.rules_of(v_id));
  end loop;
  perform app.audit(v_me, null, 'account.delete');
  return query select 'ok'::text, v_rooms;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.issue_delete_code(bytea, bytea), app.delete_me(bytea, jsonb) to app_user;
