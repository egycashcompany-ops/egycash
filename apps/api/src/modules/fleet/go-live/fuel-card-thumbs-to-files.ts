// The go-live card photos' THUMBNAILS, moved into Files — a boot step, once.
//
// Until now the thumbnail of a go-live photo was read at request time from the folder committed
// beside the photos (`fuel-card-photo-thumbs/` + `manifest.json`, `fuel-cards/fuel-card-thumbs.ts`),
// and no go-live card had `image.thumb`. That folder is to leave the repository. Before it does,
// every go-live card gets its thumbnail stored exactly as one uploaded today: through
// `fleetFuelCardService.setThumb` — checked by `validateThumb`, stored as a private `fuelCardThumb`
// Files entity in the cards' category, behind `fuelCardThumbFileAuthorizer` — and linked from
// `image.thumb`. Once this is done, the committed folder is no longer what any card is served from.
//
// THE MATCH IS `goLiveThumbOf`'s: a card's photo is a go-live photo when its file name is a manifest
// entry and its byte size is that entry's source size. A photo uploaded since keeps its own name or
// size and is not one.
//
// IT WAITS FOR THE PHOTOS (`go-live:fuel-card-photos:v1`), which put the photos on the cards.
//
// IT ONLY ADDS. A card that already has a thumbnail — one an editor's screen sent, or this run's
// before a take-over — is left alone and counted; no other field of a card is written and nothing
// is deleted. A card whose photo or thumbnail changed between the read and the write is left alone
// too (`setThumb`'s `onlyFor`).
//
// «DONE» MEANS NOTHING IS LEFT. After its pass it reads the cards again: a card that changed under
// its write (the number repair moving a photo, say) and is still a go-live photo without a
// thumbnail is tried once more, and the run is finished only when no live go-live card is left
// without one. Anything else leaves the run unfinished for the next boot, as a failure does — the
// committed folder may be removed only on the strength of that «done».
//
// THE API ONLY. It is started by `server.ts`, not by the worker: the app is what serves the
// thumbnail, and a store local to a container (`railway`, `local`) is not shared between the two
// services (ADR-020), so a worker that won the claim would store every thumbnail where the app
// cannot read it.
//
// IT REPORTS COUNTS ONLY. The run's row is read on `GET /fleet/go-live` by holders who do not hold
// the cards' grants, and a photo's file name is the card's number: no number, file name or id is
// written on the row or to the log.
//
// The shape of the other go-live steps: the same lease, the refusals before the claim, not on the
// boot's critical path, nothing here can fail a boot.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { type UploadedBinary } from '../../../platform/files';
import { userService } from '../../../platform/users';
import { ConflictError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { FleetFuelCardModel } from '../fuel-cards/fuel-card.model';
import { fleetFuelCardService } from '../fuel-cards/fuel-card.service';
import {
  FUEL_CARD_PHOTO_THUMBS_DIR,
  validateThumb,
  type FuelCardThumbManifest,
} from '../fuel-cards/fuel-card-thumbs';
import { FUEL_CARD_PHOTOS_GO_LIVE_MARK } from './fuel-card-photos';
import {
  FleetGoLiveRunModel,
  claimGoLiveRun,
  finishGoLiveRun,
  recordGoLiveFailure,
  recordGoLiveRefusal,
  waitForGoLiveRuns,
} from './go-live-run.model';

/** The run key — versioned like every go-live step's. */
export const FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK = 'go-live:fuel-card-thumbs-files:v1';

/** Four hundred thumbnails of 16 KB at most is well under a minute; thirty is «certainly dead». */
export const FUEL_CARD_THUMBS_FILES_GO_LIVE_LEASE_MS = 30 * 60 * 1000;

/** A card's version moved under the write (a charge, an edit): read again, this many times. */
const STALE_ATTEMPTS = 3;

/**
 * Where the committed thumbnails sit at run time: the two places `goLiveThumbs` looks (the
 * bundle's `dist/fleet-go-live`, the source tree under `tsx`), found as it finds them — by their
 * own `manifest.json`, not by the cars' `cars.json`. While the request-time fallback can serve a
 * thumbnail from the folder, this step can find it.
 */
const THUMBS_DIR_CANDIDATES = ['fleet-go-live', '../../../../assets/fleet-go-live'];

export const resolveGoLiveThumbsDir = (): string | null => {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of THUMBS_DIR_CANDIDATES) {
    const dir = join(here, candidate, FUEL_CARD_PHOTO_THUMBS_DIR);
    if (existsSync(join(dir, 'manifest.json'))) return dir;
  }
  return null;
};

