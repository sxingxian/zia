// A live link to this person's trip: offered, explained once, and shown for as long as it is on
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { TRIP_LEAST, TRIP_LONGEST } from '@zia/shared';
import { clock } from '../family/say';
import { useFamily } from '../family/store';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { Body, Button, Chevron, ErrorText, TextButton, Title } from '../ui';
import { makeLink, sendLink, share, useShare } from './store';

// Whoever gets the link can follow it, so children cannot make one. The server says the same (0019_trips.sql)
export const useMayShare = () => { const { spaces } = useFamily(); return spaces.length > 0 && !spaces.some((s) => s.role === 'child'); };
const follow = (n: number) => (!n ? 'Your trip is shared' : n === 1 ? '1 person follows you' : `${n} people follow you`);

// One line: above the controls on the way, and as a card of its own on Home
export function ShareLine({ card, eta }: { card?: boolean; eta?: number }) {
  const { c, fonts, radius } = useTheme();
  const { on, ending, cut } = useShare(), may = useMayShare();
  const [open, setOpen] = useState(false);
  if (!on && !ending && (!may || card)) return null;
  const text = (title: string, note: string) => (
    <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
      <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{title}</Text>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>
    </View>
  );
  const row = { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 60, ...(!card && { borderBottomWidth: 1, borderColor: c.line, paddingBottom: 6 }) } as const;
  const inside = ending && !on ? (
    <View style={row}><Ic path={P.link} color={c.mute} size={22} />{text('Your link ends', cut ? 'As soon as this phone is online' : 'One moment')}</View>
  ) : on ? (
    <View style={row}>
      <Pressable accessibilityRole="button" accessibilityHint="Send the link again" onPress={() => void sendLink(on.url)} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 13, opacity: pressed ? 0.6 : 1 })}>
        <Ic path={P.eye} color={c.accentText} size={22} />
        {text(follow(on.watching), cut ? 'No connection. Trying again' : card ? `The link works until ${clock(on.until)}` : 'The link works until you are there')}
      </Pressable>
      <TextButton danger title="Stop" label="Stop sharing your trip" onPress={() => void share.end()} />
    </View>
  ) : (
    <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={({ pressed }) => ({ ...row, opacity: pressed ? 0.6 : 1 })}>
      <Ic path={P.link} color={c.accentText} size={22} />
      {text('Share my trip', 'A live link, for anyone you choose')}
      <Chevron />
    </Pressable>
  );
  return (
    <>
      {card ? <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 16, maxWidth: 480, width: '100%', alignSelf: 'center' }}>{inside}</View> : inside}
      {open && <ShareSheet eta={eta} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ShareSheet({ eta, onClose }: { eta?: number; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(Date.now);
  const last = clock(now + Math.min(TRIP_LONGEST, Math.max(TRIP_LEAST, eta ? (eta - now) * 2 : 0)));
  async function go() {
    setBusy(true); setError(null);
    try { const url = await makeLink(); onClose(); await sendLink(url); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{eta ? 'Share this trip' : 'Share where I go'}</Title><Body mute>Whoever has the link can follow you, without the app.</Body></View>
      <Lines>
        <Line icon={P.eye} title="They see" note={eta ? 'Your name, where you are and when you get there' : 'Your name and where you are'} />
        <Line icon={P.shield} title="Home stays hidden" note="The last part of the way is not shown" />
        <Line icon={P.clock} title="It ends by itself" note={eta ? `When you are there, at the latest at ${last}` : `At ${last}, or when you stop it`} />
      </Lines>
      <ErrorText>{error}</ErrorText>
      <Button title="Share the link" busy={busy} onPress={() => void go()} />
    </Over>
  );
}
