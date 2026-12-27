import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb, h, signIn } from './helpers';

let db: PGlite, mum: string, kid: string;
const start = async (who: string | null, link: string) => (await asUser<{ name: string | null; gone: string[] }>(db, who, 'select * from app.start_trip($1)', [h(link)]))[0]!;
const mine = async (who: string | null) => (await asUser<{ h: string }>(db, who, 'select app.my_trips() as h')).map((r) => r.h).sort();
const hexed = (...links: string[]) => links.map((l) => h(l).toString('hex')).sort();

beforeEach(async () => {
  db = await freshDb();
  [mum, kid] = await Promise.all(['mum', 'kid'].map(async (n) => (await signIn(db, `${n}@x.co`)).id)) as [string, string];
  const space = (await asUser(db, mum, `select app.create_space('The Tans') id`))[0].id;
  await asUser(db, mum, 'select app.create_invite($1, $2, $3, 1)', [space, h('i'), 'child']);
  await asUser(db, kid, 'select app.accept_invite($1)', [h('i')]);
  await db.query(`update app.users set display_name = 'Mum' where id = $1`, [mum]);
});

describe('trips shared by a link', () => {
  it('keeps three, and says which ones give way', async () => {
    expect(await start(mum, 'a')).toEqual({ name: 'Mum', gone: [] });
    await start(mum, 'b'); await start(mum, 'c');
    expect((await start(mum, 'd')).gone).toEqual(hexed('a'));
    expect(await mine(mum)).toEqual(hexed('b', 'c', 'd'));
    expect(await mine(kid)).toEqual([]);
  });
  it('gives none to a child, to nobody, and to a closed account', async () => {
    await expect(start(kid, 'a')).rejects.toThrow(/child_no_link/);
    // not even with a family of their own beside it
    await asUser(db, kid, `select app.create_space('Mine')`);
    await expect(start(kid, 'a')).rejects.toThrow(/child_no_link/);
    await expect(start(null, 'a')).rejects.toThrow(/not_signed_in/);
    await db.query('update app.users set blocked_at = now() where id = $1', [mum]);
    await expect(start(mum, 'a')).rejects.toThrow(/not_signed_in/);
  });
  it('forgets old ones, and those of someone who goes', async () => {
    await start(mum, 'a');
    await db.query(`update app.trips set at = now() - interval '10 hours'`);
    await start(mum, 'b');
    expect((await db.query('select 1 from app.trips')).rows).toHaveLength(1);
    await db.query('delete from app.space_members'); await db.query('delete from app.spaces where owner_id = $1', [mum]);
    await db.query('delete from app.users where id = $1', [mum]);
    expect((await db.query('select 1 from app.trips')).rows).toHaveLength(0);
  });
  it('shows the table and the portal’s function to nobody in the app', async () => {
    await expect(asUser(db, mum, 'select * from app.trips')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, mum, 'select app.trips_of($1)', [mum])).rejects.toThrow(/permission denied/);
  });
});
