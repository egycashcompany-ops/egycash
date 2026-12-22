// Local PaddleOCR provider for the National-ID OCR seam (OQ-30).
//
// Implements `NationalIdOcrProvider` by calling the `nid-ocr` sidecar — a container that carries
// the PP-OCR weights baked in and performs recognition entirely offline. No third-party service,
// no external API: the only network hop is to a host the operator configures, which in the
// supplied compose file is a service on the internal network.
//
// The provider stays deliberately thin. Preprocessing, card geometry, Arabic post-processing and
// confidence banding all live in the sidecar, and everything the CONTRACT owns stays here:
//
//   * `parseNationalId` remains the sole source of birth date, gender and governorate. This
//     provider never returns them — `RawOcrResult` has no place for them, and
//     `extractNationalIdFields` derives them downstream exactly as it always did.
//   * Confidence bands are passed through untouched; the review dialog and its model are
//     unchanged.
//   * Nothing is persisted and nothing is confirmed. A human still reviews every field.
//
// Registration is OPT-IN (`NATIONAL_ID_OCR_URL`). Without it the null stub stays in place and the
// endpoint answers `available: false` exactly as before — an existing deployment that does not run
// the sidecar sees no behaviour change at all.
import { setTimeout as delay } from 'node:timers/promises';
import { OCR_QUALITY_REASONS, OCR_QUALITY_VERDICTS, type OcrSideQualityDto } from '@ecms/contracts';
import { OutboundBlockedError, outboundFetch } from '../../../../infrastructure/http/outbound';
import { logger } from '../../../../infrastructure/logging/logger';
import { fileService } from '../../../../platform/files';
import { type AuthContext } from '../../../../shared/types';
import {
  type CardCutResult,
  type NationalIdOcrProvider,
  type OcrInput,
  type RawOcrResult,
  type VehicleLicenceCutResult,
} from './national-id-ocr';

/** Confidence bands the sidecar may return; anything else is treated as unusable. */
const BANDS = new Set(['high', 'medium', 'low']);

/** Fields this provider will accept. Mirrors `RawOcrResult`, minus number-derived values. */
const ALLOWED_FIELDS = [
  'nationalId',
  'fullNameAr',
  'fullNameEn',
  'address',
  'city',
  'maritalStatus',
  'religion',
  'nationalIdExpiry',
] as const;

type AllowedField = (typeof ALLOWED_FIELDS)[number];

/** Per-side photo verdict. Describes the photograph (blurred, glare, too small), never the card. */
interface SidecarQuality {
  verdict?: unknown;
  reasons?: unknown;
}

/**
 * What the sidecar answers on `/extract`.
 *
 * Every member is optional and typed loosely ON PURPOSE. The sidecar is a separate process on its
 * own release cadence, so its body is untrusted input, not a shared contract — the same reason
 * `fields` carries `unknown` values that `sanitize` narrows one at a time. A newer sidecar adding
 * a member must not make an older API reject the response, and an older sidecar that omits one
 * must not make this one fail.
 *
 *   * `elapsedMs`      — recognition time, already rounded by the sidecar.
 *   * `quality`        — per side ('front' | 'back'), the actionable verdict: reason codes like
 *                        'too_small' or 'blurred', which say what to change about the PHOTOGRAPH.
 *                        Logged AND returned, sanitised — the review has to know that a side was
 *                        rejected, or it shows the guesses off that side as if they were read.
 *   * `diagnostics`    — per side, counts and coordinates explaining a poor read. Carries no card
 *                        content, by the sidecar's own design. Not consumed here.
 *   * `orientedImages` — each side cut out and turned upright, base64 JPEG. Asked for explicitly.
 *   * `portraitImage`  — the holder's photograph cut from the front, base64 JPEG. Asked for too.
 *
 * The two image members are the only ones that reach the caller, and only through
 * `sanitizeImages`, which admits nothing but a plain base64 JPEG under the size cap. They are
 * never stored and never logged — see `extract`.
 */