/** A live card with a photo, as the step reads it. */
export interface ThumbsToFilesCard {
  cardId: string;
  fileId: string;
  fileName: string;
  size: number;
  hasThumb: boolean;
}

/** A go-live photo with no thumbnail — the card it is on, and the photo it must still be. */
export type ThumbsToFilesItem = Omit<ThumbsToFilesCard, 'hasThumb'>;

export interface ThumbsToFilesPlan {
  /** Live cards whose photo is a go-live photo. */
  matched: number;
  /** …of which already hold a thumbnail, left alone. */
  hasThumb: number;
  /** …and the rest, to be given theirs, in card order. */
  todo: ThumbsToFilesItem[];
}

/**
 * The go-live photo test — `goLiveThumbOf`'s rule, on a manifest passed in: the photo's file name is
 * an entry and its byte size is that entry's source size.
 */
export const isGoLivePhoto = (
  files: ReadonlyMap<string, { sourceBytes: number }>,
  image: { fileName: string; size: number },
): boolean => files.get(image.fileName)?.sourceBytes === image.size;

/** Match the cards to the manifest. Pure: every card is a go-live photo or not, and has a thumbnail or not. */
export const planThumbsToFiles = (
  cards: readonly ThumbsToFilesCard[],
  files: ReadonlyMap<string, { sourceBytes: number }>,
): ThumbsToFilesPlan => {
  const plan: ThumbsToFilesPlan = { matched: 0, hasThumb: 0, todo: [] };
  for (const { hasThumb, ...card } of cards) {
    if (!isGoLivePhoto(files, card)) continue;
    plan.matched += 1;
    if (hasThumb) plan.hasThumb += 1;
    else plan.todo.push(card);
  }
  return plan;
};

/**
 * The privileged context the step acts as. `fleetFuelCard.edit` is what the Files service asks
 * Fleet about (ADR-023, `fuelCardThumbFileAuthorizer`) before it will store a thumbnail on a card.
 */
export const fuelCardThumbsFilesContext = (adminId: string): AuthContext => ({
  userId: adminId,
  sessionId: 'go-live:fuel-card-thumbs-files',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {
    'fleetFuelCard.view': 'organization',
    'fleetFuelCard.edit': 'organization',
    'file.view': 'organization',
    'file.download': 'organization',
  },
  permissionVersion: 0,
  isPrivileged: true,
});

/** How one thumbnail is stored — `setThumb` with its `onlyFor`, in the run; a fake in a unit spec. */
export type StoreThumb = (
  cardId: string,
  thumb: UploadedBinary,
  onlyFor: Omit<ThumbsToFilesItem, 'cardId'>,
) => Promise<unknown>;

export interface ThumbsToFilesOutcome {
  stored: number;
  /** The card's photo or thumbnail changed, or the card was deleted, since it was read. */
  changed: number;
  failed: {
    /** The committed thumbnail is not there, or is not a plain file name. */
    unreadable: number;
    /** It is not a thumbnail `validateThumb` accepts. */
    invalid: number;
    /** Storing it failed. */
    store: number;
  };
}

export const failedCount = (outcome: ThumbsToFilesOutcome): number =>
  outcome.failed.unreadable + outcome.failed.invalid + outcome.failed.store;

/**
 * Store every planned thumbnail. One failure does not stop the next card. `failedCards`, when
 * given, collects the ids of the cards that failed — IN MEMORY ONLY, so the second pass leaves
 * them out; it never reaches the row or the log.
 */
