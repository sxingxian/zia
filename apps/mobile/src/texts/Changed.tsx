// Tells everyone once when the privacy policy or the terms change, over one of the five tabs. Closed without "OK", it
// comes again at the next start.
import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { usePathname } from 'expo-router';
import { longDay, TEXTS, type TextNews } from '@zia/shared/texts';
import { api } from '../api';
import { PRIVACY, TERMS } from '../links';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { shelf } from '../things/disk';
import { Body, Button, Chevron, Title } from '../ui';
import { newest, title, toTell, type Seen } from './news';

const KEPT = 'texts.out'; // where the system never clears (things/disk.ts)
const TABS = ['/map', '/chat', '/moments', '/plans', '/family'];
const AGAIN = 12 * 60 * 60_000; // each look is a request to our server

export function Changed() {
  const [tell, setTell] = useState<TextNews[]>([]), path = usePathname();
  useEffect(() => {
    let looked = 0, gone = false;
    const look = async () => {
      if (AppState.currentState !== 'active' || Date.now() - looked < AGAIN) return;
      looked = Date.now();
      try {
        const [{ news = [] }, text] = await Promise.all([api<{ news?: TextNews[] }>('/texts'), shelf.load(KEPT)]);
        const is = toTell(news, text ? (JSON.parse(text) as Seen) : null);
        if (gone) return;
        if (!text) await shelf.save(KEPT, JSON.stringify(is.seen));
        setTell(is.tell);
      } catch { looked = 0; } // no internet: when Zia is opened again
    };
    void look();
    const ear = AppState.addEventListener('change', () => void look());
    return () => { gone = true; ear.remove(); };
  }, []);
  if (!tell.length || !TABS.includes(path)) return null;
  const ok = async () => {
    setTell([]);
    const text = await shelf.load(KEPT).catch(() => null);
    await shelf.save(KEPT, JSON.stringify(newest(tell, text ? (JSON.parse(text) as Seen) : {}))).catch(() => undefined);
  };
  const names = [...new Set(tell.map((x) => x.name))];
  return (
    <Over onClose={() => setTell([])}>
      <Title>{title(tell)}</Title>
      {tell.map((x) => (
        <View key={`${x.name}${x.n}`} style={{ gap: 2 }}>
          <Body mute>{`${names.length > 1 ? `${TEXTS[x.name]}, from` : 'From'} ${longDay(x.starts)}`}</Body>
          <Body>{x.news}</Body>
        </View>
      ))}
      <Lines>{names.map((n) => (
        <Line key={n} icon={n === 'terms' ? P.note : P.shield} title={`Read the ${n === 'terms' ? 'terms' : 'privacy policy'}`} note="On our website" end={<Chevron />}
          onPress={() => void Linking.openURL(`${n === 'terms' ? TERMS : PRIVACY}${tell.some((x) => x.name === n && !x.now) ? '?next' : ''}`)} />
      ))}</Lines>
      <Button title="OK" onPress={() => void ok()} />
    </Over>
  );
}
