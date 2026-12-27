// Where a photo comes from: the camera, or this phone. For moments and for the chat, which also takes files
import { useState } from 'react';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { ErrorText, Title } from '../ui';

type From = 'camera' | 'photos' | 'video';
export function AddPhoto({ title, choose, onDone, onClose, onFile, onPoll, onVideo, room }: { onVideo?: () => void; onPoll?: () => void; onFile?: () => void; room?: string; title: string; choose: (from: From) => Promise<boolean | 'video'>; onDone: () => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  async function go(from: From) {
    if (busy) return;
    setBusy(true); setError(null);
    try { const got = await choose(from); if (got) { onClose(); (got === 'video' ? onVideo : onDone)?.(); } } catch (e) { setError(e instanceof Error && e.message.startsWith('Zia') ? e.message : onVideo ? 'This one can’t be used. Try another one.' : 'This photo can’t be used. Try another one.'); } finally { setBusy(false); }
  }
  return (
    <Over onClose={onClose}>
      <Title>{title}</Title>
      <Lines><Line icon={P.camera} title="Take a photo" onPress={() => void go('camera')} />{onVideo && <Line icon={P.film} title="Take a video" onPress={() => void go('video')} />}<Line icon={P.photo} title={onVideo ? 'Choose a photo or video' : 'Choose from this phone'} onPress={() => void go('photos')} />{onFile && <Line icon={P.file} title="Choose a file" note={room} onPress={onFile} />}{onPoll && <Line icon={P.poll} title="Ask the family" note="A poll" onPress={onPoll} />}</Lines>
      <ErrorText>{error}</ErrorText>
    </Over>
  );
}
