// The return's paper (P6 plan §8), pure: what «مرتجع صرف» says, all of it from what the return stored; the names
// it lacks; and what is never on it: an id, a price, and the note of a line.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationStockReturnDoc } from './stock-return.model';
import { stockReturnPaper } from './stock-return-paper';

const PEN = { ar: 'قلم جاف', en: 'Pen' };
const PIECE = { ar: 'قطعة', en: 'Piece' };
const ACCOUNTS = { ar: 'الحسابات', en: 'Accounts' };
const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  issueLineId: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: PEN,
  unitId: new Types.ObjectId(),
  unitName: PIECE,
  qty: 3,
  condition: 'good',
  reasonCode: 'other',
  reason: 'انتقل الموظف',
  notes: 'تراجع مع الإدارة',
  ...over,
});
/** A posted return; what the paper reads of it, and beside it what it must not say. */
const stockReturn = (over: object = {}): AdministrationStockReturnDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'RTN-2027-000002',
    businessDate: new Date('2027-01-02T00:00:00.000Z'),
    status: 'posted',
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: null,
    },
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    stockIssueId: new Types.ObjectId(),
    stockIssueNumber: 'ISS-2027-000012',
    department: { departmentId: new Types.ObjectId(), departmentName: ACCOUNTS },
    returnedByEmployeeId: new Types.ObjectId(),
    returnedByName: 'هالة عادل',
    returnedBy: { employeeCode: 'E-7', departmentId: new Types.ObjectId() },
    notes: 'أُعيدت في علبة واحدة',
    lines: [
      line(),
      line({
        itemCode: 'ITM-00002',
        qty: 1,
        condition: 'damaged',
        reasonCode: 'defective',
        reason: null,
      }),
    ],
    postedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    ...over,
  }) as unknown as AdministrationStockReturnDoc;

it('is the return as it stored it: of which issue and department, into which store, who brought it, and in what condition and why each line came', () => {
  expect(stockReturnPaper(stockReturn())).toEqual({
    number: 'RTN-2027-000002',
    businessDate: '2027-01-02',
    stockIssueNumber: 'ISS-2027-000012',
    departmentName: ACCOUNTS,
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: { ar: 'فرع أ', en: 'Branch A' },
    },
    returnedByName: 'هالة عادل',
    lines: [
      {
        itemCode: 'ITM-00001',
        itemName: PEN,
        unitName: PIECE,
        qty: 3,
        condition: 'good',
        reasonCode: 'other',
        reason: 'انتقل الموظف',
      },
      {
        itemCode: 'ITM-00002',
        itemName: PEN,
        unitName: PIECE,
        qty: 1,
        condition: 'damaged',
        reasonCode: 'defective',
        reason: null,
      },
    ],
    notes: 'أُعيدت في علبة واحدة',
    keeperName: 'سالم تجريبي',
    postedByName: 'منى تجريبي',
  });
});

describe('what it does not say', () => {
  it('is any id, any price, or the note of a line', () => {
    const said = JSON.stringify(stockReturnPaper(stockReturn()));
    expect(said).not.toMatch(/"\w*(?:Id|price|amount|currency|value)\w*":/i);
    expect(said).not.toMatch(/[0-9a-f]{24}/);
    expect(said).not.toContain('تراجع مع الإدارة');
  });

  it('is a keeper of a store nobody kept, or a name no longer on file: each is left empty', () => {
    // An absent name is stored as nothing at all.
    const paper = stockReturnPaper(
      stockReturn({
        keeperName: null,
        department: { departmentId: null },
        lines: [line({ unitName: undefined })],
      }),
    );
    expect([paper.keeperName, paper.departmentName, paper.postedByName]).toEqual([
      null,
      null,
      'منى تجريبي',
    ]);
    expect(paper.lines[0]?.unitName).toBeNull();
  });
});
