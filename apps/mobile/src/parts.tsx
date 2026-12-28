// Pieces that the family's screens share, so that they all look the same
import { Children, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SosButton } from './sos/SosButton';
import { Ic } from './sos/parts';
import { useTheme } from './theme';

export const HEAD = 48; // the round buttons in the head of a screen

// The head of a tab: its name, what is said below it, and SOS at the right. `end` stands before SOS.
export function Head({ title, note, onTitle, up, dot, end, label, onBack }: { title: string; note?: string; onTitle?: () => void; up?: boolean; dot?: boolean; end?: ReactNode; label?: string; onBack?: () => void }) {
  const { c, fonts } = useTheme();
  const top = useSafeAreaInsets().top;
  const words = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 24, lineHeight: 30, letterSpacing: -0.5, flexShrink: 1 }}>{title}</Text>
        {onTitle && <Ic path={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} color={c.mute} size={20} width={2.4} />}
        {dot && <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent }} />}
      </View>
      {!!note && <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 }}>{note}</Text>}
    </>
  );
  return (
    <View style={{ paddingTop: top + 12, paddingHorizontal: 20, paddingBottom: 10, zIndex: 5, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <View style={{ minHeight: HEAD, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: HEAD + 10 }}>
          {onBack && <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={8} style={({ pressed }) => ({ width: 36, height: HEAD, marginLeft: -8, marginRight: -4, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}><Ic path="M15 5l-7 7 7 7" color={c.ink} size={24} /></Pressable>}
          {onTitle ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onTitle} style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}>{words}</Pressable> : <View style={{ flex: 1 }}>{words}</View>}
          {end}
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}><SosButton head={HEAD} /></View>
      </View>
    </View>
  );
}

// A screen that one looks at and leaves again: the way back at the top, and SOS. Where something is decided, the choices
// stand at the bottom instead (Screen in ui.tsx).
export function Place({ title, note, back = '/map', footer, children }: { title: string; note?: string; back?: Href; footer?: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const bottom = useSafeAreaInsets().bottom;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title={title} note={note} onBack={() => (router.canGoBack() ? router.back() : router.dismissTo(back))} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: footer ? 20 : bottom + 24, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>{children}</ScrollView>
      {footer && <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: bottom + 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>{footer}</View>}
    </View>
  );
}

export function Round({ path, label, onPress, main, disabled, size = 44 }: { path: string; label: string; onPress: () => void; main?: boolean; disabled?: boolean; size?: number }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: main ? 0 : 1, borderColor: c.line, backgroundColor: main ? (disabled ? c.line : c.accent) : c.card, opacity: pressed ? 0.6 : 1 })}>
      <Ic path={path} color={main ? (disabled ? c.mute : c.accentInk) : c.ink} size={21} />
    </Pressable>
  );
}

// Lines that belong together, in one card
export function Lines({ children }: { children: ReactNode }) {
  const { c, radius } = useTheme();
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 16 }}>
      {Children.toArray(children).map((x, i) => <View key={i} style={{ borderTopWidth: i ? 1 : 0, borderColor: c.line }}>{x}</View>)}
    </View>
  );
}
export function Line({ face, icon, title, tag, note, end, onPress, danger, label, checked, box, value }: { value?: string; box?: boolean;  face?: ReactNode; icon?: string; title: string; tag?: string; note?: string; end?: ReactNode; onPress?: () => void; danger?: boolean; label?: string; checked?: boolean }) {
  const { c, fonts } = useTheme();
  const inside = (
    <>
      {face}
      {icon && <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={icon} color={danger ? c.dangerText : c.ink} size={20} /></View>}
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={2} style={{ color: danger ? c.dangerText : c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, flexShrink: 1 }}>{title}</Text>
          {tag && <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>{tag}</Text>}
        </View>
        {!!note && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
      </View>
      {!!value && <Text numberOfLines={1} style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, maxWidth: '58%' }}>{value}</Text>}
      {end}
    </>
  );
  const row = { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 11, minHeight: 60 } as const;
  return onPress ? ( // box: one of several that can be checked at once
    <Pressable accessibilityRole={checked === undefined ? 'button' : box ? 'checkbox' : 'radio'} accessibilityState={checked === undefined ? undefined : { checked }} accessibilityLabel={label ?? [title, tag, note, value].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [row, { opacity: pressed ? 0.6 : 1 }]}>{inside}</Pressable>
  ) : <View style={row}>{inside}</View>;
}

export function Count({ n }: { n: number }) {
  const { c, fonts } = useTheme();
  if (!n) return null;
  return <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.accentInk, fontFamily: fonts.bold, fontSize: 12, lineHeight: 16 }}>{n > 99 ? '99+' : n}</Text></View>;
}

// A quiet word at the start of a group of lines
export function Above({ children }: { children: string }) {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="header" style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 14, paddingHorizontal: 4, marginBottom: -4 }}>{children}</Text>;
}

// Something is not as it should be, and Zia takes care of it
export function Banner({ icon, children }: { icon: string; children: string }) {
  const { c, fonts, radius } = useTheme();
  const ink = c.glowText;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, borderRadius: radius.md, paddingVertical: 11, paddingHorizontal: 14 }}>
      <Ic path={icon} color={ink} size={20} />
      <Text style={{ flex: 1, color: ink, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 }}>{children}</Text>
    </View>
  );
}
