// Deleting your account: what happens to the families you own. Kept apart from the screen so that it can be tested.
import type { Person } from './family';
import type { Space } from '@zia/shared';

// An event has no heir: it goes with whoever started it
export type Heirs = Record<string, string | null>; // who takes over each family; null: it is deleted
export type Owned = { space: Space; others: Person[]; adults: Person[] }; // adults: who may take over, guardians first

export function owned(spaces: Space[], people: Record<string, Person[]>, me: string | null): Owned[] {
  return spaces.filter((s) => s.role === 'owner' && !s.ends).map((space) => {
    const others = (people[space.id] ?? []).filter((p) => p.id !== me);
    const adults = others.filter((p) => p.role === 'guardian' || p.role === 'adult').sort((a, b) => Number(b.role === 'guardian') - Number(a.role === 'guardian'));
    return { space, others, adults };
  });
}
