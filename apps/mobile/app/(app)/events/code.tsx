import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, useWindowDimensions, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { EVENT_PEOPLE, type EventCode } from '@zia/shared';
import { api, HttpError } from '../../../src/api';
import { said } from '../../../src/events/events';
import { Qr } from '../../../src/events/Qr';
import { linkOf, sendEvent, useOver } from '../../../src/events/store';
import { useFamily } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, Screen, TextButton, Title } from '../../../src/ui';

export default function Code() {
  const { c, fonts } = useTheme();
  const { space: id, first } = useLocalSearchParams<{ space: string; first?: string }>();
  const f = useFamily(), space = f.spaces.find((s) => s.id === id), over = useOver(space);
  const me = f.people[id]?.find((p) => p.id === f.me);
  const { width, height } = useWindowDimensions(), side = Math.round(Math.min(250, width - 130, height * 0.32));
  const [at, setAt] = useState<EventCode | null>(null);
  const [asking, setAsking] = useState(false); // really a new one?
  const [error, setError] = useState<string | null>(null);
  const get = (fresh = false) => { setError(null); setAsking(false); if (fresh) setAt(null); api<EventCode>(`/spaces/${id}/code`, fresh ? { body: {} } : {}).then(setAt, (e: unknown) => setError(e instanceof HttpError ? e.message : 'Something went wrong.')); };
  useEffect(() => { get(); }, [id]);
  if (!f.ready) return null;
  if (!space?.ends || over || space.role !== 'owner') return <Redirect href="/map" />;
  const done = () => (first && me && !me.sharing ? router.replace(`/family/share?space=${id}`) : router.dismissTo('/map'));
  return (
    <Screen footer={<><Button ghost grow={1} title={first ? 'Next' : 'Done'} onPress={done} /><Button grow={1.6} title="Share the link" disabled={!at} onPress={() => sendEvent(space, at!.ends, at!.code)} /></>}>
      <View style={{ gap: 8 }}><Title>{space.name}</Title><Body mute>Point a camera here to join.</Body></View>
      {at ? <>
        <Qr text={linkOf(at.code)} size={side} />
        <Text selectable accessibilityLabel={at.code.split('').join(' ')} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 28, letterSpacing: 2, textAlign: 'center' }}>{said(at.code)}</Text>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>{asking ? 'The old code and link stop working. Whoever is in stays.' : `Works until the event ends. Up to ${EVENT_PEOPLE} people.`}</Text>
          <TextButton title={asking ? 'Yes, make a new code' : 'New code'} onPress={() => (asking ? get(true) : setAsking(true))} />
        </View>
      </> : !error && <View style={{ height: side * 1.17, justifyContent: 'center' }}><ActivityIndicator color={c.accent} /></View>}
      <ErrorText>{error}</ErrorText>
      {error && !at && <TextButton title="Try again" onPress={() => get()} />}
    </Screen>
  );
}
