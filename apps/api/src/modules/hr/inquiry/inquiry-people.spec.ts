// Which records are one person: by the application an employee was made from, or a national ID.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { peopleAmong } from './inquiry-people';

const id = (n: number): Types.ObjectId => new Types.ObjectId(String(n).padStart(24, '0'));
const applicant = (n: number, nationalId: string | null = null) => ({ _id: id(n), nationalId });
const employee = (n: number, applied: number | null, nationalId: string | null = null) => ({
  _id: id(n),
  applicantId: applied === null ? null : id(applied),
  personal: { nationalId },
});
const groups = (...args: Parameters<typeof peopleAmong>): number[][] =>
  peopleAmong(...args)
    .map((one) => [...one.records].map(Number).sort((a, b) => a - b))
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));

describe('one person', () => {
  it('is an application and the employee made from it', () => {
    expect(groups([applicant(1), applicant(2)], [employee(9, 1)])).toEqual([[1, 9], [2]]);
  });

  it('is every record carrying one national ID', () => {
    expect(groups([applicant(1, 'x'), applicant(2, 'x')], [employee(9, null, 'x')])).toEqual([
      [1, 2, 9],
    ]);
  });

  it('is two people’s records once a third joins them, whatever order they come in', () => {
    const joined = [[1, 2, 9]];
    expect(groups([applicant(1), applicant(2, 'x')], [employee(9, 1, 'x')])).toEqual(joined);
    expect(groups([applicant(2, 'x'), applicant(1)], [employee(9, 1, 'x')])).toEqual(joined);
  });

  it('is nobody else for having no national ID', () => {
    expect(groups([applicant(1), applicant(2, '')], [employee(9, null)])).toEqual([[1], [2], [9]]);
  });
});
