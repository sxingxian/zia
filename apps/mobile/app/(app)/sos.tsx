// The SOS of the person who holds this phone: sending, who has seen it, no internet, the end
import { useEffect, useState } from 'react';
import { BackHandler, Linking, Platform, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { inFamilies } from '../../src/events/events';
import { avatarOf } from '../../src/family/avatars';
import { Face } from '../../src/family/Face';
import { clock, far, nameOf } from '../../src/family/say';
import { family, useFamily } from '../../src/family/store';
import { Big, CallButton, Calls, Ic, PATHS, PersonLine, st } from '../../src/sos/parts';
import { answered, message, texting, type State } from '../../src/sos/sos';
import { familyNumbers, own, useLate, useOwn, useWhere } from '../../src/sos/store';
import { useTheme } from '../../src/theme';
import { Body, Button, Card, Screen, Title } from '../../src/ui';

const PATIENCE = 5_000; // then other ways to get help are shown, whatever the reason
const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/map'));

export default function SosScreen() {
  const { c, fonts } = useTheme();
  const { ready, mine, trouble, over } = useOwn();
  const f = useFamily();
  const at = useWhere();
  const [dim, setDim] = useState(false);
  const late = useLate(mine?.at ?? 0, PATIENCE);
  const on = !!mine && !mine.ending;
  const nothing = ready && !on && !over;
  useEffect(() => { if (!on) setDim(false); if (nothing) leave(); }, [on, nothing]);
  useEffect(() => {
    if (!dim) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setDim(false); return true; });
    return () => sub.remove();
  }, [dim]);

  if (!ready) return null;
  if (over) {
    const who = Object.values(f.people).flat().find((p) => p.id === over.by);
    return (
      <Screen footer={<Button grow={1} title="Done" onPress={() => own.dismiss()} />}>
        <Title>Your SOS is over</Title>
        <Body mute>{who && who.id !== f.me ? `${nameOf(who)} ended it at ${clock(over.at)}.` : `It ended at ${clock(over.at)}.`} Sharing is back to how it was before.</Body>
        <Calls at={at} />
      </Screen>
    );
  }
  if (!on) return null;

  if (dim) {
    return ( // black, so that the phone lights nobody up; the SOS goes on
      <Pressable accessibilityRole="button" accessibilityLabel="Your SOS is on. Show it again" onPress={() => setDim(false)} style={{ flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar hidden />
        <Text style={{ color: '#3A3A40', fontFamily: fonts.medium, fontSize: 15 }}>Tap to show</Text>
      </Pressable>
    );
  }

  const here = f.here ?? Object.values(f.people).flat().find((p) => p.id === f.me)?.place ?? null;
  const people = answered(inFamilies(f), f.me, mine.id);
  const alone = trouble === 'alone' || (mine.sent && f.ready && !people.length);

  if (!mine.sent && (trouble || late)) {
    const text = message(here, clock(mine.at)), to = familyNumbers();
    return (
      <Screen footer={<View style={{ flex: 1, gap: 10 }}><Calls at={at} /><Button ghost title="Stop the SOS" onPress={() => void own.end()} /></View>}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: `${c.sos}24`, alignItems: 'center', justifyContent: 'center' }}><Ic path={PATHS.off} color={c.dangerText} size={30} /></View>
        <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
          <Title>{alone ? 'Nobody to tell yet' : trouble === 'offline' ? 'Not sent yet: no internet' : 'Not sent yet'}</Title>
          <Body mute>{alone ? 'You are not in a family on Zia. Please call for help.' : 'Zia keeps trying and buzzes when it gets through. A call or a text may work now.'}</Body>
        </View>
        {Platform.OS !== 'web' && (
          <View style={{ gap: 12 }}>
            <View style={st.two}><Big look="red" icon={PATHS.text} title="Text my family" onPress={() => void Linking.openURL(texting(Platform.OS === 'ios', to, text)).catch(() => undefined)} /></View>
            <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{to.length ? 'Your messages open with this and your family’s numbers filled in. You press send.' : 'Your messages open with this filled in. You choose who gets it and press send.'}</Text>
          </View>
        )}
        <Card><Text selectable style={{ color: c.ink, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 }}>{text}</Text></Card>
      </Screen>
    );
  }

  const says: Record<State, { note: string; color?: string; icon?: string }> = {
    coming: { note: 'On the way', color: c.accentText, icon: PATHS.way }, seen: { note: 'Has seen it', icon: PATHS.ok },
    sent: { note: 'Sent, not seen yet' }, none: { note: 'Gets no alarm, better call', color: c.glowText },
  };
  return (
    <Screen footer={(
      <View style={{ flex: 1, gap: 10 }}>
        <Calls at={at} />
        <View style={st.two}>
          <Big look="ghost" icon={PATHS.moon} title="Dim screen" onPress={() => setDim(true)} />
          <Big grow={1.2} icon={PATHS.ok} title="I’m safe" onPress={() => void own.end()} />
        </View>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>This phone makes no sound while the SOS is on.</Text>
      </View>
    )}>
      <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
        <Title>{!mine.sent ? 'Telling your family' : alone ? 'Nobody else is in your family yet' : 'Your family knows'}</Title>
        <Body mute>{!mine.sent ? 'This takes a moment.' : alone ? 'Please call for help.' : f.allowed === false ? 'They cannot see where you are, because this phone does not let Zia read its location.' : 'They see where you are, live, until you say you are safe.'}</Body>
      </View>
      {f.allowed === false && Platform.OS !== 'web' && <Button ghost title="Open settings" onPress={() => void Linking.openSettings()} />}
      {people.length > 0 && (
        <Card>
          <View style={{ marginVertical: -14 }}>
            {people.map(({ person: p, state }, i) => {
              const s = mine.sent ? (state === 'none' && p.alarmsOff ? { note: 'Gets no alarm' } as typeof says[State] : says[state]) : { note: 'Sending' } as typeof says[State];
              return <PersonLine key={p.id} first={!i} face={<Face id={avatarOf(p)} size={46} />} title={nameOf(p)} color={s.color} end={s.icon ? <Ic path={s.icon} color={c.accentText} width={2.4} /> : p.number && <CallButton name={nameOf(p)} number={p.number} />}
                note={state === 'coming' && here && p.place ? `On the way, ${far(here, p.place)} from you` : s.note} />;
            })}
          </View>
        </Card>
      )}
      {!f.ready && f.error && <Button ghost title="Look again" onPress={() => void family.refresh()} />}
    </Screen>
  );
}
