// Who is in the lock of the family chat. The phones lock and open the words themselves (apps/mobile/modules/zia-lock) and
// this room cannot. It keeps what they need for that: the changes of the lock in one order, what a new phone needs to come
// in, and the list of phones that may read. Nobody may write before a phone that may not read any more has been taken out.
import { LOCK_KEEP_MS, type Card, type LockState } from '@zia/shared';

const PHONES = 8; // of one person: the one that was here the longest ago makes way
type Mine = { turn: number; v: number; must: number; info: string | null };

export class Door {
  changed = false; // the phones have to hear of it

  constructor(private sql: SqlStorage, private may: (user: string) => boolean) {
    sql.exec(`create table if not exists door (one int primary key check (one = 1), turn int not null, v int not null, must int not null, info text);
      insert or ignore into door values (1, 0, 0, 0, null);
      create table if not exists doors (phone text primary key, person text not null, session text not null, seen int not null) without rowid;`);
  }

  private get now() { return this.sql.exec<Mine>('select turn, v, must, info from door').one(); }
  whose(phone: string) { return this.in(phone); }
  private in(phone: string) { return this.sql.exec<{ person: string }>('select person from doors where phone = ?', phone).toArray()[0]?.person; }

  state(): LockState {
    const { turn, v, must } = this.now;
    return { turn, v, tidy: !!must, stay: this.sql.exec<Card>('select person as user, phone from doors order by phone').toArray(), people: this.sql.exec<{ id: string }>('select id from who').toArray().map((w) => w.id) };
  }
  forIn() { const { info, turn } = this.now; return { info, turn }; }

  // It is there, with this sign-in
  seen(user: string, phone: string, session: string) { this.sql.exec('update doors set seen = ?, session = ? where phone = ? and person = ?', Date.now(), session, phone, user); }
  // Whether what it locked can be opened by exactly those who may read it
  open(user: string, phone: string | undefined, turn: number | undefined) { const d = this.now; return !!phone && this.in(phone) === user && turn === d.turn && !d.must; }

  // A phone comes in, or takes others out. False: someone was faster, so it has to look again
  take(user: string, phone: string, session: string, said: { info: string; turn: number; v: number; tidy: boolean }, next: () => number) {
    const d = this.now, whose = this.in(phone);
    if (said.turn !== d.turn || (whose && whose !== user) || (said.tidy && (said.v !== d.v || !whose))) return null;
    const rev = next();
    this.sql.exec('insert or replace into doors values (?, ?, ?, ?)', phone, user, session, Date.now());
    this.sql.exec('update door set turn = ?, info = ?, v = v + 1, must = ?', rev, said.info, said.tidy ? 0 : d.must);
    if (!whose) this.out('person = ?1 and phone not in (select phone from doors where person = ?1 order by seen desc, phone = ?2 desc limit ?3)', user, phone, PHONES);
    this.changed = true;
    return rev;
  }

  private out(where: string, ...args: (string | number)[]) {
    if (!this.sql.exec(`delete from doors where ${where} returning phone`, ...args).toArray().length) return;
    this.changed = true;
    if (this.sql.exec('select 1 from doors limit 1').toArray().length) this.sql.exec('update door set must = 1, v = v + 1');
    else this.sql.exec('update door set must = 0, v = v + 1, info = null'); // nobody is in: the next one begins anew
  }
  end(session: string) { this.out('session = ?', session); }
  // Whoever left, may not use the chat, or was away for too long
  check(now = Date.now()) {
    this.out('seen <= ?', now - LOCK_KEEP_MS);
    for (const { person } of this.sql.exec<{ person: string }>('select distinct person from doors').toArray()) if (!this.may(person)) this.out('person = ?', person);
  }
  due() { return (this.sql.exec<{ seen: number | null }>('select min(seen) as seen from doors').one().seen ?? Infinity) + LOCK_KEEP_MS; }
}
