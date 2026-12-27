import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite;
let mum: string, dad: string, kid: string, gran: string, space: string;
const GOOD = h('delete');

async function join(user: string, by: string, role: string, to = space) {
  const code = h(`${user}${role}${to}`);
  await asUser(db, by, 'select app.create_invite($1, $2, $3, 1)', [to, code, role]);
  await asUser(db, user, 'select app.accept_invite($1)', [code]);
}
const ask = (who: string) => asUser(db, who, 'select * from app.issue_delete_code($1, null)', [GOOD]);
const go = async (who: string, heirs: Record<string, string | null> = {}, code = GOOD) =>
  (await asUser<{ status: string; rooms: { space: string; rules: { rev: number; people: { id: string }[] } }[] }>(db, who, 'select * from app.delete_me($1, $2)', [code, JSON.stringify(heirs)]))[0]!;
const all = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
// every place in the database that still names this person, outside the audit log
async function traces(id: string, email: string) {
  const cols = await all(`select table_name t, column_name c, data_type d from information_schema.columns
    where table_schema = 'app' and data_type in ('uuid', 'text') and table_name <> 'audit_log'`);
  const found: string[] = [];
  for (const { t, c, d } of cols) if ((await all(`select 1 from app.${t} where ${c} = $1${d === 'uuid' ? '::uuid' : ''} limit 1`, [d === 'uuid' ? id : email])).length) found.push(`${t}.${c}`);
  return found;
}

const phoneOf = async (id: string) => {
  const t = (await all('select token_hash t from app.sessions where user_id = $1', [id]))[0].t;
  await asUser(db, id, 'select * from app.set_phone($1, $2, $3)', [t, `ExponentPushToken[${id}]`, 'loud']);
};

