// The backup of one's own chats, in one's own Google Drive or wherever the phone's file picker leads
import { useState } from 'react';
import { View } from 'react-native';
import { Above, Banner, Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { clock } from '../../../src/family/say';
import { Over } from '../../../src/Over';
import { mb } from '../../../src/papers/papers';
import { NewBackup, OpenBackup } from '../../../src/things/Backups';
import { backUpNow, canBackUp, turnOff, useBackup, withPhotos } from '../../../src/things/backup';
import { dayName } from '../../../src/things/chat';
import { Body, Button, Chevron, ErrorText, Switcher, Title } from '../../../src/ui';

const LATE = 7 * 86_400_000;

export default function BackupPage() {
  const b = useBackup();
  const [sheet, setSheet] = useState<'new' | 'open' | 'off' | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function now() {
    setBusy(true); setError(null);
    try { if (!(await backUpNow())) setError('That did not work. Check your internet, or choose the place again.'); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const close = () => setSheet(null), last = b?.at ? `${dayName(new Date(b.at).toDateString(), Date.now())}, ${clock(b.at)}` : 'Not yet';
  return (
    <Place title="Chat backup" note="Only you can open it">
      {!canBackUp ? <Banner icon={P.phone}>Backups are made on your phone.</Banner> : b === undefined ? null : <>
        {b && (b.failed || (b.at > 0 && Date.now() - b.at > LATE)) && <Banner icon={P.off}>{b.failed ? 'The last backup did not work. Try it now.' : 'No backup for a week. It needs Wi-Fi and a charger.'}</Banner>}
        {b ? <Lines>
          <Line icon={P.file} title={b.drive ? 'In your Google Drive' : 'In the place you chose'} note={b.at ? `${last}, ${mb(b.bytes)}` : last} />
          <Line icon={P.clock} title="Every night by itself" note="On Wi-Fi, while charging" />
          <Line icon={P.photo} title="Photos and files too" note="Makes it much larger" end={<Switcher label="Photos and files too" value={b.photos} onChange={(on) => void withPhotos(b, on).catch((e) => setError((e as Error).message))} />} />
        </Lines> : <Lines><Line icon={P.shield} title="Turn it on" note="A locked copy in your Google Drive, every night" end={<Chevron />} onPress={() => setSheet('new')} /></Lines>}
        {b && <Button title="Back up now" busy={busy} onPress={() => void now()} />}
        <ErrorText>{error}</ErrorText>
        <Above>More</Above>
        <Lines>
          <Line icon={P.get} title="Open a backup" note="Adds what is missing here" end={<Chevron />} onPress={() => setSheet('open')} />
          {b && <Line icon={P.pen} title="New password or place" end={<Chevron />} onPress={() => setSheet('new')} />}
          {b && <Line danger icon={P.close} title="Turn off" onPress={() => setSheet('off')} />}
        </Lines>
      </>}
      {sheet === 'new' && <NewBackup onClose={close} />}
      {sheet === 'open' && <OpenBackup onClose={close} />}
      {sheet === 'off' && (
        <Over onClose={close}>
          <View style={{ gap: 4 }}><Title>Turn the backup off?</Title><Body mute>The copy you have stays where it is until you delete it there.</Body></View>
          <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Keep it on" onPress={close} /><Button danger grow={1} title="Turn off" onPress={() => { close(); void turnOff(); }} /></View>
        </Over>
      )}
    </Place>
  );
}
