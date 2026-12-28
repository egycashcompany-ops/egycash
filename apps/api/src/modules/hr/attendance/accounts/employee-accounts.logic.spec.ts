// «الحسابات والبصمة»: whose punch counts, what the five figures add up to, and how the list is cut.
import { describe, expect, it } from 'vitest';
import { ListEmployeeAccountsQuerySchema, type EmployeeAccountPunchesDto } from '@ecms/contracts';
import { type AccountFacts } from '../../../../platform/users';
import { type EnginePunch } from '../day-records/derive-day';
import {
  accountTotals,
  ownPunches,
  pageOfAccounts,
  type AccountLine,
} from './employee-accounts.logic';

const at = (iso: string): Date => new Date(iso);
const punch = (iso: string, source: EnginePunch['source']): EnginePunch => ({
  at: at(iso),
  direction: 'in',
  source,
  branchIdAtPunch: null,
});

const account = (over: Partial<AccountFacts> = {}): AccountFacts => ({
  username: '9900001',
  phone: null,
  activated: true,
  accountStatus: 'activated',
  createdAt: at('2026-12-01T08:00:00.000Z'),
  activatedAt: null,
  lastLoginAt: null,
  ...over,
});
const PUNCHED: EmployeeAccountPunchesDto = {
  count: 1,
  firstAt: '2026-12-24T07:00:00.000Z',
  lastAt: '2026-12-24T07:00:00.000Z',
  sources: ['mobile'],
};
const line = (
  employee: string,
  over: Partial<AccountFacts> = {},
  punches: EmployeeAccountPunchesDto | null = null,
): AccountLine<string> => {
  const facts = account(over);
  return {
    employee,
    account: facts,
    state: facts.activated ? 'activated' : 'notActivated',
    accountStatus: facts.accountStatus,
    punches,
  };
};
/** Employed, and nobody made them a login. */
const without = (
  employee: string,
  punches: EmployeeAccountPunchesDto | null = null,
): AccountLine<string> => ({
  employee,
  account: null,
  state: 'noAccount',
  accountStatus: null,
  punches,
});

const ask = (query: Record<string, unknown> = {}) => ListEmployeeAccountsQuerySchema.parse(query);
const names = (lines: readonly AccountLine<string>[], query: Record<string, unknown>): string[] =>
  pageOfAccounts(lines, ask(query)).lines.map((l) => l.employee);

describe('ownPunches', () => {
  it('keeps a scan that was corrected, on the day that shows the correction and on no other', () => {
    const correction = punch('2026-12-24T07:00:00.000Z', 'regularization');
    const scan = { at: at('2026-12-24T07:04:00.000Z'), source: 'device' as const, by: correction };
    expect(ownPunches([correction], [scan])).toEqual({
      count: 1,
      firstAt: '2026-12-24T07:04:00.000Z',
      lastAt: '2026-12-24T07:04:00.000Z',
      sources: ['device'],
    });
    expect(ownPunches([], [scan])).toBeNull();
    // HR's own entry replaced is still HR's.
    expect(ownPunches([correction], [{ ...scan, source: 'manual' }])).toBeNull();
  });

  it('counts what the person did: the phone, the fingerprint device and the web', () => {
    expect(
      ownPunches([
        punch('2026-12-24T15:02:00.000Z', 'device'),
        punch('2026-12-24T06:58:00.000Z', 'mobile'),
        punch('2026-12-24T12:00:00.000Z', 'device'),
      ]),
    ).toEqual({
      count: 3,
      firstAt: '2026-12-24T06:58:00.000Z',
      lastAt: '2026-12-24T15:02:00.000Z',
      sources: ['mobile', 'device'],
    });
    expect(ownPunches([punch('2026-12-24T06:58:00.000Z', 'web')])?.sources).toEqual(['web']);
  });

  it('does not count a time HR typed in, nor an approved correction', () => {
    const others = [
      punch('2026-12-24T06:00:00.000Z', 'manual'),
      punch('2026-12-24T16:00:00.000Z', 'regularization'),
    ];
    expect(ownPunches(others)).toBeNull();
    expect(ownPunches([])).toBeNull();
    // Beside one of the person's own, they move neither the count nor the times.
    expect(ownPunches([...others, punch('2026-12-24T07:00:00.000Z', 'mobile')])).toEqual(PUNCHED);
  });
});

