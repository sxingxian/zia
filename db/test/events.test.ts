import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite, mum: string, kid: string, gran: string, guest: string, family: string;
const one = async <T = any>(who: string, sql: string, p: unknown[] = []) => (await asUser<T>(db, who, sql, p))[0]!;
const all = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
const start = async (who = mum, ends = `now() + interval '1 day'`) => (await one(who, `select app.create_event('Wedding', ${ends}, null, null, null) id`)).id as string;
const code = async (event: string, text = 'code', who = mum) => { await one(who, 'select app.event_code($1, $2)', [event, h(text)]); return h(text); };
const join = async (who: string, c = h('code')) => (await one(who, 'select app.accept_invite($1) id', [c])).id as string | null;
const people = async (event: string) => (await all('select user_id u, role r from app.space_members where space_id = $1 order by joined_at', [event])).map((x) => x.u);

beforeEach(async () => {
  db = await freshDb();
  [mum, kid, gran, guest] = await Promise.all(['mum', 'kid', 'gran', 'guest'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string, string, string];
  family = (await one(mum, `select app.create_space('The Tans') id`)).id;
  await one(mum, 'select app.create_invite($1, $2, $3, 1)', [family, h('kid'), 'child']); await join(kid, h('kid'));
});

describe('events', () => {
  it('are beside the families: no plan is needed, and the first own space stays free', async () => {
    const id = await start();
    expect((await one(mum, 'select app.room_rules($1) r', [id])).r).toMatchObject({ people: [{ id: mum }], ends: expect.any(Number) });
    expect((await one(mum, 'select app.room_rules($1) r', [family])).r).not.toHaveProperty('ends');
    await start(gran); await one(gran, `select app.create_space('Gran') id`);
    await expect(one(mum, `select app.create_space('Second')`)).rejects.toThrow(/plan_required/);
    await start(); await start();
    await expect(start()).rejects.toThrow(/too_many_events/);
  });
  it('last 10 minutes at least and 8 days at most, and only adults start one', async () => {
    for (const bad of [`now()`, `now() + interval '9 days'`, 'null']) await expect(start(mum, bad)).rejects.toThrow(/bad_end/);
    await expect(start(kid)).rejects.toThrow(/adults_only/);
  });
  it('are joined by one code, by many, until 50 are there', async () => {
    const id = await start(); await code(id); await code(id); // shown twice
    expect(await one(guest, 'select * from app.look_at_invite($1)', [h('code')])).toMatchObject({ name: 'Wedding', inside: false, role: 'adult' });
    expect(await join(guest)).toBe(id); expect(await join(gran)).toBe(id); expect(await join(gran)).toBe(id);
    expect(await people(id)).toHaveLength(3);
    // a guest sees the event and its people, and no family
    expect((await asUser(db, guest, 'select id from app.spaces')).map((x) => x.id)).toEqual([id]);
    expect((await asUser(db, guest, 'select user_id from app.space_members'))).toHaveLength(3);
    await db.query(`insert into app.users (email) select 'p' || n || '@x.co' from generate_series(1, 47) n`);
    await db.query(`insert into app.space_members (space_id, user_id, role, consent_at) select $1, id, 'adult', now() from app.users where email like 'p%'`, [id]);
    const late = (await signIn(db, 'late@x.co')).id;
    await expect(join(late)).rejects.toThrow(/event_full/);
  });
  it('let nobody but the owner make a code, and a new one ends the old', async () => {
    const id = await start(); await code(id); await join(guest);
    await expect(code(id, 'mine', guest)).rejects.toThrow(/forbidden/);
    await expect(one(guest, 'select * from app.event_round($1, true)', [id])).rejects.toThrow(/forbidden/);
    await expect(one(mum, 'select app.create_invite($1, $2, $3, 1)', [id, h('x'), 'guardian'])).rejects.toThrow(/forbidden/);
    expect(await one(mum, 'select * from app.event_round($1, false)', [id])).toMatchObject({ round: 0 });
    expect(await one(mum, 'select * from app.event_round($1, true)', [id])).toMatchObject({ round: 1 });
    expect(await join(gran)).toBeNull();
    await expect(code(family)).rejects.toThrow(/forbidden/);
  });
  it('counts wrong codes, looking and joining together', async () => {
    for (let i = 0; i < 5; i++) { expect(await asUser(db, guest, 'select * from app.look_at_invite($1)', [h(`no${i}`)])).toEqual([]); expect(await join(guest, h(`no${i}`))).toBeNull(); }
    await expect(join(guest)).rejects.toThrow(/rate_limited/);
    await expect(one(guest, 'select * from app.look_at_invite($1)', [h('code')])).rejects.toThrow(/rate_limited/);
  });
  it('take a child only with a guardian, and out again with them', async () => {
    const id = await start(gran); await code(id, 'code', gran);
    await expect(join(kid)).rejects.toThrow(/child_with_guardian/);
    await join(mum); expect(await join(kid)).toBe(id);
    expect(await all('select role r, guardian_id g from app.space_members where space_id = $1 and user_id = $2', [id, kid])).toEqual([{ r: 'child', g: mum }]);
    // whoever started it decides nothing about the child, their guardian does
    await expect(one(gran, 'select app.pause_sharing($1, $2, 1)', [id, kid])).rejects.toThrow(/forbidden/);
    await expect(one(gran, 'select app.lock_pause($1, $2, true)', [id, kid])).rejects.toThrow(/forbidden/);
    await one(mum, 'select app.pause_sharing($1, $2, 1)', [id, kid]);
    await one(mum, 'select app.remove_member($1, $2)', [id, mum]);
    expect(await people(id)).toEqual([gran]);
    expect(await people(family)).toEqual([mum, kid]); // the family stays as it was
  });
  it('keep someone out who was taken out, but not who left', async () => {
    const id = await start(); await code(id); await join(guest); await join(gran);
    await one(mum, 'select app.remove_member($1, $2)', [id, guest]); await one(gran, 'select app.remove_member($1, $2)', [id, gran]);
    expect(await join(guest)).toBeNull(); expect(await join(gran)).toBe(id);
  });
  it('end when their time is up or the owner says so, and go after 7 days', async () => {
    const id = await start(); await code(id); await join(guest);
    await expect(one(guest, 'select app.end_event($1, null)', [id])).rejects.toThrow(/forbidden/);
    const before = (await one(mum, 'select app.room_rules($1) r', [id])).r;
    const longer = (await one(mum, `select app.end_event($1, now() + interval '3 days') r`, [id])).r;
    expect(longer.ends).toBeGreaterThan(before.ends); expect(longer.rev).toBeGreaterThan(before.rev);
    await expect(one(mum, `select app.end_event($1, now() + interval '20 days')`, [id])).rejects.toThrow(/bad_end/);
    const r = (await one(mum, 'select app.end_event($1, null) r', [id])).r;
    expect(r.ends).toBeLessThanOrEqual(Date.now() + 1_000);
    expect(await join(gran)).toBeNull();
    for (const q of ['select app.end_event($1, null)', 'select * from app.event_round($1, false)']) await expect(one(mum, q, [id])).rejects.toThrow(/event_over/);
    expect(await asUser(db, guest, 'select 1 from app.spaces')).toHaveLength(1); // still there to look back
    expect(await asUser(db, mum, 'select app.clear_events()')).toEqual([]);
    await db.query(`update app.spaces set ends_at = now() - interval '8 days' where id = $1`, [id]);
    expect(await asUser(db, mum, 'select app.clear_events() id')).toEqual([{ id }]);
    expect(await asUser(db, mum, 'select 1 from app.spaces')).toHaveLength(1);
  });
  it('go with whoever started them, without asking who takes over', async () => {
    const id = await start(gran); await code(id, 'code', gran); await join(guest);
    await one(gran, 'select * from app.issue_delete_code($1, null)', [h('del')]);
    const r = await one(gran, `select * from app.delete_me($1, '{}')`, [h('del')]);
    expect(r).toMatchObject({ status: 'ok', rooms: [{ space: id, rules: { people: [] } }] });
    expect(await asUser(db, guest, 'select 1 from app.spaces')).toEqual([]);
  });
});
