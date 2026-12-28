import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { Earth } from '../../../src/map/Earth';
import { nothingToGet, type Item, type Snapshot } from '../../../src/maps/engine';
import { maps, useMaps } from '../../../src/maps/maps';
import { amount, mb } from '../../../src/maps/pack';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, Label, Screen, Tick, Title } from '../../../src/ui';

const R = 126;

type Part = { key: string; name: string; done: number; total: number };

// Home in three steps, other countries in one line each
function parts(s: Snapshot): Part[] {
  const out = new Map<string, Part>();
  for (const i of s.queue) {
    const { key, name } = part(s, i);
    const p = out.get(key) ?? { key, name, done: 0, total: 0 };
    p.total += i.bytes;
    if (i.done) p.done += i.bytes;
    out.set(key, p);
  }
  return [...out.values()];
}
function part(s: Snapshot, { cc, lod }: Item) {
  const c = s.countries[cc];
  const place = c?.places.at(-1)?.name;
  if (c?.all) return { key: cc, name: `All of ${c.name}` };
  if (cc !== s.home) return { key: cc, name: `${c?.name}, around ${place}` };
  return { key: `${cc}-${lod}`, name: { island: `${c?.name} overview`, area: `${place} area`, street: `${place} streets`, wide: `${c?.name} overview`, near: `${place} streets` }[lod] };
}

export default function Progress() {
  const s = useMaps();
  const { c, fonts } = useTheme();
  if (nothingToGet(s)) return <Redirect href="/maps" />;

  const { lon, lat } = (s.home && s.countries[s.home]?.places.at(-1)) || { lon: 104, lat: 8 };
  const at = { lon, lat };
  const planning = !s.total;
  const share = s.total ? s.got / s.total : 0;
  const of = amount(s.got, s.total);
  const finished = s.status === 'idle' && share === 1;
  const pause = <Button ghost grow={1} title="Pause" onPress={() => void maps.pause()} />;
  const again = <Button ghost grow={1} title="Try again" onPress={() => void maps.resume()} />;
  const on = s.home && s.countries[s.home]?.version
    ? <Button grow={2} title="Open the map" onPress={() => router.dismissTo('/map')} />
    : <Button grow={2} title="Continue" onPress={() => router.dismissTo('/map')} />;
  const views: Record<Snapshot['status'], { label: string; title: string; text: string; left?: ReactNode }> = {
    running: { label: 'Downloading', title: 'Getting your map', text: planning ? 'Working out what you need.' : `${of}. You can use Zia meanwhile.`, left: pause },
    idle: { label: 'Your home map', title: finished ? 'Your map is ready' : 'Getting your map', text: finished ? `${mb(s.total)} saved on this phone.` : 'Working out what you need.' },
    paused: { label: 'Your home map', title: 'Paused', text: planning ? 'Nothing downloads until you carry on.' : `${of} so far.`, left: <Button ghost grow={1} title="Resume" onPress={() => void maps.resume()} /> },
    wifi: { label: 'Your home map', title: 'Waiting for Wi-Fi', text: `${planning ? 'It starts' : `Paused at ${of}. It carries on`} by itself when you are back on Wi-Fi.`, left: <Button ghost grow={2} title="Use mobile data" onPress={() => void maps.resume(true)} /> },
    offline: { label: 'Your home map', title: 'No connection', text: `${planning ? 'It starts' : `Paused at ${of}. It carries on`} by itself when you are back online.`, left: again },
    full: { label: 'Your home map', title: 'Your phone is full', text: `Stopped at ${of}. Free up ${mb(s.short)} to finish. What you have so far is kept.`, left: again },
    error: { label: 'Your home map', title: 'That didn’t work', text: `The download stopped${planning ? '' : ` at ${of}`}. What you have so far is kept.`, left: again },
  };
  const v = views[s.status];
  const quiet = s.status !== 'running' && s.status !== 'idle';

  return (
    <Screen footer={<>{v.left}{on}</>}>
      <Label>{v.label}</Label>
      <Title>{v.title}</Title>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <View style={{ width: 272, height: 272, alignItems: 'center', justifyContent: 'center' }}
          accessible accessibilityRole="progressbar" accessibilityLabel={v.title} accessibilityValue={{ min: 0, max: 100, now: Math.floor(share * 100) }}>
          <View style={{ opacity: quiet ? 0.45 : 1 }}><Earth at={at} size={240} ground={c.bg} /></View>
          <Svg width={272} height={272} style={{ position: 'absolute' }}>
            <Circle cx={136} cy={136} r={R} fill="none" stroke={c.line} strokeWidth={8} />
            {share > 0 && <Circle cx={136} cy={136} r={R} fill="none" stroke={quiet ? c.mute : c.accent} strokeWidth={8} strokeLinecap="round"
              strokeDasharray={[2 * Math.PI * R * share, 2 * Math.PI * R]} transform="rotate(-90 136 136)" />}
          </Svg>
        </View>
        <Text style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 36, fontVariant: ['tabular-nums'] }}>{Math.floor(share * 100)}%</Text>
        <View accessibilityLiveRegion="polite"><Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: 'center' }}>{v.text}</Text></View>
      </View>
      {planning ? <Body mute>Chat, plans, notes and SOS all work without the map.</Body> : (
        <Card>
          {parts(s).map((p) => {
            const done = p.done === p.total;
            return (
              <View key={p.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.medium, fontSize: 15 }}>{p.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  {done && <Tick color={c.accentText} />}
                  <Text style={{ color: done ? c.accentText : c.mute, fontFamily: fonts.bold, fontSize: 13 }}>{done ? 'Ready' : amount(p.done, p.total)}</Text>
                </View>
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
