// A few words to choose one of
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme';

export function Choice({ label, all, value, onPick }: { label: string; all: string[]; value: number | null; onPick: (i: number) => void }) {
  const { c, fonts, radius } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {all.map((t, i) => (
        <Pressable key={t} accessibilityRole="radio" accessibilityState={{ checked: i === value }} onPress={() => onPick(i)}
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: 1, borderColor: i === value ? c.accent : c.line, backgroundColor: i === value ? c.accent : c.card, opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ color: i === value ? c.accentInk : c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{t}</Text>
        </Pressable>
      ))}
    </View>
  );
}
