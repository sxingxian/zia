// A video that plays. In the chat it lies in a list that is turned upside down, so it is drawn like any other picture (textureView)
import { useEffect } from 'react';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAlarms } from '../sos/store';

export function Player({ uri, bare, loop, from, until, onEnd, label = 'Video' }: { uri: string; bare?: boolean; loop?: boolean; from?: number; until?: number; onEnd?: () => void; label?: string }) {
  const start = (from ?? 0) / 1000, player = useVideoPlayer(uri, (p) => { p.loop = !!loop; p.timeUpdateEventInterval = until === undefined ? 0 : 0.1; p.currentTime = start; p.play(); });
  const alarm = useAlarms().some((a) => a.sos.ended === null);
  useEffect(() => { if (alarm) player.pause(); }, [alarm, player]); // nothing is louder than an SOS
  useEventListener(player, 'playToEnd', () => onEnd?.());
  useEventListener(player, 'timeUpdate', ({ currentTime }) => { if (until !== undefined && currentTime * 1000 >= until) { player.pause(); onEnd?.(); } });
  return <VideoView player={player} accessibilityLabel={label} surfaceType="textureView" contentFit={bare ? 'cover' : 'contain'} nativeControls={!bare} style={{ width: '100%', height: '100%' }} />;
}
