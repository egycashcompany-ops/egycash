// National-ID OCR seam (Sprint 4.1 plan §6, OQ-30). Image→text extraction depends on a
// capability (ADR-014) that is NOT built this sprint, so it lives behind a provider
// interface with a **null stub** default: registration always works without it, and a
// real provider (or a test double) plugs in later with zero changes to the service.
//
// What IS real here: once a 14-digit number exists (from OCR or manual entry), the birth
// date / gender / governorate derivation and structural validation are deterministic
// (`parseNationalId`, contracts) — no external dependency — and are always applied.
import {
  parseNationalId,
  type OcrExtractionDto,
  type OcrFieldDto,
  type OcrImagesDto,
  type OcrSideQualityDto,
} from '@ecms/contracts';
import { type AuthContext } from '../../../../shared/types';

export interface OcrInput {
  frontFileId?: string | undefined;
  backFileId?: string | undefined;
  /**
   * The caller, so a provider that must fetch the stored images can do so under THEIR authority
   * rather than a standing credential of its own. Optional: the null stub ignores it, and every
   * existing caller keeps compiling.
   */
  actor?: AuthContext | undefined;
}

/**
 * Raw provider output — every field carries a confidence band; nothing is trusted. A real
 * provider reads the National-ID card front + back together; the number-derived fields
 * (birth date, gender, governorate) are NOT part of this — they are computed downstream.
 */
export interface RawOcrResult {
  nationalId?: OcrFieldDto;
  fullNameAr?: OcrFieldDto;
  /** Suggested English name (transliteration of the Arabic name). */
  fullNameEn?: OcrFieldDto;
  address?: OcrFieldDto;
  city?: OcrFieldDto;
  maritalStatus?: OcrFieldDto;
  religion?: OcrFieldDto;
  nationalIdExpiry?: OcrFieldDto;
  /** The card as read and the holder's photograph, for the review to show. Never stored. */
  images?: OcrImagesDto;
  /**
   * What the reader thought of each photograph. The review needs it, not only the log: a side the
   * reader rejected produced guesses, and a guess shown as a value is how a wrong religion gets
   * into a record. Optional — a provider that reports none leaves the review as it was.
   */
  quality?: { front?: OcrSideQualityDto; back?: OcrSideQualityDto };
  /**
   * THE READER DID NOT ANSWER — and that is a different thing from answering «I read nothing».
   *
   * A provider sets this when it never got a verdict out of the reader at all: unreachable, timed
   * out, refused the request, blocked by the outbound policy, or the card images could not be
   * loaded to send. It must NOT be set when the reader answered and simply found no number, which
   * is a real statement about the photographs and the caller is right to refuse it.
   *
   * WHY IT EXISTS. Without it every one of those outcomes arrived at the caller as the same empty
   * result, so a reader that was down was indistinguishable from a card that would not read — and
   * the public apply page told candidates with perfectly good photographs to «صوّر كل وجه مرة
   * أخرى في إضاءة جيدة», over and over, while the sidecar was in a crash loop. One bit of
   * information, and the two get the answers they deserve: retake the photo, or come back later.
   */
  unavailable?: true;
}

/**
 * One card photo, tidied by the reader: the card alone, upright, cut out whole.
 *
 * `found` is the only outcome that carries a picture, and the only one anything is filed from:
 * the card was found by its PRINTED DESIGN, which also says which way up it is. Found only by its
 * edges, or not at all, the photo is left exactly as it came — the edge finder was what the owner
 * called «not accurate at all», and a wrong cut is a loss nobody sees until the card is needed.
 */
export type CardCutResult =
  | {
      status: 'found';
      /** The cut card, JPEG. */
      image: Buffer;
      /** The side the card's print says it shows. */
      side: 'front' | 'back';
      /** Clockwise turn the photo needed: 0, 90, 180 or 270. */
      turned: number;
      /** The card's corners in the photo, TL TR BR BL of the upright card, as shares of its size. */
      corners: [number, number][];
      /** Part of the card lies outside the photo. */
      notWhole: boolean;
      /** The holder's portrait cut from a front, JPEG — when the reader sent one. */
      portrait?: Buffer;
    }
  | { status: 'notFound' }
  | { status: 'unavailable' };

/**
 * One VEHICLE LICENCE photo (رخصة تسيير), tidied by the same reader: the licence alone, upright.
 *
 * `found` only when the reader found the licence by the QR code printed on it, which is also what
 * says which way up it is. Anything else leaves the photo exactly as it is (`notFound`).
 */
export type VehicleLicenceCutResult =
  | {
      status: 'found';
      /** The cut licence, JPEG. */
      image: Buffer;
      /** Clockwise turn the photo needed: 0, 90, 180 or 270. */
      turned: number;
      /** Part of the licence lies outside the photo. */
      notWhole: boolean;
    }
  | { status: 'notFound' }
  | { status: 'unavailable' };

