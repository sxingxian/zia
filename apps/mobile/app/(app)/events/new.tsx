import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { createEvent, type Space } from '@zia/shared';
import { api, HttpError } from '../../../src/api';
import { choices, longDate } from '../../../src/events/events';
import { making, useMaking } from '../../../src/events/store';
import { family, pickSpace, useNow } from '../../../src/family/store';
import { useMaps } from '../../../src/maps/maps';
import { Line, Lines, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { useTheme } from '../../../src/theme';
import { Body, Button, Chevron, ErrorText, Field, Label, Screen, Title } from '../../../src/ui';
import { Choice } from '../../../src/events/Choice';

export default function NewEvent() {
  const { c, fonts } = useTheme();
  const map = useMaps(), list = choices(useNow());
  const m = useMaking() ?? { name: '', night: 0, place: null, placing: false };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!making.now) making.set({ name: '', night: 0, place: null, placing: false }); }, []);
  const at = list[Math.min(m.night, list.length - 1)]!;
  const leave = () => { making.set(null); if (router.canGoBack()) router.back(); else router.dismissTo('/map'); };

  async function go() {
    const v = createEvent.safeParse({ name: m.name, ends: at.ends, place: m.place });
    if (!v.success) return setError('Give your event a name of up to 40 letters.');
    setBusy(true); setError(null);
    try {
      const s = await api<Space>('/events', { body: v.data });
      await family.refresh();
      pickSpace(s.id);
      router.replace(`/events/code?space=${s.id}&first=1`);
      making.set(null);
    } catch (e) { setError(e instanceof HttpError ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  }
  return (
    <Screen footer={<><Button ghost grow={1} title="Cancel" onPress={leave} /><Button grow={1.6} busy={busy} title="Start the event" onPress={() => void go()} /></>}>
      <View style={{ gap: 8 }}><Title>Start an event</Title><Body mute>Everyone who joins is on one map, until it ends.</Body></View>
      <Field label="Name" value={m.name} onChangeText={(name) => { making.change({ name }); setError(null); }} placeholder="New Year visiting" autoCapitalize="sentences" maxLength={40} returnKeyType="done" />
      <View style={{ gap: 10 }}>
        <Label>Ends</Label>
        <Choice label="Ends" all={list.map((x) => x.title)} value={list.indexOf(at)} onPick={(night) => making.change({ night })} />
        <Text accessibilityLiveRegion="polite" style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 }}>{longDate(at.ends)}</Text>
      </View>
      {!!map.home && !map.broken && <View style={{ gap: 10 }}>
        <Label>Where, if you like</Label>
        <Lines>
          <Line icon={P.pin} title={m.place?.name ?? 'Choose a place'} note={m.place ? undefined : 'Then all see who has arrived'} onPress={m.place ? undefined : () => { making.change({ placing: true }); router.dismissTo('/map'); }}
            end={m.place ? <Round path={P.close} label="No place" onPress={() => making.change({ place: null })} /> : <Chevron />} />
        </Lines>
      </View>}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
