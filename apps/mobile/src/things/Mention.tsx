// The list that comes up above the box when someone writes @
import { useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, View, type TextInputInstance, type TextInputSelectionChangeEvent } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { asking, chosen, EVERYONE } from './mentions';
import { useReaders } from './store';

const ROW = 52, FACE = 36;

// For a box that one writes in: `box` goes on its TextInput, `list` above it
export function useMention(space: string | undefined, text: string, write: (v: string) => void) {
  const { c, fonts, radius } = useTheme(), people = useReaders(space);
  const ref = useRef<TextInputInstance>(null), [cursor, setCursor] = useState(0);
  const a = asking(text, cursor, people);
  const take = (name: string) => {
    const to = chosen(text, cursor, a!.from, name);
    write(to.text); setCursor(to.cursor);
    setTimeout(() => { ref.current?.focus(); if (Platform.OS !== 'web') ref.current?.setSelection(to.cursor, to.cursor); }, 0); // once the new words are in it
  };
  const list = a && (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' }}>
      <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: ROW * 4.5 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
        {a.who.map((p, i) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Mention ${p.name}`} onPress={() => take(p.name)}
            style={({ pressed }) => ({ height: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
            {p === EVERYONE ? <View style={{ width: FACE, height: FACE, borderRadius: FACE / 2, backgroundColor: `${c.accent}22`, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.family} color={c.accentText} size={20} /></View>
              : <Face id={avatarOf(people.find((x) => x.id === p.id)!)} size={FACE} />}
            <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 }}>{p.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
  return { list, box: { ref, onSelectionChange: (e: TextInputSelectionChangeEvent) => setCursor(e.nativeEvent.selection.end) }, /* Android’s back button hides the keyboard alone */ focus: () => { if (ref.current?.isFocused() && !Keyboard.isVisible()) ref.current.blur(); ref.current?.focus(); } };
}
