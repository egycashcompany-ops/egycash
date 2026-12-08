// The period export's fold: the database hands back one count per (driver, «التمام»), and the
// sheet wants one line per driver — the total, the split, the most first, and the same order on
// every run.
import { describe, expect, it } from 'vitest';
import { foldDriverExtraGroups } from './driver-extra-summary';

const A = '64b000000000000000000001';
const B = '64b000000000000000000002';
const C = '64b000000000000000000003';
const ATM = '64c000000000000000000001';
const OPS = '64c000000000000000000002';
const STANDBY = '64c000000000000000000003';

describe('foldDriverExtraGroups', () => {
  it('is nothing at all over a period nobody worked an extra shift in', () => {
    expect(foldDriverExtraGroups([])).toEqual({ total: 0, rows: [] });
  });

  it('folds each driver’s duties into one line: the sum, and the split by «التمام»', () => {
    const folded = foldDriverExtraGroups([
      { employeeId: A, dutyId: ATM, count: 2 },
      { employeeId: B, dutyId: OPS, count: 1 },
      { employeeId: A, dutyId: STANDBY, count: 3 },
    ]);
    expect(folded.total).toBe(6);
    expect(folded.rows).toEqual([
      {
        employeeId: A,
        count: 5,
        byDuty: [
          { dutyId: STANDBY, count: 3 },
          { dutyId: ATM, count: 2 },
        ],
      },
      { employeeId: B, count: 1, byDuty: [{ dutyId: OPS, count: 1 }] },
    ]);
  });

  it('puts the most first, and breaks a tie by id — the same period exports the same order', () => {
    const groups = [
      { employeeId: C, dutyId: ATM, count: 1 },
      { employeeId: A, dutyId: OPS, count: 1 },
      { employeeId: B, dutyId: ATM, count: 4 },
      { employeeId: A, dutyId: ATM, count: 1 },
    ];
    const order = (rows: { employeeId: string }[]): string[] => rows.map((row) => row.employeeId);
    expect(order(foldDriverExtraGroups(groups).rows)).toEqual([B, A, C]);
    expect(
      order(foldDriverExtraGroups([...groups].reverse()).rows),
      'whatever order Mongo used',
    ).toEqual([B, A, C]);
    // A's two duties tie at one each: by id, ATM before OPS.
    expect(foldDriverExtraGroups(groups).rows[1]?.byDuty.map((duty) => duty.dutyId)).toEqual([
      ATM,
      OPS,
    ]);
  });

  it('adds up a pair the database split, rather than listing the duty twice', () => {
    // `$group` never hands back the same pair twice; the fold does not depend on that.
    const folded = foldDriverExtraGroups([
      { employeeId: A, dutyId: ATM, count: 2 },
      { employeeId: A, dutyId: ATM, count: 1 },
    ]);
    expect(folded.rows).toEqual([{ employeeId: A, count: 3, byDuty: [{ dutyId: ATM, count: 3 }] }]);
    expect(folded.total).toBe(3);
  });
});
