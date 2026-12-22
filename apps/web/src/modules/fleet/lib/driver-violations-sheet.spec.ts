// The drivers' report: every fine, then one line per driver — and «مجهول» on neither. The total is
// what the listed fines add up to, whatever «الحالة» chose (rev 1.35).
import type { FleetViolationDto } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { driverSummaryLines, listedTotal, reportableFines } from './driver-violations-sheet';

const NAMES: Record<string, { name: string; code: string }> = {
  e1: { name: 'حسين فادي لؤي البدوي', code: '0920353' },
  e2: { name: 'مرعي شلبي محمود نوار', code: '0951771' },
};

const fine = (
  id: string,
  employee: string | null,
  amount: number,
  o: { bookName?: string | null; collected?: boolean } = {},
): FleetViolationDto =>
  ({
    id,
    kind: 'driver',
    vehicleId: 'v204',
    vehicleCode: '204',
    violationTypeId: 't1',
    amount,
    date: '2026-05-10T00:00:00.000Z',
    driverEmployeeId: employee,
    driverName: o.bookName ?? null,
    collected: o.collected ?? false,
  }) as unknown as FleetViolationDto;

const lines = (rows: FleetViolationDto[]) =>
  driverSummaryLines({
    rows,
    driverOf: (row) =>
      (row.driverEmployeeId === null ? undefined : NAMES[row.driverEmployeeId]?.name) ??
      row.driverName ??
      '',
    employeeCodeOf: (row) =>
      row.driverEmployeeId === null ? '' : (NAMES[row.driverEmployeeId]?.code ?? ''),
  });

describe('the drivers’ report', () => {
  it('leaves every «مجهول» fine off — named, or with no name at all', () => {
    const kept = reportableFines([
      fine('a', 'e1', 700),
      fine('b', null, 200, { bookName: 'مجهول' }),
      fine('c', null, 200, { bookName: ' مجهول ' }),
      fine('d', null, 200),
      fine('e', null, 300, { bookName: 'محمد الشحات' }),
    ]);
    expect(kept.map((row) => row.id)).toEqual(['a', 'e']);
  });

  it('puts each driver on ONE line with their EMPLOYEE code and their total', () => {
    expect(
      lines([
        fine('a', 'e1', 700),
        fine('b', 'e2', 700),
        fine('c', 'e1', 400),
        fine('d', 'e1', 700),
      ]),
    ).toEqual([
      { name: 'حسين فادي لؤي البدوي', code: '0920353', amount: 1800 },
      { name: 'مرعي شلبي محمود نوار', code: '0951771', amount: 700 },
    ]);
  });

  it('keeps a driver the old book named apart by that name, with no code', () => {
    expect(
      lines([
        fine('a', null, 200, { bookName: 'محمد الشحات' }),
        fine('b', null, 300, { bookName: 'لطفي فتحى' }),
        fine('c', null, 100, { bookName: 'محمد الشحات' }),
      ]),
    ).toEqual([
      { name: 'محمد الشحات', code: '', amount: 300 },
      { name: 'لطفي فتحى', code: '', amount: 300 },
    ]);
  });

  it('totals EVERY listed fine — collected and owed alike, not only what is still owed', () => {
    // «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا عاملها»: the filter decides which fines
    // are listed («الحالة» = الكل lists both), and the total is theirs.
    expect(listedTotal([fine('a', 'e1', 700), fine('b', 'e1', 400, { collected: true })])).toBe(
      1100,
    );
    expect(listedTotal([fine('b', 'e1', 400, { collected: true })]), 'محصّل only').toBe(400);
    expect(listedTotal([fine('a', 'e1', 700)]), 'غير محصّل only').toBe(700);
    expect(listedTotal([])).toBe(0);
  });

  it('adds in piastres — 0.1 + 0.2 is 0.30, and page 2 adds up to page 1 exactly', () => {
    const rows = [
      fine('a', 'e1', 0.1),
      fine('b', 'e2', 0.2, { collected: true }),
      fine('c', 'e1', 1234.55),
      fine('d', null, 99.99, { bookName: 'سائق من الدفتر' }),
    ];
    expect(listedTotal(rows)).toBe(1334.84);
    const summed = lines(rows).reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
    expect(summed / 100).toBe(listedTotal(rows));
    expect(lines(rows).map((line) => line.amount)).toEqual([1234.65, 0.2, 99.99]);
  });
});
