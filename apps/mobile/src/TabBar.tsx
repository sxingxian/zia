// The bar at the bottom: it floats over the screen, and the open tab is a pill with its name. Everything that moves is
// moved by the phone's own animation driver, so it stays smooth while the map is busy.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboard } from './map/FindPlace';
import { slots } from './tabs';
import { Count } from './parts';
import { Ic } from './sos/parts';
import { useTheme } from './theme';

const HIGH = 64, IN = 8, ICON = 23, GAP = 7;
export type Tab = { name: string; title: string; path: string; n?: number };

const foot = (inset: number) => Math.max(inset + 4, 14); // the room under it
// The map takes the bar's place while someone chooses a way. Any other tab always has it
let gone = false;
const hear = new Set<() => void>();
const useGone = () => useSyncExternalStore((f) => { hear.add(f); return () => hear.delete(f); }, () => gone, () => gone);
export function useNoBar(on: boolean) {
  useEffect(() => { if (gone !== on) { gone = on; hear.forEach((f) => f()); } }, [on]);
  useEffect(() => () => { gone = false; hear.forEach((f) => f()); }, []);
}
// How much of the bottom of a tab's screen the bar covers. Nothing while someone types: then it is away
export function useBar(map = false) {
  const { bottom } = useSafeAreaInsets();
  const none = useGone() && map;
  return useKeyboard() ? 0 : foot(bottom) + (none ? 0 : HIGH + 10);
}
// For a screen that stands on the bottom of the phone elsewhere, and in a tab on the bar
export function OnBar({ children }: { children: ReactNode }) {
  const all = useSafeAreaInsets(), bar = useBar();
  return <SafeAreaInsetsContext.Provider value={{ ...all, bottom: bar }}>{children}</SafeAreaInsetsContext.Provider>;
}

let still = false; // this phone wants less movement
export function TabBar({ tabs, now, go }: { tabs: readonly Tab[]; now: string; go: (name: string) => void }) {
  const { c, scheme } = useTheme();
  const bottom = useSafeAreaInsets().bottom, away = [useKeyboard() > 0, useGone() && now === 'map'].some(Boolean);
  const [wide, setWide] = useState(0), [words, setWords] = useState<Record<string, number>>({});
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { still = v; }, () => undefined);
    const s = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { still = v; });
    return () => s.remove();
  }, []);
  if (away) return null; // its place is needed
  const on = Math.max(0, tabs.findIndex((t) => t.name === now));
  const known = !!wide && tabs.every((t) => words[t.name]);
  const { open, small, at } = slots(wide - 2 * IN, on, tabs.length, Math.max(0, ...tabs.map((t) => words[t.name] ?? 0)) + ICON + GAP + 30);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: foot(bottom), paddingHorizontal: 16, alignItems: 'center' }}>
      <View accessibilityRole="tablist" onLayout={(e) => setWide(e.nativeEvent.layout.width)}
        style={{ width: '100%', maxWidth: 460, height: HIGH, borderRadius: HIGH / 2, padding: IN, borderWidth: 1, borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.9)', backgroundColor: scheme === 'dark' ? 'rgba(27,30,48,0.94)' : 'rgba(255,255,255,0.93)',
          boxShadow: scheme === 'dark' ? '0px 12px 32px rgba(0,0,0,0.6)' : '0px 10px 30px rgba(28,34,48,0.16), 0px 2px 6px rgba(28,34,48,0.10)', ...(Platform.OS === 'web' && { backdropFilter: 'blur(22px)' } as object) }}>
        {known && <Moves to={at[on]!} style={{ position: 'absolute', left: IN - 1, top: IN - 1, width: open, height: HIGH - 2 * IN, borderRadius: HIGH / 2 - IN, backgroundColor: c.accent }} />}
        {tabs.map((t, i) => {
          const mine = i === on, w = mine ? open : small;
          return (
            <Pressable key={t.name} accessibilityRole="tab" accessibilityState={{ selected: mine }} accessibilityLabel={t.n ? `${t.title}, ${t.n} new` : t.title} onPress={() => go(t.name)}
              style={{ position: 'absolute', top: 0, bottom: 0, left: IN - 1 + at[i]!, width: Math.max(0, w) }} />
          );
        })}
        {tabs.map((t, i) => {
          const mine = i === on, w = mine ? open : small, word = Math.min(words[t.name] ?? 0, open - ICON - GAP - 16);
          return (
            <Moves key={t.name} to={at[i]! + (w - ICON - (mine ? GAP + word : 0)) / 2} style={{ position: 'absolute', left: IN - 1, top: 0, height: HIGH - 2, flexDirection: 'row', alignItems: 'center', pointerEvents: 'none', opacity: known ? 1 : 0 }}>
              <Ic path={t.path} color={mine ? c.accentInk : c.mute} size={ICON} width={mine ? 2.2 : 2} />
              <Word title={t.title} on={mine} most={open - ICON - GAP - 16} onWide={(v) => setWords((all) => (Math.abs((all[t.name] ?? 0) - v) < 0.5 ? all : { ...all, [t.name]: v }))} />
              {!mine && !!t.n && <View style={{ position: 'absolute', top: 9, left: 13 }}><Count n={t.n} /></View>}
            </Moves>
          );
        })}
      </View>
    </View>
  );
}

// Glides there, unless it has just come
function Moves({ to, style, children }: { to: number; style: object; children?: ReactNode }) {
  const x = useRef(new Animated.Value(to)).current, first = useRef(true);
  useEffect(() => {
    if (first.current || still || !Number.isFinite(to)) { x.setValue(Number.isFinite(to) ? to : 0); first.current = false; return; }
    Animated.spring(x, { toValue: to, useNativeDriver: Platform.OS !== 'web', damping: 20, stiffness: 230, mass: 0.8 }).start();
  }, [to]);
  return <Animated.View style={[style, { transform: [{ translateX: x }] }]}>{children}</Animated.View>;
}
function Word({ title, on, most, onWide }: { title: string; on: boolean; most: number; onWide: (w: number) => void }) {
  const { c, fonts } = useTheme();
  const seen = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { if (still) seen.setValue(on ? 1 : 0); else Animated.timing(seen, { toValue: on ? 1 : 0, duration: on ? 220 : 90, useNativeDriver: Platform.OS !== 'web' }).start(); }, [on]);
  return (
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: ICON + GAP, width: 160, opacity: seen }}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} onLayout={(e) => onWide(e.nativeEvent.layout.width)} style={{ alignSelf: 'flex-start', maxWidth: most > 0 ? Math.max(40, most) : undefined, color: c.accentInk, fontFamily: fonts.bold, fontSize: 14, lineHeight: 20 }}>{title}</Text>
    </Animated.View>
  );
}
