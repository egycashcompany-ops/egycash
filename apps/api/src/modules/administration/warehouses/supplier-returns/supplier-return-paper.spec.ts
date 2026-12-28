// The return's paper (P5 plan §8.1), pure: what «مرتجع مشتريات» says, all of it from what the return stored;
// the names it lacks; and what is never on it: a price, whether a line moved stock, and what its order got
// back.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';
import { supplierReturnPaper } from './supplier-return-paper';

const PEN = { ar: 'قلم جاف', en: 'Pen' };
const PIECE = { ar: 'قطعة', en: 'Piece' };
const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: PEN,
  unitName: PIECE,
  qty: 3,
  reasonCode: 'other',
  reason: 'لون مختلف',
  notes: 'تراجع مع المورد',
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
/** A posted return; what the paper reads of it, and beside it what it must not say. */
const supplierReturn = (over: object = {}): AdministrationSupplierReturnDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'SRN-2026-000002',
    businessDate: new Date('2026-12-26T00:00:00.000Z'),
    status: 'posted',
    warehouse: {
      code: 'WH-01',
      name: { ar: 'المخزن الرئيسي', en: 'Main store' },
      branchName: null,
    },
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    goodsReceiptNumber: 'GRN-2026-000012',
    purchaseOrderNumber: 'PO-2026-000004',
    supplier: {
      code: 'SUP-00001',
      name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      taxNumber: '100-200-300',
      commercialRegistry: '4455',
      address: '12 شارع النيل',
    },
    currency: 'EGP',
    notes: 'يستلمها المندوب',
    lines: [line(), line({ itemCode: 'ITM-00002', qty: 1, reasonCode: 'damaged', reason: null })],
    gaveBack: false,
    postedByName: 'منى تجريبي',
    keeperName: 'سالم تجريبي',
    ...over,
  }) as unknown as AdministrationSupplierReturnDoc;

it('is the return as it stored it: of which receipt and order, to whom, from which store, and why each line went back', () => {
  expect(supplierReturnPaper(supplierReturn())).toEqual({
    number: 'SRN-2026-000002',
    businessDate: '2026-12-26',
    goodsReceiptNumber: 'GRN-2026-000012',
    purchaseOrderNumber: 'PO-2026-000004',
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
        qty: 3,
        reasonCode: 'other',
        reason: 'لون مختلف',
      },
      {
        itemCode: 'ITM-00002',
        itemName: PEN,
        unitName: PIECE,
        qty: 1,
        reasonCode: 'damaged',
        reason: null,
      },
    ],
    notes: 'يستلمها المندوب',
    keeperName: 'سالم تجريبي',
    postedByName: 'منى تجريبي',
  });
});

describe('what it does not say', () => {
  it('is any price, a movement, what the order got back, or the note of a line', () => {
    const said = JSON.stringify(supplierReturnPaper(supplierReturn()));
    expect(said).not.toMatch(/"\w*(?:price|amount|currency|total|value|moved|gave)\w*":/i);
    for (const kept of ['18550', '185.5', 'EGP', 'تراجع مع المورد', '100-200-300']) {
      expect(said, kept).not.toContain(kept);
    }
  });

  it('is a keeper of a store nobody kept, or a unit no longer on file: each is left empty', () => {
    // An absent unit is stored as nothing at all.
    const paper = supplierReturnPaper(
      supplierReturn({ keeperName: null, lines: [line({ unitName: undefined })] }),
    );
    expect([paper.keeperName, paper.postedByName]).toEqual([null, 'منى تجريبي']);
    expect(paper.lines[0]?.unitName).toBeNull();
  });
});
