import { expect, it } from 'vitest';
import { good, Mover, sum, type Mode, type Note } from '../src/ridetest/ride.ts';

const MIN = 60_000;
const at = (m: number) => ({ lon: 103.85, lat: 1.29 + m / 111_320, acc: 20 });
const phone = { level: 50, charging: false, screen: false, saver: false, doze: false };
const fix = (t: number, from: Mode, on: boolean, mah: number): Note => ({ k: 'fix', at: t, from, on, late: 800, acc: 12, went: 0, ...phone, mah });

it('turns exact places on when the phone moves, and off when it has been still', () => {
  const m = new Mover();
  expect(m.step(at(0), false, 0)).toBeNull();
  expect(m.step(at(60), false, 2 * MIN)).toBeNull();
  expect(m.step({ ...at(400), acc: 900 }, false, 3 * MIN)).toBeNull(); // too rough to tell
  expect(m.step(at(400), false, 4 * MIN)).toBe('on');
  expect(m.step(at(700), true, 5 * MIN)).toBeNull();
  expect(m.step(at(720), true, 7.5 * MIN)).toBeNull();
  expect(m.step(at(720), true, 8.1 * MIN)).toBe('off');
});

it('counts the places and the battery of a ride', () => {
  const notes: Note[] = [{ k: 'begin', at: 0 }];
  for (let i = 0; i <= 5; i++) notes.push(fix(i * 2 * MIN, 'rough', false, 2500 - i)); // 30 mAh an hour
  notes.push({ k: 'on', at: 10 * MIN });
  for (let i = 1; i <= 120; i++) notes.push(fix(10 * MIN + i * 5_000, 'exact', true, 2495 - i / 12)); // 60 an hour
  notes.push({ k: 'off', at: 20 * MIN }, { k: 'end', at: 21 * MIN });
  const x = sum(notes, 99 * MIN);
  expect(x.minutes).toBe(21);
  expect(x.rides).toMatchObject([{ minutes: 10, places: 120, due: 120, first: 5, gap: 5, late: 0.8, locked: 120, each: [59, 60] }]);
  expect(x.battery.rough).toEqual({ minutes: 10, mah: 30, percent: 0.6 });
  expect(x.battery.exact).toEqual({ minutes: 10, mah: 60, percent: 1.2 });
  expect(good(x)).toBe(true);
});

it('does not call a silent ride good', () => {
  const notes: Note[] = [{ k: 'begin', at: 0 }, { k: 'on', at: MIN }, fix(MIN + 5_000, 'exact', true, 2500)];
  const x = sum(notes, 10 * MIN);
  expect(x.rides[0]!.gap).toBe(535);
  expect(good(x)).toBe(false);
});
