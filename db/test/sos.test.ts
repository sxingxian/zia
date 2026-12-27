import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite;
let mum: { id: string; tokenHash: Buffer }, dad: typeof mum, space: string;
const A = 'ExponentPushToken[aaaaaaaaaaaa]', B = 'ExpoPushToken[bbbbbbbbbbbb]';
type Rules = { rev: number; people: { id: string; name: string | null; role: string; phones: string[]; quiet: boolean }[] };
const set = (who: typeof mum, address: string | null, token = who.tokenHash, alarm = address ? 'loud' : 'off') =>
  asUser<{ space: string; rules: Rules }>(db, who.id, 'select * from app.set_phone($1, $2, $3)', [token, address, alarm]);
const rules = async () => (await asUser<{ r: Rules }>(db, mum.id, 'select app.room_rules($1) r', [space]))[0]!.r;
const phones = async (who: typeof mum) => (await rules()).people.find((p) => p.id === who.id)!.phones;

beforeEach(async () => {
  db = await freshDb();
  [mum, dad] = [await signIn(db, 'mum@x.co'), await signIn(db, 'dad@x.co')];
  space = (await asUser(db, mum.id, `select app.create_space('The Tans') id`))[0].id;
  await asUser(db, mum.id, 'select app.create_invite($1, $2, $3, 1)', [space, h('i'), 'guardian']);
  await asUser(db, dad.id, 'select app.accept_invite($1)', [h('i')]);
});

describe('what the live room needs for an SOS', () => {
  it('has names, roles and phones, and every change of them counts', async () => {
    const revs = [(await rules()).rev];
    const r = await set(mum, A);
    expect(r).toHaveLength(1);
    expect(r[0]!.space).toBe(space);
    expect(r[0]!.rules).toEqual(await rules());
    revs.push((await rules()).rev);
    await set(mum, A); // said again: nothing new
    expect((await rules()).rev).toBe(revs.at(-1));
    await asUser(db, mum.id, `update app.users set display_name = 'Mum' where id = $1`, [mum.id]);
    revs.push((await rules()).rev);
    await set(mum, null);
    revs.push((await rules()).rev);
    expect(revs).toEqual([...new Set(revs)].sort((a, b) => a - b));
    expect((await rules()).people.map((p) => [p.name, p.role, p.phones]).sort()).toEqual([['Mum', 'owner', []], [null, 'guardian', []]].sort());
  });

  it('gives a phone to whoever is signed in on it now', async () => {
    await set(mum, A);
    await set(dad, A);
    expect([await phones(mum), await phones(dad)]).toEqual([[], [A]]);
    await set(dad, B); // Expo gave the app a new address
    expect(await phones(dad)).toEqual([B]);
  });

  it('forgets the phone with the sign-in', async () => {
    await set(mum, A);
    const { rev } = await rules();
    await asUser(db, null, 'select app.auth_sign_out($1)', [mum.tokenHash]);
    expect(await phones(mum)).toEqual([]);
    expect((await rules()).rev).toBeGreaterThan(rev);
    await expect(set(mum, A)).rejects.toThrow(/not_signed_in/);
  });

  it('knows how loud the best phone of a relative is, and nothing of strangers', async () => {
    const alarm = async (who: typeof mum, of = mum) => (await asUser<{ a: string | null }>(db, who.id, 'select app.alarm_of($1) a', [of.id]))[0]!.a;
    expect(await alarm(dad)).toBeNull();
    await set(mum, null);
    expect(await alarm(dad)).toBe('off');
    await set(mum, A);
    await set(mum, A, mum.tokenHash, 'sound');
    expect(await alarm(dad)).toBe('sound');
    const again = await signIn(db, 'mum@x.co');
    await set(again, B);
    expect(await alarm(dad)).toBe('loud');
    const other = await signIn(db, 'else@x.co');
    expect(await alarm(other)).toBeNull();
    await expect(set(mum, null, mum.tokenHash, 'loud')).rejects.toThrow(/check/);
  });

  it('lets only its owner write a number, and only the family read it', async () => {
    const other = await signIn(db, 'else@x.co');
    const read = (who: typeof mum) => asUser(db, who.id, 'select number from app.users where id = $1', [mum.id]);
    await asUser(db, dad.id, `update app.users set number = '+6599999999' where id = $1`, [mum.id]);
    expect(await read(dad)).toEqual([{ number: null }]);
    await asUser(db, mum.id, `update app.users set number = '+6591234567' where id = $1`, [mum.id]);
    expect(await read(dad)).toEqual([{ number: '+6591234567' }]);
    expect(await read(other)).toEqual([]);
    await expect(asUser(db, mum.id, `update app.users set number = '999; x' where id = $1`, [mum.id])).rejects.toThrow(/check/);
  });

  it('lets a guardian quiet a child, never a grown-up', async () => {
    const kid = await signIn(db, 'kid@x.co');
    await asUser(db, mum.id, 'select app.create_invite($1, $2, $3, 1)', [space, h('k'), 'child']);
    await asUser(db, kid.id, 'select app.accept_invite($1)', [h('k')]);
    await set(kid, A);
    const quiet = (by: typeof mum, who: typeof mum) => asUser(db, by.id, 'select app.child_alarms($1, $2, false)', [space, who.id]);
    await expect(quiet(kid, kid)).rejects.toThrow(/forbidden/);
    await expect(quiet(mum, dad)).rejects.toThrow(/forbidden/);
    const isQuiet = async () => (await rules()).people.find((p) => p.id === kid.id)!.quiet;
    expect(await isQuiet()).toBe(false);
    await quiet(dad, kid);
    expect(await isQuiet()).toBe(true);
    expect(await phones(kid)).toEqual([A]); // for everything else
  });

  it("can't be used for someone else, or read past the rules", async () => {
    await expect(set(mum, A, dad.tokenHash)).rejects.toThrow(/not_signed_in/);
    await expect(set(mum, 'https://evil.example')).rejects.toThrow(/check/);
    await expect(asUser(db, mum.id, 'select * from app.push_phones')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, mum.id, 'select app.rules_of($1)', [space])).rejects.toThrow(/permission denied/);
  });
});
