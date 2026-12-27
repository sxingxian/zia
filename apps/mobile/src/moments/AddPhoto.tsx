// Where a photo comes from: the camera, or this phone. For moments and for the chat, which also takes files
import { useState } from 'react';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { ErrorText, Title } from '../ui';

export function AddPhoto({ title, choose, onDone, onClose, onFile, onPoll, room }: { onPoll?: () => void; onFile?: () => void; room?: string; title: string; choose: (from: 'camera' | 'photos') => Promise<boolean>; onDone: () => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  async function go(from: 'camera' | 'photos') {
    if (busy) return;
    setBusy(true); setError(null);
    try { if (await choose(from)) { onClose(); onDone(); } } catch (e) { setError(e instanceof Error && e.message.startsWith('Zia') ? e.message : 'This photo can’t be used. Try another one.'); } finally { setBusy(false); }
  }
  return (
    <Over onClose={onClose}>
      <Title>{title}</Title>
      <Lines><Line icon={P.camera} title="Take a photo" onPress={() => void go('camera')} /><Line icon={P.photo} title={onFile ? 'Choose a photo' : 'Choose from this phone'} onPress={() => void go('photos')} />{onFile && <Line icon={P.file} title="Choose a file" note={room} onPress={onFile} />}{onPoll && <Line icon={P.poll} title="Ask the family" note="A poll" onPress={onPoll} />}</Lines>
      <ErrorText>{error}</ErrorText>
    </Over>
  );
}
