// Everyone in a family, and what they are up to in words
import { router } from 'expo-router';
import { P } from '../paths';
import { Line, Lines } from '../parts';
import { countryAt } from '../maps/countries';
import { useMaps } from '../maps/maps';
import { Chevron } from '../ui';
import { avatarOf } from './avatars';
import { Face } from './Face';
import { longStatus, nameOf } from './say';
import { guards, useFamily, useNow } from './store';
import type { Space } from '@zia/shared';

export const ROLE: Record<Space['role'], string> = { owner: 'Owner', guardian: 'Guardian', adult: 'Adult', child: 'Child' };

export function Everyone({ space }: { space: Space }) {
  const f = useFamily(), now = useNow(), { home } = useMaps();
  const all = f.people[space.id] ?? [], me = all.find((p) => p.id === f.me);
  const abroad = (p: (typeof all)[number]) => { const x = p.place && countryAt(p.place); return x && home && x.code !== home ? x.name : undefined; };
  return (
    <>
      <Lines>
        {[...(me ? [me] : []), ...all.filter((p) => p !== me)].map((p) => (
          <Line key={p.id} face={<Face id={avatarOf(p)} size={48} />} title={p === me ? `${nameOf(p)} (you)` : nameOf(p)} tag={p.role === 'adult' ? undefined : ROLE[p.role]} note={longStatus(p, space.home, now, abroad(p))}
            end={<Chevron />} onPress={() => router.dismissTo(`/map?who=${encodeURIComponent(p.id)}&n=${Date.now()}`)} />
        ))}
      </Lines>
      {guards(space.role) && <Lines><Line icon={P.plus} title="Invite someone" note="With a code that works once" onPress={() => router.push(`/family/invite?space=${space.id}`)} /></Lines>}
    </>
  );
}
