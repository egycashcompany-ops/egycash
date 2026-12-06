// IT's go-live runs' STORED OUTCOMES, masked — once, by the deploy.
//
// Several IT go-live steps listed on their run rows what they did, line by line and device by
// device: the confirmed lines handed over and skipped (each by its phone number), the October
// all-in-ones skipped for a serial already registered, the branch custody's created, filled,
// moved, kept, skipped and complete devices (each by its serial and its tag — a Dell's service
// tag, which the register keeps as its serial — and a new one also by its printed label), the
// specifications' corrected serials (each device by its serial, and the register's spelling of
// it). Those rows are read from the database. This rewrites them, the way Fleet's
// `go-live:mask-outcomes:v1` rewrote its own: every phone number, SIM serial (ICCID) and device
// serial, tag, printed label or IMEI in every IT run row's outcome becomes its last four,
// «•••• 1234» (`masking.ts` says how each is found). Nothing else on a row changes — not a count, a
// date, a name, an employee code or an asset code — and nothing is deleted.
//
// A DATABASE WRITE of the 2026-12 security remediation, the follow-up of Fleet's: it touches the
// `outcome` of `it_go_live_runs` rows and nothing else — no line, no device, no receipt is read.
//
// IT REPORTS COUNTS ONLY — rows read, rows rewritten, phones, SIM serials and device serials
// masked, rows that failed — never a value. A row with nothing to mask is not written at all.
//
// ONCE PER DATABASE, on IT's run rows (`go-live-run.model.ts`), with one difference from the other
// IT steps: the rows are rewritten one by one before the run row, not inside one transaction with
// it. Each rewrite is one document and complete on its own, and masking a masked outcome changes
// nothing — so a process killed half-way leaves some rows masked and no run row, and the next boot
// simply runs the step again and finds less to do. A row whose rewrite fails is counted and the
// run row is NOT written: the next boot retries. The run row itself is written in a transaction
// that asks again whether a twin wrote it first.
//
// THE API ONLY, right after Fleet's masking (`server.ts`); it waits for nothing: the IT steps whose
// rows carried those values no longer start.
import { isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  ItGoLiveRunModel,
  ensureItGoLiveRunIndexes,
  isItGoLiveRunDone,
  recordItGoLiveRun,
} from './go-live-run.model';
import { maskOutcome } from './masking';

/** The run key — versioned like every go-live step's. */
export const IT_MASK_OUTCOMES_MARK = 'go-live:it-mask-outcomes:v1';

/** What the run row keeps: counts, never a value. */
export interface ItMaskOutcomesCounts {
  /** IT run rows read (every one but this step's own). */
  rows: number;
  /** …of which held a value to mask and were rewritten. */
  masked: number;
  phones: number;
  sims: number;
  serials: number;
  /** Rows whose rewrite failed; the run row is then not written, and the next boot retries. */
  failed: number;
}

export type ItMaskOutcomesOutcome =
  | { status: 'alreadyDone' }
  | ({ status: 'unfinished' } & ItMaskOutcomesCounts)
  | ({ status: 'done' } & ItMaskOutcomesCounts);

/**
 * Rewrite every IT run row's outcome but this step's own. Exported so a test can drive it against
 * a real database; a row with nothing to mask is not written at all.
 */
export const maskStoredItOutcomes = async (): Promise<ItMaskOutcomesCounts> => {
  const counts: ItMaskOutcomesCounts = {
    rows: 0,
    masked: 0,
    phones: 0,
    sims: 0,
    serials: 0,
    failed: 0,
  };
  const rows = await ItGoLiveRunModel.find(
    { key: { $ne: IT_MASK_OUTCOMES_MARK } },
    { key: 1, outcome: 1 },
  )
    .lean()
    .exec();
  for (const row of rows) {
    counts.rows += 1;
    if (row.outcome == null) continue;
    const masked = maskOutcome(row.outcome);
    if (masked.phones + masked.sims + masked.serials === 0) continue;
    try {
      await ItGoLiveRunModel.updateOne(
        { _id: row._id },
        { $set: { outcome: masked.value } },
      ).exec();
      counts.masked += 1;
      counts.phones += masked.phones;
      counts.sims += masked.sims;
      counts.serials += masked.serials;
    } catch (error) {
      counts.failed += 1;
      logger.error(
        { key: row.key, err: error },
        'it go-live: a run outcome could not be masked — the masking is retried by the next boot',
      );
    }
  }
  return counts;
};

/** Run the step, once. Exported so a test can drive it against a real database. */
export const maskItGoLiveOutcomes = async (): Promise<ItMaskOutcomesOutcome> => {
  // A run that is done is asked first, outside any transaction, so a boot after it reads nothing.
  if (await isItGoLiveRunDone(IT_MASK_OUTCOMES_MARK)) return { status: 'alreadyDone' };

  // The run row's unique index before anything inserts — `autoIndex` is off in production.
  await ensureItGoLiveRunIndexes();

  const counts = await maskStoredItOutcomes();
  // NOT finished — no run row, so the next boot takes the job up again and finds every row masked
  // so far with nothing left to mask.
  if (counts.failed > 0) return { status: 'unfinished', ...counts };

  return unitOfWork(async (session): Promise<ItMaskOutcomesOutcome> => {
    if (await isItGoLiveRunDone(IT_MASK_OUTCOMES_MARK, session)) return { status: 'alreadyDone' };
    await recordItGoLiveRun(IT_MASK_OUTCOMES_MARK, { ...counts }, session);
    return { status: 'done', ...counts };
  });
};

/** Run it once and say what happened — counts only. Exported so a test can await it. */
export const runItMaskOutcomesGoLive = async (): Promise<void> => {
  const outcome = await maskItGoLiveOutcomes();
  if (outcome.status === 'unfinished') {
    logger.error(
      outcome,
      'it go-live: partial outcome masking — no run row is written, and the next boot retries',
    );
  } else if (outcome.status === 'done') {
    logger.info(
      outcome,
      'it go-live: the stored run outcomes name phones, SIM cards and devices by their last four — done, and never again',
    );
  }
};

/**
 * What the api calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — the other IT steps' terms.
 */
export const startItMaskOutcomesGoLive = (): void => {
  if (isTest) return;
  runItMaskOutcomesGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'it go-live: masking the run outcomes failed — no boot was harmed',
    );
  });
};
