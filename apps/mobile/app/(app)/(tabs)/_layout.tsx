import { Tabs } from 'expo-router';
import { NewSpace } from '../../../src/family/NewSpace';
import { useFamily, useSpace } from '../../../src/family/store';
import { P } from '../../../src/paths';
import { useUnread } from '../../../src/things/store';
import { TabBar } from '../../../src/TabBar';
import { useTheme } from '../../../src/theme';

const TABS = [['map', 'Home', P.home], ['family', 'Family', P.family], ['moments', 'Moments', P.photo], ['chat', 'Chat', P.chat], ['plans', 'Plans', P.day]] as const;

export default function TabsLayout() {
  const f = useFamily(), { c } = useTheme();
  if (f.ready && !f.spaces.length) return <NewSpace first />;
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }} tabBar={({ state, navigateToTab }) => (
      <Bar now={state.routes[state.index]!.name} go={(name) => navigateToTab(state.routes.find((r) => r.name === name)!.key)} />
    )}>
      {TABS.map(([name, title]) => <Tabs.Screen key={name} name={name} options={{ title }} />)}
    </Tabs>
  );
}

function Bar({ now, go }: { now: string; go: (name: string) => void }) {
  const space = useSpace(), unread = useUnread();
  const tabs = space?.ends && space.role === 'child' ? TABS.slice(0, 2) : TABS; // a child at an event is on its map and nowhere else
  return <TabBar now={now} go={go} tabs={tabs.map(([name, title, path]) => ({ name, title: name === 'family' && space?.ends ? 'People' : title, path, n: name === 'chat' ? (space && unread[space.id]) || 0 : 0 }))} />;
}