export const applyThumbsToFiles = async (
  todo: readonly ThumbsToFilesItem[],
  thumbsDir: string,
  store: StoreThumb,
  failedCards?: Set<string>,
): Promise<ThumbsToFilesOutcome> => {
  const outcome: ThumbsToFilesOutcome = {
    stored: 0,
    changed: 0,
    failed: { unreadable: 0, invalid: 0, store: 0 },
  };
  for (const { cardId, ...photo } of todo) {
    const fail = (reason: keyof ThumbsToFilesOutcome['failed']): void => {
      outcome.failed[reason] += 1;
      failedCards?.add(cardId);
    };
    // The path comes from a name the manifest and the card agree on, and only a plain file name.
    if (basename(photo.fileName) !== photo.fileName) {
      fail('unreadable');
      continue;
    }
    let buffer: Buffer;
    try {
      buffer = await readFile(join(thumbsDir, photo.fileName));
    } catch {
      fail('unreadable');
      continue;
    }
    let mime: string;
    try {
      ({ mime } = validateThumb(buffer));
    } catch {
      fail('invalid');
      continue;
    }
    const thumb: UploadedBinary = {
      originalName: `thumb.${mime.slice('image/'.length)}`,
      mime,
      size: buffer.byteLength,
      buffer,
    };
    for (let attempt = 1; ; attempt += 1) {
      try {
        await store(cardId, thumb, photo);
        outcome.stored += 1;
        break;
      } catch (error) {
        if (error instanceof StaleDocumentError && attempt < STALE_ATTEMPTS) continue;
        if (error instanceof ConflictError || error instanceof NotFoundError) {
          // Not trusted on its own: the run reads the cards again before it may call itself done.
          outcome.changed += 1;
        } else {
          fail('store');
        }
        break;
      }
    }
  }
  return outcome;
};

/** The manifest's entries by file name, or `null` when it cannot be read as one. */
const readManifest = async (
  file: string,
): Promise<ReadonlyMap<string, { sourceBytes: number }> | null> => {
  try {
    const manifest = JSON.parse(await readFile(file, 'utf8')) as Partial<FuelCardThumbManifest>;
    if (typeof manifest.files !== 'object' || manifest.files === null) return null;
    return new Map(Object.entries(manifest.files));
  } catch {
    return null;
  }
};

/** The live cards that have a photo, in card order — what the plan is made from. */
const readPhotoCards = async (): Promise<ThumbsToFilesCard[]> => {
  const cards = await FleetFuelCardModel.find(
    { isDeleted: false, image: { $ne: null } },
    { image: 1 },
  )
    .sort({ _id: 1 })
    .lean()
    .exec();
  return cards.flatMap((card) =>
    card.image == null
      ? []
      : [
          {
            cardId: String(card._id),
            fileId: String(card.image.fileId),
            fileName: card.image.fileName,
            size: card.image.size,
            hasThumb: card.image.thumb != null,
          },
        ],
  );
};

const addOutcome = (into: ThumbsToFilesOutcome, more: ThumbsToFilesOutcome): void => {
  into.stored += more.stored;
  into.changed += more.changed;
  into.failed.unreadable += more.failed.unreadable;
  into.failed.invalid += more.failed.invalid;
  into.failed.store += more.failed.store;
};

/**
 * Run the step, once, and report. Exported so a test can await it; the boot uses
 * `startFuelCardThumbsToFilesGoLive` below, which is this without the waiting.
 */
