import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BUS_STOP_IDS } from '@zia/shared';
import { taipeiBoard, type Signs } from '../src/taipei';

const zip = (UpdateTime: string, BusInfo: unknown[]) => new Uint8Array(gzipSync(JSON.stringify({ EssentialInfo: { UpdateTime }, BusInfo })));
const sign = (StopID: number, EstimateTime: string, GoBack: string) => ({ RouteID: 1, StopID, EstimateTime, GoBack });
const signs: Signs = { lines: [['BL38', '9:0'], ['14', '1:1'], ['265-S', '2:0']], at: { 7: [11, 1, 91, 0, 12, 1, 13, 2], 8: [92, 0] } };
const made = Date.UTC(2026, 11, 26, 1, 10, 55);

describe('Taipei and New Taipei', () => {
  const world = () => {
    const feeds: Record<string, { bytes: Uint8Array<ArrayBuffer>; at: number } | null> = {
      blobbus: { bytes: zip('2026/12/26 09:10:55', [sign(11, '600', '2'), sign(12, '90', '0'), sign(13, '-4', '2'), sign(99, '5', '0')]), at: 1 },
      ntpcbus: { bytes: zip('2026/12/26 09:10:55', [sign(91, '0', '1'), sign(92, '-1', '0')]), at: 1 },
    };
    const [asked, late] = [[] as string[], { ms: 0 }];
    return { feeds, asked, board: taipeiBoard(async (url) => feeds[url.split('/')[3]!]!, async (v) => { asked.push(v); if (v === 'bad') throw new Error('away'); return signs; }, () => made + 59_000 + late.ms), late };
  };
  it('puts the lines of both cities at a stop together', async () => {
    const { board, asked, late } = world();
    expect(await board('1', '7')).toEqual([
      { no: '14', to: '1:1', times: [{ at: made + 90_000, live: true, load: null, place: null }, { at: made + 600_000, live: false, load: null, place: null }] }, // one more has not left yet
      { no: 'BL38', to: '9:0', times: [{ at: made, live: true, load: null, place: null }] },
    ]);
    expect(await board('1', '8')).toEqual([]); // none on its way
    expect(await board('1', 'constructor')).toEqual([]);
    late.ms = 60_000;
    expect((await board('1', '7')).map((l) => l.no)).toEqual(['14']); // BL38 has left by now
    expect(asked).toEqual(['1']);
  });
  it('goes on with one city, takes a new feed, and says when both are away', async () => {
    const { board, feeds } = world();
    await board('1', '7');
    feeds.blobbus = { bytes: new Uint8Array([1, 2]), at: 2 };
    expect((await board('1', '7')).map((l) => l.no)).toEqual(['BL38']);
    feeds.blobbus = { bytes: zip('2026/12/26 09:12:00', [sign(12, '30', '0')]), at: 3 };
    expect((await board('1', '7'))[0]!.times).toHaveLength(1);
    feeds.blobbus = feeds.ntpcbus = null;
    await expect(board('1', '7')).rejects.toThrow('no times');
  });
  it('asks for the signs again after a failure', async () => {
    const { board, asked } = world();
    await expect(board('bad', '7')).rejects.toThrow('away');
    await expect(board('bad', '7')).rejects.toThrow('away');
    expect(asked).toEqual(['bad', 'bad']);
  });
  it('takes the long numbers of New Taipei', () => {
    for (const ok of ['7', '1884,1165603382,1890']) expect(ok).toMatch(BUS_STOP_IDS.TW!);
    for (const bad of ['', '1,', '1,2,3,4', '-1', '../1']) expect(bad).not.toMatch(BUS_STOP_IDS.TW!);
  });
});