interface SidecarResponse {
  fields?: Record<string, { value?: unknown; confidence?: unknown } | undefined>;
  layoutProfile?: string;
  elapsedMs?: number;
  /** Additive in the current sidecar; absent from older ones. Keyed by side: `front` / `back`. */
  quality?: Record<string, SidecarQuality | undefined>;
  /** Geometry and counts only — logged by the sidecar itself, not consumed here. */
  diagnostics?: Record<string, unknown>;
  /** Each side as the reader saw it (cut out, upright), base64 JPEG. Sent when asked for. */
  orientedImages?: Record<string, unknown>;
  /** The holder's photograph cut from the front, base64 JPEG. Sent when asked for. */
  portraitImage?: unknown;
}

/**
 * Largest image the review will accept from the sidecar, in base64 characters. Its previews are
 * capped at 900 px (~150 KB); anything near this size is not a preview and is dropped.
 */
const MAX_IMAGE_BASE64 = 2_000_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A sidecar image as a data URL, or undefined if it is not plainly a base64 JPEG of sane size. */
const asJpegDataUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_IMAGE_BASE64)
    return undefined;
  if (!BASE64.test(value) || !value.startsWith('/9j/')) return undefined; // '/9j/' = a JPEG's first bytes
  return `data:image/jpeg;base64,${value}`;
};

/** The card as read and the portrait, for the review to show. Untrusted input, like the fields. */
const sanitizeImages = (payload: SidecarResponse): RawOcrResult['images'] => {
  const oriented = payload.orientedImages ?? {};
  const cardFront = asJpegDataUrl(oriented['front']);
  const cardBack = asJpegDataUrl(oriented['back']);
  const portrait = asJpegDataUrl(payload.portraitImage);
  if (cardFront === undefined && cardBack === undefined && portrait === undefined) return undefined;
  return {
    ...(cardFront === undefined ? {} : { cardFront }),
    ...(cardBack === undefined ? {} : { cardBack }),
    ...(portrait === undefined ? {} : { portrait }),
  };
};

/**
 * Log the sidecar's photo verdicts. Safe to log for the same reason the sidecar logs them: reason
 * codes describe the capture, not its holder. A run of `rejected` captures is an operational
 * signal — usually a camera or lighting problem at one desk — that field counts alone would hide.
 */
const logQuality = (payload: SidecarResponse): void => {
  const quality = payload.quality;
  if (quality === undefined || quality === null || typeof quality !== 'object') return;
  const summary: Record<string, { verdict: string; reasons: string[] }> = {};
  for (const [side, report] of Object.entries(quality)) {
    if (report === undefined || report === null) continue;
    summary[side] = {
      verdict: typeof report.verdict === 'string' ? report.verdict : 'unknown',
      reasons: Array.isArray(report.reasons)
        ? report.reasons.filter((reason): reason is string => typeof reason === 'string')
        : [],
    };
  }
  logger.info(
    { quality: summary, elapsedMs: payload.elapsedMs },
    'national-id OCR sidecar read a card',
  );
};

const VERDICTS = new Set<string>(OCR_QUALITY_VERDICTS);
const REASONS = new Set<string>(OCR_QUALITY_REASONS);

/**
 * The photo verdicts, narrowed for the caller. Same untrusted input as `fields`: a verdict this
 * API does not know is dropped whole (not downgraded to `reject`, which would empty the review's
 * fields on nothing but a newer sidecar's vocabulary), and an unknown reason code is dropped from
 * an otherwise good report, because the review turns each code into words and cannot name one it
 * has never heard of.
 */
const sanitizeQuality = (payload: SidecarResponse): RawOcrResult['quality'] => {
  const quality = payload.quality;
  if (quality === undefined || quality === null || typeof quality !== 'object') return undefined;
  const out: { front?: OcrSideQualityDto; back?: OcrSideQualityDto } = {};
  for (const side of ['front', 'back'] as const) {
    const report = quality[side];
    if (report === undefined || report === null) continue;
    const verdict = typeof report.verdict === 'string' ? report.verdict : '';
    if (!VERDICTS.has(verdict)) continue;
    const reasons = Array.isArray(report.reasons)
      ? report.reasons.filter(
          (reason): reason is string => typeof reason === 'string' && REASONS.has(reason),
        )
      : [];
    out[side] = { verdict: verdict as OcrSideQualityDto['verdict'], reasons };
  }
  return out.front === undefined && out.back === undefined ? undefined : out;
};

