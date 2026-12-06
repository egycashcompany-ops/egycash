// The go-live runs' STORED OUTCOMES, masked — once, by the deploy.
//
// Four go-live steps wrote whole card numbers and phones on their run rows before `masking.ts`
// existed: the fuel cards («number — code» for a card whose car was unknown or taken), the card
// photos (a photo's file name IS its card's number, so «unmatched» was a list of numbers), and the
// drivers' two fact steps («name — phone» for a drivers-book row nobody matched). Those rows are
// read on `GET /fleet/go-live` by people who do not hold `fleetFuelCard.reveal`. The steps now
// write the last four only; this rewrites what they wrote before, the same way: every card number
// and every mobile in those four rows' outcomes becomes «•••• 1234». Nothing else on a row
// changes — not a count, not a date, not a code, not a name — and no other row is read.
//
// A DATABASE WRITE the owner approved for this release («mask the stored go-live outcomes»). It
// is the only one: a card, a profile or a photo is not touched.
//
// IT REPORTS COUNTS ONLY — rows read, rows rewritten, numbers masked — never a value.
//
// ONCE PER DATABASE, on the lease every go-live step runs on (`go-live-run.model.ts`). Masking a
// masked outcome changes nothing, so a take-over after a crash simply finds less to do. The API
// starts it (`server.ts`); it waits for nothing, because the four steps it reads no longer start.
import { isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { DRIVER_DETAILS_GO_LIVE_MARK } from './driver-details';
import { DRIVERS_EXTRA_GO_LIVE_MARK } from './drivers-extra';
import { FUEL_CARD_PHOTOS_GO_LIVE_MARK } from './fuel-card-photos';
import { FUEL_CARDS_GO_LIVE_MARK } from './fuel-cards';
import {
  FleetGoLiveRunModel,
  claimGoLiveRun,
  finishGoLiveRun,
  recordGoLiveFailure,
} from './go-live-run.model';
import { maskText } from './masking';

/** The run key — versioned like every go-live step's. */
export const MASK_OUTCOMES_GO_LIVE_MARK = 'go-live:mask-outcomes:v1';

/** Four rows is milliseconds; the lease is the other steps' «certainly dead». */
export const MASK_OUTCOMES_GO_LIVE_LEASE_MS = 30 * 60 * 1000;

/** The runs whose outcome named a card or a phone whole. No other row is read. */
export const MASKED_RUN_KEYS: readonly string[] = [
  FUEL_CARDS_GO_LIVE_MARK,
  FUEL_CARD_PHOTOS_GO_LIVE_MARK,
  DRIVER_DETAILS_GO_LIVE_MARK,
  DRIVERS_EXTRA_GO_LIVE_MARK,
];

export interface MaskedValue<T = unknown> {
  value: T;
  cards: number;
  phones: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * An outcome with every card number and mobile in its texts cut to the last four — through every
 * list and every nested object. Pure. A number, a boolean, a date or an id is kept as it is: only
 * a text can hold a written-out card or phone.
 */
export const maskOutcome = <T>(value: T): MaskedValue<T> => {
  let cards = 0;
  let phones = 0;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const masked = maskText(node);
      cards += masked.cards;
      phones += masked.phones;
      return masked.text;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (isPlainObject(node)) {
      return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, walk(child)]));
    }
    return node;
  };
  const masked = walk(value) as T;
  return { value: masked, cards, phones };
};

export interface MaskOutcomesCounts {
  /** Rows of the four runs that exist on this database. */
  rows: number;
  /** …of which held a number and were rewritten. */
  masked: number;
  cards: number;
  phones: number;
  /** Rows whose rewrite failed; the run is then left for the next boot. */
  failed: number;
}

/**
 * Rewrite the four rows' outcomes. Exported so a test can drive it against a real database; a row
 * with nothing to mask is not written at all.
 */
export const maskStoredOutcomes = async (): Promise<MaskOutcomesCounts> => {
  const counts: MaskOutcomesCounts = { rows: 0, masked: 0, cards: 0, phones: 0, failed: 0 };
  const rows = await FleetGoLiveRunModel.find(
    { key: { $in: [...MASKED_RUN_KEYS] } },
    { key: 1, outcome: 1 },
  )
    .lean()
    .exec();
  for (const row of rows) {
    counts.rows += 1;
    if (row.outcome == null) continue;
    const masked = maskOutcome(row.outcome);
    if (masked.cards + masked.phones === 0) continue;
    try {
      await FleetGoLiveRunModel.updateOne(
        { _id: row._id },
        { $set: { outcome: masked.value } },
      ).exec();
      counts.masked += 1;
      counts.cards += masked.cards;
      counts.phones += masked.phones;
    } catch (error) {
      counts.failed += 1;
      logger.error(
        { key: row.key, err: error },
        'fleet go-live: a run outcome could not be masked — the masking is retried by the next boot',
      );
    }
  }
  return counts;
};

/**
 * Run the step, once, and report. Exported so a test can await it; the boot uses
 * `startMaskOutcomesGoLive` below, which is this without the waiting.
 */
export const runMaskOutcomesGoLive = async (): Promise<void> => {
  if (!(await claimGoLiveRun(MASK_OUTCOMES_GO_LIVE_MARK, MASK_OUTCOMES_GO_LIVE_LEASE_MS))) return;

  const counts = await maskStoredOutcomes();
  if (counts.failed > 0) {
    // NOT finished — the lease is left to expire and the next boot takes the job over, finding
    // every row masked so far with nothing left to mask.
    await recordGoLiveFailure(MASK_OUTCOMES_GO_LIVE_MARK, { ...counts });
    logger.error(
      counts,
      'fleet go-live: partial outcome masking — the run is left unfinished and will be retried by the next boot once its lease expires',
    );
    return;
  }
  await finishGoLiveRun(MASK_OUTCOMES_GO_LIVE_MARK, { ...counts });
  logger.info(
    counts,
    'fleet go-live: the stored run outcomes name cards and phones by their last four — done, and never again',
  );
};

/**
 * What the API calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — all for the reasons `startVehicleGoLive` gives.
 */
export const startMaskOutcomesGoLive = (): void => {
  if (isTest) return;
  void runMaskOutcomesGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'fleet go-live: masking the run outcomes failed — no boot was harmed',
    );
  });
};
