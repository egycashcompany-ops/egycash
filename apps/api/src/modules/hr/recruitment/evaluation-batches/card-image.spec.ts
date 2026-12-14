// A card photo keeps its size and quality on the way into the PDF. What these pin is that ONLY the
// two orientation bytes change, only in a copy, and that a file nobody can read goes in as it is.
import { describe, expect, it } from 'vitest';
import { cardImageHtml, readJpegLayout, toCardPhoto } from './card-image';

/** A JPEG header (no real picture): EXIF with `orientation` when given, then a 4000 × 3000 frame. */
const jpeg = (orientation: number | null, order: 'II' | 'MM' = 'MM'): Buffer => {
  const le = order === 'II';
  const u16 = (n: number): Buffer => {
    const b = Buffer.alloc(2);
    if (le) b.writeUInt16LE(n);
    else b.writeUInt16BE(n);
    return b;
  };
  const u32 = (n: number): Buffer => {
    const b = Buffer.alloc(4);
    if (le) b.writeUInt32LE(n);
    else b.writeUInt32BE(n);
    return b;
  };
  const segment = (marker: number, body: Buffer): Buffer => {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  };
  const exif = (value: number): Buffer =>
    Buffer.concat([
      Buffer.from('Exif\0\0', 'latin1'),
      Buffer.from(order, 'latin1'),
      u16(0x2a),
      u32(8),
      u16(2),
      // A tag before the one that matters, so the reader has to walk.
      Buffer.concat([u16(0x0100), u16(3), u32(1), u16(1), u16(0)]),
      Buffer.concat([u16(0x0112), u16(3), u32(1), u16(value), u16(0)]),
      u32(0),
    ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0', 'latin1')),
    ...(orientation === null ? [] : [segment(0xe1, exif(orientation))]),
    segment(0xc4, Buffer.alloc(20)), // a Huffman table: in the frame range, and not a frame
    segment(0xc0, Buffer.from([8, 0x0b, 0xb8, 0x0f, 0xa0, 3])),
    segment(0xda, Buffer.alloc(6)),
    Buffer.from('the picture itself'),
  ]);
};

const htmlOf = (mime: string, bytes: Buffer): string => {
  const { turn } = toCardPhoto(mime, bytes);
  return cardImageHtml(turn === undefined ? { src: 'card-1' } : { src: 'card-1', turn });
};

describe('reading a JPEG header', () => {
  it.each(['II', 'MM'] as const)('finds the size and the turn, in %s byte order', (order) => {
    expect(readJpegLayout(jpeg(6, order))).toMatchObject({ width: 4000, height: 3000, orientation: 6 });
  });

  it('calls a photo with no EXIF upright', () => {
    expect(readJpegLayout(jpeg(null))).toEqual({ width: 4000, height: 3000, orientation: 1, tag: null });
  });

  it('answers null, and never throws, for what it cannot read', () => {
    const good = jpeg(6);
    for (const bad of [Buffer.alloc(0), Buffer.from('not an image'), Buffer.from([0xff, 0xd8]), Buffer.alloc(64, 0xff)]) {
      expect(readJpegLayout(bad)).toBeNull();
    }
    // Cut anywhere before the size: still an answer, not an exception.
    for (let cut = 0; cut < good.length; cut += 1) expect(() => readJpegLayout(good.subarray(0, cut))).not.toThrow();
  });
});

describe('a card photo in the printed list', () => {
  it('changes the two orientation bytes of a rotated photo and nothing else', () => {
    for (const order of ['II', 'MM'] as const) {
      const stored = jpeg(6, order);
      const before = Buffer.from(stored);
      const { body: printed, turn } = toCardPhoto('image/jpeg', stored);
      expect(printed).toHaveLength(stored.length);
      expect([...printed].filter((byte, i) => byte !== stored[i])).toHaveLength(1); // 6 → 1
      expect(readJpegLayout(printed)?.orientation).toBe(1);
      expect(turn).toEqual({ width: 4000, height: 3000, orientation: 6 });
      // The buffer read from storage is not the one that was written to.
      expect(stored.equals(before)).toBe(true);
    }
  });

  it('carries every other photo byte for byte: upright, PNG, WebP, or unreadable', () => {
    for (const [mime, bytes] of [
      ['image/jpeg', jpeg(null)],
      ['image/jpeg', jpeg(1)],
      ['image/jpeg', Buffer.from('damaged')],
      ['image/png', Buffer.from('png')],
      ['image/webp', Buffer.from('webp')],
    ] as const) {
      const photo = toCardPhoto(mime, bytes);
      expect(photo.turn).toBeUndefined();
      expect(photo.body.equals(bytes)).toBe(true);
      expect(htmlOf(mime, bytes)).toBe('<img class="card" src="card-1" alt="" />');
    }
  });

  it('turns the page, not the photo: a photo taken upright prints taller than wide', () => {
    const html = htmlOf('image/jpeg', jpeg(6));
    expect(html).toContain('viewBox="0 0 3000 4000"');
    expect(html).toContain('width="4000" height="3000" transform="matrix(0 1 -1 0 3000 0)"');
  });

  it('puts every corner of the photo inside the page box, for all the turns there are', () => {
    for (let orientation = 2; orientation <= 8; orientation += 1) {
      const html = htmlOf('image/jpeg', jpeg(orientation));
      const [w = 0, h = 0] = (/viewBox="0 0 (\d+) (\d+)"/.exec(html) ?? []).slice(1).map(Number);
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = (/matrix\(([^)]+)\)/.exec(html)?.[1] ?? '').split(' ').map(Number);
      const corners = [[0, 0], [4000, 0], [0, 3000], [4000, 3000]].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f]);
      expect([...new Set(corners.map(([x]) => x))].sort((p, q) => Number(p) - Number(q)), `x of ${orientation}`).toEqual([0, w]);
      expect([...new Set(corners.map(([, y]) => y))].sort((p, q) => Number(p) - Number(q)), `y of ${orientation}`).toEqual([0, h]);
    }
  });
});
