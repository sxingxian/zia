// "Send the invitation": a link that works once and, where the phone can, a 3D picture of the town with it
import { useCallback, useMemo, useRef, useState } from 'react';
import { Share, Text, View } from 'react-native';
import type Svg from 'react-native-svg';
import type { Space } from '@zia/shared';
import { Choice } from '../events/Choice';
import { linkOf } from '../events/store';
import { byCode, countryAt } from '../maps/countries';
import { useMaps } from '../maps/maps';
import { useTheme } from '../theme';
import { Body, Button, Card as Box, ErrorText, Label, Screen, Title } from '../ui';
import { Card, SIDE } from './Card';
import { canSend, send } from './files';
import { MapPicture } from './MapPicture';
import { said, views } from './picture';

export function Send({ space, code, who, onDone }: { space: Space; code: string; who: string; onDone: () => void }) {
  const { c, fonts, radius } = useTheme();
  const s = useMaps(), card = useRef<Svg>(null);
  const own = s.home ? s.countries[s.home]?.places[0] : undefined;
  const home = space.home ?? (own ? { lon: own.lon, lat: own.lat } : null);
  const cc = (space.home && countryAt(space.home)?.code) || s.home || '';
  const have = canSend && s.prefs.look !== 'flat' && !!s.countries[cc]?.version; // the picture is of the 3D map
  const all = useMemo(() => (have ? views(byCode.get(cc)?.towns ?? [], home) : []), [have, cc, home?.lon, home?.lat]);
  const [n, setN] = useState(0); // the last one is no picture
  const [made, setMade] = useState<Record<string, string | null>>({}); // null: it could not be made
  const [size, setSize] = useState(0);
  const [shown, setShown] = useState<string | null>(null); // the picture that is on the screen
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = all[n], map = view && made[view.label];
  const keep = useCallback((uri: string | null) => { if (view) setMade((m) => ({ ...m, [view.label]: uri })); }, [view]);
  const spelled = `${code.slice(0, 4)}-${code.slice(4)}`;

  async function go() {
    const text = said(space.name, linkOf(code), Date.now());
    setBusy(true); setError(null);
    try {
      if (map && card.current) {
        const png = await new Promise<string>((done, fail) => { setTimeout(() => fail(new Error('slow')), 10_000); card.current!.toDataURL(done, { width: SIDE, height: SIDE }); });
        await send(png, text);
      } else await Share.share({ message: text });
    } catch (e) {
      console.warn('invite:', e);
      setError(map ? 'The picture couldn’t be sent. You can send the link without it.' : 'The link couldn’t be shared here. Give them the code instead.');
    } finally { setBusy(false); }
  }

  return (
    <Screen footer={<><Button ghost grow={1} title="Done" onPress={onDone} /><Button grow={1.6} title="Send" busy={busy} disabled={!!view && (map === undefined || (!!map && shown !== map))} onPress={() => void go()} /></>}>
      <View style={{ gap: 6 }}>
        <Label>{space.name}</Label>
        <Title>Send the invitation</Title>
      </View>
      {!!view && map !== null && (
        <View accessible={!!map} accessibilityRole={map ? 'image' : undefined} accessibilityLabel={map ? `A 3D picture of a town, with the words: Your family is on Zia. ${space.name}, live on a 3D map` : undefined} onLayout={(e) => setSize(e.nativeEvent.layout.width)} style={{ aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.card }}>
          {map ? !!size && <Card ref={card} map={map} name={space.name} size={size} onReady={() => setShown(map)} /> : <MapPicture key={view.label} cc={cc} place={view} name={view.label === 'Our area' ? 'area' : 'city'} onMade={keep} />}
        </View>
      )}
      {!!all.length && <Choice label="Picture" all={[...all.map((v) => v.label), 'No picture']} value={n} onPick={setN} />}
      {!!view && <Body mute>{map === null ? 'This picture couldn’t be made. The link still works.' : 'A town near you. Your home is not marked, and the picture is made on this phone.'}</Body>}
      <Box>
        <Text selectable accessibilityLabel={`Code ${spelled.split('').join(' ')}`} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: view ? 22 : 32, letterSpacing: 2, textAlign: 'center' }}>{spelled}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{`Lets one ${who} in, for 7 days.`}</Text>
      </Box>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
