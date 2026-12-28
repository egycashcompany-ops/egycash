// What the employees list is asked beyond who somebody is: what has to be followed up in their file,
// and when they came and went. Pure: a question in, the clause the registry is read by out. The HR
// home page counts with these very clauses, so a figure there and the list it opens are one read.
import { type QueryFilter } from 'mongoose';
import {
  EMPLOYEE_ID_ENDING_DAYS,
  EMPLOYEE_PROBATION_ENDING_DAYS,
  addDaysYmd,
  isYmd,
  ymdToUtcDate,
  type EmployeeAttentionFilter,
  type EmployeeExitType,
  type EmployeeServiceBand,
} from '@ecms/contracts';
import { type EmployeeDoc } from './employee.model';

type Clause = QueryFilter<EmployeeDoc>;

const RETIREMENT_AGE = 60;

/** The same day `years` later (negative: earlier); 29 February lands on the 28th where there is none. */
const shiftYears = (ymd: string, years: number): string => {
  const shifted = `${String(Number(ymd.slice(0, 4)) + years).padStart(4, '0')}${ymd.slice(4)}`;
  return isYmd(shifted) ? shifted : `${shifted.slice(0, 8)}28`;
};

/**
 * Cairo days, both ends in it. A stored date is not reliably midnight, so the last day ends where the
 * next one starts.
 */
const daysFrom = (from: string | undefined, to: string | undefined): Record<string, Date> => ({
  ...(from === undefined ? {} : { $gte: ymdToUtcDate(from) }),
  ...(to === undefined ? {} : { $lt: ymdToUtcDate(addDaysYmd(to, 1)) }),
});

export const attentionClause = (state: EmployeeAttentionFilter, today: string): Clause => {
  switch (state) {
    case 'idExpired':
      return { 'personal.nationalIdExpiry': { $lt: ymdToUtcDate(today) } };
    case 'idEnding':
      return {
        'personal.nationalIdExpiry': daysFrom(today, addDaysYmd(today, EMPLOYEE_ID_ENDING_DAYS)),
      };
    case 'probationEnding': {
      // The reminder task's own reading of an open probation (`findProbationEndingSystem`), with no
      // first day: one that ended with nobody deciding is waiting harder than one about to.
      const by = daysFrom(undefined, addDaysYmd(today, EMPLOYEE_PROBATION_ENDING_DAYS));
      return {
        status: 'probation',
        'probation.failed': false,
        'probation.confirmedAt': null,
        $or: [
          { 'probation.extendedTo': by },
          { 'probation.extendedTo': null, 'probation.endDate': by },
        ],
      };
    }
    case 'turning60':
      return {
        'personal.birthDate': daysFrom(
          shiftYears(today, -RETIREMENT_AGE),
          shiftYears(today, 1 - RETIREMENT_AGE),
        ),
      };
    case 'noPhoto':
      return { 'personal.photoFileId': null };
  }
};

/** Any of what is asked, ORed. */
export const attentionClauses = (
  states: readonly EmployeeAttentionFilter[],
  today: string,
): Clause => {
  const asked = [...new Set(states)].map((state) => attentionClause(state, today));
  return asked.length === 1 ? (asked[0] as Clause) : ({ $or: asked } as Clause);
};

/** When somebody came or went, and how. Days are 'YYYY-MM-DD', both included. */
export interface EmployeeMovementFilter {
  joinedFrom?: string | undefined;
  joinedTo?: string | undefined;
  leftFrom?: string | undefined;
  leftTo?: string | undefined;
  exitType?: readonly EmployeeExitType[] | undefined;
  service?: readonly EmployeeServiceBand[] | undefined;
}

/** How long an ended period lasted, as an aggregation expression over that period (`$$p`, `$x`). */
export const serviceBandOf = (period: string): Record<string, unknown> => {
  const before = (months: number): Record<string, unknown> => ({
    $lt: [
      `${period}.exitedAt`,
      { $dateAdd: { startDate: `${period}.hiredAt`, unit: 'month', amount: months } },
    ],
  });
  return {
    $switch: {
      branches: [
        { case: before(3), then: 'under3Months' satisfies EmployeeServiceBand },
        { case: before(12), then: 'under1Year' satisfies EmployeeServiceBand },
      ],
      default: 'over1Year' satisfies EmployeeServiceBand,
    },
  };
};

const given = <T>(list: readonly T[] | undefined): list is readonly T[] =>
  list !== undefined && list.length > 0;

/**
 * Whoever has ONE employment period that answers. The leaving's day, reason and length are asked of
 * the same period: somebody who resigned in March and was let go in October did not resign in October.
 */
export const movementClauses = (f: EmployeeMovementFilter): Clause[] => {
  const clauses: Clause[] = [];
  if (f.joinedFrom !== undefined || f.joinedTo !== undefined)
    clauses.push({
      employmentPeriods: { $elemMatch: { hiredAt: daysFrom(f.joinedFrom, f.joinedTo) } },
    });
  const { exitType, service } = f;
  if (f.leftFrom === undefined && f.leftTo === undefined && !given(exitType) && !given(service))
    return clauses;
  const days = daysFrom(f.leftFrom, f.leftTo);
  clauses.push({
    employmentPeriods: {
      $elemMatch: {
        exitedAt: Object.keys(days).length === 0 ? { $ne: null } : days,
        ...(given(exitType) ? { exitType: { $in: [...exitType] } } : {}),
      },
    },
  });
  if (given(service)) {
    // `$elemMatch` cannot measure one field against another, so the whole question is asked again of
    // each period.
    const { $gte: from, $lt: until } = days;
    clauses.push({
      $expr: {
        $anyElementTrue: {
          $map: {
            input: { $ifNull: ['$employmentPeriods', []] },
            as: 'p',
            in: {
              $and: [
                { $gt: ['$$p.exitedAt', null] },
                ...(from === undefined ? [] : [{ $gte: ['$$p.exitedAt', from] }]),
                ...(until === undefined ? [] : [{ $lt: ['$$p.exitedAt', until] }]),
                ...(given(exitType) ? [{ $in: ['$$p.exitType', [...exitType]] }] : []),
                { $in: [serviceBandOf('$$p'), [...service]] },
              ],
            },
          },
        },
      },
    } as Clause);
  }
  return clauses;
};
