// The family's calendar in the app: what it shows, and what people change
import { useMemo } from 'react';
import * as Crypto from 'expo-crypto';
import type { Plan } from '@zia/shared';
import { family } from '../family/store';
import { things, useShelf } from '../things/store';
import { plansOf, rings, type Change } from './plans';
import { setRings } from './rings';

export const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export function usePlans(space: string | undefined) {
  const all = useShelf(space);
  return useMemo(() => plansOf(all), [all]);
}
export const newId = () => Crypto.randomUUID();
export const change = (space: string, all: Change) => { for (const { id, plan } of all) things.put(space, 'plan', id, plan); };
export const save = (space: string, id: string, plan: Plan) => change(space, [{ id, plan }]);

// The phone's own reminders follow the calendar while someone is signed in
const QUIET = 1_500;
export function startRings(me: string) {
  let wait: ReturnType<typeof setTimeout> | undefined;
  const go = () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      const { ready, spaces } = family.get(), all = spaces.map((s) => ({ id: s.id, plans: plansOf(things.get(s.id)) }));
      if (ready && all.every((s) => s.plans.ready)) void setRings(rings(all, me, Date.now(), here()));
    }, QUIET);
  };
  go();
  const off = [things.subscribe(go), family.subscribe(go)];
  return () => { clearTimeout(wait); for (const f of off) f(); };
}