export interface NationalIdOcrProvider {
  id: string;
  /** `available: false` short-circuits — no provider wired. */
  readonly available: boolean;
  extract(input: OcrInput): Promise<RawOcrResult>;
  /**
   * Optional: a provider that can tidy a card photo. Absent (the null stub, an older test double),
   * nothing is ever cut — see `canCutNationalIdCards`.
   */
  cutCard?(image: Buffer, side: 'front' | 'back' | null): Promise<CardCutResult>;
  /** Optional, the same way: a provider that can tidy a vehicle licence photo (Fleet). */
  cutVehicleLicence?(image: Buffer): Promise<VehicleLicenceCutResult>;
}

/** The default until a real OCR capability is built: reports unavailable, extracts nothing. */
export const nullNationalIdOcrProvider: NationalIdOcrProvider = {
  id: 'null',
  available: false,
  extract: () => Promise.resolve({}),
};

let provider: NationalIdOcrProvider = nullNationalIdOcrProvider;

export const setNationalIdOcrProvider = (next: NationalIdOcrProvider): void => {
  provider = next;
};

export const getNationalIdOcrProvider = (): NationalIdOcrProvider => provider;

/** Test-only: restore the null stub between suites. */
export const resetNationalIdOcrProvider = (): void => {
  provider = nullNationalIdOcrProvider;
};

/** Whether the wired reader can tidy card photos at all. */
export const canCutNationalIdCards = (): boolean => {
  const active = getNationalIdOcrProvider();
  return active.available && active.cutCard !== undefined;
};

/** One card photo through the reader's cut. `unavailable` when no reader can do it. */
export const cutNationalIdCard = async (
  image: Buffer,
  side: 'front' | 'back' | null,
): Promise<CardCutResult> => {
  const active = getNationalIdOcrProvider();
  if (!active.available || active.cutCard === undefined) return { status: 'unavailable' };
  return active.cutCard(image, side);
};

/**
 * One vehicle licence photo through the reader's cut. `unavailable` when no reader can do it.
 *
 * The reader is the one wired for national ID cards: the same sidecar cuts both, and Fleet asks it
 * through here rather than holding a second connection with its own settings to keep in step.
 */
export const cutVehicleLicenceImage = async (image: Buffer): Promise<VehicleLicenceCutResult> => {
  const active = getNationalIdOcrProvider();
  if (!active.available || active.cutVehicleLicence === undefined) {
    return { status: 'unavailable' };
  }
  return active.cutVehicleLicence(image);
};

/**
 * Orchestrates an OCR attempt into the shape the API returns: run the provider, then —
 * regardless of the provider — deterministically derive birth date / gender / governorate
 * from the number if one was read and is structurally valid. Never persists anything and
 * never confirms identity (a human does that, §2.1 rule 4).
 */
/**
 * No read happened: either nothing is wired, or the reader did not answer this attempt. Identical
 * either way, deliberately — every caller already handles «the reader is not there», and routing
 * an unanswered attempt down that same branch is what stops it being read as «unreadable card».
 */
const noReading = (): OcrExtractionDto => ({
  available: false,
  nationalId: null,
  fullNameAr: null,
  fullNameEn: null,
  address: null,
  city: null,
  maritalStatus: null,
  religion: null,
  nationalIdExpiry: null,
  derived: null,
});

export const extractNationalIdFields = async (input: OcrInput): Promise<OcrExtractionDto> => {
  const active = getNationalIdOcrProvider();
  if (!active.available) return noReading();
  const raw = await active.extract(input);
  // The provider reached nothing, so there is no verdict about these photographs to report. Said
  // as unavailability rather than as an empty reading: see `RawOcrResult.unavailable`.
  if (raw.unavailable === true) return noReading();
  const parsed = raw.nationalId !== undefined ? parseNationalId(raw.nationalId.value) : null;
  return {
    available: true,
    nationalId: raw.nationalId ?? null,
    fullNameAr: raw.fullNameAr ?? null,
    fullNameEn: raw.fullNameEn ?? null,
    address: raw.address ?? null,
    city: raw.city ?? null,
    maritalStatus: raw.maritalStatus ?? null,
    religion: raw.religion ?? null,
    nationalIdExpiry: raw.nationalIdExpiry ?? null,
    derived:
      parsed === null
        ? null
        : {
            birthDate: parsed.birthDate.toISOString(),
            gender: parsed.gender,
            governorate: parsed.governorate,
          },
    ...(raw.images === undefined ? {} : { images: raw.images }),
    ...(raw.quality === undefined ? {} : { quality: raw.quality }),
  };
};
