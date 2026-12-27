import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite, mum: string, dad: string, kid: string, gran: string, space: string;
const DAY = 86_400_000;
async function join(user: string, role: string) {
  await asUser(db, mum, 'select app.create_invite($1, $2, $3, 1)', [space, h(user), role]);
  await asUser(db, user, 'select app.accept_invite($1)', [h(user)]);
}
const buy = (who: string, state: string, until: string | null) => asUser(db, who, `select app.save_plus($1, '\\x00', '\\x00', $2, now() + $3::interval, true, true)`, [h(`bought ${who}`), state, until]);
const rules = async () => (await db.query<any>('select app.rules_of($1) r', [space])).rows[0].r as { rev: number; people: unknown[]; plan: { plus: number | null; keep: number | null; full: boolean } };
const days = (ms: number | null) => (ms === null ? null : Math.round((ms - Date.now()) / DAY));
const plan = async () => { const { plus, keep, full } = (await rules()).plan; return [days(plus), days(keep), full]; };
const offer = (by: string, to: string | null) => asUser(db, by, 'select app.offer_space($1, $2)', [space, to]);
const answer = (by: string, yes = true) => asUser(db, by, 'select app.answer_offer($1, $2)', [space, yes]);

beforeEach(async () => {
  db = await freshDb();
  [mum, dad, kid, gran] = await Promise.all(['mum', 'dad', 'kid', 'gran'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string, string, string];
  space = (await asUser(db, mum, `select app.create_space('The Tans') id`))[0].id;
  await join(dad, 'guardian'); await join(kid, 'child'); await join(gran, 'adult');
});

describe('the plan of a space', () => {
  it('follows its owner, and leaves 30 days after the end', async () => {
    expect(await plan()).toEqual([null, null, true]);
    await buy(gran, 'on', '10 days'); // a member's counts for nothing here
    expect(await plan()).toEqual([null, null, true]);
    const { rev } = await rules();
    await buy(mum, 'pending', '10 days');
    expect(await plan()).toEqual([null, null, true]);
    await buy(mum, 'on', '10 days');
    expect(await plan()).toEqual([11, 40, true]);
    expect((await rules()).rev).toBeGreaterThan(rev);
    expect((await rules()).people).toHaveLength(4);
    await buy(mum, 'on', '40 days'); // renewed
    expect(await plan()).toEqual([41, 70, true]);
    await buy(mum, 'ended', null); // given back: from now on
    expect(await plan()).toEqual([null, 30, true]);
    await asUser(db, mum, 'select app.set_full_photos($1, false)', [space]);
    expect((await plan())[2]).toBe(false);
    await expect(asUser(db, dad, 'select app.set_full_photos($1, true)', [space])).rejects.toThrow(/forbidden/);
  });

  it('changes hands with a yes, to an adult in it', async () => {
    await buy(mum, 'on', '20 days');
    for (const no of [kid, mum, (await signIn(db, 'else@x.co')).id]) await expect(offer(mum, no)).rejects.toThrow(/forbidden/);
    await expect(offer(dad, gran)).rejects.toThrow(/forbidden/);
    await offer(mum, dad);
    await offer(mum, gran); // somebody else after all
    await expect(answer(dad)).rejects.toThrow(/offer_over/);
    expect(await asUser(db, kid, 'select * from app.handovers')).toEqual([]);
    expect(await asUser(db, gran, 'select user_id from app.handovers')).toEqual([{ user_id: gran }]);
    await answer(gran);
    expect((await db.query<any>('select user_id, role from app.space_members where role in ($1, $2) order by role', ['owner', 'guardian'])).rows.map((r) => [r.user_id === gran, r.role])).toEqual([[true, 'owner'], [false, 'guardian'], [false, 'guardian']]);
    expect(await plan()).toEqual([null, 30, true]); // Gran is free
    await expect(answer(gran)).rejects.toThrow(/offer_over/);
  });

  it('is not asked of someone who left, and passes on when the owner goes', async () => {
    await offer(mum, dad);
    await asUser(db, mum, 'select app.remove_member($1, $2)', [space, dad]);
    await expect(answer(dad)).rejects.toThrow(/offer_over/);
    await offer(mum, gran);
    await buy(mum, 'on', '20 days');
    await asUser(db, mum, 'select * from app.issue_delete_code($1, null)', [h('go')]);
    await asUser(db, mum, 'select * from app.delete_me($1, $2)', [h('go'), JSON.stringify({ [space]: gran })]);
    expect(await plan()).toEqual([null, 30, true]);
    expect((await db.query('select * from app.handovers')).rows).toEqual([]);
  });
});
