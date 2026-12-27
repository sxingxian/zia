import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Everyone } from '../../../src/family/Everyone';
import { NoLine } from '../../../src/family/NoLine';
import { people } from '../../../src/family/say';
import { SpacesSheet } from '../../../src/family/Spaces';
import { useFamily, useSpace } from '../../../src/family/store';
import { Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { PATHS } from '../../../src/sos/parts';
import { useNotes } from '../../../src/notes/store';
import { mayChat } from '../../../src/things/chat';
import { useChat, useUnread } from '../../../src/things/store';
import { useBar } from '../../../src/TabBar';
import { useTheme } from '../../../src/theme';
import { Chevron } from '../../../src/ui';

export default function FamilyTab() {
  const { c } = useTheme(), bar = useBar();
  const f = useFamily(), space = useSpace(), unread = useUnread();
  const notes = useNotes(space?.id).all.length, chat = useChat(space?.id);
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title={space?.name ?? 'Family'} note={space && people(f.people[space.id]?.length ?? space.members)} onTitle={space && (() => setOpen(true))} label={`${space?.name}. Change space`} dot={Object.entries(unread).some(([id, n]) => n && id !== space?.id)} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: bar + 10, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {space ? <Everyone key={space.id} space={space} /> : <NoLine />}
        <Lines>
          {space && mayChat(space.role, chat, f.me) && <Line icon={P.sticky} title="Fridge door" note={notes ? `${notes} ${notes === 1 ? 'note' : 'notes'}` : space.ends ? 'Notes for everyone here' : 'Notes for your family'} end={<Chevron />} onPress={() => router.push('/notes')} />}
          <Line icon={PATHS.call} title="SOS" note="Would it ring, and who to call" end={<Chevron />} onPress={() => router.push('/ready')} />
          <Line icon={P.map} title="Maps on this phone" end={<Chevron />} onPress={() => router.push('/maps')} />
          <Line icon={P.shield} title="Your account" end={<Chevron />} onPress={() => router.push('/account')} />
        </Lines>
      </ScrollView>
      {open && <SpacesSheet onClose={() => setOpen(false)} />}
    </View>
  );
}
