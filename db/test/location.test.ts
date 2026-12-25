import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite;
let mum: string, dad: string, kid: string, gran: string, stranger: string, space: string;

async function join(user: string, by: string, role: string) {
  const code = h(`${user}${role}`);
  await asUser(db, by, 'select app.create_invite($1, $2, $3, 1)', [space, code, role]);
  await asUser(db, user, 'select app.accept_invite($1)', [code]);
}
const row = async (user: string) => (await asUser(db, mum, 'select * from app.space_members where space_id = $1 and user_id = $2', [space, user]))[0];
const rev = async () => Number((await asUser(db, mum, 'select rules_rev r from app.spaces where id = $1', [space]))[0].r);
const pause = (by: string, who: string, hours: number | null) => asUser(db, by, 'select app.pause_sharing($1, $2, $3) at', [space, who, hours]);
const lock = (by: string, who: string, on: boolean) => asUser(db, by, 'select app.lock_pause($1, $2, $3)', [space, who, on]);

beforeEach(async () => {
  db = await freshDb();
  [mum, dad, kid, gran, stranger] = await Promise.all(['mum', 'dad', 'kid', 'gran', 'else'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string, string, string, string];
  space = (await asUser(db, mum, `select app.create_space('The Tans') id`))[0].id;
  await join(dad, mum, 'guardian');
  await join(kid, mum, 'child');
  await join(gran, mum, 'adult');
});

describe('sharing', () => {
  it('starts only after a yes, and every change counts up', async () => {
    expect((await row(dad)).sharing_at).toBeNull();
    const before = await rev();
    await asUser(db, dad, 'select app.start_sharing($1)', [space]);
    expect((await row(dad)).sharing_at).not.toBeNull();
    expect(await rev()).toBe(before + 1);
    await asUser(db, dad, 'select app.start_sharing($1)', [space]); // twice changes nothing
    expect(await rev()).toBe(before + 1);
    await expect(asUser(db, stranger, 'select app.start_sharing($1)', [space])).rejects.toThrow(/forbidden/);
    await expect(asUser(db, null, 'select app.start_sharing($1)', [space])).rejects.toThrow(/not_signed_in/);
  });

  it('pauses for up to 8 hours', async () => {
    const [{ at }] = await pause(gran, gran, 8);
    expect(Math.abs(new Date(at).getTime() - Date.now() - 8 * 3600e3)).toBeLessThan(60_000);
    for (const bad of [9, -1, null]) await expect(pause(gran, gran, bad)).rejects.toThrow(/forbidden/);
    expect((await pause(gran, gran, 0))[0].at).toBeNull();
  });

  it('lets only guardians pause for a child, and nobody for another adult', async () => {
    await pause(dad, kid, 1);
    for (const [by, who] of [[mum, gran], [mum, dad], [gran, kid], [kid, gran], [stranger, kid], [mum, stranger]] as const) {
      await expect(pause(by, who, 1)).rejects.toThrow(/forbidden/);
    }
  });

  it('locks pausing for a child, which ends a running pause', async () => {
    await pause(kid, kid, 8);
    await lock(dad, kid, true);
    expect((await row(kid)).paused_until).toBeNull();
    await expect(pause(kid, kid, 1)).rejects.toThrow(/pause_locked/);
    await pause(dad, kid, 1); // the guardian still can
    await lock(mum, kid, false);
    await pause(kid, kid, 1);
    for (const [by, who] of [[gran, kid], [kid, kid], [stranger, kid], [mum, gran]] as const) {
      await expect(lock(by, who, true)).rejects.toThrow(/forbidden/);
    }
  });

  it('cannot be changed around the functions', async () => {
    await expect(asUser(db, kid, 'update app.space_members set pause_locked = false')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, kid, 'update app.spaces set rules_rev = 0')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, kid, 'insert into app.location_looks (space_id, viewer_id, person_id, hour) values ($1, $2, $3, now())', [space, mum, kid])).rejects.toThrow(/permission denied/);
    await expect(asUser(db, kid, 'select app.my_membership($1)', [space])).rejects.toThrow(/permission denied/);
  });
});

