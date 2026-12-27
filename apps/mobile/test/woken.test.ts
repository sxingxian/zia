import { describe, expect, it, vi } from 'vitest';
import { handOn, MOST, QUIET, type Deps } from '../src/moments/woken';

const space = '11111111-1111-4111-8111-111111111111', want = { ask: 'a1', id: 'p1', size: 'big' as const };
function phone(change: Partial<Deps> = {}) {
  const s = { said: [] as unknown[], closed: 0, done: 0, gave: [] as string[], opened: [] as string[], on: null as Parameters<Deps['line']>[1] | null };
  const d: Deps = {
    me: async () => 'mum', open: (me) => void s.opened.push(me),
    body: async (_s, id) => (id === 'p1' ? { body: new Blob(['x']), done: () => void s.done++ } : null),
    line: async (_s, on) => { s.on = on; return { send: (t) => void s.said.push(JSON.parse(t)), close: () => void s.closed++ }; },
    give: async (_s, w) => { s.gave.push(w.ask); },
    wait: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); }, ...change,
  };
  return { s, d };
}
const tick = () => vi.advanceTimersByTimeAsync(0);

describe('a closed phone that was woken', () => {
  it('hands on what it has, says what it has not, and sleeps again', async () => {
    vi.useFakeTimers();
    const { s, d } = phone(), done = vi.fn(), p = handOn(space, d).then(done);
    await tick(); s.on!.open();
    s.on!.message(JSON.stringify({ all: [] })); s.on!.message('no json');
    s.on!.message(JSON.stringify({ want })); s.on!.message(JSON.stringify({ want: { ...want, ask: 'a2', id: 'p2' } }));
    await tick();
    expect(s.said).toEqual([{ awake: true }, { have: 'a1' }, { lack: 'a2' }]);
    expect([s.gave, s.done]).toEqual([['a1'], 1]);
    await vi.advanceTimersByTimeAsync(QUIET - 1); expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); await p;
    expect(s.closed).toBe(1);
    vi.useRealTimers();
  });
  it('never stays up for long, not even with a slow photo', async () => {
    vi.useFakeTimers();
    const { s, d } = phone({ give: () => new Promise(() => undefined) }), p = handOn(space, d);
    await tick(); s.on!.open(); s.on!.message(JSON.stringify({ want }));
    await vi.advanceTimersByTimeAsync(QUIET * 2); expect(s.closed).toBe(0);
    await vi.advanceTimersByTimeAsync(MOST); await p;
    expect(s.closed).toBe(1);
    vi.useRealTimers();
  });
  it('does nothing for nobody, or for what is no space, and gives up without a line', async () => {
    const out = phone({ me: async () => null }); await handOn(space, out.d); expect(out.s.on).toBeNull();
    const odd = phone(); await handOn('../me', odd.d); expect(odd.s.opened).toEqual([]);
    await handOn(space, phone({ line: async () => { throw new Error('offline'); } }).d);
    const { s, d } = phone(), p = handOn(space, d); await vi.waitFor(() => expect(s.on).toBeTruthy()); s.on!.close(); await p;
  });
});