describe('accountTotals', () => {
  it('splits everybody twice, and each split adds up to all of them', () => {
    const totals = accountTotals([
      line('a', {}, PUNCHED),
      line('b'),
      line('c', { activated: false }, PUNCHED),
      line('d', { activated: false }),
      line('e', { activated: false }),
      without('f', PUNCHED),
      without('g'),
    ]);
    expect(totals).toEqual({
      accounts: 5,
      activated: 2,
      notActivated: 3,
      noAccount: 2,
      punched: 3,
      notPunched: 4,
    });
  });
});

describe('pageOfAccounts', () => {
  const lines = [
    line('a', { createdAt: at('2026-12-03T08:00:00.000Z') }, PUNCHED),
    line('b', { createdAt: at('2026-12-05T08:00:00.000Z'), activated: false }),
    line('c', {
      createdAt: at('2026-12-04T08:00:00.000Z'),
      lastLoginAt: at('2026-12-20T08:00:00.000Z'),
    }),
    line('d', {
      createdAt: at('2026-12-05T08:00:00.000Z'),
      lastLoginAt: at('2026-12-22T08:00:00.000Z'),
    }),
  ];

  it('opens on the newest account, equal ones in code order', () => {
    expect(names(lines, {})).toEqual(['b', 'd', 'c', 'a']);
  });

  it('narrows by the account, by the punch, and by both together', () => {
    expect(names(lines, { account: 'notActivated' })).toEqual(['b']);
    expect(names(lines, { punch: 'punched' })).toEqual(['a']);
    expect(names(lines, { account: 'activated', punch: 'notPunched' })).toEqual(['d', 'c']);
  });

  it('keeps whoever has no date last, whichever way the column runs', () => {
    expect(names(lines, { sortBy: 'lastLoginAt', sortDir: 'asc' })).toEqual(['c', 'd', 'a', 'b']);
    expect(names(lines, { sortBy: 'lastLoginAt', sortDir: 'desc' })).toEqual(['d', 'c', 'a', 'b']);
    expect(names(lines, { sortBy: 'punchedAt', sortDir: 'asc' })[0]).toBe('a');
  });

  it('lists whoever has no login with the rest, and after them by any date of a login', () => {
    const all = [without('0', PUNCHED), ...lines, without('z')];
    expect(names(all, {})).toEqual(['b', 'd', 'c', 'a', '0', 'z']);
    expect(names(all, { sortBy: 'activatedAt', sortDir: 'asc' }).slice(-1)).toEqual(['z']);
    expect(names(all, { account: 'noAccount' })).toEqual(['0', 'z']);
    expect(names(all, { account: 'noAccount', punch: 'punched' })).toEqual(['0']);
    // «Not activated» is of a login that exists.
    expect(names(all, { account: 'notActivated' })).toEqual(['b']);
  });

  it('orders by the employee code both ways', () => {
    expect(names(lines, { sortBy: 'employee', sortDir: 'asc' })).toEqual(['a', 'b', 'c', 'd']);
    expect(names(lines, { sortBy: 'employee', sortDir: 'desc' })).toEqual(['d', 'c', 'b', 'a']);
  });

  it('cuts the page after narrowing and says how many there are in all', () => {
    const page = pageOfAccounts(lines, ask({ account: 'activated', page: 2, pageSize: 2 }));
    expect(page.lines.map((l) => l.employee)).toEqual(['a']);
    expect(page.meta).toEqual({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 });
  });
});

describe('the query', () => {
  it('refuses a filter it does not know, rather than ignoring it', () => {
    for (const bad of [
      { account: 'locked' },
      { punch: 'late' },
      { day: '24/12/2026' },
      { sortBy: 'passwordHash' },
      { surprise: '1' },
    ]) {
      expect(ListEmployeeAccountsQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });
});
