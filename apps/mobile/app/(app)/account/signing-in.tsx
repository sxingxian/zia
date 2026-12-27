import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Passkey } from '@zia/shared';
import { Over } from '../../../src/Over';
import { Above, Line, Lines, Place } from '../../../src/parts';
import { passkeys, question, says } from '../../../src/passkeys/passkeys';
import { P } from '../../../src/paths';
import { dayOf } from '../../../src/plus/plus';
import { useSession } from '../../../src/session';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Chevron, ErrorText, Title } from '../../../src/ui';

const used = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? 'used today' : `used ${dayOf(at)}`);
const up = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export default function SigningIn() {
  const { c } = useTheme();
  const { me } = useSession();
  const [all, setAll] = useState<Passkey[] | null>(null), [can, setCan] = useState(false);
  const [gone, setGone] = useState<Passkey | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); passkeys.list().then(setAll, (e) => setError(says(e))); }, []);
  useEffect(() => { load(); void question().then((q) => setCan(!!q)); }, [load]);
  if (!me) return null;
  async function go(what: () => Promise<Passkey[]>) {
    if (busy) return;
    setBusy(true); setError(null);
    try { setAll(await what()); } catch (e) { setError(says(e)); } finally { setBusy(false); setGone(null); }
  }
  const add = can && !all?.some((k) => k.here);
  return (
    <Place title="Signing in">
      {all && (all.length > 0 || add) && <>
        <Above>Fingerprint or face</Above>
        <Lines>
          {all.map((k) => <Line key={k.id} icon={P.phone} title={k.name} note={k.here ? `This phone, ${used(k.usedAt)}` : up(used(k.usedAt))}
            end={<Pressable accessibilityRole="button" accessibilityLabel={`Remove ${k.name}`} hitSlop={10} onPress={() => setGone(k)} style={({ pressed }) => ({ padding: 8, opacity: pressed ? 0.6 : 1 })}><Ic path={P.bin} color={c.mute} size={20} /></Pressable>} />)}
          {add && <Line icon={P.finger} title="Turn it on" note={busy ? 'One moment' : 'For this phone'} end={<Chevron />} onPress={() => void go(passkeys.add)} />}
        </Lines>
      </>}
      <Above>Always works</Above>
      <Lines><Line icon={P.mail} title="A code by email" note={me.email} /></Lines>
      <ErrorText>{error}</ErrorText>
      {!all && error && <Button ghost title="Try again" onPress={load} />}
      {gone && (
        <Over onClose={() => setGone(null)}>
          <View style={{ gap: 4 }}><Title>{`Remove ${gone.name}?`}</Title><Body mute>{gone.here ? 'You stay signed in here. Next time you need a code by email.' : 'Its fingerprint or face no longer signs in to your account. It is signed out too.'}</Body></View>
          <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Keep" onPress={() => setGone(null)} /><Button danger grow={1.4} busy={busy} title="Remove" onPress={() => void go(() => passkeys.remove(gone.id, me))} /></View>
        </Over>
      )}
    </Place>
  );
}
