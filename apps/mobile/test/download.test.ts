import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo/fetch', () => ({ fetch: net.fetch }));
vi.mock('../src/trial', () => ({ TRIAL: false }));
import { download } from '../src/api';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const body = (parts: (Uint8Array | 'silence')[]) => ({ ok: true, body: { getReader: () => ({ read: async () => { const p = parts.shift(); return p === 'silence' ? new Promise(() => {}) : p ? { done: false, value: p } : { done: true }; }, cancel: async () => {} }) } });
const bytes = (n: number) => new Uint8Array(n).fill(1);

it('puts a file together and says how much is here', async () => {
  net.fetch.mockResolvedValue(body([bytes(2), bytes(3)]));
  const seen: number[] = [];
  expect(await download('/x', new AbortController().signal, 9, (n) => seen.push(n))).toEqual(bytes(5));
  expect(seen).toEqual([2, 5]);
  expect(vi.getTimerCount()).toBe(0);
});
it('gives up on a line that went dead, before the first byte or halfway', async () => {
  for (const answer of [new Promise(() => {}), Promise.resolve(body([bytes(2), 'silence']))]) {
    net.fetch.mockReturnValue(answer);
    const got = expect(download('/x', new AbortController().signal, 9)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(30_000);
    await got;
  }
});
it('stops when told to, even if the network does not listen', async () => {
  net.fetch.mockReturnValue(new Promise(() => {}));
  const stop = new AbortController(), got = expect(download('/x', stop.signal, 9)).rejects.toThrow();
  stop.abort();
  await got;
  await expect(download('/x', stop.signal, 9)).rejects.toThrow();
  expect(vi.getTimerCount()).toBe(0);
});
