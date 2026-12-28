import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite, mum: string, gran: string, other: string, space: string;
const M = '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11';
const report = (who: string, about: string, message: string | null = M, text = 'hello', picture: Uint8Array | null = null, drawing: string | null = null) => asUser(db, who, 'select app.report_message($1, coalesce($2, gen_random_uuid()), $3, $4, 5000, $5, $6)', [space, message, about, text, picture, drawing]);

beforeEach(async () => {
  db = await freshDb();
  [mum, gran, other] = await Promise.all(['mum', 'gran', 'other'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string, string];
  space = (await asUser(db, mum, `select app.create_space('The Tans') id`))[0].id;
  await asUser(db, mum, 'select app.create_invite($1, $2, $3, 1)', [space, h('i'), 'adult']);
  await asUser(db, gran, 'select app.accept_invite($1)', [h('i')]);
});

describe('reports', () => {
  it('are taken once, about someone in the same family', async () => {
    await report(gran, mum); await report(gran, mum);
    expect((await db.query('select 1 from app.reports')).rows).toHaveLength(1);
    await expect(report(gran, gran)).rejects.toThrow(/forbidden/);
    await expect(report(gran, other)).rejects.toThrow(/forbidden/);
    await expect(report(other, mum)).rejects.toThrow(/forbidden/);
  });
  it('are not for families to read, and not without end', async () => {
    await expect(asUser(db, gran, 'select * from app.reports')).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 20; i++) await report(gran, mum, null);
    await expect(report(gran, mum, null)).rejects.toThrow(/rate_limited/);
  });
  it('can be about a photo, with or without words', async () => {
    await report(gran, mum, M, '', new Uint8Array([1, 2, 3]));
    expect((await db.query<any>('select length(picture) n, text from app.reports')).rows).toEqual([{ n: 3, text: '' }]);
    await report(gran, mum, null, '', null, '[]'); // or a drawing
    await expect(report(gran, mum, null, '')).rejects.toThrow(/reports_text_check/);
  });
  it('go after 90 days', async () => {
    await report(gran, mum);
    await db.query(`update app.reports set at = now() - interval '91 days'`);
    await report(mum, gran, null);
    expect((await db.query<any>('select by_user b from app.reports')).rows).toEqual([{ b: mum }]);
  });
  it('can close the account of who wrote it, and nobody else', async () => {
    const phone = await signIn(db, 'gran@x.co');
    await asUser(db, gran, 'select * from app.set_phone($1, $2, $3)', [phone.tokenHash, 'ExponentPushToken[abcdefghijkl]', 'loud']);
    await expect(asUser(db, mum, 'select * from app.close_account($1)', [M])).rejects.toThrow(/permission denied/);
    expect((await db.query('select * from app.close_account($1)', [M])).rows).toEqual([]); // no report, no closing
    await report(mum, gran);
    const [r] = (await db.query<any>('select * from app.close_account($1)', [M])).rows;
    expect([r.person, r.space, r.rules.people.find((p: any) => p.id === gran).phones]).toEqual([gran, space, []]);
    const user = async (h: Buffer) => (await asUser(db, null, 'select app.session_user($1) u', [h]))[0].u;
    expect(await user(phone.tokenHash)).toBeNull();
    const again = await signIn(db, 'gran@x.co');
    expect([again.id, await user(again.tokenHash)]).toEqual([null, null]);
    expect((await signIn(db, 'mum@x.co')).id).toBe(mum);
    await db.query('select app.open_account($1, $2)', [gran, 'a@b.c']);
    expect((await signIn(db, 'gran@x.co')).id).toBe(gran);
  });
  it('go by themselves too, with sign-ins that ended long ago', async () => {
    await report(gran, mum);
    await db.query(`update app.reports set at = now() - interval '91 days'`);
    await db.query(`update app.sessions set revoked_at = now() - interval '31 days' where user_id = $1`, [other]);
    await asUser(db, null, 'select app.tidy()'); // as the app's Worker does
    expect((await db.query('select 1 from app.reports')).rows).toHaveLength(0);
    expect((await db.query('select 1 from app.sessions')).rows).toHaveLength(2);
  });
});