describe('who looked', () => {
  it('shows a person who looked at them, and nobody else', async () => {
    await asUser(db, mum, 'select app.note_look($1, $2)', [space, kid]);
    await asUser(db, mum, 'select app.note_look($1, $2)', [space, kid]); // same hour: one row
    await asUser(db, mum, 'select app.note_look($1, $2)', [space, mum]); // yourself does not count
    expect((await asUser(db, kid, 'select viewer_id v from app.location_looks')).map((r) => r.v)).toEqual([mum]);
    for (const u of [mum, dad, stranger]) expect(await asUser(db, u, 'select * from app.location_looks')).toEqual([]);
    await expect(asUser(db, stranger, 'select app.note_look($1, $2)', [space, kid])).rejects.toThrow(/forbidden/);
    await expect(asUser(db, mum, 'select app.note_look($1, $2)', [space, stranger])).rejects.toThrow(/forbidden/);
  });
});

describe('home and leaving', () => {
  it('lets guardians set the home', async () => {
    await asUser(db, dad, 'select app.set_home($1, 103.8, 1.35)', [space]);
    expect((await asUser(db, kid, 'select home_lon x, home_lat y from app.spaces'))[0]).toEqual({ x: 103.8, y: 1.35 });
    await expect(asUser(db, kid, 'select app.set_home($1, 0, 0)', [space])).rejects.toThrow(/forbidden/);
    await expect(asUser(db, mum, 'select app.set_home($1, 200, 0)', [space])).rejects.toThrow(/check/);
  });

  it('lets a guardian share a child’s bus rides, and nobody anyone else’s', async () => {
    const rides = (by: string, who: string, on: boolean | null) => asUser(db, by, 'select app.share_rides($1, $2, $3)', [space, who, on]);
    expect((await row(kid)).share_rides).toBe(false);
    await rides(dad, kid, true);
    expect((await asUser(db, kid, 'select share_rides from app.space_members where user_id = $1', [kid]))[0].share_rides).toBe(true); // the child sees it
    for (const [by, who] of [[kid, kid], [gran, kid], [mum, gran], [mum, mum], [stranger, kid], [mum, stranger]] as const) await expect(rides(by, who, false)).rejects.toThrow(/forbidden/);
    await expect(rides(mum, kid, null)).rejects.toThrow(/forbidden/);
    await expect(asUser(db, kid, 'update app.space_members set share_rides = false')).rejects.toThrow(/permission denied/);
    await rides(mum, kid, false);
    expect((await row(kid)).share_rides).toBe(false);
  });

  it('removes members by role', async () => {
    const out = (by: string, who: string) => asUser(db, by, 'select app.remove_member($1, $2)', [space, who]);
    for (const [by, who] of [[dad, mum], [mum, mum], [kid, kid], [kid, gran], [gran, kid], [stranger, kid], [mum, stranger]] as const) {
      await expect(out(by, who)).rejects.toThrow(/forbidden/);
    }
    await asUser(db, mum, 'select app.note_look($1, $2)', [space, gran]);
    const before = await rev();
    const [{ remove_member: left }] = await out(gran, gran); // leaves
    expect(left.people.map((p: any) => p.id).sort()).toEqual([mum, dad, kid].sort());
    expect(left.rev).toBe(before + 1);
    await expect(asUser(db, gran, 'select app.room_rules($1)', [space])).rejects.toThrow(/forbidden/);
    expect(await rev()).toBe(before + 1);
    expect(await asUser(db, gran, 'select * from app.location_looks')).toEqual([]);
    expect(await asUser(db, gran, 'select * from app.space_members')).toEqual([]);
    await expect(out(dad, dad).then(() => out(dad, kid))).rejects.toThrow(/forbidden/); // gone, so no more rights
    await out(mum, kid);
  });
});
