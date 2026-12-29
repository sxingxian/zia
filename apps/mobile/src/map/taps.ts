// What a tap on a sign of the map means. A station or a stop opens its own card, whatever is known about it by then, and never
// the directions. Pure, tested in Node.
import type { BusStop, LonLat } from '@zia/shared';
import { nearest } from '../bus/say.ts';
import { TALL, type Label } from './labels.ts';

type Known = { cc: string | null; stops: BusStop[]; stopsFailed: string | null; nobody: boolean; off: unknown };
const SAME = 0.06; // km between a stop of the map and the same one of the bus service

// The stop with times that a bus stop of the map is; else why there is none (yet)
export function stopOf(b: Known, cc: string, at: LonLat): { code: string } | 'waits' | 'failed' | 'none' {
  if (b.cc !== cc) return 'waits'; // the stops of another country, or none yet
  const found = nearest(b.stops, at, 1, SAME)[0];
  if (found) return { code: found.stop.code };
  if (b.stopsFailed) return 'failed';
  return b.stops.length || b.nobody || b.off ? 'none' : 'waits';
}

export const called = (kind: 'station' | 'halt', name: string) => (kind === 'halt' ? name || 'Bus stop' : /station/i.test(name) ? name : `${name} station`);

// The name that lies under a finger belongs to its sign
export const labelAt = (all: Label[], x: number, y: number) => all.find((l) => x >= l.left && x <= l.left + l.width && y >= l.top && y <= l.top + TALL)?.key;
