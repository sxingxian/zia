// What lies over a screen for a moment: a sheet from below. It makes way when someone needs help.
import { useEffect, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAlarms } from './sos/store';
import { useTheme } from './theme';

export function Over({ onClose, children, sheet = true }: { onClose: () => void; children: ReactNode; sheet?: boolean }) {
  const { c, radius } = useTheme();
  const inset = useSafeAreaInsets();
  const alarm = useAlarms().some((a) => a.sos.ended === null);
  useEffect(() => { if (alarm) onClose(); }, [alarm]);
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: sheet ? 'flex-end' : 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,11,18,0.62)' }]} />
        {sheet ? (
          <View accessibilityViewIsModal style={{ backgroundColor: c.bg, borderWidth: 1, borderBottomWidth: 0, borderColor: c.line, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, maxHeight: '86%', width: '100%', maxWidth: 520, alignSelf: 'center' }}>
            <View style={{ alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: c.line, marginTop: 10 }} />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: inset.bottom + 20, gap: 14 }}>{children}</ScrollView>
          </View>
        ) : children}
      </View>
    </Modal>
  );
}
