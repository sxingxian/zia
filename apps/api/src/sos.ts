// The SOS of one family, inside its live room (room.ts). Everything an SOS needs is here, so it works while the
// database sleeps. Agreed rules: only you start yours; everyone else in the family gets an alarm, again and again until
// someone says "I'm coming"; you end it, or a guardian for a child, or it runs out. It beats a pause. The place is never
// in a notification, because those pass through Expo and then Google or Apple. Nothing here is ever logged.
import { SOS_KEEP_MS, SOS_MS, SOS_SHOWN_MS, type PastSos, type Rules, type Sos, type SosAct, type SosAnswer } from '@zia/shared';

const RINGS = [0, 30_000, 60_000, 120_000, 300_000]; // after the start
const PRACTICE_MS = 10 * 60_000;
const HOUR = 3_600_000;
const LOUD = 20; // alarms by one person in an hour. More still show on the map, but ring nobody
const PRACTICES = 5; // in an hour
const PUSH = 'https://exp.host/--/api/v2/push/send'; // up to 100 at once

type Row = { id: string; person: string; practice: number; at: number; ended: number | null; ended_by: string | null; ring: number; ring_at: number | null };
type Who = { id: string; name: string | null; role: string; phones: string };
type Ticket = { status: 'ok' | 'error'; details?: { error?: string } };

export class SosDesk {
  constructor(private sql: SqlStorage, private token?: string) {
    // ring: how many alarms went out. ring_at: when the next notification is due, an alarm or the news that it is over
    sql.exec(`create table if not exists who (id text primary key, name text, role text not null, phones text not null);
      create table if not exists sos (id text primary key, person text not null, practice int not null, at int not null, ended int, ended_by text, ring int not null, ring_at int);
      create table if not exists sos_answers (sos text not null, person text not null, state text not null, at int not null, primary key (sos, person));`);
  }

  // The people as the database has them. Whoever is gone leaves nothing behind.
  know(people: Rules['people']) {
    this.sql.exec('delete from who');
    for (const p of people) this.sql.exec('insert into who values (?, ?, ?, ?)', p.id, p.name, p.role, JSON.stringify(p.phones));
    this.sql.exec(`delete from sos where person not in (select id from who);
      delete from sos_answers where person not in (select id from who) or sos not in (select id from sos);
      update sos set ended_by = null where ended_by not in (select id from who);`);
  }

  // Is there a real SOS of this person now? Then their place is shared.
  on(person: string) { return !!this.open(person, 0); }
  private open(person: string, practice: 0 | 1) {
    return this.rows('person = ? and practice = ? and ended is null', person, practice)[0];
  }
  private rows(where: string, ...args: (string | number)[]) { return this.sql.exec<Row>(`select * from sos where ${where} order by at desc`, ...args).toArray(); }
  private who() { return this.sql.exec<Who>('select * from who').toArray(); }

  // Whose SOS it was about; null: it does not count
  act(user: string, act: SosAct): string | null {
    const now = Date.now();
    if (act.do === 'start') return this.start(user, act.id, act.practice, now);
    const s = this.rows('id = ? and ended is null', act.id)[0];
    if (!s) return null;
    if (act.do === 'end') {
      const role = (id: string) => this.who().find((w) => w.id === id)?.role ?? '';
      if (user !== s.person && !(role(s.person) === 'child' && ['owner', 'guardian'].includes(role(user)))) return null;
      this.end(s, user, now);
    } else {
      if (user === s.person) return null;
      // "seen" is said by opening Zia, so it never takes back "coming"
      this.sql.exec(`insert into sos_answers values (?1, ?2, ?3, ?4) on conflict (sos, person) do update set state = ?3, at = ?4 where state not in ('coming', ?3)`, s.id, user, act.do, now);
      if (act.do === 'coming') this.sql.exec('update sos set ring_at = null where id = ?', s.id);
    }
    return s.person;
  }

  private start(user: string, id: string, practice: boolean, now: number) {
    const known = this.rows('id = ?', id)[0]; // the same one again, perhaps after it ended: nothing starts twice
    if (known) return known.person === user ? user : null;
    if (this.open(user, 0)) return user; // one at a time; a practice does not hide a real one
    const tried = this.open(user, 1);
    if (tried && practice) return user;
    if (tried) this.end(tried, user, now);
    const lately = this.rows('person = ? and practice = ? and at > ?', user, practice ? 1 : 0, now - HOUR).length;
    if (practice && lately >= PRACTICES) return null;
    this.sql.exec('insert into sos values (?, ?, ?, ?, null, null, 0, ?)', id, user, practice ? 1 : 0, now, lately < LOUD ? now : null);
    for (const w of this.who()) if (w.id !== user) this.answer(id, w.id, w.phones === '[]' ? 'none' : 'sent', now);
    return user;
  }
  private answer(id: string, person: string, state: SosAnswer['state'], at: number) {
    this.sql.exec(`insert into sos_answers values (?1, ?2, ?3, ?4) on conflict (sos, person) do update set state = ?3, at = ?4 where state in ('sent', 'none') and state <> ?3`, id, person, state, at);
  }
  private end(s: Row, by: string | null, now: number) {
    this.sql.exec('update sos set ended = ?, ended_by = ?, ring_at = ? where id = ?', now, by, s.practice ? null : now, s.id);
  }

