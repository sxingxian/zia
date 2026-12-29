import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { asUser, freshDb } from './helpers';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });
const admin = <T = any>(sql: string, params: unknown[] = []) => db.transaction(async (tx) => { await tx.query('set local role app_admin'); return (await tx.query<T>(sql, params)).rows; });
const day = (ahead: number) => new Date(Date.now() + 8 * 3_600_000 + ahead * 86_400_000).toISOString().slice(0, 10);
const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const publish = async (text: string, ahead = 0, by = 'a@example.com', mark = md5(text)) => {
  await admin("select app.save_text_draft('privacy', $1)", [text]);
  return (await admin("select app.publish_text('privacy', $1, $2::date, 'ours', $3) ok", [mark, day(ahead), by]))[0].ok;
};
const site = () => asUser(db, null, "select * from app.site_text('privacy')");

describe('texts', () => {
  it('shows what is in force and what is announced', async () => {
    expect(await site()).toEqual([]);
    await publish('one');
    await publish('two', 9);
    expect(await site()).toEqual(expect.arrayContaining([{ text: 'one', starts: day(0), now: true }, { text: 'two', starts: day(9), now: false }]));
    await db.query("update app.text_versions set starts = starts - 9 where n = 2"); // nine days later
    expect(await site()).toEqual([{ text: 'two', starts: day(0), now: true }]);
  });
  it('lets a later version take the place of an announced one', async () => {
    await publish('one'); await publish('two', 9); await publish('three');
    expect(await site()).toEqual([{ text: 'three', starts: day(0), now: true }]);
  });
  it('publishes only the draft that was looked at, once, and writes it down', async () => {
    expect(await publish('new', 0, 'a@example.com', md5('old'))).toBe(false);
    expect(await publish('new')).toBe(true);
    expect((await admin("select app.publish_text('privacy', $1, $2::date, '', 'a') ok", [md5('new'), day(0)]))[0].ok).toBe(false);
    expect(await admin('select action, name, by from app.admin_history(9)')).toEqual([{ action: 'text_published', name: 'privacy', by: 'a@example.com' }]);
    await expect(publish('x', -1)).rejects.toThrow('bad_day');
    await expect(publish('x', 400)).rejects.toThrow('bad_day');
    await expect(publish('x', 0, '')).rejects.toThrow('forbidden');
  });
  it('is written by admins only, and a version never changes', async () => {
    await publish('one');
    for (const sql of ["update app.text_versions set text = 'x'", 'delete from app.text_versions', "insert into app.text_drafts (name, text) values ('terms', 'x')"]) await expect(admin(sql), sql).rejects.toThrow(/permission denied/);
    for (const sql of ['select * from app.text_versions', 'select * from app.text_drafts', "select app.save_text_draft('terms', 'x')", "select app.publish_text('terms', '', now()::date, '', 'me')"]) await expect(asUser(db, null, sql), sql).rejects.toThrow(/permission denied/);
    await expect(admin("select app.save_text_draft('other', 'x')")).rejects.toThrow(/check constraint/);
  });
  it('tells the app only what has words, and never what was overtaken', async () => {
    const tell = async (text: string, ahead: number, news: string | null) => { await admin("select app.save_text_draft('privacy', $1)", [text]); return (await admin("select app.publish_text('privacy', $1, $2::date, '', 'a', $3) ok", [md5(text), day(ahead), news]))[0].ok; };
    const news = async () => (await asUser(db, null, 'select n, now, news from app.text_news()'));
    expect(await tell('one', 0, ' ')).toBe(true);
    await tell('two', 9, ' We added polls. ');
    expect(await news()).toEqual([{ n: 2, now: false, news: 'We added polls.' }]);
    await tell('two, typo', 9, null);
    expect(await news()).toHaveLength(1);
    await tell('three', 0, 'Now');
    expect(await news()).toEqual([{ n: 4, now: true, news: 'Now' }]);
    await expect(tell('four', 0, 'x'.repeat(401))).rejects.toThrow(/check constraint/);
    await expect(admin('select * from app.text_news()')).rejects.toThrow(/permission denied/);
  });
});
