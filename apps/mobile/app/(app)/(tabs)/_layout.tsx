import { Pressable, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewSpace } from '../../../src/family/NewSpace';
import { useFamily, useSpace } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { Count } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Ic } from '../../../src/sos/parts';
import { useUnread } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';

const TABS = [['map', 'Home', P.home], ['family', 'Family', P.family], ['moments', 'Moments', P.photo], ['chat', 'Chat', P.chat], ['plans', 'Plans', P.day]] as const;

export default function TabsLayout() {
  const f = useFamily();
  if (f.ready && !f.spaces.length) return <NewSpace first />;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={({ state, navigateToTab }) => (
      <Bar now={state.routes[state.index]!.name} go={(name) => navigateToTab(state.routes.find((r) => r.name === name)!.key)} />
    )}>
      {TABS.map(([name, title]) => <Tabs.Screen key={name} name={name} options={{ title }} />)}
    </Tabs>
  );
}

function Bar({ now, go }: { now: string; go: (name: string) => void }) {
  const { c, fonts } = useTheme();
  const bottom = useSafeAreaInsets().bottom;
  const space = useSpace(), unread = useUnread();
  const tabs = space?.ends && space.role === 'child' ? TABS.slice(0, 2) : TABS; // a child at an event is on its map and nowhere else
  const n = (space && unread[space.id]) || 0;
  if (useKeyboard()) return null; // its place is needed
  return (
    <View accessibilityRole="tablist" style={{ backgroundColor: c.card, borderTopWidth: 1, borderColor: c.line, paddingBottom: Math.max(bottom, 8), flexDirection: 'row', justifyContent: 'center' }}>
      {tabs.map(([name, of, path]) => {
        const title = name === 'family' && space?.ends ? 'People' : of;
        const on = name === now, ink = on ? c.accentText : c.mute;
        return (
          <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={name === 'chat' && n ? `${title}, ${n} new` : title} onPress={() => go(name)}
            style={({ pressed }) => ({ flex: 1, maxWidth: 160, alignItems: 'center', paddingTop: 8, gap: 3, minHeight: 56, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? `${c.accent}26` : 'transparent' }}>
              <Ic path={path} color={ink} size={23} />
              {name === 'chat' && <View style={{ position: 'absolute', top: -5, left: 34 }}><Count n={n} /></View>}
            </View>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: ink, fontFamily: on ? fonts.bold : fonts.semibold, fontSize: 12, lineHeight: 16 }}>{title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
