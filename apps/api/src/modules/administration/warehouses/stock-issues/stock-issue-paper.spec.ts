// The issue's paper (P6 plan §8), pure: what «إذن صرف» says, all of it from what the issue stored; what a
// draft's preview leaves empty; the names it lacks; and what is never on it: an id, a price, and what came back
// of a line.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationStockIssueDoc } from './stock-issue.model';
import { stockIssuePaper } from './stock-issue-paper';

const PEN = { ar: 'قلم جاف', en: 'Pen' };
const PIECE = { ar: 'قطعة', en: 'Piece' };
const ACCOUNTS = { ar: 'الحسابات', en: 'Accounts' };
const SALES = { ar: 'المبيعات', en: 'Sales' };
const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  mrLineId: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: PEN,
  unitId: new Types.ObjectId(),
  unitName: PIECE,
  qty: 7,
  returnedQty: 2,
  notes: 'لون أزرق',
  ...over,
});
/** A posted issue; what the paper reads of it, and beside it what it must not say. */
const stockIssue = (over: object = {}): AdministrationStockIssueDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'ISS-2027-000012',
    businessDate: new Date('2027-01-02T00:00:00.000Z'),
    status: 'posted',
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: null,
    },
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    materialRequestId: new Types.ObjectId(),
    materialRequestNumber: 'MR-2026-000004',
    department: { departmentId: new Types.ObjectId(), departmentName: ACCOUNTS },
    recipientEmployeeId: new Types.ObjectId(),
    recipientName: 'هالة عادل',
    recipient: {
      employeeCode: 'E-7',
      jobTitle: { ar: 'كاتب', en: 'Clerk' },
      departmentId: new Types.ObjectId(),
      // Whoever takes the goods may work in another department than the one that asked.
      departmentName: SALES,
    },
    notes: 'تسليم بالدور الثاني',
    lines: [line(), line({ itemCode: 'ITM-00002', qty: 1, notes: null })],
    postedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    printCount: 4,
    lastPrintedAt: new Date('2027-01-02T09:00:00.000Z'),
    ...over,
  }) as unknown as AdministrationStockIssueDoc;

const PAPER = {
  number: 'ISS-2027-000012',
  businessDate: '2027-01-02',
  status: 'posted',
  // The number it is handed, not the count that the issue has come to since.
  printNumber: 3,
  materialRequestNumber: 'MR-2026-000004',
  departmentName: ACCOUNTS,
  warehouse: {
    code: 'WH-01',
    name: { ar: 'المخزن الرئيسي', en: 'Main store' },
    branchName: { ar: 'فرع أ', en: 'Branch A' },
  },
  recipientName: 'هالة عادل',
  recipient: {
    employeeCode: 'E-7',
    jobTitle: { ar: 'كاتب', en: 'Clerk' },
    departmentName: SALES,
  },
  lines: [
    { itemCode: 'ITM-00001', itemName: PEN, unitName: PIECE, qty: 7, notes: 'لون أزرق' },
    { itemCode: 'ITM-00002', itemName: PEN, unitName: PIECE, qty: 1, notes: null },
  ],
  notes: 'تسليم بالدور الثاني',
  keeperName: 'سالم تجريبي',
  postedByName: 'منى تجريبي',
};

describe('what the paper says', () => {
  it('is the issue as it stored it: of which request and department, from which store of which branch, to whom, and what of each line', () => {
    expect(stockIssuePaper(stockIssue(), 3)).toEqual(PAPER);
  });

  it('is no id of anybody, no price, and nothing of what came back since', () => {
    const said = JSON.stringify(stockIssuePaper(stockIssue(), 1));
    expect(said).not.toMatch(/"\w*(?:Id|price|amount|currency|value|returned)\w*":/i);
    expect(said).not.toMatch(/[0-9a-f]{24}/);
  });
});

describe('what it has nothing to say of', () => {
  it('a draft’s preview has no number of either kind, no day, no keeper and nobody who posted it', () => {
    const draft = stockIssue({
      number: null,
      businessDate: null,
      status: 'draft',
      postedByName: null,
      keeperName: null,
      printCount: 0,
      lastPrintedAt: null,
    });
    expect(stockIssuePaper(draft, null)).toEqual({
      ...PAPER,
      number: null,
      businessDate: null,
      status: 'draft',
      printNumber: null,
      keeperName: null,
      postedByName: null,
    });
  });

  it('a store nobody kept, and the names that HR or the catalog no longer have, are left empty', () => {
    // An absent name is stored as nothing at all.
    const paper = stockIssuePaper(
      stockIssue({
        keeperName: null,
        department: { departmentId: null },
        recipient: {},
        lines: [line({ unitName: undefined })],
      }),
      1,
    );
    expect([paper.keeperName, paper.departmentName]).toEqual([null, null]);
    expect(paper.recipient).toEqual({ employeeCode: null, jobTitle: null, departmentName: null });
    expect(paper.lines[0]?.unitName).toBeNull();
  });
});
