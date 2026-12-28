// The registry's whole coverage and the pure rules of the figures' read. The numbers themselves are
// `tests/integration/executive.spec.ts`'s, over a real database.
import { describe, expect, it } from 'vitest';
import { COMPANY_FIGURE_KEYS, companyFigure, type AttendanceDayStatus } from '@ecms/contracts';
import '../../index';
import { registeredCompanyFigureKeys } from '../../../platform/company-figures';
import { decisionDesks } from '../../../platform/approvals';
import { foldedReading } from '../../atm/company-figures';
import { attendanceByBranch } from '../../hr/company-figures';
import { deliveredByBranch, deliveredByDay } from '../../operations/company-figures';
import { periodWindows, toFigureDto } from './figures.service';

describe('the modules', () => {
  it('between them answer every figure there is', () => {
    expect([...registeredCompanyFigureKeys()].sort()).toEqual([...COMPANY_FIGURE_KEYS].sort());
  });

  it('put purchase requests, purchase orders, stock adjustments, leave requests, contracts and annexes on management’s desk', () => {
    expect(decisionDesks().map((desk) => desk.requestType)).toEqual(
      expect.arrayContaining([
        'administration.purchaseRequest',
        'administration.purchaseOrder',
        'administration.stockAdjustment',
        'hr.leave',
        'marketing.contract',
        'marketing.annex',
      ]),
    );
  });
});

describe('periodWindows', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  const days = (period: 'day' | 'week' | 'month') => {
    const { current, previous } = periodWindows(period, now);
    return [current.from, current.to, previous.from, previous.to];
  };
  it('ends today and compares with the equal span just before', () => {
    expect(days('day')).toEqual(['2026-12-23', '2026-12-23', '2026-12-22', '2026-12-22']);
    expect(days('week')).toEqual(['2026-12-17', '2026-12-23', '2026-12-10', '2026-12-16']);
    expect(days('month')).toEqual(['2026-11-24', '2026-12-23', '2026-10-25', '2026-11-23']);
  });
});

describe('toFigureDto', () => {
  const none = { readings: new Map(), unavailable: [] };
  it('blanks a guarded figure for a reader without the key, computed or not', () => {
    const held = {
      readings: new Map([
        [
          'vaultHeld' as const,
          {
            key: 'vaultHeld' as const,
            total: { value: 7, of: null },
            byBranch: null,
            money: [{ currency: 'جنيه', amount: 5_000 }],
            filedUnder: [],
          },
        ],
      ]),
      unavailable: [],
    };
    expect(toFigureDto('vaultHeld', held, none, false)).toMatchObject({
      state: 'hidden',
      total: { value: 0 },
      money: [],
    });
    expect(toFigureDto('vaultHeld', held, none, true)).toMatchObject({
      state: 'ready',
      money: [{ amount: 5_000 }],
    });
  });

  it('says so when a figure could not be computed', () => {
    expect(toFigureDto('attendance', none, none, true).state).toBe('unavailable');
    expect(companyFigure('attendance').timing).toBe('period');
  });
});

describe('the owners’ arithmetic', () => {
  it('counts deliveries out of what each car’s branch had to deliver', () => {
    expect(
      deliveredByBranch([
        { branchId: 'a', delivered: true },
        { branchId: 'a', delivered: false },
        { branchId: null, delivered: false },
      ]),
    ).toEqual([
      { branchId: 'a', value: 1, of: 2 },
      { branchId: null, value: 0, of: 1 },
    ]);
  });

  it('gives every day of the window, an empty one included', () => {
    const row = { branchId: 'a', hasVehicle: true, delivered: true };
    expect(
      deliveredByDay([{ ...row, day: '2026-12-21' }], { from: '2026-12-20', to: '2026-12-22' }),
    ).toEqual([
      { day: '2026-12-20', byBranch: [] },
      { day: '2026-12-21', byBranch: [{ branchId: 'a', value: 1 }] },
      { day: '2026-12-22', byBranch: [] },
    ]);
  });

  it('counts a linked ATM branch with the one it works as, and says which', () => {
    const reading = foldedReading(
      'atmReplenished',
      new Map([['october', 'mohandessin']]),
      [
        { id: 'october', count: 2 },
        { id: 'mohandessin', count: 1 },
      ],
      [{ id: 'october', count: 4 }],
    );
    expect(reading.byBranch).toEqual([{ branchId: 'mohandessin', value: 3, of: 4 }]);
    expect(reading.filedUnder).toEqual([{ branchId: 'october', into: 'mohandessin' }]);
  });

  it('measures attendance against who was due, not against everybody', () => {
    const count = (status: AttendanceDayStatus, n: number) => ({ branchId: 'a', status, count: n });
    expect(
      attendanceByBranch([
        count('present', 6),
        count('late', 2),
        count('absent', 1),
        count('pending', 1),
        count('weekend', 40),
        count('onLeave', 5),
      ]),
    ).toEqual([{ branchId: 'a', value: 8, of: 10 }]);
  });
});
