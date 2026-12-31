// Whether there is a film to make, and of which photos
import { useMemo } from 'react';
import type { Space } from '@zia/shared';
import { useFamily, useNow } from '../family/store';
import { byCode, countryAt } from '../maps/countries';
import { useMapsHere } from '../maps/maps';
import type { Shot } from '../moments/moments';
import { yearOf } from './film';
import { canMake } from './files';
import { yearNow } from './words';

const NONE: Shot[] = [];
// Children don't make one: it is there to be sent to others. An event is over in a few days
export function useYear(space: Space | undefined, all: Shot[]): { year: number | null; shots: Shot[]; cc: string; home: Space['home'] } {
  const f = useFamily(), now = useNow(), s = useMapsHere(), known = f.people[space?.id ?? ''], year = yearNow(now);
  const home = space?.home ?? null, cc = (home && countryAt(home)?.code) || s.home || '';
  const may = canMake && !!space && !!known && space.role !== 'child' && !space.ends && !!s.countries[cc]?.version && !!byCode.get(cc)?.towns.length;
  return useMemo(() => ({ year: may ? year : null, cc, home,
    shots: may && year ? (yearOf(all.filter((x) => x.state === 'sent'), year, new Set(known!.filter((p) => p.role === 'child').map((p) => p.id))) as Shot[]) : NONE }), [may, year, all, known, cc, home]);
}
