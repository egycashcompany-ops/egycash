// Tidying a National-ID card photo on an applicant's file: the card found by its printed design,
// cut out whole and stood upright, and filed as the NEXT VERSION of the same file.
//
// Three ways in, one rule for all of them:
//   * a card filed on a new applicant — the apply link, HR's own registration — is tidied in the
//     background a few seconds after it is filed (`queueCardAutoFix`), so nobody waits for it;
//   * HR's button on one card (`applicantDocumentService.autoFixCard`);
//   * the run over every card already on file (`card-auto-fix-run.ts`).
//
// WHY A VERSION, AND NOT A NEW FILE OR AN OVERWRITE. The photo as it came stays version 1, exactly as
// HR's own rotate / crop leaves it: every screen, the security-check PDF and the employee file show
// the newest version, and the card's history shows both with a «restore» beside the old one. A cut
// that is wrong costs one click to undo, and nothing anybody uploaded is ever lost.
//
// WHY ONLY A CARD FOUND BY ITS PRINT. The reader also finds cards by their edges, and that is what
// the owner tried first and called «not accurate at all». Found by the print — the title and the
// pyramids, the emblem and the eagle — the card says where it is and which way is up, and on 700
// made-up hard photos of real cards it was never cut into by more than 2 %. Anything less certain
// files nothing, and the photo stays as it is for HR to fix by hand.
//
// Nothing printed on the card is read here, and nothing about it is logged but the outcome.
import { Types } from 'mongoose';
import {
  NATIONAL_ID_CARD_AUTO_FIX_NOTE,
  NATIONAL_ID_CARD_SIDES,
  nationalIdCardTag,
  type CardAutoFixOutcome,
  type NationalIdCardSide,
} from '@ecms/contracts';
import { enqueue } from '../../../../infrastructure/queue/jobs';
import { logger } from '../../../../infrastructure/logging/logger';
import { auditService } from '../../../../platform/audit';
import { fileService, type FileDoc } from '../../../../platform/files';
import { type AuthContext } from '../../../../shared/types';
import { recruitmentTimelineService } from '../timeline';
import { ApplicantModel } from './applicant.model';
import { canCutNationalIdCards, cutNationalIdCard } from './national-id-ocr';

export interface CardAutoFixResult {
  outcome: CardAutoFixOutcome;
  /** Which side the card itself shows, when it was found. */
  shows: 'front' | 'back' | null;
  /** Fixed, but part of the card lies outside the photo. */
  notWhole: boolean;
  /** The version filed, when one was. */
  fileVersion: number | null;
}

/**
 * The server's own authority to READ a card and its versions. Whoever asked was checked before this
 * — by the route's permission, or when the run was started — and the files service refuses a
 * private file's bytes without `file.download`, which no HR role holds. The WRITE is made under the
 * asker's own context, so the version says who it was.
 */
const readingContext = (userId: string | null): AuthContext =>
  ({
    userId,
    sessionId: 'system',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'ar',
    permissions: { 'file.download': 'organization', 'file.view': 'organization' },
    permissionVersion: 0,
    isPrivileged: false,
  }) as unknown as AuthContext;

/** Filed by nobody in particular: the system tidied a card by itself. */
const systemContext = (): AuthContext => readingContext(null);

/**
 * A photo whose corners are all within this share of the card's (and not turned) is the card
 * already — a scan, or a photo HR cropped by hand. Filing a near-identical copy would only add a
 * version to its history, so it is left alone.
 */
const ALREADY_THE_CARD = 0.03;

const PHOTO_CORNERS: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const isAlreadyTheCard = (turned: number, corners: [number, number][]): boolean =>
  turned === 0 &&
  corners.every(([x, y], i) => {
    const [px, py] = PHOTO_CORNERS[i] ?? [0, 0];
    return Math.abs(x - px) <= ALREADY_THE_CARD && Math.abs(y - py) <= ALREADY_THE_CARD;
  });

/** The side a filed image is tagged with, front or back only. */
const taggedSide = (file: FileDoc): 'front' | 'back' | null => {
  const side = NATIONAL_ID_CARD_SIDES.find((s) => file.tags.includes(nationalIdCardTag(s)));
  return side === 'front' || side === 'back' ? side : null;
};

const none = (
  outcome: CardAutoFixOutcome,
  shows: 'front' | 'back' | null = null,
): CardAutoFixResult => ({
  outcome,
  shows,
  notWhole: false,
  fileVersion: null,
});

/**
 * Tidy one card image on an applicant's file. Never throws for a photo that cannot be tidied — that
 * is an outcome — only for a failure to read or save, which the caller decides about.
 */
