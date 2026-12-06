// The fuel card photo's THUMBNAIL (6d) — what a reader of the cards without `fleetFuelCard.reveal`
// sees, because the full photo shows the PIN on its sticker.
//
// ONE source, never a decoded image (the API has no image library, and gets none): the thumbnail is
// its own Files entity (`fuelCardThumb`, behind `fuelCardThumbFileAuthorizer`), linked from the
// card's `image.thumb`. The browser makes it with fixed parameters and sends it beside the photo;
// it is checked from its header only (type, pixels, bytes). The go-live photos' thumbnails were
// moved into Files once, in production, by a one-off step (security P0) — nothing is read from a
// folder any more, and no card data ships with the build. A photo with no thumbnail yet gets one
// when an editor who may see the full photo opens it — the screen then makes and sends one
// (`POST /:id/image/thumb`).
import {
  ErrorCodes,
  FLEET_FUEL_CARD_THUMB_MAX_BYTES,
  FLEET_FUEL_CARD_THUMB_MAX_SIDE,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { type FleetFuelCardImage } from './fuel-card.model';
import { imageHeader, mimeOfHeader } from './image-header';

/** A thumbnail can be served for this photo: it has its own Files entity. */
export const hasThumb = (
  image: { thumb?: FleetFuelCardImage['thumb'] } | null | undefined,
): boolean => image != null && image.thumb != null;

/**
 * A thumbnail the browser sent, checked from its header: JPEG / PNG / WebP, at most
 * `FLEET_FUEL_CARD_THUMB_MAX_SIDE` pixels on a side and `FLEET_FUEL_CARD_THUMB_MAX_BYTES` bytes. The
 * MIME type is the header's, never the client's. 422 `FLEET_FUEL_CARD_THUMB_INVALID` otherwise.
 */
export const validateThumb = (buffer: Buffer): { mime: string; width: number; height: number } => {
  const refuse = (code: string, message: string): AppError =>
    new AppError(ErrorCodes.FLEET_FUEL_CARD_THUMB_INVALID, 422, message, {
      details: [{ field: 'thumb', code, message }],
    });
  if (buffer.byteLength > FLEET_FUEL_CARD_THUMB_MAX_BYTES) {
    throw refuse(
      'BYTES',
      `a thumbnail is at most ${String(FLEET_FUEL_CARD_THUMB_MAX_BYTES)} bytes`,
    );
  }
  const header = imageHeader(buffer);
  if (header === null) throw refuse('TYPE', 'a thumbnail is a JPEG, PNG or WebP image');
  if (
    header.width > FLEET_FUEL_CARD_THUMB_MAX_SIDE ||
    header.height > FLEET_FUEL_CARD_THUMB_MAX_SIDE
  ) {
    throw refuse(
      'SIZE',
      `a thumbnail is at most ${String(FLEET_FUEL_CARD_THUMB_MAX_SIDE)} pixels on a side`,
    );
  }
  return { mime: mimeOfHeader(header), width: header.width, height: header.height };
};

/** The refusal when a thumbnail is required and none was sent. */
export const thumbRequired = (): AppError =>
  new AppError(ErrorCodes.FLEET_FUEL_CARD_THUMB_INVALID, 422, 'a thumbnail part is required', {
    details: [
      { field: 'thumb', code: 'REQUIRED', message: 'a file part named "thumb" is required' },
    ],
  });
