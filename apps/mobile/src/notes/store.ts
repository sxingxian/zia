// The fridge door in the app
import { useMemo } from 'react';
import { idOf, type Note } from '@zia/shared';
import { things, useShelf } from '../things/store';
import { notesOf } from './notes';

export function useNotes(space: string | undefined) {
  const all = useShelf(space);
  return useMemo(() => notesOf(all), [all]);
}
export const notes = {
  save: (space: string, id: string, note: Note) => things.put(space, 'note', id, note),
  remove: (space: string, id: string) => things.put(space, 'note', id, null),
  tick: (space: string, id: string, line: string, on: boolean) => things.put(space, 'tick', idOf.tick(id, line), { on }),
  again: (space: string, id: string) => things.again(space, id),
};
