import { describe, expect, it } from 'vitest';
import { imageHeader, mimeOfHeader } from './image-header';

const hex = (text: string): Buffer => Buffer.from(text.replace(/\s+/gu, ''), 'hex');
/**
 * A JPEG laid out the way a camera or ImageMagick writes one — SOI, a JFIF APP0, a quantisation
 * table, then the baseline frame header (three components) and EOI — of `width` × `height`. Made in
 * the test: no photo of a real card is read.
 */
const jpeg = (width: number, height: number): Buffer =>
  Buffer.concat([
    hex('ffd8'),
    hex('ffe0 0010 4a464946 00 0101 00 0001 0001 0000'),
    Buffer.concat([hex('ffdb 0043 00'), Buffer.alloc(64, 1)]),
    hex('ffc0 0011 08'),
    Buffer.from([height >> 8, height & 0xff, width >> 8, width & 0xff]),
    hex('03 012200 021101 031101'),
    hex('ffd9'),
  ]);

// The first bytes of a 37×21 PNG and of a lossy and a lossless 37×21 WebP (ImageMagick 6).
const PNG = hex('89504e470d0a1a0a 0000000d49484452 0000002500000015 0103000000fb2ab5');
const WEBP_LOSSY = hex(
  '524946464e000000 5745425056503820 4200000050030 09d012a 2500 1500 3e91469e4b25a3a2',
);
const WEBP_LOSSLESS = hex('524946461c000000 5745425056503 84c 0f0000002f240005 000710fd8ffe0722');
// An extended WebP, hand-built: canvas 160 × 120 (stored minus one, 24-bit little endian).
const WEBP_EXTENDED = Buffer.concat([
  Buffer.from('RIFF'),
  hex('2a000000'),
  Buffer.from('WEBPVP8X'),
  hex('0a000000 10000000 9f0000 770000'),
  Buffer.alloc(4),
]);

describe('imageHeader', () => {
  it('reads a JPEG thumbnail — landscape and portrait — past its APP0 and quantisation table', () => {
    expect(imageHeader(jpeg(160, 97))).toEqual({
      type: 'jpeg',
      width: 160,
      height: 97,
    });
    expect(imageHeader(jpeg(120, 160))).toEqual({
      type: 'jpeg',
      width: 120,
      height: 160,
    });
  });

  it('reads PNG and the three WebP forms', () => {
    expect(imageHeader(PNG)).toEqual({ type: 'png', width: 37, height: 21 });
    expect(imageHeader(WEBP_LOSSY)).toEqual({ type: 'webp', width: 37, height: 21 });
    expect(imageHeader(WEBP_LOSSLESS)).toEqual({ type: 'webp', width: 37, height: 21 });
    expect(imageHeader(WEBP_EXTENDED)).toEqual({ type: 'webp', width: 160, height: 120 });
    expect(
      ['jpeg', 'png', 'webp'].map((type) => mimeOfHeader({ type, width: 1, height: 1 } as never)),
    ).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });

  it('a JPEG frame header is found past other segments and fill bytes', () => {
    const app0 = hex('ffe0 0010 4a46494600 0101 0000010001 0000');
    const fill = hex('ffff');
    const sof2 = hex('ffc2 0011 08 0050 0040 03 012200 021101 031101');
    expect(imageHeader(Buffer.concat([hex('ffd8'), app0, fill, sof2]))).toEqual({
      type: 'jpeg',
      width: 64,
      height: 80,
    });
    // DHT (C4) shares the SOF range and is skipped, not read as a frame.
    const dht = hex('ffc4 0004 0000');
    expect(imageHeader(Buffer.concat([hex('ffd8'), dht, sof2]))).toMatchObject({ width: 64 });
  });

  it('anything else — or a header cut short — is null', () => {
    const photo = jpeg(160, 97);
    expect(imageHeader(Buffer.alloc(0))).toBeNull();
    expect(imageHeader(Buffer.from('GIF89a……………………………………………'))).toBeNull();
    expect(imageHeader(Buffer.from('%PDF-1.7 a document'))).toBeNull();
    // Cut inside the quantisation table, before the frame header.
    expect(imageHeader(photo.subarray(0, 40))).toBeNull();
    expect(imageHeader(photo)).not.toBeNull();
    expect(imageHeader(PNG.subarray(0, 20))).toBeNull();
    expect(imageHeader(WEBP_LOSSY.subarray(0, 24))).toBeNull();
    expect(imageHeader(hex('ffd8ffd9'))).toBeNull();
    expect(imageHeader(Buffer.concat([hex('ffd8'), hex('ffe0 0001')]))).toBeNull();
    // A zero-sized frame is not an image.
    expect(imageHeader(Buffer.concat([hex('ffd8'), hex('ffc0 0011 08 0000 0040 03')]))).toBeNull();
  });
});
