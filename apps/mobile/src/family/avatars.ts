// The profile pictures: animal pals and hobby stickers. Built by brand/build_avatars.py.
import { PHOTO_PATTERN } from '@zia/shared';
import list from './avatars.json';

export type Avatar = { id: string; name: string; svg: string };
export const avatars: Avatar[] = list;
export const AVATAR_COLS = 10; // of the sheet the map uses
export const AVATAR_ROWS = Math.ceil(avatars.length / AVATAR_COLS);
const at = new Map(avatars.map((a, i) => [a.id, i]));

export const isPhoto = (id: string) => id.startsWith('photo:');
export const avatarById = (id: string) => avatars[at.get(id) ?? 0]!;
export const avatarCell = (id: string): [number, number] => {
  const i = at.get(id) ?? 0;
  return [i % AVATAR_COLS, Math.floor(i / AVATAR_COLS)];
};

// Someone who has not chosen yet gets a pal that is always the same for them
export function avatarOf(m: { id: string; avatar: string | null }) {
  if (m.avatar && (at.has(m.avatar) || PHOTO_PATTERN.test(m.avatar))) return m.avatar;
  let n = 0;
  for (const c of m.id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return avatars[n % 30]!.id;
}
