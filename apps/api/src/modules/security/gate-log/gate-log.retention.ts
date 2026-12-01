// The visitor log's one-year sweep (SEC-5, design §3.3; owner's answer to §9 Q7; decision D7).
//
// The visitor log is the only collection in this module that grows WITHOUT BOUND and carries the
// name of somebody who does not work here. A year covers an incident investigation and lets the
// dashboard compare this year's visitor count against last year's; past that, the rows are the
// names of people who came to a cash company's gate once, kept for no reason anybody could give.
//
// THE EQUIPMENT LOG IS NOT SWEPT, and that is a decision rather than something forgotten. Two
// reasons, and either would be enough:
//
//   · «تحت الإصلاح» is read off the OPEN movements (§9 Q5). Sweep them and a machine that left
//     fourteen months ago disappears from the one report this log exists to feed — the log would be
//     saying it never left;
//   · its rows are the company's record of its own property and the people who authorised it
//     moving, not a stranger's name. The thing that makes the visitor log expire does not apply.
//
// SOFT-DELETED, not purged, as every register here deletes: the audit trail must keep saying the
// rows existed and were swept. What they stop being is READABLE — every read goes through the
// repository's `isDeleted: false`, so from the moment the sweep runs no route, screen or report
// will answer with them.
import { VISITOR_LOG_RETENTION_DAYS } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { SecurityVisitorVisitModel } from './gate-log.model';
import { securityVisitorVisitRepository } from './gate-log.repository';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * At most this many rows per run.
 *
 * A year's visitors at one branch is a few thousand; the first run after this ships could face
 * every row the legacy import brought. A bounded run keeps the nightly task to a predictable size
 * and the next night takes the next batch — the rows are a day apart in age, so the order the
 * sweep eats them in does not matter.
 */
export const VISITOR_SWEEP_BATCH = 5_000;

/** The day on which a visit entered before `now` minus the retention is past keeping. */
export const visitorLogCutoff = (now: Date = new Date()): Date =>
  new Date(now.getTime() - VISITOR_LOG_RETENTION_DAYS * DAY_MS);

export const sweepExpiredVisitorVisits = async (
  now: Date = new Date(),
): Promise<{ deleted: number; more: boolean }> => {
  const cutoff = visitorLogCutoff(now);
  const ids = await securityVisitorVisitRepository.idsEnteredBefore(cutoff, VISITOR_SWEEP_BATCH);
  if (ids.length === 0) return { deleted: 0, more: false };
  const result = await SecurityVisitorVisitModel.updateMany(
    { _id: { $in: ids }, isDeleted: false },
    { $set: { isDeleted: true, deletedAt: now } },
  ).exec();
  const more = ids.length === VISITOR_SWEEP_BATCH;
  logger.info(
    { deleted: result.modifiedCount, cutoff: cutoff.toISOString(), more },
    'visitor log swept — a year past the visit (SEC-5, §3.3)',
  );
  return { deleted: result.modifiedCount, more };
};
