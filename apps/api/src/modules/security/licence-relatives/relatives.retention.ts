// The relatives form's retention sweep (SEC-2b, design §4.1 point 4; owner's answer to §9 Q7;
// decision D7).
//
// «A RETENTION RULE NOBODY RUNS IS A SENTENCE IN A DOCUMENT» — D7, and this file is why that
// decision was taken. The form holds the national IDs of a guard's brothers, his uncles and his
// sisters' husbands: people who do not work here, never agreed to anything, and have no way of
// asking what the company still holds about them. The justification for holding it at all is ONE
// licence for ONE employee, so when that employment ends the justification ends — which is also
// what Law 151/2020 requires of a purpose-limited collection.
//
// TWO OF THE THREE RULES NEED NO SWEEP. «Deleted as soon as a renewal's newer form replaces it» is
// the unique index on the model: a filing overwrites, so a superseded form never exists to delete.
// «Kept while the licence it was filed for is live» is the same thing said from the other side —
// the row and the cycle move together. What is left is the one rule that depends on a CLOCK, and a
// clock needs something to run:
//
//   · SIX MONTHS AFTER THE EMPLOYEE LEAVES, the form goes.
//
// SOFT-DELETED, not purged, and that is deliberate rather than squeamish. Every register in this
// codebase soft-deletes, the audit trail must keep saying that a form once existed and was swept,
// and the partial unique index on the model is scoped to `isDeleted: false` so a swept form blocks
// nothing if the man is rehired and licensed again. What the row stops being is READABLE: every
// read in the service filters `isDeleted: false`, so from the moment the sweep runs there is no
// route, screen or print that will answer with it.
//
// THE DATE COMES FROM HR, not from a copy. `exitedAt` lives on the employment record and a stale
// copy of it here would mean a form outliving its purpose by however long the copy was wrong.
import { type Types } from 'mongoose';
import { searchDirectoryEmployees } from '../../../platform/directory';
import { logger } from '../../../infrastructure/logging/logger';
import { SecurityLicenceRelativesModel } from './relatives.model';

/** «within six months of the employee leaving» — the owner's answer, in days. */
export const RELATIVES_RETENTION_DAYS_AFTER_EXIT = 183;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a form filed for somebody who left on `exitedAt` is past its retention on `now`.
 *
 * Pure, and tested on its own: a rule that decides when somebody's family data is deleted is not
 * a rule to leave implicit in a query. A null `exitedAt` is somebody still employed — the form
 * stays, however old it is, because the licence it was filed for is still the licence they hold.
 */
export const relativesFormIsPastRetention = (
  exitedAt: Date | null,
  now: Date = new Date(),
): boolean => {
  if (exitedAt === null) return false;
  return now.getTime() - exitedAt.getTime() >= RELATIVES_RETENTION_DAYS_AFTER_EXIT * DAY_MS;
};

/**
 * Sweep every form whose employee left more than six months ago.
 *
 * It reads the FORMS first and asks HR about those people, rather than asking HR for its leavers
 * and looking for forms: there are a few hundred forms at most and tens of thousands of leavers
 * over the company's life, so this way the work is bounded by the collection being protected.
 *
 * Idempotent, and quiet when there is nothing to do — the normal outcome on almost every run.
 */
export const sweepExpiredRelativesForms = async (
  now: Date = new Date(),
): Promise<{ examined: number; deleted: number }> => {
  const forms = await SecurityLicenceRelativesModel.find({ isDeleted: false })
    .select({ _id: 1, employeeId: 1 })
    .lean<{ _id: Types.ObjectId; employeeId: Types.ObjectId }[]>()
    .exec();
  if (forms.length === 0) return { examined: 0, deleted: 0 };

  const employeeIds = [...new Set(forms.map((form) => String(form.employeeId)))];
  const page = await searchDirectoryEmployees({
    employeeIds,
    // `all`, not `exited`: a form for somebody still employed has to come back with a null
    // `exitedAt` so the rule below says «keep». Asking only for the leavers would make the rule
    // unreachable for everybody else and the sweep would read as «nothing to do» either way —
    // which is the same answer for the wrong reason, and the kind of thing that stays wrong.
    status: 'all',
    page: 1,
    pageSize: employeeIds.length,
  });
  const exitOf = new Map(page.items.map((person) => [person.employeeId, person.exitedAt]));

  const expired = forms.filter((form) =>
    relativesFormIsPastRetention(exitOf.get(String(form.employeeId)) ?? null, now),
  );
  if (expired.length === 0) return { examined: forms.length, deleted: 0 };

  const result = await SecurityLicenceRelativesModel.updateMany(
    { _id: { $in: expired.map((form) => form._id) }, isDeleted: false },
    { $set: { isDeleted: true, deletedAt: now } },
  ).exec();
  logger.info(
    { examined: forms.length, deleted: result.modifiedCount },
    'relatives forms swept — six months past the employee’s exit (SEC-2b, §4.1)',
  );
  return { examined: forms.length, deleted: result.modifiedCount };
};