export interface PaddleOcrProviderOptions {
  /** Base URL of the sidecar, e.g. `http://nid-ocr:8099`. */
  baseUrl: string;
  /** Per-request budget. Recognition is CPU-bound; a stuck request must not hold an API worker. */
  timeoutMs?: number;
  /** Retries for transport failures only — never for a 4xx, which would fail identically. */
  retries?: number;
  /** The sidecar's access code when it runs locked; sent as the `X-Access-Code` header. */
  accessCode?: string;
}

/**
 * Reads the stored card images through the Files service.
 *
 * Uses the CALLER's context, so the existing download authorization applies unchanged: a user who
 * could not download the image cannot have it OCR'd on their behalf. Doing this here — rather than
 * handing the sidecar a file id and a credential — keeps the sidecar with no access to anything.
 */
const readImages = async (
  input: OcrInput,
  ctx: AuthContext,
): Promise<{ front?: string; back?: string }> => {
  const load = async (fileId: string | undefined): Promise<string | undefined> => {
    if (fileId === undefined) return undefined;
    // `readEntityOwnedBuffer` and not `readBuffer`: the generic file-level grant
    // (`file.download` for a private file) is the rule for the GENERIC file surface, and an
    // HR role does not hold it. The scan's entity type is claimed by
    // `hrApplicantCardScanFileAuthorizers`, which re-asks the question against
    // `applicant.create` — so this is a narrower check than the one it replaces, not a wider
    // one, and an unclaimed entity type is refused outright rather than waved through.
    const { buffer } = await fileService.readEntityOwnedBuffer(ctx, fileId);
    return buffer.toString('base64');
  };
  const [front, back] = await Promise.all([load(input.frontFileId), load(input.backFileId)]);
  return { ...(front === undefined ? {} : { front }), ...(back === undefined ? {} : { back }) };
};

/**
 * Keep only fields this provider recognizes, with a usable value and a valid band.
 *
 * The sidecar is a separate process on its own release cadence, so its output is treated as
 * untrusted input rather than as a typed contract. A field the API does not know, or a band it
 * cannot render, is dropped — silently accepting either would surface as a broken review dialog
 * rather than as a clear absence.
 */
const sanitize = (payload: SidecarResponse): RawOcrResult => {
  const result: RawOcrResult = {};
  const fields = payload.fields ?? {};
  for (const name of ALLOWED_FIELDS) {
    const entry = fields[name];
    if (entry === undefined || entry === null) continue;
    const value = typeof entry.value === 'string' ? entry.value.trim() : '';
    const confidence = typeof entry.confidence === 'string' ? entry.confidence : '';
    if (value === '' || !BANDS.has(confidence)) continue;
    result[name as AllowedField] = {
      value,
      confidence: confidence as 'high' | 'medium' | 'low',
    };
  }
  return result;
};

export class PaddleNationalIdOcrProvider implements NationalIdOcrProvider {
  readonly id = 'paddleocr-local';
  readonly available = true;

  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly headers: Record<string, string>;

  constructor(options: PaddleOcrProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.retries = options.retries ?? 1;
    const code = options.accessCode?.trim() ?? '';
    this.headers = {
      'Content-Type': 'application/json',
      ...(code === '' ? {} : { 'X-Access-Code': code }),
    };
  }

  /** The caller's context, set per request — see `extractNationalIdFields`. */
  private ctx: AuthContext | null = null;

  withContext(ctx: AuthContext): this {
    this.ctx = ctx;
    return this;
  }

