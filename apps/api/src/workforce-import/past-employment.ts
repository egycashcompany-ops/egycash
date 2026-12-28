// What the Resignation sheet means for somebody the registry already holds.
//
// «الأسماء دى لموظفين مشيوا .. فى منهم رجع وفى لأ .. ولو كانوا رجعوا طبعاً مش هينهي خدمتهم .. هيتضاف بس فى الـ
// History بتاعهم .. ولو مشيوا خالص مرجعوش هيتضافوا انهم مشيوا». A row says when an employment ended, never whether
// the person came back. The registry knows: their current employment began after the one in the row.
//
// WHERE IT CANNOT TELL, NOBODY'S SERVICE IS ENDED. The upload used to end it for everybody on the sheet
// who was still on the books, so a list going back to 2020 would have ended the service of people who are
// at work today. Such a person is named, with the dates that disagree, for HR to decide.
//
// Pure: what is on record and what the file says go in, what to write comes out.
import { type EmployeeExitType } from '@ecms/contracts';
import { cairoCalendarDate, toDateOnly } from '../modules/hr/shared/business-date';
import { type ImportedPeriod } from '../modules/hr/employee-management/employees';

/** The part of an employee record that says when they worked here. */
export interface EmploymentOnRecord {
  status?: string;
  hiredAt: Date;
  exit?: { type: EmployeeExitType; effectiveDate: Date } | null;
  employmentPeriods?: { hiredAt: Date; exitedAt: Date | null }[];
  /** The day the person was entered in the system. */
  createdAt: Date;
}

const day = (date: Date): number => toDateOnly(date).getTime();

/** The periods on record. A record from before periods were kept has its hire date and its exit. */
const recordedPeriods = (
  record: EmploymentOnRecord,
): { hiredAt: Date; exitedAt: Date | null }[] => {
  const periods = record.employmentPeriods ?? [];
  if (periods.length > 0) return periods;
  return [{ hiredAt: record.hiredAt, exitedAt: record.exit?.effectiveDate ?? null }];
};

/**
 * Whether an employment in the file and one on record are the same. They are when they start the same day, or
 * one runs through part of the other, whatever the other dates say: nobody is employed twice at once.
 */
const isTheSame = (own: { hiredAt: Date; exitedAt: Date | null }, past: ImportedPeriod): boolean =>
  day(own.hiredAt) === day(past.hiredAt) ||
  (day(past.hiredAt) < (own.exitedAt === null ? Infinity : day(own.exitedAt)) &&
    day(own.hiredAt) < day(past.exitedAt));

/** The file's employments the record does not have. The registry's dates are the ones HR keeps. */
export const missingPeriods = (
  record: EmploymentOnRecord,
  closed: readonly ImportedPeriod[],
): ImportedPeriod[] => {
  const recorded = recordedPeriods(record);
  return closed.filter((past) => !recorded.some((own) => isTheSame(own, past)));
};

/** The day the registry already has the file's employment ending, or null. */
export const endedOnRecord = (record: EmploymentOnRecord, past: ImportedPeriod): Date | null =>
  recordedPeriods(record).findLast((own) => own.exitedAt !== null && isTheSame(own, past))
    ?.exitedAt ?? null;

/** When the employment somebody is serving now began. */
export const servingSince = (record: EmploymentOnRecord): Date =>
  recordedPeriods(record).find((p) => p.exitedAt == null)?.hiredAt ?? record.hiredAt;

/** Whether they were hired again after the employment in the file ended, as far as the record says. */
export const hiredAgainAfter = (record: EmploymentOnRecord, past: ImportedPeriod): boolean =>
  recordedPeriods(record).some(
    ({ hiredAt }) => day(hiredAt) > day(past.hiredAt) && day(hiredAt) >= day(past.exitedAt),
  );

/**
 * Where somebody on duty in the registry stands, when the file says their last employment ended:
 *
 *   - `cameBack` — the employment they are serving began after it. Theirs goes on; only history is added.
 *   - `left` — they were entered in the system while the file's employment was running: it is the one that
 *     has now ended.
 *   - `unsettled` — they were entered as on duty AFTER the day the file says they left. They came back and
 *     the registry kept the old hire date, or they were entered from an old list. It cannot be told which.
 *   - `alreadyEnded` — the registry has the file's employment as ended and has them serving another since, but
 *     the file's exit is after that one began. Which of the two it ends cannot be told either.
 */
export const leaverStanding = (
  record: EmploymentOnRecord,
  last: ImportedPeriod,
): 'cameBack' | 'left' | 'unsettled' | 'alreadyEnded' => {
  if (hiredAgainAfter(record, last)) return 'cameBack';
  if (endedOnRecord(record, last) !== null) return 'alreadyEnded';
  return day(last.exitedAt) < cairoCalendarDate(record.createdAt).getTime() ? 'unsettled' : 'left';
};
