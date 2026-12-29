import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, signIn } from './helpers';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });

const as = <T = any>(role: string, sql: string, params: unknown[] = []) => db.transaction(async (tx) => {
  await tx.query(`set local role ${role}`);
  return (await tx.query<T>(sql, params)).rows;
});
const iv = Buffer.alloc(12, 1);
const save = (sealed = Buffer.alloc(40, 2), by = 'admin@example.com', name = 'lta') =>
  as('app_admin', 'select app.save_service_key($1, $2, $3, $4, $5)', [name, iv, sealed, '7Q2f', by]);

describe('service keys', () => {
  it('lets an admin add and see them, but never read them', async () => {
    await save();
    expect(await as('app_admin', 'select name, ends, refused_at from app.service_keys')).toEqual([{ name: 'lta', ends: '7Q2f', refused_at: null }]);
    await expect(as('app_admin', 'select sealed from app.service_keys')).rejects.toThrow(/permission denied/);
    await expect(as('app_admin', "select * from app.service_key('lta')")).rejects.toThrow(/permission denied/);
    await expect(as('app_admin', "update app.service_keys set ends = 'xxxx'")).rejects.toThrow(/permission denied/);
    await expect(as('app_admin', 'delete from app.service_keys')).rejects.toThrow(/permission denied/);
    await expect(save(undefined, '')).rejects.toThrow('forbidden');
  });
  it('shows an admin nothing about families', async () => {
    await signIn(db, 'mum@example.com');
    const tables = (await db.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'app' and tablename not in ('service_keys', 'bus_switches', 'text_versions', 'text_drafts')")).rows;
    expect(tables.length).toBeGreaterThan(8);
    for (const { t } of tables) await expect(as('app_admin', `select * from app.${t}`), t).rejects.toThrow(/permission denied/);
    await expect(as('app_admin', "select app.create_space('x')")).rejects.toThrow(/permission denied/);
  });
  it('gives the API the locked key only, and no way to change one', async () => {
    await save();
    const [k] = await asUser(db, null, "select * from app.service_key('lta')");
    expect({ version: k.version, bytes: k.sealed.length, refused: k.refused }).toEqual({ version: 1, bytes: 40, refused: false });
    await expect(asUser(db, null, 'select name from app.service_keys')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, "select app.save_service_key('lta', $1, $1, 'xxxx', 'me')", [iv])).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, 'select * from app.service_key_history(5)')).rejects.toThrow(/permission denied/);
  });
  it('writes every change down once, and forgets a refusal when the key is replaced', async () => {
    const works = (version: number, ok: boolean) => asUser(db, null, "select app.service_key_works('lta', $1, $2)", [version, ok]);
    await save();
    await works(1, true); // nothing new
    await works(1, false);
    await works(1, false);
    await save(Buffer.alloc(40, 3));
    await works(1, false); // about the key before
    const list = await as('app_admin', 'select action, name, by from app.service_key_history(200)');
    expect(list.map((x) => x.action)).toEqual(['key_replaced', 'key_refused', 'key_added']);
    expect(list[0]).toMatchObject({ name: 'lta', by: 'admin@example.com' });
    expect((await as('app_admin', 'select refused_at from app.service_keys'))[0].refused_at).toBeNull();
  });
});
