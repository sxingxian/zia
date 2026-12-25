import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { everyPlace } from '../../packages/shared/src/places';
import { asUser, freshDb } from './helpers';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });
const admin = <T = any>(sql: string, params: unknown[] = []) => db.transaction(async (tx) => { await tx.query('set local role app_admin'); return (await tx.query<T>(sql, params)).rows; });
const turn = (place: string, on: boolean, why: string | null = 'off', by = 'a@example.com') => admin('select app.set_bus_switch($1, $2, $3, $4)', [place, on, why, by]);

describe('bus switches', () => {
  it('turns places off and on, and writes each change down once', async () => {
    await turn('MY.johor', false, 'timetable');
    await turn('MY.johor', false, 'timetable');
    expect(await asUser(db, null, 'select * from app.bus_switches_off()')).toEqual([{ place: 'MY.johor', why: 'timetable' }]);
    await turn('MY.johor', true);
    await turn('MY.johor', true);
    expect(await asUser(db, null, 'select * from app.bus_switches_off()')).toEqual([]);
    expect((await admin('select action, name, by from app.admin_history(200)'))).toEqual([{ action: 'bus_on', name: 'MY.johor', by: 'a@example.com' }, { action: 'bus_off', name: 'MY.johor', by: 'a@example.com' }]);
  });
  it('takes every place there is and nothing else', async () => {
    for (const { id } of everyPlace()) await turn(id, false);
    for (const bad of ['my', 'MY.', 'MY.a.b.c', "MY';--"]) await expect(turn(bad, false), bad).rejects.toThrow(/check constraint/);
    await expect(turn('SG', false, 'because')).rejects.toThrow(/check constraint/);
    await expect(turn('SG', false, 'off', '')).rejects.toThrow('forbidden');
  });
  it('is only for admins', async () => {
    await expect(asUser(db, null, "select app.set_bus_switch('SG', false, 'off', 'me')")).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, 'select * from app.bus_switches')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, 'select * from app.admin_history(5)')).rejects.toThrow(/permission denied/);
    await expect(admin("delete from app.bus_switches")).rejects.toThrow(/permission denied/);
  });
});
