import { describe, expect, it } from 'vitest';
import { shownOn } from '../src/map/shown.ts';

const people = [{ id: 'me' }, { id: 'mum' }, { id: 'aiden', sos: { ended: null } }, { id: 'lena', sos: { ended: 5 } }];
const ids = (hidden: boolean, ...always: (string | null | undefined)[]) => shownOn(people, hidden, always).map((p) => p.id).join(' ');

describe('the family hidden on the map', () => {
  it('leaves everyone there when it is not', () => expect(ids(false, 'me')).toBe('me mum aiden lena'));
  it('still shows this phone, and whoever needs help', () => expect(ids(true, 'me', null, undefined)).toBe('me aiden'));
  it('still shows whoever was tapped', () => expect(ids(true, 'me', 'mum')).toBe('me mum aiden'));
});
