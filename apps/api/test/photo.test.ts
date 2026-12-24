import { describe, expect, it } from 'vitest';
import { plainJpeg } from '../src/jpeg';
import { PHOTO, TOO_TALL } from './photo.fixtures';

const from = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

describe('a photo', () => {
  it('loses where it was taken and every note, and keeps the picture', () => {
    expect(text(from(PHOTO))).toMatch(/SECRET PLACE[^]*SECRET NOTE|SECRET NOTE[^]*SECRET PLACE/);
    const plain = plainJpeg(from(PHOTO))!;
    expect(text(plain)).not.toMatch(/SECRET|Exif/);
    expect(plain.length).toBeGreaterThan(1_000);
    expect(plainJpeg(plain)).toEqual(plain);
  });
  it('has nothing after its end', () => {
    const more = new Uint8Array([...from(PHOTO), ...Buffer.from('<script>')]);
    expect(plainJpeg(more)).toEqual(plainJpeg(from(PHOTO)));
  });
  it('is refused in another size, cut off, or as anything else', () => {
    expect(plainJpeg(from(TOO_TALL))).toBeNull();
    for (const n of [0, 1, 3, 20, 200, from(PHOTO).length - 2]) expect(plainJpeg(from(PHOTO).subarray(0, n))).toBeNull();
    expect(plainJpeg(new TextEncoder().encode('<svg onload="x"/>'))).toBeNull();
  });
});
