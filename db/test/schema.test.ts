import { describe, expect, it } from 'vitest';
import { asUser, freshDb, h, signIn, token } from './helpers';

describe('sign-in', () => {
  it('issues a code, verifies it once, and creates a session', async () => {
    const db = await freshDb();
    const code = h('123456');
    expect((await asUser(db, null, 'select app.auth_issue_code($1,$2,null) s', ['Mum@Example.com', code]))[0].s).toBe('sent');
    const t = h(token());
    const [ok] = await asUser(db, null, 'select * from app.auth_verify_code($1,$2,$3,$4)', ['mum@example.com', code, t, 'iPhone']);
    expect(ok.status).toBe('ok');
    expect(ok.is_new).toBe(true);
    expect((await asUser(db, null, 'select app.session_user($1) u', [t]))[0].u).toBe(ok.user_id);
    // the same code cannot be used twice
    const [again] = await asUser(db, null, 'select * from app.auth_verify_code($1,$2,$3,$4)', ['mum@example.com', code, h(token()), 'x']);
    expect(again.status).toBe('expired');
  });

  it('locks a code after five wrong tries', async () => {
    const db = await freshDb();
    await asUser(db, null, 'select app.auth_issue_code($1,$2,null)', ['a@b.co', h('111111')]);
    for (let i = 0; i < 5; i++) {
      const [r] = await asUser(db, null, 'select * from app.auth_verify_code($1,$2,$3,$4)', ['a@b.co', h('000000'), h(token()), 'x']);
      expect(r.status).toBe('wrong_code');
    }
    const [r] = await asUser(db, null, 'select * from app.auth_verify_code($1,$2,$3,$4)', ['a@b.co', h('111111'), h(token()), 'x']);
    expect(r.status).toBe('locked');
  });

  it('rate-limits codes per email', async () => {
    const db = await freshDb();
    for (let i = 0; i < 5; i++) await asUser(db, null, 'select app.auth_issue_code($1,$2,null)', ['a@b.co', h(String(i))]);
    expect((await asUser(db, null, 'select app.auth_issue_code($1,$2,null) s', ['a@b.co', h('x')]))[0].s).toBe('rate_limited');
  });

  it('signs out by revoking the session', async () => {
    const db = await freshDb();
    const u = await signIn(db, 'a@b.co');
    await asUser(db, null, 'select app.auth_sign_out($1)', [u.tokenHash]);
    expect((await asUser(db, null, 'select app.session_user($1) u', [u.tokenHash]))[0].u).toBeNull();
  });

  it('keeps sign-in tables away from the API role', async () => {
    const db = await freshDb();
    await expect(asUser(db, null, 'select * from app.email_codes')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, 'select * from app.sessions')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, 'select * from app.audit_log')).rejects.toThrow(/permission denied/);
  });
});

describe('spaces and invites', () => {
  it('lets members see their own family only', async () => {
    const db = await freshDb();
    const mum = await signIn(db, 'mum@x.co');
    const other = await signIn(db, 'other@x.co');
    const [{ id }] = await asUser(db, mum.id, `select app.create_space('The Tans') id`);
    await asUser(db, other.id, `select app.create_space('Someone else')`);
    expect(await asUser(db, mum.id, 'select name from app.spaces')).toEqual([{ name: 'The Tans' }]);
    expect(await asUser(db, other.id, 'select name from app.spaces where id = $1', [id])).toEqual([]);
    expect(await asUser(db, other.id, 'select email from app.users order by email')).toEqual([{ email: 'other@x.co' }]);
    expect(await asUser(db, null, 'select * from app.spaces')).toEqual([]);
  });

  it('allows one free owned space', async () => {
    const db = await freshDb();
    const mum = await signIn(db, 'mum@x.co');
    await asUser(db, mum.id, `select app.create_space('One')`);
    await expect(asUser(db, mum.id, `select app.create_space('Two')`)).rejects.toThrow(/plan_required/);
  });

  it('joins with an invite, links a child to the inviter, and counts uses', async () => {
    const db = await freshDb();
    const mum = await signIn(db, 'mum@x.co');
    const kid = await signIn(db, 'kid@x.co');
    const [{ id }] = await asUser(db, mum.id, `select app.create_space('The Tans') id`);
    await asUser(db, mum.id, `select app.create_invite($1, $2, 'child', 1)`, [id, h('INVITE1')]);
    expect((await asUser(db, kid.id, 'select app.accept_invite($1) s', [h('INVITE1')]))[0].s).toBe(id);
    const members = await asUser(db, kid.id, 'select role, guardian_id from app.space_members order by role');
    expect(members).toEqual([{ role: 'owner', guardian_id: null }, { role: 'child', guardian_id: mum.id }]);
    const third = await signIn(db, 'third@x.co');
    expect((await asUser(db, third.id, 'select app.accept_invite($1) s', [h('INVITE1')]))[0].s).toBeNull();
  });

  it('stops children and outsiders from inviting', async () => {
    const db = await freshDb();
    const mum = await signIn(db, 'mum@x.co');
    const kid = await signIn(db, 'kid@x.co');
    const [{ id }] = await asUser(db, mum.id, `select app.create_space('The Tans') id`);
    await asUser(db, mum.id, `select app.create_invite($1, $2, 'child', 1)`, [id, h('K')]);
    await asUser(db, kid.id, 'select app.accept_invite($1)', [h('K')]);
    await expect(asUser(db, kid.id, `select app.create_invite($1, $2, 'adult', 1)`, [id, h('X')])).rejects.toThrow(/forbidden/);
    const outsider = await signIn(db, 'out@x.co');
    await expect(asUser(db, outsider.id, `select app.create_invite($1, $2, 'adult', 1)`, [id, h('Y')])).rejects.toThrow(/forbidden/);
  });

  it('rate-limits invite guessing', async () => {
    const db = await freshDb();
    const u = await signIn(db, 'guess@x.co');
    for (let i = 0; i < 10; i++) expect((await asUser(db, u.id, 'select app.accept_invite($1) s', [h('nope' + i)]))[0].s).toBeNull();
    await expect(asUser(db, u.id, 'select app.accept_invite($1)', [h('nope')])).rejects.toThrow(/rate_limited/);
  });

  it('chains the audit log and refuses edits', async () => {
    const db = await freshDb();
    const mum = await signIn(db, 'mum@x.co');
    await asUser(db, mum.id, `select app.create_space('The Tans')`);
    const rows = (await db.query<any>('select prev_hash, hash from app.audit_log order by id')).rows;
    expect(rows.length).toBe(2);
    expect(Buffer.from(rows[1].prev_hash).equals(Buffer.from(rows[0].hash))).toBe(true);
    await expect(db.query('delete from app.audit_log')).rejects.toThrow(/append-only/);
  });
});
