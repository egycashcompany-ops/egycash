// The receipt's paper (P5 plan §8.1), pure: what «إذن استلام» says, all of it from what the receipt stored;
// what a draft's preview leaves empty; the names it lacks; and what is never on it: a price, which the
// receipt itself holds, whether a line moved stock, and a word meant for the company alone.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { goodsReceiptPaper } from './goods-receipt-paper';

const PEN = { ar: 'قلم جاف', en: 'Pen' };
const PIECE = { ar: 'قطعة', en: 'Piece' };
const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: PEN,
  unitName: PIECE,
  qty: 7,
  acceptedQty: 5,
  rejectedQty: 2,
  reasonCode: 'other',
  reason: 'علب مفتوحة',
  notes: 'تراجع مع المورد',
  returnedQty: 1,
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
/** A posted receipt; what the paper reads of it, and beside it what it must not say. */
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'GRN-2026-000012',
    businessDate: new Date('2026-12-26T00:00:00.000Z'),
    status: 'posted',
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: null,
    },
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    purchaseOrderNumber: 'PO-2026-000004',
    supplier: {
      code: 'SUP-00001',
      name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      taxNumber: '100-200-300',
      commercialRegistry: '4455',
      address: '12 شارع النيل',
    },
    currency: 'EGP',
    deliveryNoteNo: '4471/ب',
    notes: 'وصلت على دفعتين',
    lines: [
      line(),
      line({
        itemCode: 'ITM-00002',
        acceptedQty: 7,
        rejectedQty: 0,
        reasonCode: null,
        reason: null,
      }),
      // Refused whole: it came, so the paper says it.
      line({
        itemCode: 'ITM-00003',
        acceptedQty: 0,
        rejectedQty: 7,
        reasonCode: 'damaged',
        reason: null,
      }),
    ],
    postedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    printCount: 4,
    lastPrintedAt: new Date('2026-12-27T09:00:00.000Z'),
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;

const PAPER = {
  number: 'GRN-2026-000012',
  businessDate: '2026-12-26',
  status: 'posted',
  // The number it is handed, not the count that the receipt has come to since.
  printNumber: 3,
  purchaseOrderNumber: 'PO-2026-000004',
  deliveryNoteNo: '4471/ب',
  supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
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
      deliveredQty: 7,
      acceptedQty: 5,
      rejectedQty: 2,
      reasonCode: 'other',
      reason: 'علب مفتوحة',
    },
    {
      itemCode: 'ITM-00002',
      itemName: PEN,
      unitName: PIECE,
      deliveredQty: 7,
      acceptedQty: 7,
      rejectedQty: 0,
      reasonCode: null,
      reason: null,
    },
    {
      itemCode: 'ITM-00003',
      itemName: PEN,
      unitName: PIECE,
      deliveredQty: 7,
      acceptedQty: 0,
      rejectedQty: 7,
      reasonCode: 'damaged',
      reason: null,
    },
  ],
  notes: 'وصلت على دفعتين',
  keeperName: 'سالم تجريبي',
  postedByName: 'منى تجريبي',
};

describe('what the paper says', () => {
  it('is the receipt as it stored it: whose goods, of which order, into which store of which branch, and what came of each line', () => {
    expect(goodsReceiptPaper(receipt(), 3)).toEqual(PAPER);
  });

  it('is no price, no movement and no word of a line: whoever signs it sees what the keeper sees (§9.3)', () => {
    const said = JSON.stringify(goodsReceiptPaper(receipt(), 1));
    expect(said).not.toMatch(/"\w*(?:price|amount|currency|total|value|moved|returned)\w*":/i);
    for (const kept of ['18550', '185.5', 'EGP', 'تراجع مع المورد', '100-200-300']) {
      expect(said, kept).not.toContain(kept);
    }
  });
});

describe('what it has nothing to say of', () => {
  it('a draft’s preview has no number of either kind, no day and no name, and may not say yet why goods were refused', () => {
    const draft = receipt({
      number: null,
      businessDate: null,
      status: 'draft',
      deliveryNoteNo: null,
      notes: null,
      lines: [line({ reasonCode: null, reason: null })],
      postedByName: null,
      keeperName: null,
      printCount: 0,
      lastPrintedAt: null,
    });
    expect(goodsReceiptPaper(draft, null)).toEqual({
      ...PAPER,
      number: null,
      businessDate: null,
      status: 'draft',
      printNumber: null,
      deliveryNoteNo: null,
      lines: [{ ...PAPER.lines[0], reasonCode: null, reason: null }],
      notes: null,
      keeperName: null,
      postedByName: null,
    });
  });

  it('a store nobody kept, and a unit no longer on file, are left empty', () => {
    // An absent unit is stored as nothing at all.
    const paper = goodsReceiptPaper(
      receipt({ keeperName: null, lines: [line({ unitName: undefined })] }),
      1,
    );
    expect([paper.keeperName, paper.postedByName]).toEqual([null, 'منى تجريبي']);
    expect(paper.lines[0]?.unitName).toBeNull();
  });
});
