// A browser has no chat. The trial there only shows the screens
import { FILM } from '../trialShots';
import type { How, Seen } from './cut';
export type Shot = { uri: string; w: number; h: number };
const jpg = `data:image/jpeg;base64,${FILM.jpg}`, mp4 = `data:video/mp4;base64,${FILM.mp4}`;
export const film = {
  can: true,
  look: async (uri: string): Promise<Seen> => (uri.endsWith('long') ? { ms: 700_000, w: 1920, h: 1080, bytes: 1_400_000_000 } : { ms: 24_000, w: 1280, h: 720, bytes: 6_000_000 }),
  frames: async (_uri: string, times: number[], _side: number): Promise<Shot[]> => times.map(() => ({ uri: jpg, w: 640, h: 360 })),
  async make(_uri: string, _cut: { from: number; until: number }, _how: How, _square: boolean, onStep: (done: number) => void) { for (let i = 1; i < 10; i++) { onStep(i / 10); await new Promise((go) => setTimeout(go, 250)); } return mp4; },
  hold: (uri: string, _id: string) => uri, note(_text: string | null) {}, noted: (): string | null => null, there: (_uri: string) => true,
  stop() {}, drop(_uri: string) {}, clear() {},
};
