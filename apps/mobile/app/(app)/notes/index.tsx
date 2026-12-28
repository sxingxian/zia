import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NOTE } from '@zia/shared';
import { avatarOf } from '../../../src/family/avatars';
import { nameOf } from '../../../src/family/say';
import { useOver } from '../../../src/events/store';
import { useFamily, useLate, useSpace } from '../../../src/family/store';
import { hang, inWords, MOST, SIDE, type Hung } from '../../../src/notes/notes';
import { Steel, Sticky } from '../../../src/notes/Paper';
import { notes, useNotes } from '../../../src/notes/store';
import { Banner, Head, HEAD, Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { useTheme } from '../../../src/theme';
import { mayChat } from '../../../src/things/chat';
import { useSafe } from '../../../src/things/SafeFirst';
import { useChat } from '../../../src/things/store';
import { Body, Button } from '../../../src/ui';

const HOLD = 260, EDGE = 90, SPEED = 9; // ms until a note comes off; near the edge the door scrolls along
type Hand = { id: string; pos: Animated.ValueXY; x: number; y: number; h: number; from: { x: number; y: number; scroll: number }; dx: number; dy: number; fingerY: number; taken: boolean };

export default function FridgeDoor() {
  const { c, fonts } = useTheme();
  const f = useFamily(), space = useSpace(), all = useNotes(space?.id), chat = useChat(space?.id), safe = useSafe(f.me), late = useLate(space?.id), over = useOver(space), bottom = useSafeAreaInsets().bottom;
  const screen = useWindowDimensions(), wide = Math.min(screen.width - 28, 640), k = wide / NOTE.wide; // the same door on every phone
  const hung = useMemo(() => hang(all.all), [all.all]), [view, setView] = useState(0), [lifted, setLifted] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null), at = useRef(0), box = useRef({ top: 0, high: 0 }), door = useRef(0), port = useRef<ComponentRef<typeof View>>(null);
  const hand = useRef<Hand | null>(null);
  const end = Math.max(0, ...hung.map((n) => (n.y + n.h) * k)), high = Math.max(view - bottom - 30, end + (hung.length ? 110 : 0));
  const now = useRef({ k, high, space: space?.id });
  now.current = { k, high, space: space?.id };

  const [drag] = useState(() => {
    const follow = () => {
      const h = hand.current, { k, high } = now.current;
      if (!h) return;
      h.x = Math.max(0, Math.min(MOST.x * k, h.from.x + h.dx));
      h.y = Math.max(16, Math.min(MOST.y * k, high - h.h * k, h.from.y + h.dy + at.current - h.from.scroll));
      h.pos.setValue({ x: h.x, y: h.y });
    };
    const drop = () => {
      const h = hand.current, { k, space } = now.current;
      hand.current = null;
      if (h && space) notes.move(space, h.id, h.x / k, h.y / k); // where it is, and on top
      setLifted(null);
    };
    const hands = PanResponder.create({
      onMoveShouldSetPanResponderCapture: () => { if (!hand.current) return false; hand.current.taken = true; return true; },
      onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
      onPanResponderMove: (_, g) => { const h = hand.current; if (h) { h.dx = g.dx; h.dy = g.dy; h.fingerY = g.moveY; follow(); } },
      onPanResponderRelease: drop, onPanResponderTerminate: drop,
    });
    return { follow, drop, hands };
  });
  const lift = useRef((n: Hung, pos: Animated.ValueXY) => {
    const { k } = now.current, x = n.x * k, y = n.y * k;
    hand.current = { id: n.id, pos, x, y, h: n.h, from: { x, y, scroll: at.current }, dx: 0, dy: 0, fingerY: 0, taken: false };
    port.current?.measureInWindow((_x, top, _w, high) => { box.current = { top, high }; });
    setLifted(n.id);
  }).current;
  const letGo = useRef(() => { if (hand.current && !hand.current.taken) drag.drop(); }).current; // held, but never moved: now it lies on top

  // Near the top or the bottom the door goes along
  useEffect(() => {
    if (!lifted) return;
    const t = setInterval(() => {
      const h = hand.current, { top, high } = box.current;
      if (!h?.taken || !high) return;
      const go = h.fingerY < top + EDGE ? -SPEED : h.fingerY > top + high - EDGE ? SPEED : 0, to = Math.max(0, Math.min(door.current + now.current.high - high, at.current + go));
      if (!go || Math.abs(to - at.current) < 1) return;
      at.current = to;
      scroll.current?.scrollTo({ y: to, animated: false });
      drag.follow();
    }, 16);
    return () => clearInterval(t);
  }, [lifted]);

  // The newest note is on the screen when one comes here, and after one was put up
  const newest = hung.find((n) => n.id === all.all[0]?.id), shown = useRef<string | null>(null);
  useEffect(() => {
    if (!newest || !view || shown.current === newest.id || hand.current) return;
    const first = shown.current === null, y = door.current + newest.y * k, below = y + newest.h * k + 24 - at.current - view;
    shown.current = newest.id;
    if (below > 0 || y < at.current) scroll.current?.scrollTo({ y: Math.max(0, y - (view - newest.h * k) / 2), animated: !first });
  }, [newest?.id, view]);

  if (!f.ready) return null;
  if (!space || !mayChat(space.role, chat, f.me) || (space.role === 'child' && safe.read === false)) return <Redirect href="/chat" />; // it says why
  const people = f.people[space.id] ?? [], add = () => router.push('/notes/edit');
  const learnt = all.all.some((n) => n.spot && n.up > n.at + 5_000); // someone has moved one
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="Fridge door" note={space.name} onBack={() => (router.canGoBack() ? router.back() : router.dismissTo('/family'))} end={!over && <Round main size={HEAD} path={P.plus} label="New note" onPress={add} />} />
      <View ref={port} collapsable={false} style={{ flex: 1 }} onLayout={(e) => setView(e.nativeEvent.layout.height)}>
        <ScrollView ref={scroll} scrollEnabled={!lifted} scrollEventThrottle={16} onScroll={(e) => { if (!hand.current) at.current = e.nativeEvent.contentOffset.y; }} contentContainerStyle={{ paddingTop: 8, paddingBottom: bottom + 14, gap: 12, width: wide, alignSelf: 'center' }}>
          {late && <Banner icon={P.off}>No internet. New notes go out by themselves when it is back.</Banner>}
          <View {...drag.hands.panHandlers} onLayout={(e) => { door.current = e.nativeEvent.layout.y; }} style={{ height: high }}>
            <Steel radius={26} />
            {all.ready && !hung.length && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 }}><Body mute>{over ? 'No notes' : space.ends ? 'Leave something for everyone here' : 'Leave something for your family'}</Body>{!over && <Button small title="  Write the first note  " onPress={add} />}</View>}
            {hung.map((n) => {
              const by = people.find((p) => p.id === n.by);
              return <Tile key={n.id} n={n} k={k} space={space.id} name={n.by === f.me ? 'You' : by ? nameOf(by) : 'Someone'} face={avatarOf(by ?? { id: n.by, avatar: null })} up={lifted === n.id} onLift={over ? undefined : lift} onLetGo={letGo} />;
            })}
            {!!hung.length && !learnt && !over && <Text style={{ position: 'absolute', left: 0, right: 0, bottom: 22, textAlign: 'center', color: c.mute, fontFamily: fonts.medium, fontSize: 14 }}>Hold a note to move it</Text>}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const Tile = memo(function Tile({ n, k, space, name, face, up, onLift, onLetGo }: { n: Hung; k: number; space: string; name: string; face: string; up: boolean; onLift?: (n: Hung, pos: Animated.ValueXY) => void; onLetGo: () => void }) {
  const [pos] = useState(() => new Animated.ValueXY({ x: n.x * k, y: n.y * k })), [grown] = useState(() => new Animated.Value(1));
  useLayoutEffect(() => { if (!up) pos.setValue({ x: n.x * k, y: n.y * k }); }, [n.x, n.y, k, up]); // someone else moved it
  useEffect(() => { Animated.timing(grown, { toValue: up ? 1.05 : 1, duration: 120, useNativeDriver: false }).start(); }, [up]);
  return (
    <Animated.View style={{ position: 'absolute', left: 0, top: 0, zIndex: up ? 1 : 0, transform: [{ translateX: pos.x }, { translateY: pos.y }, { scale: grown }] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={[`${name}: ${inWords(n.note)}`, n.state === 'waiting' ? 'Waiting for internet' : n.state === 'failed' && 'Not sent'].filter(Boolean).join(', ')}
        accessibilityActions={onLift && [{ name: 'top', label: 'Put on top' }]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'top') notes.move(space, n.id, n.x, n.y); }}
        delayLongPress={HOLD} onLongPress={onLift && (() => onLift(n, pos))} onPressOut={onLetGo} onPress={() => router.push(`/notes/${n.id}?space=${space}`)}>
        <Sticky x={n} face={face} size={SIDE * k} up={up} />
      </Pressable>
    </Animated.View>
  );
});
