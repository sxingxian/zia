import { describe, expect, it } from 'vitest';
import { called, labelAt, stopOf } from '../src/map/taps.ts';

const stop = (code: string, lon: number) => ({ code, name: code, road: '', lon, lat: 1.35 });
const here = { lon: 103.85, lat: 1.35 };
const bus = { cc: 'SG', stops: [stop('A', 103.8501), stop('B', 103.8504), stop('C', 103.9)], stopsFailed: null, nobody: false, off: null };

describe('a tap on a bus stop of the map', () => {
  it('opens the nearest stop with times', () => expect(stopOf(bus, 'SG', here)).toEqual({ code: 'A' }));
  it('waits at the first tap, before the stops of this country are here', () => {
    expect(stopOf({ ...bus, cc: null, stops: [] }, 'SG', here)).toBe('waits');
    expect(stopOf({ ...bus, cc: 'MY' }, 'SG', here)).toBe('waits');
    expect(stopOf({ ...bus, stops: [] }, 'SG', here)).toBe('waits');
  });
  it('says so when there are no times, and does not wait for ever', () => {
    expect(stopOf(bus, 'SG', { lon: 103.87, lat: 1.35 })).toBe('none');
    expect(stopOf({ ...bus, stops: [], nobody: true }, 'SG', here)).toBe('none');
    expect(stopOf({ ...bus, stops: [], off: {} }, 'SG', here)).toBe('none');
    expect(stopOf({ ...bus, stops: [], stopsFailed: 'No internet' }, 'SG', here)).toBe('failed');
  });
});

describe('signs and their names', () => {
  it('are called as people call them', () => {
    expect(called('station', 'Bishan')).toBe('Bishan station');
    expect(called('station', 'Central Station')).toBe('Central Station');
    expect(called('halt', '')).toBe('Bus stop');
  });
  it('the name belongs to the sign', () => {
    const all = [{ key: 'station:1,2', left: 100, top: 100, width: 90, side: 0 as const }];
    expect(labelAt(all, 150, 120)).toBe('station:1,2');
    expect(labelAt(all, 195, 120)).toBeUndefined();
  });
});
