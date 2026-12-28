// The camera of a round note
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { VIDEO } from '@zia/shared';

export type Lens = { record(): Promise<string | null>; stop(): void };
export function useMayFilm(): { may: boolean | null; ask: () => Promise<boolean> } {
  const [a, askA] = useCameraPermissions(), [b, askB] = useMicrophonePermissions();
  return { may: a && b ? a.granted && b.granted : null, ask: async () => { const x = await askA(); return x.granted && (await askB()).granted; } };
}
export function LensView({ ref, front, onReady }: { ref: Ref<Lens>; front: boolean; onReady: () => void }) {
  const camera = useRef<CameraView>(null);
  useImperativeHandle(ref, () => ({ record: async () => (await camera.current!.recordAsync({ maxDuration: VIDEO.note.ms / 1000 }))?.uri ?? null, stop: () => camera.current?.stopRecording() }), []);
  useEffect(() => { const c = camera; return () => c.current?.stopRecording(); }, []);
  return <CameraView ref={camera} mode="video" facing={front ? 'front' : 'back'} mirror={front} videoQuality="720p" onCameraReady={onReady} style={{ flex: 1 }} />;
}