  // What the family sees of a person: an SOS that is on, or was until just now
  of(person: string, now: number): Sos | undefined {
    const s = this.open(person, 0) ?? this.rows('person = ? and (ended is null or (ended > ? and practice = 0))', person, now - SOS_SHOWN_MS)[0];
    return s && this.told(s);
  }
  past(): PastSos[] { return this.rows('practice = 0').map((s) => ({ ...this.told(s), person: s.person })); }
  private told(s: Row): Sos {
    const answers = this.sql.exec<SosAnswer & { person: string }>('select person, state, at from sos_answers where sos = ?', s.id).toArray();
    return { id: s.id, practice: !!s.practice, at: s.at, ended: s.ended, by: s.ended_by, answers: Object.fromEntries(answers.map(({ person, state, at }) => [person, { state, at }])) };
  }

  // --- by the clock of the room ---

  // When there is something to do again
  next() {
    const now = Date.now();
    return Math.min(Infinity, ...this.rows('true').flatMap((s) => [
      s.ring_at ?? Infinity,
      s.ended === null ? s.at + (s.practice ? PRACTICE_MS : SOS_MS) : s.ended + SOS_SHOWN_MS > now ? s.ended + SOS_SHOWN_MS : s.at + SOS_KEEP_MS,
    ]));
  }

  // Ends what ran out and forgets what is old. Returns whose SOS ended.
  tidy(now: number) {
    const out = this.rows('ended is null and at + case practice when 1 then ? else ? end <= ?', PRACTICE_MS, SOS_MS, now);
    for (const s of out) this.end(s, null, now);
    this.sql.exec('delete from sos where at + ? <= ? or (practice = 1 and ended + ? <= ?)', SOS_KEEP_MS, now, SOS_SHOWN_MS, now);
    this.sql.exec('delete from sos_answers where sos not in (select id from sos)');
    return out.map((s) => s.person);
  }

  async ring() {
    await Promise.all(this.rows('ring_at <= ?', Date.now()).map((s) => this.notify(s)));
  }

  private async notify(s: Row) {
    const people = this.who(), name = (id: string | null) => people.find((w) => w.id === id)?.name ?? 'Someone';
    const answered = new Set(this.sql.exec<{ person: string }>(`select person from sos_answers where sos = ? and state in ('seen', 'coming')`, s.id).toArray().map((a) => a.person));
    const to = people.filter((w) => w.id !== s.person && (s.ended !== null || !answered.has(w.id)))
      .flatMap((w) => (JSON.parse(w.phones) as string[]).map((address) => ({ person: w.id, address })));
    const tickets = await this.push(to.map((t) => t.address), s, words(s, name(s.person), name(s.ended_by)));

    // While that was on its way, someone may have answered or ended it: what they changed stands
    const now = Date.now(), is = this.rows('id = ?', s.id)[0];
    if (!is) return;
    if (tickets && s.ended === null) for (const id of new Set(to.map((t) => t.person))) {
      this.answer(s.id, id, to.some((t, i) => t.person === id && tickets[i]?.status === 'ok') ? 'sent' : 'none', now);
    }
    if (is.ended !== s.ended || is.ring_at === null) return;
    // Not delivered to Expo: soon again. The news that it is over is worth an hour of trying.
    const ring = tickets ? s.ring + 1 : s.ring;
    const again = !tickets ? (s.ended !== null && now - s.ended > HOUR ? null : now + (now - s.at < 300_000 ? 10_000 : 60_000))
      : s.ended !== null || s.practice || ring >= RINGS.length ? null : Math.max(now, s.at + RINGS[ring]!);
    this.sql.exec('update sos set ring = ?, ring_at = ? where id = ?', ring, again, s.id);
  }

  // shortcut: Expo's receipts, 15 minutes later, are not read; a phone that is gone is noticed at the next alarm.
  private async push(to: string[], s: Row, text: { title: string; body: string }): Promise<Ticket[] | null> {
    const over = s.ended !== null, all: Ticket[] = [];
    for (let i = 0; i < to.length; i += 100) {
      const res = await fetch(PUSH, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(this.token && { authorization: `Bearer ${this.token}` }) },
        body: JSON.stringify(to.slice(i, i + 100).map((address) => ({
          to: address, ...text, data: { sos: s.id, person: s.person, ...(s.practice && { practice: true }) },
          priority: 'high', channelId: over ? 'sos-over' : 'sos', sound: 'default', interruptionLevel: over ? 'active' : 'time-sensitive',
          tag: s.id, collapseId: s.id, ttl: SOS_MS / 1000, // each one takes the place of the one before
        }))),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const got = res?.ok ? ((await res.json().catch(() => null)) as { data?: Ticket[] } | null)?.data : null;
      if (!got) { console.error('push:', res?.status ?? 'no answer'); return null; }
      all.push(...got);
    }
    return all;
  }
}

function words(s: Row, name: string, by: string) {
  if (s.practice) return { title: `Practice SOS from ${name}`, body: 'Nobody needs help. This only shows that the alarm works.' };
  if (s.ended === null) return { title: `SOS from ${name}`, body: `Open Zia to see where ${name} is.` };
  if (s.ended_by === null) return { title: `The SOS from ${name} ran out`, body: `Nobody said that ${name} is safe. Please check.` };
  return s.ended_by === s.person ? { title: `${name} is safe`, body: `${name} ended the SOS.` } : { title: `The SOS from ${name} is over`, body: `${by} ended it.` };
}
