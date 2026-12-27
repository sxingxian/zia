import { describe, expect, it } from 'vitest';
import type { Space } from '@zia/shared';
import type { Person } from '../src/family/family';
import { owned } from '../src/family/leaving';

const space = (id: string, role: Space['role']): Space => ({ id, name: id, role, members: 1, home: null, ends: null, place: null, plus: false, full: true, keep: null, offer: null });
const p = (id: string, role: Person['role']): Person => ({ id, role, displayName: id, avatar: null, sharing: true, pausedUntil: null, pauseLocked: false, shareRides: false, number: null, alarm: null, alarmsOff: false, place: null });

describe('the families someone leaves behind', () => {
  it('asks about owned ones only, and lets adults take over, guardians first', () => {
    const r = owned([space('tans', 'owner'), space('work', 'adult'), space('alone', 'owner')],
      { tans: [p('mum', 'owner'), p('gran', 'adult'), p('kid', 'child'), p('dad', 'guardian')], work: [p('mum', 'adult'), p('boss', 'owner')], alone: [p('mum', 'owner')] }, 'mum');
    expect(r.map((o) => [o.space.id, o.others.map((x) => x.id), o.adults.map((x) => x.id)])).toEqual([
      ['tans', ['gran', 'kid', 'dad'], ['dad', 'gran']], ['alone', [], []]]);
  });
});
