import { useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { PRIVACY, TERMS } from '../../../src/links';
import { useFamily } from '../../../src/family/store';
import { useSession } from '../../../src/session';
import { Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Over } from '../../../src/Over';
import { Body, Button, Chevron, Title } from '../../../src/ui';

export default function Account() {
  const { me, signOut } = useSession();
  const f = useFamily();
  const [busy, setBusy] = useState(false), [ask, setAsk] = useState(false);
  const out = () => { if (!busy) { setAsk(false); setBusy(true); void signOut(); } };
  if (!me) return null;
  const own = f.spaces.filter((s) => s.role === 'owner' && !s.ends && f.people[s.id]?.some((p) => p.id !== me.id && p.role !== 'child')); // someone could take these over
  const roles = Object.values(f.people).flatMap((p) => p.filter((m) => m.id === me.id).map((m) => m.role));
  return (
    <Place title="Your account">
      <Lines>
        <Line face={<Face id={avatarOf(me)} size={48} />} title={me.displayName ?? 'Add your name'} note={me.email} label={`${me.displayName ?? 'Add your name'}, change your name and marker`} end={<Chevron />} onPress={() => router.push('/family/marker')} />
      </Lines>
      <Lines><Line icon={P.finger} title="Signing in" note="Fingerprint, face or email" end={<Chevron />} onPress={() => router.push('/account/signing-in')} />
        <Line icon={P.chat} title="Chat backup" note="In your own Google Drive" end={<Chevron />} onPress={() => router.push('/account/backup')} />
        <Line icon={P.day} title="Shortcuts" note="New plans from outside Zia" end={<Chevron />} onPress={() => router.push('/account/shortcuts')} /></Lines>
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
        <Line icon={P.out} title="Sign out" note={busy ? 'One moment' : undefined} onPress={() => setAsk(true)} />
        <Line danger icon={P.bin} title="Delete account" end={<Chevron />} onPress={() => router.push('/account/delete')} />
      </Lines>
      {ask && (
        <Over onClose={() => setAsk(false)}>
          <View style={{ gap: 4 }}><Title>Sign out?</Title><Body mute>Your chats are only on your phones. They go from this one. A backup of yours stays where it is.</Body></View>
          <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Stay" onPress={() => setAsk(false)} /><Button danger grow={1.4} title="Sign out" onPress={out} /></View>
        </Over>
      )}
    </Place>
  );
}
