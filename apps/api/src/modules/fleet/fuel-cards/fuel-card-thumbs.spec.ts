// A card photo's thumbnail is its own Files entity — no folder is read, nothing ships with the
// build. And a browser's thumbnail is checked from its header alone.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  ErrorCodes,
  FLEET_FUEL_CARD_THUMB_MAX_BYTES,
  FLEET_FUEL_CARD_THUMB_MAX_SIDE,
} from '@ecms/contracts';
import { hasThumb, validateThumb } from './fuel-card-thumbs';

const here = dirname(fileURLToPath(import.meta.url));
/** A header-only JPEG of `width` × `height` — a photo made in the test, never a real one. */
const jpeg = (width: number, height: number, padding = 0): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([
      0xff,
      0xc0,
      0x00,
      0x0b,
      0x08,
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
    ]),
    Buffer.from([0x01, 0x01, 0x11, 0x00]),
    Buffer.alloc(padding),
    Buffer.from([0xff, 0xd9]),
  ]);

describe('a card photo’s thumbnail', () => {
  it('is one only when the photo has its own Files entity — a go-live name and size are nothing', () => {
    const thumb = { fileId: new Types.ObjectId(), mime: 'image/jpeg', size: 4_000 };
    expect(hasThumb({ thumb })).toBe(true);
    // A go-live photo's shape (a card number as its name) with no thumbnail of its own: none.
    expect(hasThumb({ fileName: '5485640000000001.jpg', size: 81_234 } as never)).toBe(false);
    expect(hasThumb({ thumb: null })).toBe(false);
    expect(hasThumb({})).toBe(false);
    expect(hasThumb(null)).toBe(false);
    expect(hasThumb(undefined)).toBe(false);
  });

  it('reads no folder: the thumbnails module and the card service touch no file on disk', () => {
    for (const file of ['fuel-card-thumbs.ts', 'fuel-card.service.ts']) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source, file).not.toMatch(/from 'node:fs|readFile\(|fleet-go-live|manifest\.json/u);
      expect(source, file).not.toMatch(/goLiveThumb/u);
    }
  });
});

describe('a thumbnail the browser sent', () => {
  const refusal = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      const e = error as { code: string; httpStatus: number; details?: { code: string }[] };
      return [e.code, e.httpStatus, e.details?.[0]?.code];
    }
    return null;
  };
  const png = (width: number, height: number): Buffer => {
    const buf = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
    buf.writeUInt32BE(13, 8);
    buf.write('IHDR', 12, 'latin1');
    buf.writeUInt32BE(width, 16);
    buf.writeUInt32BE(height, 20);
    return buf;
  };

  it('takes its type from the bytes, never from the client', () => {
    expect(validateThumb(png(160, 90))).toEqual({ mime: 'image/png', width: 160, height: 90 });
  });

  it('refuses another type, a larger picture, more bytes — 422 FLEET_FUEL_CARD_THUMB_INVALID', () => {
    const code = ErrorCodes.FLEET_FUEL_CARD_THUMB_INVALID;
    expect(refusal(() => validateThumb(Buffer.from('GIF89a and more bytes here')))).toEqual([
      code,
      422,
      'TYPE',
    ]);
    expect(refusal(() => validateThumb(png(161, 90)))).toEqual([code, 422, 'SIZE']);
    expect(refusal(() => validateThumb(png(90, 1100)))).toEqual([code, 422, 'SIZE']);
    const big = Buffer.concat([png(100, 100), Buffer.alloc(FLEET_FUEL_CARD_THUMB_MAX_BYTES)]);
    expect(refusal(() => validateThumb(big))).toEqual([code, 422, 'BYTES']);
    // A full-size photo is refused as a thumbnail.
    expect(refusal(() => validateThumb(jpeg(1600, 1000, FLEET_FUEL_CARD_THUMB_MAX_BYTES)))).toEqual(
      [code, 422, 'BYTES'],
    );
    expect(refusal(() => validateThumb(jpeg(1600, 1000)))).toEqual([code, 422, 'SIZE']);
    // A thumbnail-sized JPEG passes, its type read from the bytes.
    expect(validateThumb(jpeg(160, 97))).toEqual({ mime: 'image/jpeg', width: 160, height: 97 });
    expect(FLEET_FUEL_CARD_THUMB_MAX_SIDE).toBe(160);
  });
});
