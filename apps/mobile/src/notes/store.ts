// The fridge door in the app
import { useMemo } from 'react';
import { idOf, type Note } from '@zia/shared';
import { things, useShelf } from '../things/store';
import type { Was } from '../things/things';
import { freeSpot, hang, highOf, notesOf } from './notes';

export function useNotes(space: string | undefined) {
  const all = useShelf(space);
  return useMemo(() => notesOf(all), [all]);
}
export const notes = {
  // a new one hangs where there is room for it, and says so, so that it hangs there on every phone
  add: (space: string, id: string, note: Note) => { const at = freeSpot(hang(notesOf(things.get(space)).all), highOf(note), id); things.put(space, 'note', id, note); things.put(space, 'spot', idOf.spot(id), at); },
  change: (space: string, id: string, note: Note, was: Was) => things.put(space, 'note', id, note, false, undefined, was),
  move: (space: string, id: string, x: number, y: number) => things.put(space, 'spot', idOf.spot(id), { x: Math.round(x), y: Math.round(y) }),
  remove: (space: string, id: string) => things.put(space, 'note', id, null),
  tick: (space: string, id: string, line: string, on: boolean) => things.put(space, 'tick', idOf.tick(id, line), { on }),
  again: (space: string, id: string) => things.again(space, id),
};
