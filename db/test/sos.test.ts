import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite;
let mum: { id: string; tokenHash: Buffer }, dad: typeof mum, space: string;
const A = 'ExponentPushToken[aaaaaaaaaaaa]', B = 'ExpoPushToken[bbbbbbbbbbbb]';
type Rules = { rev: number; people: { id: string; name: string | null; role: string; phones: string[] }[] };
const set = (who: typeof mum, address: string | null, token = who.tokenHash) =>
  asUser<{ space: string; rules: Rules }>(db, who.id, 'select * from app.set_phone($1, $2)', [token, address]);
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

  it("can't be used for someone else, or read past the rules", async () => {
    await expect(set(mum, A, dad.tokenHash)).rejects.toThrow(/not_signed_in/);
    await expect(set(mum, 'https://evil.example')).rejects.toThrow(/check/);
    await expect(asUser(db, mum.id, 'select * from app.push_phones')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, mum.id, 'select app.rules_of($1)', [space])).rejects.toThrow(/permission denied/);
  });
});
