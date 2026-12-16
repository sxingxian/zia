import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

export async function freshDb() {
  const db = new PGlite();
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  return db;
}

export const h = (s: string) => createHash('sha256').update(s).digest();
export const token = () => randomBytes(32).toString('hex');

// run statements as the API would: role app_user, app.user_id set for this transaction only
export async function asUser<T = any>(db: PGlite, userId: string | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query('set local role app_user');
    await tx.query(`select set_config('app.user_id', $1, true)`, [userId ?? '']);
    return (await tx.query<T>(sql, params)).rows;
  });
}

export async function signIn(db: PGlite, email: string) {
  const code = h('code-' + email);
  await asUser(db, null, 'select app.auth_issue_code($1, $2, null)', [email, code]);
  const t = h(token());
  const [r] = await asUser<{ status: string; user_id: string }>(db, null,
    'select * from app.auth_verify_code($1, $2, $3, $4)', [email, code, t, 'test']);
  return { id: r!.user_id, tokenHash: t };
}
