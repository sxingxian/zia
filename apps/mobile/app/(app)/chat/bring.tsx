// Chats from before, for a new phone: from a phone in the family, or from this person's own backup
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useFamily } from '../../../src/family/store';
import { Above, Banner, Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { OpenBackup } from '../../../src/things/Backups';
import { canBackUp } from '../../../src/things/backup';
import { codeOf, useComing } from '../../../src/things/bring';
import { mayChat } from '../../../src/things/chat';
import { things, useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Chevron } from '../../../src/ui';

export default function Bring() {
  const { c, fonts, radius } = useTheme();
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), all = useChat(id), coming = useComing(id);
  const [code, setCode] = useState<string | null>(null), [open, setOpen] = useState(false);
  const space = f.spaces.find((s) => s.id === id), may = !!space && mayChat(space.role, all, f.me);
  useEffect(() => { if (may) void things.myPhone().then((p) => codeOf(id, p!)).then(setCode, () => undefined); }, [id, may]);
  if (!f.ready) return null;
  if (!may) return <Redirect href="/chat" />;
  return (
    <Place title="Earlier chats" note={space.name} back="/chat">
      {coming && <Banner icon={coming.is === 'failed' ? P.off : coming.is === 'coming' ? P.get : P.chat}>{coming.is === 'coming' ? 'Your chats are coming. You can go on using Zia.' : coming.is === 'failed' ? 'That did not work. Ask for them to be sent again.' : coming.n ? `${coming.n === 1 ? '1 message is' : `${coming.n} messages are`} back.` : 'Everything was here already.'}</Banner>}
      <Above>From a phone in the family</Above>
      <Lines>
        <Line icon={P.phone} title={`Ask someone in ${space.name}`} note="In their chat they tap the line that says you use a new phone" />
        <View style={{ paddingVertical: 16, gap: 6, alignItems: 'center' }}>
          <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19, textAlign: 'center' }}>They should see this code too</Text>
          <Text accessibilityLabel={code ? `Code ${code.replace(/\D/g, '').split('').join(' ')}` : 'One moment'} numberOfLines={1} adjustsFontSizeToFit style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 30, lineHeight: 40, letterSpacing: 1, borderRadius: radius.sm, fontVariant: ['tabular-nums'] }}>{code ?? '···· ···· ····'}</Text>
        </View>
      </Lines>
      {canBackUp && <><Above>From your backup</Above>
        <Lines><Line icon={P.file} title="Open a backup" note="In your Google Drive or on this phone" end={<Chevron />} onPress={() => setOpen(true)} /></Lines></>}
      {open && <OpenBackup onClose={() => setOpen(false)} />}
    </Place>
  );
}
