// A JPEG made in the test, for the specs that need «a photo» and nothing about what it shows.
//
// Header-only: SOI, a comment that makes each one's bytes its own, a baseline frame header with the
// size asked for, and EOI. Every reader the app has — the type sniffing of the upload pipe, the
// size probe the card photos and thumbnails use (`fuel-cards/image-header.ts`) — reads it as a
// JPEG of that size. No photo of a real card, scan or person is ever committed for a test.

/** A header-only JPEG of `width` × `height`; `tag` makes its bytes unique, `padding` its size. */
export const generatedJpeg = (width = 1600, height = 1000, tag = 'test', padding = 0): Buffer => {
  const comment = Buffer.from(tag, 'latin1');
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, comment.length + 2]),
    comment,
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
};