  async extract(input: OcrInput): Promise<RawOcrResult> {
    const ctx = input.actor ?? this.ctx;
    if (ctx === null || ctx === undefined) {
      // Without a caller we cannot authorize the file read, and reading it unauthorized is not an
      // option. Reported as unavailable, not as an empty reading: nothing was ever asked about
      // these photographs, so nobody should be told to retake them.
      logger.warn('national-id OCR called without an actor; skipping extraction');
      return { unavailable: true };
    }

    let images: { front?: string; back?: string };
    try {
      images = await readImages(input, ctx);
    } catch (error) {
      logger.warn({ err: error }, 'national-id OCR could not read the card images');
      return { unavailable: true };
    }
    if (images.front === undefined && images.back === undefined) return {};

    const body = JSON.stringify({
      ...(images.front === undefined ? {} : { frontImageBase64: images.front }),
      ...(images.back === undefined ? {} : { backImageBase64: images.back }),
      // Ask for the card as read and the portrait, so the review can show them beside the values.
      // An older sidecar ignores these and the review simply shows no images.
      returnOrientedImages: true,
      returnPortrait: true,
    });

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const response = await outboundFetch(`${this.baseUrl}/extract`, {
          method: 'POST',
          headers: this.headers,
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) {
          // A 4xx is deterministic — the same payload will fail the same way, so retrying only
          // burns the user's time. A 5xx is worth one more try.
          logger.warn({ status: response.status }, 'national-id OCR sidecar rejected the request');
          if (response.status < 500 || attempt === this.retries) return { unavailable: true };
        } else {
          const payload = (await response.json()) as SidecarResponse;
          logQuality(payload);
          const fields = sanitize(payload);
          const shown = sanitizeImages(payload);
          const quality = sanitizeQuality(payload);
          return {
            ...fields,
            ...(shown === undefined ? {} : { images: shown }),
            ...(quality === undefined ? {} : { quality }),
          };
        }
      } catch (error) {
        // Refused by the outbound policy: a configuration fault, and retrying cannot change it.
        if (error instanceof OutboundBlockedError) return { unavailable: true };
        logger.warn({ err: error, attempt }, 'national-id OCR sidecar unreachable');
        if (attempt === this.retries) return { unavailable: true };
      }
      await delay(250 * (attempt + 1));
    }
    return { unavailable: true };
  }

  /**
   * One card photo through the sidecar's `/cut`. Only a card found by its printed design comes back
   * as `found`; anything else — not found, found by its edges alone, or an answer that does not
   * look right — is `notFound`, and the photo stays as it is. So is a photo the sidecar could not
   * read at all (400, 413, 415, 422: broken, too large, not an image): that is about THIS photo, and
   * must neither be retried as if the sidecar were down nor stop a run over every card. A sidecar
   * that does not answer, refuses the access code, or is an older one with no `/cut` (404), is
   * `unavailable`.
   */
  async cutCard(image: Buffer, side: 'front' | 'back' | null): Promise<CardCutResult> {
    const answer = await this.postCut({
      imageBase64: image.toString('base64'),
      ...(side === null ? {} : { side }),
      // The holder's portrait, cut from a front found by its print (where it is printed).
      returnPortrait: true,
    });
    return 'status' in answer ? answer : sanitizeCut(answer.cut);
  }

  /**
   * One vehicle licence photo through the same `/cut`, asked as `kind: vehicleLicence`: the reader
   * finds the licence by its QR code. Down, refused or not read are answered exactly as for a card.
   */
  async cutVehicleLicence(image: Buffer): Promise<VehicleLicenceCutResult> {
    const answer = await this.postCut({
      imageBase64: image.toString('base64'),
      kind: 'vehicleLicence',
    });
    return 'status' in answer ? answer : sanitizeLicenceCut(answer.cut);
  }

  /** POST `/cut`, with the retries: the sidecar's answer, or what its failure means. */
  private async postCut(
    payload: Record<string, unknown>,
  ): Promise<{ cut: SidecarCut } | { status: 'notFound' } | { status: 'unavailable' }> {
    const body = JSON.stringify(payload);
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const response = await outboundFetch(`${this.baseUrl}/cut`, {
          method: 'POST',
          headers: this.headers,
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) {
          logger.warn(
            { status: response.status },
            'national-id card cut: the sidecar refused the request',
          );
          if (PHOTO_NOT_READ.has(response.status)) return { status: 'notFound' };
          if (response.status < 500 || attempt === this.retries) return { status: 'unavailable' };
        } else {
          return { cut: (await response.json()) as SidecarCut };
        }
      } catch (error) {
        if (error instanceof OutboundBlockedError) return { status: 'unavailable' };
        logger.warn({ err: error, attempt }, 'national-id card cut: the sidecar is unreachable');
        if (attempt === this.retries) return { status: 'unavailable' };
      }
      await delay(250 * (attempt + 1));
    }
    return { status: 'unavailable' };
  }
}

/** The sidecar's answers that mean «this photo could not be read», not «the sidecar is down». */
const PHOTO_NOT_READ = new Set([400, 413, 415, 422]);