beforeEach(async () => {
  db = await freshDb();
  [mum, dad, kid, gran] = await Promise.all(['mum', 'dad', 'kid', 'gran'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string, string, string];
  space = (await asUser(db, mum, `select app.create_space('The Tans') id`))[0].id;
  await join(dad, mum, 'guardian');
  await join(kid, mum, 'child');
  await join(gran, mum, 'adult');
});

describe('deleting an account', () => {
  it('hands the family over and leaves nothing behind', async () => {
    await asUser(db, mum, 'select app.create_invite($1, $2, $3, 5)', [space, h('open'), 'adult']);
    await asUser(db, mum, 'select app.note_look($1, $2)', [space, gran]);
    await asUser(db, gran, 'select app.note_look($1, $2)', [space, mum]);
    await asUser(db, mum, `select app.set_photo('\\xffd8'::bytea)`);
    await asUser(db, mum, 'select app.accept_invite($1)', [h('nonsense')]);
    await asUser(db, mum, 'select app.niko_code($1)', [h('niko')]);
    await phoneOf(mum);
    await asUser(db, mum, `select app.save_plus($1, '\\x00', '\\x00', 'on', now() + interval '1 day', true, true)`, [h('bought')]);
    const [{ t: mums }] = await all('select token_hash t from app.sessions where user_id = $1', [mum]);
    await asUser(db, mum, `select app.add_passkey($1, $2, 0, 'Pixel 9', $3, $4)`, [h('passkey'), h('its key'), h('asked'), mums]);
    const report = 'select app.report_message($1, gen_random_uuid(), $2, $3, 5000, null, null)';
    await asUser(db, mum, report, [space, gran, 'x']);
    await asUser(db, gran, report, [space, mum, 'x']);
    expect(await ask(mum)).toEqual([{ status: 'sent', email: 'mum@x.co' }]);
    expect((await traces(mum, 'mum@x.co')).length).toBeGreaterThan(8); // the search does find things
    const before = Number((await all('select rules_rev r from app.spaces'))[0].r);
    const r = await go(mum, { [space]: dad });
    expect(r.status).toBe('ok');
    expect(r.rooms).toHaveLength(1);
    expect(r.rooms[0]!.rules.rev).toBeGreaterThan(before);
    expect(r.rooms[0]!.rules.people.map((p) => p.id).sort()).toEqual([dad, kid, gran].sort());
    expect(await traces(mum, 'mum@x.co')).toEqual([]);
    expect((await all('select owner_id o from app.spaces'))[0].o).toBe(dad);
    const roles = Object.fromEntries((await all('select user_id u, role r, guardian_id g from app.space_members')).map((m) => [m.u, [m.r, m.g]]));
    expect(roles).toEqual({ [dad]: ['owner', null], [kid]: ['child', dad], [gran]: ['adult', null] });
    expect((await all(`select detail::text d from app.audit_log where actor_id = $1`, [mum])).some((x) => /x\.co|Tan/.test(x.d))).toBe(false);
    expect((await signIn(db, 'mum@x.co')).id).not.toBe(mum); // starts afresh
  });

  it('wants an answer for every family, and only an adult in it can take over', async () => {
    const other = (await signIn(db, 'else@x.co')).id;
    await ask(mum);
    for (const heirs of [{}, { [space]: kid }, { [space]: mum }, { [space]: other }, { [other]: dad }]) await expect(go(mum, heirs)).rejects.toThrow(/heir_needed/);
    expect(await all('select 1 from app.space_members')).toHaveLength(4); // nothing happened
    expect((await go(mum, { [space]: gran })).status).toBe('ok'); // and the code still works
  });

  it('deletes the whole family when asked to, and nobody else', async () => {
    const theirs = (await asUser(db, dad, `select app.create_space('Work') id`))[0].id;
    await join(mum, dad, 'adult', theirs);
    await ask(mum);
    const { rooms } = await go(mum, { [space]: null });
    expect(rooms.map((r) => [r.space, r.rules.people.map((p) => p.id)])).toEqual([[space, []], [theirs, [dad]]]);
    expect((await all('select id from app.spaces')).map((s) => s.id)).toEqual([theirs]);
    expect(await all('select 1 from app.users')).toHaveLength(3);
  });

  it('gives the children of a guardian who goes to the owner, in families they left too', async () => {
    const lena = (await signIn(db, 'lena@x.co')).id;
    await join(lena, dad, 'child');
    await asUser(db, dad, 'select app.remove_member($1, $2)', [space, dad]); // left, but still written down as the guardian
    await ask(dad);
    expect((await go(dad)).rooms).toEqual([]);
    expect((await all('select guardian_id g from app.space_members where user_id = $1', [lena]))[0].g).toBe(mum);
  });

  it('lets a child go too', async () => {
    await ask(kid);
    expect((await go(kid)).rooms[0]!.rules.people).toHaveLength(3);
    expect(await traces(kid, 'kid@x.co')).toEqual([]);
  });

  it('takes only its own kind of code, a few times', async () => {
    await asUser(db, null, 'select app.auth_issue_code($1, $2, null)', ['gran@x.co', GOOD]);
    expect((await go(gran)).status).toBe('expired'); // a sign-in code
    await ask(gran);
    const [r] = await asUser(db, null, 'select status from app.auth_verify_code($1, $2, $3, $4)', ['gran@x.co', GOOD, h('t'), 'x']);
    expect(r.status).toBe('ok'); // asking for one kind leaves the other alone
    const [again] = await asUser(db, null, 'select status from app.auth_verify_code($1, $2, $3, $4)', ['gran@x.co', GOOD, h('t2'), 'x']);
    expect(again.status).toBe('expired'); // the code for deleting signs nobody in
    for (let i = 0; i < 5; i++) expect((await go(gran, {}, h('no'))).status).toBe('wrong_code');
    expect((await go(gran)).status).toBe('locked');
    expect((await go(dad)).status).toBe('expired'); // someone else's code
    await expect(go(null as never)).rejects.toThrow(/not_signed_in/);
    await expect(ask(null as never)).rejects.toThrow(/not_signed_in/);
  });

  it('counts both kinds of code in one limit, and hides the helpers', async () => {
    for (let i = 0; i < 4; i++) expect((await ask(gran))[0].status).toBe('sent'); // one more was the sign-in
    expect((await ask(gran))[0].status).toBe('rate_limited');
    await expect(asUser(db, gran, `select app.use_code('gran@x.co', $1, 'delete')`, [GOOD])).rejects.toThrow(/permission denied/);
    await expect(asUser(db, gran, `select app.issue_code('gran@x.co', $1, null, 'sign_in')`, [GOOD])).rejects.toThrow(/permission denied/);
  });
});