export const runFuelCardThumbsToFilesGoLive = async (dataDir?: string): Promise<void> => {
  // Done is done — a boot after the move, the folder gone or not, has nothing to do or to say.
  if (
    await FleetGoLiveRunModel.exists({ key: FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, status: 'done' })
  ) {
    return;
  }
  const thumbsDir =
    dataDir === undefined ? resolveGoLiveThumbsDir() : join(dataDir, FUEL_CARD_PHOTO_THUMBS_DIR);
  if (thumbsDir === null || !existsSync(join(thumbsDir, 'manifest.json'))) {
    logger.error(
      'fleet go-live: the committed card-photo thumbnails are not in this build — none was moved into Files and the run is NOT claimed',
    );
    return;
  }
  const files = await readManifest(join(thumbsDir, 'manifest.json'));
  if (files === null) {
    logger.error(
      'fleet go-live: the card-photo thumbnails manifest cannot be read — none was moved into Files and the run is NOT claimed',
    );
    await recordGoLiveRefusal(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, { reason: 'manifest' });
    return;
  }

  if (!(await waitForGoLiveRuns([FUEL_CARD_PHOTOS_GO_LIVE_MARK]))) {
    logger.error(
      'fleet go-live: the card photos are not attached yet — their thumbnails wait for the next boot; the run is NOT claimed',
    );
    await recordGoLiveRefusal(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, {
      reason: 'photos-not-attached',
    });
    return;
  }

  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    logger.error(
      'fleet go-live: no seeded admin to author the card thumbnails — run the seed first; none was moved and the run is NOT claimed',
    );
    await recordGoLiveRefusal(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, { reason: 'no-admin' });
    return;
  }

  // THE CLAIM. Either this process holds the lease from here, or the job is done / somebody
  // else's — and in both of those cases there is nothing for this boot to do.
  if (
    !(await claimGoLiveRun(
      FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK,
      FUEL_CARD_THUMBS_FILES_GO_LIVE_LEASE_MS,
    ))
  ) {
    return;
  }

  // Read AFTER the claim, so a take-over sees every thumbnail the run before it stored.
  const cards = await readPhotoCards();
  const plan = planThumbsToFiles(cards, files);

  logger.info(
    { thumbnails: plan.todo.length },
    'fleet go-live: moving the card-photo thumbnails into Files',
  );
  const ctx = fuelCardThumbsFilesContext(String(admin._id));
  const store: StoreThumb = (cardId, thumb, onlyFor) =>
    fleetFuelCardService.setThumb(ctx, cardId, thumb, onlyFor);
  const failedCards = new Set<string>();
  const outcome = await applyThumbsToFiles(plan.todo, thumbsDir, store, failedCards);

  // «DONE» MEANS NOTHING IS LEFT — read the cards again. A go-live card still without a thumbnail
  // that did not fail (it changed under its write, or was given a go-live photo meanwhile) is
  // tried once more, as it is now; whatever is left after that keeps the run unfinished.
  let left = planThumbsToFiles(await readPhotoCards(), files).todo;
  const retry = left.filter(({ cardId }) => !failedCards.has(cardId));
  if (retry.length > 0) {
    addOutcome(outcome, await applyThumbsToFiles(retry, thumbsDir, store, failedCards));
    left = planThumbsToFiles(await readPhotoCards(), files).todo;
  }

  const failed = failedCount(outcome);
  // Counts only — see the header.
  const counts = {
    manifest: files.size,
    photos: cards.length,
    matched: plan.matched,
    stored: outcome.stored,
    skipped: { hasThumb: plan.hasThumb, changed: outcome.changed },
    retried: retry.length,
    left: left.length,
    failed,
    failedBy: { ...outcome.failed },
  };
  if (failed > 0 || left.length > 0) {
    await recordGoLiveFailure(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, counts);
    logger.error(
      counts,
      'fleet go-live: card-photo thumbnails moved WITH FAILURES or cards left without one — the run is left unfinished and will be retried by the next boot once its lease expires',
    );
    return;
  }
  await finishGoLiveRun(FUEL_CARD_THUMBS_FILES_GO_LIVE_MARK, counts);
  logger.info(
    counts,
    'fleet go-live: the card-photo thumbnails are in Files — done, and never again',
  );
};

/**
 * What the api calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — all for the reasons `startVehicleGoLive` gives. The api ONLY, never the worker (see the
 * header). The log names the error's kind only: counts and kinds, never a value.
 */
export const startFuelCardThumbsToFilesGoLive = (): void => {
  if (isTest) return;
  void runFuelCardThumbsToFilesGoLive().catch((error: unknown) => {
    logger.error(
      { error: error instanceof Error ? error.name : typeof error },
      'fleet go-live: moving the card-photo thumbnails failed — no boot was harmed',
    );
  });
};