/** What the sidecar answers on `/cut`. Untrusted, like every sidecar body. */
interface SidecarCut {
  kind?: unknown;
  foundByQr?: unknown;
  action?: unknown;
  side?: unknown;
  turned?: unknown;
  foundByDesign?: unknown;
  notes?: unknown;
  corners?: unknown;
  imageBase64?: unknown;
  portraitBase64?: unknown;
}

/** The portrait from a `/cut` answer, or undefined when it is missing or not plainly a JPEG. */
const cutPortrait = (value: unknown): Buffer | undefined => {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_IMAGE_BASE64)
    return undefined;
  if (!BASE64.test(value) || !value.startsWith('/9j/')) return undefined;
  return Buffer.from(value, 'base64');
};

/**
 * Largest cut the API will take back, in base64 characters: a little over the National-ID
 * category's 10 MB, which the cut is filed under. A card cut from a phone photo is 1-3 MB.
 */
const MAX_CUT_BASE64 = 14_000_000;

const isCorner = (value: unknown): value is [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A `/cut` answer → what the API may file. Anything that does not look right files nothing. */
const sanitizeCut = (payload: SidecarCut): CardCutResult => {
  if (payload.foundByDesign !== true || payload.action !== 'cut') return { status: 'notFound' };
  const side = payload.side === 'front' || payload.side === 'back' ? payload.side : null;
  const turned =
    typeof payload.turned === 'number' && [0, 90, 180, 270].includes(payload.turned)
      ? payload.turned
      : null;
  const corners =
    Array.isArray(payload.corners) &&
    payload.corners.length === 4 &&
    payload.corners.every(isCorner)
      ? (payload.corners as [number, number][])
      : null;
  const encoded = payload.imageBase64;
  const jpeg =
    typeof encoded === 'string' &&
    encoded.length <= MAX_CUT_BASE64 &&
    encoded.startsWith('/9j/') &&
    BASE64.test(encoded)
      ? Buffer.from(encoded, 'base64')
      : null;
  if (side === null || turned === null || corners === null || jpeg === null || jpeg.length === 0) {
    logger.warn(
      'national-id card cut: the sidecar answered a found card in a shape the API does not take',
    );
    return { status: 'notFound' };
  }
  const notes = Array.isArray(payload.notes)
    ? payload.notes.filter((n): n is string => typeof n === 'string')
    : [];
  // A portrait only ever from a front; one that does not look right is dropped, never the cut.
  const portrait = side === 'front' ? cutPortrait(payload.portraitBase64) : undefined;
  return {
    status: 'found',
    image: jpeg,
    side,
    turned,
    corners,
    notWhole: notes.includes('card-not-whole-in-photo'),
    ...(portrait === undefined ? {} : { portrait }),
  };
};

/**
 * A `/cut` answer for a vehicle licence → what the API may file. Only a licence found by its QR
 * code: an older sidecar that does not know `kind` answers with an ID-card cut, and that is never
 * taken for a licence (it does not say `kind: vehicleLicence`).
 */
const sanitizeLicenceCut = (payload: SidecarCut): VehicleLicenceCutResult => {
  if (payload.kind !== 'vehicleLicence' || payload.foundByQr !== true || payload.action !== 'cut') {
    return { status: 'notFound' };
  }
  const turned =
    typeof payload.turned === 'number' && [0, 90, 180, 270].includes(payload.turned)
      ? payload.turned
      : null;
  const encoded = payload.imageBase64;
  const jpeg =
    typeof encoded === 'string' &&
    encoded.length <= MAX_CUT_BASE64 &&
    encoded.startsWith('/9j/') &&
    BASE64.test(encoded)
      ? Buffer.from(encoded, 'base64')
      : null;
  if (turned === null || jpeg === null || jpeg.length === 0) {
    logger.warn(
      'vehicle licence cut: the sidecar answered a found licence in a shape the API does not take',
    );
    return { status: 'notFound' };
  }
  const notes = Array.isArray(payload.notes)
    ? payload.notes.filter((n): n is string => typeof n === 'string')
    : [];
  return {
    status: 'found',
    image: jpeg,
    turned,
    notWhole: notes.includes('card-not-whole-in-photo'),
  };
};