export const autoFixCardFile = async (input: {
  /** Any version of the card's file; the CURRENT one is what is looked at. */
  fileId: string;
  /** Who files the new version: whoever pressed the button or started the run; null for the system. */
  actor: AuthContext | null;
  /**
   * The run over every card leaves alone an image the automatic cut was ever filed on — including
   * one HR has since restored as it came, which is HR's decision. The button on one card looks again.
   */
  skipIfDoneBefore: boolean;
}): Promise<CardAutoFixResult> => {
  const reading = readingContext(input.actor?.userId ?? null);
  const versions = await fileService.listVersions(input.fileId, undefined, reading);
  const current = versions.find((v) => v.isLatest);
  if (current === undefined || current.status !== 'active') return none('notImage');
  if (
    input.skipIfDoneBefore &&
    versions.some((v) => v.description === NATIONAL_ID_CARD_AUTO_FIX_NOTE)
  ) {
    return none('alreadyDone');
  }
  if (!current.mime.startsWith('image/')) return none('notImage');

  const { buffer } = await fileService.readBuffer(reading, String(current._id));
  const tagged = taggedSide(current);
  const cut = await cutNationalIdCard(buffer, tagged);
  if (cut.status !== 'found') return none(cut.status);
  if (isAlreadyTheCard(cut.turned, cut.corners)) {
    if (cut.portrait !== undefined)
      await fileCardPortrait(current, cut.portrait, input.actor, false);
    return none('alreadyFine', cut.side);
  }

  let filed: FileDoc;
  try {
    filed = await fileService.replace(
      input.actor ?? systemContext(),
      String(current._id),
      {
        originalName: `${current.originalName.replace(/\.[^./\\]*$/, '') || 'national-id'}.jpg`,
        mime: 'image/jpeg',
        size: cut.image.length,
        buffer: cut.image,
      },
      { description: NATIONAL_ID_CARD_AUTO_FIX_NOTE },
    );
  } catch (error) {
    // A newer version was filed while the reader was cutting this one: the automatic cut a moment
    // after filing and the button pressed at the same time, or HR's own edit. That version stands;
    // this cut, made from the older photo, is dropped rather than reported as a failure.
    if (await isNoLongerLatest(input.fileId, String(current._id), reading)) {
      return none('alreadyDone', cut.side);
    }
    throw error;
  }
  await recordAutoFix(filed, taggedSide(filed) ?? cut.side, input.actor);
  if (cut.portrait !== undefined) await fileCardPortrait(current, cut.portrait, input.actor, true);
  return {
    outcome: 'fixed',
    shows: cut.side,
    notWhole: cut.notWhole,
    fileVersion: filed.fileVersion,
  };
};

/** Every applicant, for the system's own look-ups (no person's reach applies to a background job). */
const WHOLE_ORGANIZATION = {
  scope: 'organization' as const,
  userId: '',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/**
 * The holder's portrait, cut by the reader from a front it found by its print — upright, so the
 * face is taken from where it is printed. The read's own portrait came from whatever the reading
 * step stood upright, and on a photo taken sideways that missed the face or took the print for it.
 *
 *   * None on file yet (a card saved without being read, or one the read found no face on): filed.
 *   * The read's, still as it came (version 1): the cut is its next version; the old one stays in
 *     the history and can be restored.
 *   * An automatic cut already: replaced only when the front was cut again just now.
 *   * HR's own (a later version that is not automatic): left alone — HR's decision.
 *
 * Never fails the card's own fix: a portrait that cannot be filed is logged and left.
 */
const fileCardPortrait = async (
  front: FileDoc,
  portrait: Buffer,
  actor: AuthContext | null,
  cutAgain: boolean,
): Promise<void> => {
  const { entityType, entityId: applicantId } = front.entityRef;
  if (entityType !== 'applicant') return;
  try {
    const found = await fileService.list(
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: applicantId,
        tag: nationalIdCardTag('portrait'),
        page: 1,
        pageSize: 1,
        sortDir: 'desc',
      },
      WHOLE_ORGANIZATION,
    );
    const current = found.items[0];
    const binary = {
      originalName: 'national-id-portrait.jpg',
      mime: 'image/jpeg',
      size: portrait.length,
      buffer: portrait,
    };
    const writer = actor ?? systemContext();
    if (current === undefined) {
      const applicant = Types.ObjectId.isValid(applicantId)
        ? await ApplicantModel.findOne({ _id: new Types.ObjectId(applicantId), isDeleted: false })
            .select('fullNameAr')
            .lean<{ fullNameAr?: string }>()
        : null;
      if (applicant === null) return;
      await fileService.upload(
        writer,
        {
          moduleId: 'hr',
          entityType: 'applicant',
          entityId: applicantId,
          categoryId: String(front.categoryId),
          displayName: `${applicant.fullNameAr ?? ''} — بطاقة الرقم القومي (الصورة الشخصية)`.trim(),
          description: NATIONAL_ID_CARD_AUTO_FIX_NOTE,
          visibility: 'private',
          tags: [nationalIdCardTag('portrait')],
        },
        binary,
      );
      return;
    }
    const automatic = current.description === NATIONAL_ID_CARD_AUTO_FIX_NOTE;
    if (automatic ? !cutAgain : current.fileVersion > 1) return;
    await fileService.replace(writer, String(current._id), binary, {
      description: NATIONAL_ID_CARD_AUTO_FIX_NOTE,
    });
  } catch (error) {
    logger.warn({ err: error, applicantId }, 'national-id card cut: filing the portrait failed');
  }
};

