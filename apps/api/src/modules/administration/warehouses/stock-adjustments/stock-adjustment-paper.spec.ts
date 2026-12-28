// The adjustment's paper (P5 plan §8.1), pure: what «تسوية مخزنية» says, all of it from what the adjustment
// stored; whose approval it names, of the round it stands in alone; the names it lacks; and what is never
// on it: a figure of what the store holds, or an approver's word.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';
import { stockAdjustmentPaper } from './stock-adjustment-paper';

const PEN = { ar: 'قلم جاف', en: 'Pen' };
const PIECE = { ar: 'قطعة', en: 'Piece' };
const DECIDED = new Date('2026-12-21T10:15:00.000Z');
const MANAGER = { ar: 'مدير الشئون الإدارية', en: 'Affairs manager' };

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  kind: 'decrease',
  itemCode: 'ITM-00001',
  itemName: PEN,
  unitName: PIECE,
  qty: 4,
  reasonCode: 'other',
  reason: 'بلل من المطر',
  notes: 'صورة مرفقة',
  ...over,
});
const step = (over: object = {}) => ({
  stepIndex: 0,
  outcome: 'approved',
  deciderUserId: new Types.ObjectId(),
  decidedAt: DECIDED,
  comment: 'راجعت الجرد',
  overriddenWith: null,
  stepLabel: MANAGER,
  deciderName: 'هالة تجريبي',
  ...over,
});
/** A posted adjustment that was returned once; what the paper reads of it, and what it must not say. */
const adjustment = (over: object = {}): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'ADJ-2026-000005',
    businessDate: new Date('2026-12-20T00:00:00.000Z'),
    status: 'posted',
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: null,
    },
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    notes: 'بعد جرد الشهر',
    lines: [line(), line({ kind: 'increase', qty: 1, reasonCode: 'countSurplus', reason: null })],
    approvalSteps: [step()],
    approvalRounds: [{ steps: [step({ deciderName: 'من الجولة السابقة' })], endedBy: 'returned' }],
    submittedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    returnReason: 'أعيدوا العد',
    ...over,
  }) as unknown as AdministrationStockAdjustmentDoc;

describe('what the paper says', () => {
  it('is the adjustment as it stored it: which store, how much of each item goes which way and why, and who approved it', () => {
    expect(stockAdjustmentPaper(adjustment())).toEqual({
      number: 'ADJ-2026-000005',
      businessDate: '2026-12-20',
      status: 'posted',
      warehouse: {
        code: 'WH-01',
        name: { ar: 'المخزن الرئيسي', en: 'Main store' },
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      lines: [
        {
          itemCode: 'ITM-00001',
          itemName: PEN,
          unitName: PIECE,
          kind: 'decrease',
          qty: 4,
          reasonCode: 'other',
          reason: 'بلل من المطر',
        },
        {
          itemCode: 'ITM-00001',
          itemName: PEN,
          unitName: PIECE,
          kind: 'increase',
          qty: 1,
          reasonCode: 'countSurplus',
          reason: null,
        },
      ],
      notes: 'بعد جرد الشهر',
      // Of the round it was approved in: what an earlier one approved was of other lines.
      approvals: [
        { stepLabel: MANAGER, deciderName: 'هالة تجريبي', decidedAt: DECIDED.toISOString() },
      ],
      keeperName: 'سالم تجريبي',
      submittedByName: 'منى تجريبي',
    });
  });

  it('is no price, no figure of the store, and no word of an approver’s or of a line', () => {
    const said = JSON.stringify(stockAdjustmentPaper(adjustment()));
    expect(said).not.toMatch(/"\w*(?:price|amount|currency|total|value|onHand)\w*":/i);
    for (const kept of ['راجعت الجرد', 'أعيدوا العد', 'صورة مرفقة', 'الجولة السابقة']) {
      expect(said, kept).not.toContain(kept);
    }
  });
});

describe('who approved it', () => {
  it('is nobody yet while it waits, or whoever has already, and never a step that was passed over', () => {
    const approvals = (approvalSteps: object[]) =>
      stockAdjustmentPaper(adjustment({ status: 'pendingApproval', approvalSteps })).approvals;
    expect(approvals([])).toEqual([]);
    const passed = step({ outcome: 'skipped', deciderName: null });
    expect(approvals([passed, step({ stepIndex: 1 })])).toEqual([
      { stepLabel: MANAGER, deciderName: 'هالة تجريبي', decidedAt: DECIDED.toISOString() },
    ]);
  });
});

it('leaves a store nobody kept, and a unit no longer on file, empty', () => {
  // An absent unit is stored as nothing at all.
  const paper = stockAdjustmentPaper(
    adjustment({ keeperName: null, lines: [line({ unitName: undefined })] }),
  );
  expect([paper.keeperName, paper.submittedByName]).toEqual([null, 'منى تجريبي']);
  expect(paper.lines[0]?.unitName).toBeNull();
});
