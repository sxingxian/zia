// Photos and files of the chat, handed from one phone of the family to another. They are kept on the phones only: this room asks a
// phone that is there now, checks that it gives the very one that was sent (a file in pieces), and passes it on from memory. Nothing of it
// is ever written down, here or anywhere. When no phone has it, the one that asked tries again later.
import type { ThingsMessage, Want } from '@zia/shared';
import { printOf } from './crypto';

export type Holder = { user: string; send(m: ThingsMessage): void };
type Ask = { want: Want; print: string; left: Holder[]; now?: Holder; coming: boolean; done: ((b: Uint8Array | null) => void)[]; timer?: ReturnType<typeof setTimeout> };
const ANSWER_MS = 5_000; // a phone that is there says at once whether it has it
type Size = Want['size'];
const sort = (size: Size) => (size === 'big' || size === 'full' ? size : 'part');
const COMES_MS = { big: 30_000, full: 90_000, part: 90_000 } as const;
const MOST = { big: 8, full: 2, part: 4 } as const; // at the same time, as they are in memory

export class Post {
  private asks = new Map<string, Ask>();

  // Null: nobody who is there has it. Several who ask for the same one get it from one phone at once
  get(id: string, size: Size, print: string, holders: Holder[]): Promise<Uint8Array | null> {
    const known = [...this.asks.values()].find((a) => a.want.id === id && a.want.size === size);
    if (known) return new Promise((done) => known.done.push(done));
    if (!holders.length || [...this.asks.values()].filter((a) => sort(a.want.size) === sort(size)).length >= MOST[sort(size)]) return Promise.resolve(null);
    return new Promise((done) => {
      const a: Ask = { want: { ask: crypto.randomUUID(), id, size }, print, left: holders, coming: false, done: [done] };
      this.asks.set(a.want.ask, a);
      this.next(a);
    });
  }
  private next(a: Ask) {
    clearTimeout(a.timer);
    a.coming = false;
    a.now = a.left.shift();
    if (!a.now) return this.end(a, null);
    a.timer = setTimeout(() => this.next(a), ANSWER_MS);
    a.now.send({ want: a.want });
  }
  private end(a: Ask, b: Uint8Array | null) {
    clearTimeout(a.timer);
    this.asks.delete(a.want.ask);
    for (const f of a.done) f(b);
  }

  // What the phone that was asked says
  says(user: string, said: { have: string } | { lack: string }) {
    const a = this.asks.get('have' in said ? said.have : said.lack);
    if (!a || a.now?.user !== user) return;
    if ('lack' in said) return void (a.coming || this.next(a));
    if (a.coming) return;
    a.coming = true;
    clearTimeout(a.timer);
    a.timer = setTimeout(() => this.next(a), COMES_MS[sort(a.want.size)]);
  }
  async give(user: string, id: string, ask: string, b: Uint8Array) {
    const a = this.asks.get(ask);
    if (!a || a.now?.user !== user || a.want.id !== id) return false;
    const same = (await printOf(b)) === a.print;
    if (this.asks.get(ask) !== a) return false; // it took too long
    if (same) this.end(a, b); else this.next(a);
    return same;
  }
}
