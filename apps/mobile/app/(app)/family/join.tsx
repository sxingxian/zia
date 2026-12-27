import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, View } from 'react-native';
import { router } from 'expo-router';
import type { InviteLook } from '@zia/shared';
import { api, HttpError } from '../../../src/api';
import { when } from '../../../src/events/events';
import { invited } from '../../../src/events/store';
import { ROLE } from '../../../src/family/Everyone';
import { Mark } from '../../../src/family/Spaces';
import { family, pickSpace } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, Screen, TextButton, Title } from '../../../src/ui';

const said = (e: unknown) => (e instanceof HttpError ? e.message : 'Something went wrong.');
const phone = Platform.OS === 'web' && typeof navigator !== 'undefined' && /android|iphone|ipad/i.test(navigator.userAgent);

// What a code leads to, before anyone joins
export default function JoinIt() {
  const { c } = useTheme();
  const [code] = useState(() => invited.get());
  const [at, setAt] = useState<InviteLook | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => { invited.set(null); if (router.canGoBack()) router.back(); else router.dismissTo('/map'); };
  const look = () => { setError(null); api<InviteLook>('/invites/look', { body: { code } }).then(setAt, (e: unknown) => setError(said(e))); };
  useEffect(() => { if (code) look(); else router.replace('/family/new?join=1'); }, []);
  if (!code) return null;

  async function join() {
    setBusy(true); setError(null);
    try {
      const { spaceId } = await api<{ spaceId: string }>('/invites/accept', { body: { code } });
      await family.refresh();
      pickSpace(spaceId);
      invited.set(null);
      if (at!.inside) router.dismissTo('/map'); else router.replace(`/family/share?space=${spaceId}`);
    } catch (e) { setError(said(e)); } finally { setBusy(false); }
  }
  if (!at) return (
    <Screen footer={error ? <><Button ghost grow={1} title="Close" onPress={leave} /><Button grow={1.4} title="Try again" onPress={look} /></> : undefined}>
      {error ? <><Title>This did not work</Title><ErrorText>{error}</ErrorText></> : <View style={{ paddingVertical: 80 }}><ActivityIndicator color={c.accent} /></View>}
    </Screen>
  );
  const event = !!at.ends;
  return (
    <Screen footer={<><Button ghost grow={1} title={at.inside ? 'Close' : 'Not now'} onPress={leave} /><Button grow={1.6} busy={busy} title={at.inside ? 'Open it' : 'Join'} onPress={() => void join()} /></>}>
      <Mark space={{ id: at.name, name: at.name, ends: at.ends }} size={72} />
      <Title>{at.inside ? `You are in ${at.name}` : `Join ${at.name}?`}</Title>
      <Body mute>{event ? `An event on Zia. It ends ${when(at.ends!, Date.now())}, and then nobody there sees you anymore.` : `A family on Zia. You join as ${at.role === 'adult' ? 'an' : 'a'} ${ROLE[at.role].toLowerCase()}.`}</Body>
      <ErrorText>{error}</ErrorText>
      {phone && <TextButton title="Open in the Zia app" onPress={() => void Linking.openURL(`zia://join#${code}`).catch(() => undefined)} />}
    </Screen>
  );
}
