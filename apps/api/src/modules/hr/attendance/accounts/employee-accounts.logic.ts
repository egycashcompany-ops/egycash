// The rules of «الحسابات والبصمة», with no database in them: which punches are the person's own, how
// the list is narrowed, counted, ordered and cut into pages.
import {
  OWN_PUNCH_SOURCES,
  type EmployeeAccountDto,
  type EmployeeAccountPunchesDto,
  type EmployeeAccountsDto,
  type ListEmployeeAccountsQuery,
  type PageMeta,
} from '@ecms/contracts';
import { type AccountFacts } from '../../../../platform/users';
import { type EnginePunch } from '../day-records/derive-day';
import { type ReplacedPunch } from '../punches';

/** One employee, their login if they have one, and their day, before anything is named. */
export interface AccountLine<E> extends EmployeeAccountDto {
  employee: E;
  account: AccountFacts | null;
  punches: EmployeeAccountPunchesDto | null;
}

/**
 * The day's punches the person made themselves, or null when there are none.
 *
 * A correction does not undo a scan: whoever scanned at nine and had the day corrected did punch.
 * The day reads only what stands now, so a replaced scan is counted beside it, on the day that shows
 * its replacement: that is the day HR said it was for.
 */
export const ownPunches = (
  punches: readonly Pick<EnginePunch, 'at' | 'source'>[],
  replaced: readonly Omit<ReplacedPunch, 'employeeId'>[] = [],
): EmployeeAccountPunchesDto | null => {
  const shown = (by: ReplacedPunch['by']): boolean =>
    punches.some((p) => p.source === by.source && p.at.getTime() === by.at.getTime());
  const own = [...punches, ...replaced.filter(({ by }) => shown(by))].filter((p) =>
    (OWN_PUNCH_SOURCES as readonly string[]).includes(p.source),
  );
  if (own.length === 0) return null;
  const times = own.map((p) => p.at.getTime());
  return {
    count: own.length,
    firstAt: new Date(Math.min(...times)).toISOString(),
    lastAt: new Date(Math.max(...times)).toISOString(),
    sources: OWN_PUNCH_SOURCES.filter((source) => own.some((p) => p.source === source)),
  };
};

/** Over every line: the three states add up to all of them, and so does the pair of punches. */
export const accountTotals = (
  lines: readonly AccountLine<unknown>[],
): EmployeeAccountsDto['totals'] => {
  const activated = lines.filter((line) => line.state === 'activated').length;
  const noAccount = lines.filter((line) => line.state === 'noAccount').length;
  const punched = lines.filter((line) => line.punches !== null).length;
  const accounts = lines.length - noAccount;
  return {
    accounts,
    activated,
    notActivated: accounts - activated,
    noAccount,
    punched,
    notPunched: lines.length - punched,
  };
};

const instantOf = (
  line: AccountLine<unknown>,
  by: Exclude<ListEmployeeAccountsQuery['sortBy'], 'employee'>,
): number | null => {
  if (by === 'punchedAt') return line.punches === null ? null : Date.parse(line.punches.firstAt);
  return line.account?.[by]?.getTime() ?? null;
};

/**
 * One page of what was asked for. `lines` arrive in employee-code order, which is therefore both
 * the «employee» order and what settles a tie. A line without the instant it is ordered by comes
 * last whichever way the column runs: «never signed in» is no date, not the earliest one. So the
 * people without a login close the list when it is ordered by one of the login's dates.
 */
export const pageOfAccounts = <E>(
  lines: readonly AccountLine<E>[],
  query: Pick<
    ListEmployeeAccountsQuery,
    'account' | 'punch' | 'sortBy' | 'sortDir' | 'page' | 'pageSize'
  >,
): { lines: AccountLine<E>[]; meta: PageMeta } => {
  const { sortBy, sortDir, page, pageSize } = query;
  const kept = lines.filter(
    (line) =>
      (query.account === undefined || line.state === query.account) &&
      (query.punch === undefined || (line.punches !== null) === (query.punch === 'punched')),
  );
  if (sortBy === 'employee') {
    if (sortDir === 'desc') kept.reverse();
  } else {
    kept.sort((a, b) => {
      const x = instantOf(a, sortBy);
      const y = instantOf(b, sortBy);
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      return sortDir === 'asc' ? x - y : y - x;
    });
  }
  return {
    lines: kept.slice((page - 1) * pageSize, page * pageSize),
    meta: {
      page,
      pageSize,
      totalItems: kept.length,
      totalPages: Math.ceil(kept.length / pageSize),
    },
  };
};
