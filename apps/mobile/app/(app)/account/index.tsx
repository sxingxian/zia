import { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { PRIVACY, TERMS } from '../../../src/links';
import { useFamily } from '../../../src/family/store';
import { useSession } from '../../../src/session';
import { Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Chevron } from '../../../src/ui';

export default function Account() {
  const { me, signOut } = useSession();
  const f = useFamily();
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const own = f.spaces.filter((s) => s.role === 'owner' && f.people[s.id]?.some((p) => p.id !== me.id && p.role !== 'child')); // someone could take these over
  const roles = Object.values(f.people).flatMap((p) => p.filter((m) => m.id === me.id).map((m) => m.role));
  return (
    <Place title="Your account">
      <Lines>
        <Line face={<Face id={avatarOf(me)} size={48} />} title={me.displayName ?? 'Add your name'} note={me.email} label={`${me.displayName ?? 'Add your name'}, change your name and marker`} end={<Chevron />} onPress={() => router.push('/family/marker')} />
      </Lines>
      {!roles.includes('child') && <Lines>
        <Line icon={P.plus} title="Zia Plus" note="More spaces, sharper photos, longer chat" end={<Chevron />} onPress={() => router.push('/account/plus')} />
        {roles.length > 0 && <Line icon={P.link} title="Superior Niko" note="Who is home, if you ask" end={<Chevron />} onPress={() => router.push('/account/niko')} />}
        {own.map((s) => <Line key={s.id} icon={P.give} title={`Hand over ${s.name}`} note={s.offer ? 'Waiting for an answer' : 'To another adult in it'} end={<Chevron />} onPress={() => router.push(`/family/handover?space=${s.id}`)} />)}
      </Lines>}
      <Lines>
        <Line icon={P.note} title="Terms" note="On our website" onPress={() => void Linking.openURL(TERMS)} />
        <Line icon={P.shield} title="Privacy policy" note="On our website" onPress={() => void Linking.openURL(PRIVACY)} />
      </Lines>
      <Lines>
        <Line icon={P.out} title="Sign out" note={busy ? 'One moment' : undefined} onPress={() => { if (!busy) { setBusy(true); void signOut(); } }} />
        <Line danger icon={P.bin} title="Delete account" end={<Chevron />} onPress={() => router.push('/account/delete')} />
      </Lines>
    </Place>
  );
}
