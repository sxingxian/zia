import type { ReactNode, Ref } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from './theme';

export function Screen({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
        <View style={s.column}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

// the Homelight mark: a warm window glowing in the dark
export function HomeMark({ size = 56 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      style={{
        width: size, height: size, borderRadius: size * 0.32, backgroundColor: c.accent,
        alignItems: 'center', justifyContent: 'center',
        shadowColor: c.glow, shadowOpacity: 0.6, shadowRadius: size * 0.4, shadowOffset: { width: 0, height: 6 },
      }}
    >
      <View style={{ width: size * 0.34, height: size * 0.34, borderRadius: size * 0.08, backgroundColor: c.glow }} />
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 32, lineHeight: 38, letterSpacing: -0.8 }}>{children}</Text>;
}

export function Body({ children, mute }: { children: ReactNode; mute?: boolean }) {
  const { c, fonts } = useTheme();
  return <Text style={{ color: mute ? c.mute : c.ink, fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 }}>{children}</Text>;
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

export function Button({ title, onPress, busy, ghost, disabled }: { title: string; onPress: () => void; busy?: boolean; ghost?: boolean; disabled?: boolean }) {
  const { c, fonts, radius } = useTheme();
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: ghost ? 'transparent' : c.accent,
        borderColor: ghost ? c.line : c.accent, borderWidth: 1,
        borderRadius: radius.pill, minHeight: 52, paddingHorizontal: 22,
        alignItems: 'center', justifyContent: 'center',
        opacity: off ? 0.55 : 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {busy ? <ActivityIndicator color={ghost ? c.ink : c.accentInk} /> : (
        <Text style={{ color: ghost ? c.ink : c.accentInk, fontFamily: fonts.bold, fontSize: 16 }}>{title}</Text>
      )}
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

const s = StyleSheet.create({
  screen: { flexGrow: 1, padding: 24, alignItems: 'center' },
  column: { width: '100%', maxWidth: 440, gap: 20, paddingTop: 24 },
});
