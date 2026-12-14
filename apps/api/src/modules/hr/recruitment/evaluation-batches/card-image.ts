// A card photo on its way into the printed list, at its full size and quality.
//
// WHY THE PDF WAS HUGE. Chromium copies an upright JPEG into a PDF byte for byte. A JPEG that
// carries an EXIF rotation, which is what a phone writes when it is held upright, it decodes and
// stores as raw pixels instead: the same 4.8 MB photo became 19.8 MB of PDF.
//
// So the copy that goes into the page says «upright», and the page does the turn. Nothing is
// resized and nothing is re-encoded: the two bytes of the EXIF orientation are the only ones that
// differ, and they differ in a copy. The stored file is never touched.

/** Pixel size and EXIF turn of a JPEG, as its header states them. */
export interface JpegLayout {
  /** The size as STORED, before the turn. */
  width: number;
  height: number;
  /** EXIF orientation, 1 (upright) to 8. */
  orientation: number;
  /** Where the two orientation bytes are, and their byte order. Null when there is no such tag. */
  tag: { offset: number; littleEndian: boolean } | null;
}

/** The turn the page has to make, over the stored pixels. Absent on an upright photo. */
export interface CardTurn {
  width: number;
  height: number;
  orientation: number;
}

/** One card image, ready for an `<img>` or, when the photo has to be turned, for an `<svg>`. */
export interface CardImage {
  /** Where the page gets the photo from. */
  src: string;
  turn?: CardTurn;
}

const EXIF_HEADER = 'Exif\0\0';
const ORIENTATION_TAG = 0x0112;
const SHORT = 3;

/** The orientation inside one APP1 segment, or null when it holds none. */
const readOrientation = (
  jpeg: Buffer,
  start: number,
  end: number,
): { orientation: number; offset: number; littleEndian: boolean } | null => {
  if (jpeg.toString('latin1', start, start + EXIF_HEADER.length) !== EXIF_HEADER) return null;
  const tiff = start + EXIF_HEADER.length;
  const order = jpeg.toString('latin1', tiff, tiff + 2);
  if (order !== 'II' && order !== 'MM') return null;
  const littleEndian = order === 'II';
  const u16 = (at: number): number => (littleEndian ? jpeg.readUInt16LE(at) : jpeg.readUInt16BE(at));
  const u32 = (at: number): number => (littleEndian ? jpeg.readUInt32LE(at) : jpeg.readUInt32BE(at));
  const directory = tiff + u32(tiff + 4);
  if (directory + 2 > end) return null;
  for (let i = 0; i < u16(directory); i += 1) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) !== ORIENTATION_TAG || u16(entry + 2) !== SHORT) continue;
    const orientation = u16(entry + 8);
    return orientation >= 1 && orientation <= 8
      ? { orientation, offset: entry + 8, littleEndian }
      : null;
  }
  return null;
};

/** Every start-of-frame marker carries the size; C4, C8 and CC share the range but are not frames. */
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/** Reads a JPEG's header. Null for anything that is not a JPEG or cannot be read: never throws. */
export const readJpegLayout = (jpeg: Buffer): JpegLayout | null => {
  try {
    if (jpeg.readUInt16BE(0) !== 0xffd8) return null;
    let found: ReturnType<typeof readOrientation> = null;
    let at = 2;
    for (;;) {
      if (jpeg.readUInt8(at) !== 0xff) return null;
      const marker = jpeg.readUInt8(at + 1);
      if (marker === 0xff) {
        at += 1; // fill byte
        continue;
      }
      const length = jpeg.readUInt16BE(at + 2);
      if (length < 2) return null;
      if (marker === 0xe1 && found === null) found = readOrientation(jpeg, at + 4, at + 2 + length);
      if (isFrame(marker)) {
        const height = jpeg.readUInt16BE(at + 5);
        const width = jpeg.readUInt16BE(at + 7);
        if (width === 0 || height === 0) return null;
        return {
          width,
          height,
          orientation: found?.orientation ?? 1,
          tag: found === null ? null : { offset: found.offset, littleEndian: found.littleEndian },
        };
      }
      if (marker === 0xda || marker === 0xd9) return null; // pixels or the end, and no size yet
      at += 2 + length;
    }
  } catch {
    return null; // cut short: a read past the end
  }
};

/**
 * The photo as the page will carry it. Only a ROTATED JPEG is handled specially; an upright one, a
 * PNG, a WebP and a file whose header cannot be read all go in exactly as they are stored.
 */
export const toCardPhoto = (mime: string, buffer: Buffer): { body: Buffer; turn?: CardTurn } => {
  const layout = mime === 'image/jpeg' ? readJpegLayout(buffer) : null;
  if (layout === null || layout.tag === null || layout.orientation === 1) return { body: buffer };
  const upright = Buffer.from(buffer);
  if (layout.tag.littleEndian) upright.writeUInt16LE(1, layout.tag.offset);
  else upright.writeUInt16BE(1, layout.tag.offset);
  return {
    body: upright,
    turn: { width: layout.width, height: layout.height, orientation: layout.orientation },
  };
};

/** The EXIF turn as an SVG matrix over the stored pixels (`w` × `h`). */
const turnMatrix = (orientation: number, w: number, h: number): string => {
  switch (orientation) {
    case 2:
      return `-1 0 0 1 ${w} 0`;
    case 3:
      return `-1 0 0 -1 ${w} ${h}`;
    case 4:
      return `1 0 0 -1 0 ${h}`;
    case 5:
      return '0 1 1 0 0 0';
    case 6:
      return `0 1 -1 0 ${h} 0`;
    case 7:
      return `0 -1 -1 0 ${h} ${w}`;
    case 8:
      return `0 -1 1 0 0 ${w}`;
    default:
      return '1 0 0 1 0 0';
  }
};

/** The tallest a card prints, as a share of the page. Shared by the CSS and by the turned `<svg>`. */
export const CARD_MAX_HEIGHT = '44vh';

/** The markup of one card image: the same box, the same way up, turned or not. */
export const cardImageHtml = (image: CardImage): string => {
  if (image.turn === undefined) return `<img class="card" src="${image.src}" alt="" />`;
  const { width, height, orientation } = image.turn;
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  // An <svg> does not size itself by its picture the way an <img> does, so the same three limits
  // (its own size, the page width, the card height) are written out for it.
  const box = `width:min(100%, ${w}px, calc(${CARD_MAX_HEIGHT} * ${w / h}));height:auto;aspect-ratio:${w} / ${h}`;
  return `<svg class="card" viewBox="0 0 ${w} ${h}" style="${box}"><image href="${image.src}" width="${width}" height="${height}" transform="matrix(${turnMatrix(orientation, width, height)})" /></svg>`;
};
