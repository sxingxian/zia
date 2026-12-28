// A family opens each other's photos, so one must be what it says: a small JPEG, and nothing hidden in it.
export const PHOTO_SIDE = 256;

// Of the notes a JPEG can carry only these stay: JFIF, the colour profile, and how the colours are stored. The others
// can say where, when and by whom it was taken (EXIF, XMP, captions, comments, where it came from).
const NOTES = [0xe0, 0xe2, 0xee];
const isNote = (kind: number) => (kind >= 0xe0 && kind <= 0xef) || kind === 0xfe;

// The same picture without such details, or null if it is not a JPEG of the right size.
export function plainJpeg(b: Uint8Array, fits = (w: number, h: number) => w === PHOTO_SIDE && h === PHOTO_SIDE): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep = [b.subarray(0, 2)];
  let right = false;
  for (let at = 2; at + 4 <= b.length; ) {
    if (b[at] !== 0xff) return null;
    const kind = b[at + 1]!;
    const end = at + 2 + (b[at + 2]! << 8) + b[at + 3]!;
    if (end < at + 4 || end > b.length) return null;
    // the frame header (all SOFs but the tables C4, C8 and CC in between) has the size
    if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) {
      if (right || end < at + 9 || !fits((b[at + 7]! << 8) + b[at + 8]!, (b[at + 5]! << 8) + b[at + 6]!)) return null;
      right = true;
    }
    if (kind === 0xda) { // the picture itself, up to the end mark. What comes after that is left out
      let stop = b.indexOf(0xff, end); // from one mark to the next: a photo in full size has millions of bytes
      while (stop >= 0 && b[stop + 1] !== 0xd9) stop = b.indexOf(0xff, stop + 1);
      if (!right || stop < 0) return null;
      keep.push(b.subarray(at, stop + 2));
      const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0));
      let to = 0;
      for (const k of keep) { out.set(k, to); to += k.length; }
      return out;
    }
    if (!isNote(kind) || NOTES.includes(kind)) keep.push(b.subarray(at, end));
    at = end;
  }
  return null;
}
// Of a moment: no larger than this
export function plainWithin(b: Uint8Array, side: number, most: number, pixels = Infinity) {
  const p = plainJpeg(b, (w, h) => w > 0 && h > 0 && w <= side && h <= side && w * h <= pixels);
  return p && p.length <= most ? p : null;
}
