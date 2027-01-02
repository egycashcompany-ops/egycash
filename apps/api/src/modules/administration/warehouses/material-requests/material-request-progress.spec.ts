// How much of a material request was issued (P6 plan §5, §6.1), as its lines say it, over every way they can
// stand: nothing, some or all of what is still asked for, whatever was cancelled of it. No database.
import { ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES } from '@ecms/contracts';
import { expect, it } from 'vitest';
import { issueStatusOf } from './material-request-progress';

const line = (qty: number, issuedQty: number, cancelledQty = 0) => ({
  qty,
  issuedQty,
  cancelledQty,
});

it('reads nothing, some, or all of what its lines still ask for', () => {
  const told = [
    issueStatusOf([line(5, 0), line(2, 0)]),
    issueStatusOf([line(5, 1), line(2, 0)]),
    // One line whole, and the other not begun, is some.
    issueStatusOf([line(5, 5), line(2, 0)]),
    issueStatusOf([line(5, 5), line(2, 2)]),
  ];
  expect(told).toEqual(['notIssued', 'partiallyIssued', 'partiallyIssued', 'fullyIssued']);
  expect([...new Set(told)].sort()).toEqual(
    [...ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES].sort(),
  );
});

it('asks nothing more of what was cancelled of a line', () => {
  expect(issueStatusOf([line(5, 3, 2), line(2, 0, 2)])).toBe('fullyIssued');
  expect(issueStatusOf([line(5, 3, 1), line(2, 0, 2)])).toBe('partiallyIssued');
  expect(issueStatusOf([line(5, 0, 1)])).toBe('notIssued');
});
