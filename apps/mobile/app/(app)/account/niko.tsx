import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Redirect, router } from 'expo-router';
import type { NikoLink } from '@zia/shared';
import { api, HttpError } from '../../../src/api';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, ErrorText, Label, Screen, Title } from '../../../src/ui';

// Lets Superior Niko answer "Is Nora home yet?" for a grown-up. The code shows once, here; the rest is in 0011_superior_niko.sql.
export default function Niko() {
  const { c, fonts } = useTheme();
  const [link, setLink] = useState<NikoLink | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = useCallback(async (what: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError(e instanceof HttpError ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  }, []);
  const read = useCallback(async () => setLink(await api<NikoLink>('/me/niko')), []);
  useEffect(() => void go(read), [go, read]);
  // the code is typed on another screen, so this one looks whether it was used
  useEffect(() => {
    if (!code) return;
    const was = link?.linkedAt, stop = Date.now() + 10 * 60_000;
    const t = setInterval(() => {
      if (Date.now() > stop) { setCode(null); setError('That code has run out. Make a new one.'); return; }
      void api<NikoLink>('/me/niko').then((l) => { if (l.linkedAt !== was) { setLink(l); setCode(null); } }).catch(() => undefined);
    }, 4000);
    return () => clearInterval(t);
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (link && !link.may) return <Redirect href="/account" />;
  const linked = link?.linkedAt;
  return (
    <Screen footer={<>
      <Button ghost grow={1} title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />
      {link && !code && <Button grow={1.4} busy={busy} ghost={!!linked} title={linked ? 'End the link' : 'Make a code'} onPress={() => void go(async () => {
        if (linked) { await api('/me/niko', { method: 'DELETE' }); await read(); } else setCode((await api<{ code: string }>('/me/niko', { body: {} })).code);
      })} />}
    </>}>
      <Label>Your account</Label>
      <Title>Superior Niko</Title>
      <Body mute>Superior Niko can answer “Is Nora home yet?” for you. It gets words, such as “about 3 km from home”, never a place on the map.</Body>
      {code ? (
        <Card>
          <Body>Type this code into Superior Niko, on Zia’s page.</Body>
          <Text selectable accessibilityLabel={`Your code: ${[...code].join(' ')}`} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 32, letterSpacing: 3, textAlign: 'center' }}>{code.slice(0, 4)}-{code.slice(4)}</Text>
          <Body mute>It works once, for ten minutes. Only type it into your own Superior Niko.</Body>
        </Card>
      ) : link && (
        <Card>
          <Body>{linked ? `Linked since ${new Date(linked).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}.` : 'Not linked.'}</Body>
          <Body mute>It asks only when you do, and everyone you ask about can see that you looked. It can pause your own location if you say so there, and nobody else’s.</Body>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
