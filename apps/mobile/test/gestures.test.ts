import { beforeEach, expect, test, vi } from 'vitest';
import { gestures } from '../src/map/gestures.ts';

type On = Record<'onPanResponderGrant' | 'onPanResponderMove' | 'onPanResponderRelease', (e: unknown) => void>;
vi.mock('react-native', () => ({ PanResponder: { create: (on: unknown) => on } }));
const at = (t: number, x: number, down = true) => ({ nativeEvent: { timestamp: t, pageX: x, pageY: 0, touches: down ? [{ pageX: x, pageY: 0 }] : [], changedTouches: [{ pageX: x, pageY: 0 }] } });
let said: string[], on: On;
beforeEach(() => {
  vi.useFakeTimers(); said = [];
  on = gestures(() => null, () => ({ width: 400, height: 800 }), () => said.push('tap'), () => undefined, () => false, () => said.push('hold')) as unknown as On;
});

test('a finger that stays asks for the way, once', () => {
  on.onPanResponderGrant(at(0, 100)); vi.advanceTimersByTime(500); expect(said).toEqual([]);
  vi.advanceTimersByTime(100); expect(said).toEqual(['hold']);
  on.onPanResponderRelease(at(900, 100, false)); vi.advanceTimersByTime(2_000);
  expect(said).toEqual(['hold']);
});
// The app is busy for a second: one beat comes late, and only then what the finger did in the meantime
test('a busy phone does not take a quick tap for a finger that stays', () => {
  on.onPanResponderGrant(at(0, 100)); vi.advanceTimersToNextTimer();
  on.onPanResponderRelease(at(120, 100, false)); vi.advanceTimersByTime(2_000);
  expect(said).toEqual(['tap']);
});
test('nor a quick swipe, even when its moves were skipped', () => {
  on.onPanResponderGrant(at(0, 100)); vi.advanceTimersToNextTimer();
  on.onPanResponderRelease(at(150, 300, false)); vi.advanceTimersByTime(2_000);
  expect(said).toEqual([]);
});
test('a long finger on a busy phone still counts once it leaves', () => {
  on.onPanResponderGrant(at(0, 100)); on.onPanResponderRelease(at(700, 100, false)); vi.advanceTimersByTime(2_000);
  expect(said).toEqual(['hold']);
});