/** Whether the card's file has moved on past the version that was cut. */
const isNoLongerLatest = async (
  fileId: string,
  cutVersionId: string,
  reading: AuthContext,
): Promise<boolean> => {
  const versions = await fileService.listVersions(fileId, undefined, reading);
  const latest = versions.find((v) => v.isLatest);
  return latest !== undefined && String(latest._id) !== cutVersionId;
};

/** On the applicant's audit trail and timeline, like HR's own edit — said to be automatic. */
const recordAutoFix = async (
  file: FileDoc,
  side: NationalIdCardSide,
  actor: AuthContext | null,
): Promise<void> => {
  const { fileVersion } = file;
  const applicantId = file.entityRef.entityId;
  try {
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicant', entityId: applicantId },
      action: 'update',
      changes: [
        {
          field: 'nationalIdCardEdited',
          old: side,
          new: `v${String(fileVersion)}: ${NATIONAL_ID_CARD_AUTO_FIX_NOTE}`,
        },
      ],
    });
    const applicant = Types.ObjectId.isValid(applicantId)
      ? await ApplicantModel.findOne({ _id: new Types.ObjectId(applicantId), isDeleted: false })
      : null;
    if (applicant === null) return;
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: actor?.userId ?? null,
      actorKind: actor === null ? 'system' : 'user',
      type: 'idCardReplaced',
      subject: { key: nationalIdCardTag(side) },
      note: NATIONAL_ID_CARD_AUTO_FIX_NOTE,
      // The version's own id: a side's version number comes round again once the front and the back
      // have traded places.
      discriminator: `${nationalIdCardTag(side)}:v${String(fileVersion)}:${String(file._id)}`,
      metadata: { side, fileVersion, edited: true, automatic: true },
    });
  } catch (error) {
    // The version is filed; a history line that did not land does not undo it.
    logger.warn(
      { err: error, applicantId },
      'national-id card cut: recording the automatic cut failed',
    );
  }
};

// ── A card filed on a new applicant ─────────────────────────────────────────

export const CARD_AUTO_FIX_JOB = 'hr.applicant.cardAutoFix';

/**
 * A few seconds after it is filed: long enough for the virus scan, when one is wired, to clear the
 * copy before it is read (a read of an unscanned file is refused, and the job is simply tried again).
 */
const AFTER_FILING_MS = 5_000;

/**
 * Tidy a card that was just filed on an applicant, in the background. Does nothing when no reader
 * that can cut cards is wired; never fails the filing that called it.
 */
export const queueCardAutoFix = async (fileId: string): Promise<void> => {
  if (!canCutNationalIdCards()) return;
  try {
    await enqueue('files', CARD_AUTO_FIX_JOB, { fileId }, { delay: AFTER_FILING_MS });
  } catch (error) {
    logger.warn({ err: error, fileId }, 'national-id card cut: could not queue the automatic cut');
  }
};

export const cardAutoFixJobHandlers = [
  {
    queue: 'files' as const,
    jobName: CARD_AUTO_FIX_JOB,
    handler: async (data: unknown): Promise<void> => {
      const fileId = (data as { fileId?: unknown }).fileId;
      if (typeof fileId !== 'string' || !Types.ObjectId.isValid(fileId)) {
        logger.error({ data }, 'national-id card cut: job without a file id');
        return;
      }
      // The app queued it because IT has a reader; this worker has none (`NATIONAL_ID_OCR_URL` is
      // not set on it). Trying again cannot help, so say so once and leave the photo as it came —
      // «إصلاح صور البطاقات» tidies it once the worker is set up.
      if (!canCutNationalIdCards()) {
        logger.error(
          { fileId },
          'national-id card cut: this worker has no card reader — set NATIONAL_ID_OCR_URL on the worker; the card stays as it came',
        );
        return;
      }
      const result = await autoFixCardFile({ fileId, actor: null, skipIfDoneBefore: true });
      // The reader did not answer: thrown, so the queue tries again a little later. After the last
      // try the photo simply stays as it came — the run over every card can tidy it another day.
      if (result.outcome === 'unavailable')
        throw new Error('national-id card cut: the reader did not answer');
      logger.info(
        { outcome: result.outcome, fileVersion: result.fileVersion },
        'national-id card cut: a new card',
      );
    },
  },
];
