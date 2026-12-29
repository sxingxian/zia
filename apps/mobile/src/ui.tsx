import type { ReactNode, Ref } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from './theme';

// `footer` stays at the bottom while the rest scrolls
export function Screen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
        <View style={s.column}>{children}</View>
      </ScrollView>
      {footer && <View style={s.footer}><View style={s.footerRow}>{footer}</View></View>}
    </SafeAreaView>
  );
}

// the Zia mark: the glass beacon (brand/renders/zia-mark.png), no background
export function HomeMark({ size = 56 }: { size?: number }) {
  return <Image source={require('../assets/mark.png')} style={{ width: size, height: size }} accessibilityLabel="Zia" accessibilityRole="image" />;
}

export function Title({ children }: { children: ReactNode }) {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 32, lineHeight: 38, letterSpacing: -0.8 }}>{children}</Text>;
}

export function Body({ children, mute, mid }: { children: ReactNode; mute?: boolean; mid?: boolean }) {
  const { c, fonts } = useTheme();
  return <Text style={{ color: mute ? c.mute : c.ink, fontFamily: fonts.regular, fontSize: 16, lineHeight: 24, ...(mid && { textAlign: 'center' as const }) }}>{children}</Text>;
}

export function Label({ children }: { children: ReactNode }) {
  const { c, fonts } = useTheme();
  return <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0.4, textTransform: 'uppercase' }}>{children}</Text>;
}

export function Field({ label, style, ref, ...p }: TextInputProps & { label: string; ref?: Ref<TextInputInstance> }) {
  const { c, fonts, radius } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Label>{label}</Label>
      <TextInput
        ref={ref}
        placeholderTextColor={c.mute}
        accessibilityLabel={label}
        style={[{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: 16, paddingVertical: 14, color: c.ink, fontFamily: fonts.medium, fontSize: 17, outlineColor: c.accent }, style]}
        {...p}
      />
    </View>
  );
}

export function Button({ title, icon, onPress, busy, ghost, danger, disabled, grow, small }: { title: string; small?: boolean; onPress: () => void; busy?: boolean; ghost?: boolean; danger?: boolean; disabled?: boolean; grow?: number; icon?: string }) {
  const { c, fonts, radius } = useTheme();
  const off = disabled || busy;
  const [fill, ink] = danger ? [c.danger, '#FFFFFF'] : [c.accent, c.accentInk];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: ghost ? 'transparent' : fill,
        borderColor: ghost ? c.line : fill, borderWidth: 1,
        borderRadius: radius.pill, minHeight: small ? 44 : 52, paddingHorizontal: small || grow ? 10 : 22, // one that grows has its room from the others beside it
        flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center',
        opacity: off ? 0.55 : 1, flexGrow: grow, flexBasis: grow ? 0 : undefined,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {busy ? <ActivityIndicator color={ghost ? c.ink : ink} /> : <>
        {icon && <Svg width={22} height={22} viewBox="0 0 24 24"><Path d={icon} stroke={ghost ? c.ink : ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>}
        <Text style={{ color: ghost ? c.ink : ink, fontFamily: fonts.bold, fontSize: small ? 15 : 16, flexShrink: 1, textAlign: 'center' }}>{title}</Text>
      </>}
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const { c, radius } = useTheme();
  return <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 18, gap: 12 }}>{children}</View>;
}

export function ErrorText({ children }: { children?: string | null }) {
  const { c, fonts } = useTheme();
  if (!children) return null;
  return <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: c.sos, fontFamily: fonts.medium, fontSize: 15 }}>{children}</Text>;
}

// A quiet text button for the end of a row
export function TextButton({ title, onPress, plain, danger, label }: { title: string; onPress: () => void; plain?: boolean; danger?: boolean; label?: string }) {
  const { c, fonts } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ color: danger ? c.dangerText : plain ? c.ink : c.accentText, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
    </Pressable>
  );
}

// inside: one line of a card, which has the border
export function Row({ title, note, end, onPress, checked, inside: bare }: { title: string; note?: string; end?: ReactNode; onPress?: () => void; checked?: boolean; inside?: boolean }) {
  const { c, fonts } = useTheme();
  const tick = checked !== undefined;
  const inside = (
    <>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{title}</Text>
        {!!note && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
      </View>
      {tick ? <Check on={checked} /> : end}
    </>
  );
  const style = [s.row, bare ? { borderWidth: 0, paddingHorizontal: 0 } : { backgroundColor: c.card, borderColor: checked ? c.accent : c.line }];
  return onPress ? (
    <Pressable accessibilityRole={tick ? 'checkbox' : 'button'} accessibilityState={tick ? { checked } : undefined} onPress={onPress}
      style={({ pressed }) => [...style, { opacity: pressed ? 0.7 : 1 }]}>{inside}</Pressable>
  ) : <View style={style}>{inside}</View>;
}

export function Check({ on, still }: { on: boolean; still?: boolean }) { // still: it cannot be changed
  const { c } = useTheme();
  return (
    <View style={{ width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: on ? c.accent : c.mute, backgroundColor: on ? c.accent : 'transparent', opacity: still ? 0.45 : 1, alignItems: 'center', justifyContent: 'center' }}>
      {on && <Tick color={c.accentInk} />}
    </View>
  );
}

export function Tick({ color, size = 14 }: { color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>;
}

// This row leads to more choices
export function Chevron() {
  const { c } = useTheme();
  return <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M9 5l7 7-7 7" stroke={c.mute} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>;
}

export function Switcher({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.mute }} thumbColor="#FFFFFF"
    {...{ activeThumbColor: '#FFFFFF' } /* react-native-web has its own default */} />;
}

export function Toggle({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 }}>{label}</Text>
        {!!note && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
      </View>
      <Switcher label={label} value={value} onChange={onChange} />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1 },
  footer: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16 },
  footerRow: { width: '100%', maxWidth: 440, flexDirection: 'row', gap: 10 },
  screen: { flexGrow: 1, padding: 24, alignItems: 'center' },
  column: { width: '100%', maxWidth: 440, gap: 20, paddingTop: 24 },
});
