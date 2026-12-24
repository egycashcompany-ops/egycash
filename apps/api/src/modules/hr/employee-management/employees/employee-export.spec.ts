import { describe, expect, it } from 'vitest';
import { type EmployeeDoc } from './employee.model';
import { sortForExport } from './employee-export';

const doc = (code: string, hired: string, cards?: number): EmployeeDoc =>
  ({
    code,
    hiredAt: new Date(`${hired}T00:00:00.000Z`),
    createdAt: new Date(`${hired}T08:00:00.000Z`),
    ...(cards === undefined ? {} : { idCard: { receivedCount: cards } }),
  }) as unknown as EmployeeDoc;

// The repository hands the rows over in code order.
const PEOPLE = [
  doc('9910001', '2024-05-01', 2),
  doc('9910002', '2020-01-01'),
  doc('9910003', '2024-05-01', 1),
];
const codes = (docs: readonly EmployeeDoc[]): string[] => docs.map((d) => d.code);

describe('sortForExport: the file opens in the screen’s order', () => {
  it('sorts by hire date both ways, a tie in code order', () => {
    expect(codes(sortForExport(PEOPLE, 'hiredAt', 'asc'))).toEqual([
      '9910002',
      '9910001',
      '9910003',
    ]);
    expect(codes(sortForExport(PEOPLE, 'hiredAt', 'desc'))).toEqual([
      '9910001',
      '9910003',
      '9910002',
    ]);
  });

  it('sorts by code both ways', () => {
    expect(codes(sortForExport(PEOPLE, 'code', 'asc'))).toEqual(['9910001', '9910002', '9910003']);
    expect(codes(sortForExport(PEOPLE, 'code', 'desc'))).toEqual(['9910003', '9910002', '9910001']);
  });

  it('counts a record with no ID card as none received', () => {
    expect(codes(sortForExport(PEOPLE, 'idCard.receivedCount', 'desc'))).toEqual([
      '9910001',
      '9910003',
      '9910002',
    ]);
  });

  it('falls back to the newest record for a sort it does not know, as the list does', () => {
    expect(codes(sortForExport(PEOPLE, 'nope', 'desc'))).toEqual(
      codes(sortForExport(PEOPLE, 'createdAt', 'desc')),
    );
  });

  it('leaves the list it was given alone', () => {
    sortForExport(PEOPLE, 'code', 'desc');
    expect(codes(PEOPLE)).toEqual(['9910001', '9910002', '9910003']);
  });
});
