// The family's photos, from everything a family keeps. Pure, tested in Node.
import type { Moment, Thing } from '@zia/shared';
import type { Shelf } from '../things/things.ts';

export type Shot = Moment & { id: string; by: string; state: 'sent' | 'waiting' | 'failed' | 'full'; hearts: string[] };
export type Moments = { ready: boolean; all: Shot[] }; // the newest first

export function momentsOf(shelf: Shelf, me: string | null): Moments {
  const waits = new Map(shelf.waiting.map((w) => [w.id, w.failed === 'full' ? 'full' : w.failed ? 'failed' : 'waiting'] as const)), hidden = new Set<string>(), hearts = new Map<string, string[]>(), all: Shot[] = [];
  const things: Thing[] = [...shelf.things.values()];
  for (const t of things) if (t.kind === 'hide' && t.data) hidden.add(t.id.slice(t.id.lastIndexOf(':') + 1));
  for (const t of things) if (t.kind === 'react' && t.data && !hidden.has(t.by)) hearts.set(t.id.slice(0, 36), [...(hearts.get(t.id.slice(0, 36)) ?? []), t.by]);
  for (const t of things) if (t.kind === 'moment' && t.data && !hidden.has(t.by)) all.push({ ...t.data, id: t.id, by: t.by, state: waits.get(t.id) ?? 'sent', hearts: hearts.get(t.id) ?? [] });
  return { ready: shelf.ready, all: all.sort((a, b) => b.taken - a.taken || (a.id < b.id ? 1 : -1)) };
}
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function byDay(all: Shot[]): { day: string; shots: Shot[] }[] {
  const out: { day: string; shots: Shot[] }[] = [];
  for (const s of all) { const day = dayOf(s.taken); if (out.at(-1)?.day === day) out.at(-1)!.shots.push(s); else out.push({ day, shots: [s] }); }
  return out;
}

// What a photo says about itself: when, and where if the phone tells it
export function said(exif: Record<string, unknown> | null | undefined, now: number): { taken: number; at: { lon: number; lat: number } | null } {
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(String(exif?.DateTimeOriginal ?? ''));
  const t = m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!).getTime() : NaN;
  const side = (n: unknown, ref: unknown, minus: string) => { const x = typeof n === 'number' ? n : NaN; return String(ref ?? '').toUpperCase().startsWith(minus) ? -Math.abs(x) : x; };
  const lat = side(exif?.GPSLatitude, exif?.GPSLatitudeRef, 'S'), lon = side(exif?.GPSLongitude, exif?.GPSLongitudeRef, 'W');
  return { taken: t > 0 && t <= now ? t : now, at: Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? { lon, lat } : null };
}
// The size it is kept in
export function fit(w: number, h: number, side: number) { const k = Math.min(1, side / Math.max(w, h)); return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }; }
// No more than so many pixels
export function within(w: number, h: number, side: number, pixels: number) { const k = Math.min(1, side / Math.max(w, h), Math.sqrt(pixels / (w * h))); return { width: Math.max(1, Math.floor(w * k)), height: Math.max(1, Math.floor(h * k)) }; }

// Whether a photo of the chat stays on this phone, where it may be the only one. A phone knows only the latest messages by
// itself, so one that it does not know is not yet a deleted one.
export type Kept = { space: string; by: string; id: string; at: number };
export type Room = { ids: ReadonlySet<string>; all: boolean; people: string[] | null; old: number }; // all: these are all messages there are. old: from before then nothing is kept
export function stays(k: Kept, rooms: ReadonlyMap<string, Room>) {
  const r = rooms.get(k.space);
  return !!r && (r.ids.has(k.id) || (!r.all && k.at >= r.old && (!r.people || r.people.includes(k.by))));
}
