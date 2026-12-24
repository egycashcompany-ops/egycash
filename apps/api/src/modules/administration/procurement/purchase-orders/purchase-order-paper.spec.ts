// An order's paper (P4 plan §8.3), pure: what «أمر شراء» says, all of it from what the order stored;
// which marks it carries at each status (its number of print, its status, the day it was cancelled);
// the rungs it names, only those somebody approved; what a cancelled quantity came to, beside totals
// that stay as approved; and what is never on it: a request's number, a requester, a word of anyone's.
import type { AdministrationSignatoryDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { purchaseOrderPaper } from './purchase-order-paper';

const SUPPLIER = '64a000000000000000000071';
const SIGNATORIES: AdministrationSignatoryDto[] = [
  { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
  { role: 'procurementManager', title: 'مدير المشتريات', name: 'مدير تجريبي' },
];
const DECIDED = new Date('2026-12-21T10:15:00.000Z');

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitName: { ar: 'رزمة', en: 'Ream' },
  qty: 5,
  unitPriceMinor: 5025,
  lineTotalMinor: 25_125,
  cancelledQty: 0,
  receivedQty: 0,
  deliveryWarehouse: {
    code: 'WH-01',
    name: { ar: 'المخزن الرئيسي', en: 'Main store' },
    branchName: { ar: 'فرع أ', en: 'Branch A' },
  },
  notes: 'يسلم صباحًا',
  sources: [{ purchaseRequestNumber: 'PR-2026-000004', qty: 5 }],
  ...over,
});
const rung = (over: object = {}) => ({
  stepIndex: 0,
  outcome: 'approved',
  deciderUserId: new Types.ObjectId(),
  decidedAt: DECIDED,
  comment: 'موافق على السعر',
  overriddenWith: null,
  stepLabel: { ar: 'مدير المشتريات', en: 'Procurement manager' },
  deciderName: 'سالم تجريبي',
  ...over,
});
/** An approved order; what the paper reads of it, and beside it what it must not say. */
const order = (over: object = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(),
    number: 'PO-2026-000001',
    businessDate: new Date('2026-12-20T00:00:00.000Z'),
    status: 'approved',
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    rfqNumber: 'RFQ-2026-000003',
    supplierQuoteRef: 'ع-118',
    supplierId: new Types.ObjectId(SUPPLIER),
    supplier: {
      code: 'SUP-00001',
      name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      taxNumber: '100-200-300',
      commercialRegistry: '4455',
      address: '12 شارع النيل',
    },
    lines: [line()],
    currency: 'EGP',
    totalMinor: 25_125,
    adjustmentMinor: -125,
    adjustmentNote: 'خصم الكمية',
    taxMinor: 3500,
    finalTotalMinor: 28_500,
    expectedDeliveryAt: new Date('2027-01-15T00:00:00.000Z'),
    deliveryTerms: 'خلال أسبوع',
    paymentTerms: 'بعد الاستلام',
    notes: 'التسليم بالمخزن',
    expiredOfferNote: 'المورد ما زال على سعره',
    approvalSteps: [rung()],
    cancelledAt: null,
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

describe('what the paper says', () => {
  it('is the order as it stored it: the supplier’s identity, the lines with their stores, the money, the terms', () => {
    expect(purchaseOrderPaper(order(), SIGNATORIES, 1)).toEqual({
      number: 'PO-2026-000001',
      businessDate: '2026-12-20',
      status: 'approved',
      printNumber: 1,
      rfqNumber: 'RFQ-2026-000003',
      supplierQuoteRef: 'ع-118',
      supplier: {
        supplierId: SUPPLIER,
        code: 'SUP-00001',
        name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
        taxNumber: '100-200-300',
        commercialRegistry: '4455',
        address: '12 شارع النيل',
      },
      lines: [
        {
          itemCode: 'ITM-00001',
          itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
          unitName: { ar: 'رزمة', en: 'Ream' },
          qty: 5,
          unitPrice: 50.25,
          lineTotal: 251.25,
          cancelledQty: 0,
          warehouse: {
            code: 'WH-01',
            name: { ar: 'المخزن الرئيسي', en: 'Main store' },
            branchName: { ar: 'فرع أ', en: 'Branch A' },
          },
        },
      ],
      currency: 'EGP',
      netTotal: 251.25,
      adjustment: -1.25,
      adjustmentNote: 'خصم الكمية',
      tax: 35,
      finalTotal: 285,
      cancelledTotal: 0,
      expectedDeliveryAt: '2027-01-15',
      deliveryTerms: 'خلال أسبوع',
      paymentTerms: 'بعد الاستلام',
      notes: 'التسليم بالمخزن',
      approvals: [
        {
          stepLabel: { ar: 'مدير المشتريات', en: 'Procurement manager' },
          deciderName: 'سالم تجريبي',
          decidedAt: DECIDED.toISOString(),
        },
      ],
      signatories: SIGNATORIES,
      cancelledAt: null,
    });
  });

  it('says nothing meant for the company alone: no request, no approver’s word, no reason, no line’s note', () => {
    const said = JSON.stringify(
      purchaseOrderPaper(
        order({
          status: 'cancelled',
          cancelledAt: DECIDED,
          cancelReason: 'وجدنا سعرًا أقل',
        }),
        SIGNATORIES,
        3,
      ),
    );
    for (const kept of ['PR-2026', 'موافق على السعر', 'ما زال على سعره', 'سعرًا أقل', 'صباحًا']) {
      expect(said, kept).not.toContain(kept);
    }
  });
});

describe('its marks (P4 plan §8.3)', () => {
  const marks = (over: object, printNumber: number | null) => {
    const {
      status,
      number,
      printNumber: print,
      cancelledAt,
    } = purchaseOrderPaper(order(over), SIGNATORIES, printNumber);
    return [status, number, print, cancelledAt];
  };

  it('a draft’s preview has no number of either kind, and may have no date, store or term yet', () => {
    const paper = purchaseOrderPaper(
      order({
        status: 'draft',
        number: null,
        businessDate: null,
        expectedDeliveryAt: null,
        deliveryTerms: null,
        paymentTerms: null,
        notes: null,
        supplierQuoteRef: null,
        approvalSteps: [],
        lines: [line({ deliveryWarehouse: null, unitName: undefined })],
      }),
      SIGNATORIES,
      null,
    );
    expect(paper).toMatchObject({
      number: null,
      businessDate: null,
      status: 'draft',
      printNumber: null,
      expectedDeliveryAt: null,
      approvals: [],
      signatories: SIGNATORIES,
    });
    expect(paper.lines[0]).toMatchObject({ unitName: null, warehouse: null });
  });

  it('a waiting order’s preview keeps its number, an original is print 1, and a cancelled one says when', () => {
    expect(marks({ status: 'pendingApproval' }, null)).toEqual([
      'pendingApproval',
      'PO-2026-000001',
      null,
      null,
    ]);
    expect(marks({}, 1)).toEqual(['approved', 'PO-2026-000001', 1, null]);
    expect(marks({ status: 'closed' }, 4)).toEqual(['closed', 'PO-2026-000001', 4, null]);
    expect(marks({ status: 'cancelled', cancelledAt: DECIDED }, 2)).toEqual([
      'cancelled',
      'PO-2026-000001',
      2,
      DECIDED.toISOString(),
    ]);
  });
});

describe('who approved it', () => {
  it('names each rung somebody approved, in the chain’s order, and none that was passed over', () => {
    const paper = purchaseOrderPaper(
      order({
        approvalSteps: [
          rung({ stepIndex: 0, outcome: 'skipped', deciderName: null }),
          rung({ stepIndex: 1, stepLabel: null, deciderName: null }),
          rung({ stepIndex: 2, outcome: 'covered', deciderName: null }),
          rung({ stepIndex: 3, deciderName: 'منى تجريبي' }),
        ],
      }),
      SIGNATORIES,
      1,
    );
    expect(paper.approvals).toEqual([
      { stepLabel: null, deciderName: null, decidedAt: DECIDED.toISOString() },
      {
        stepLabel: { ar: 'مدير المشتريات', en: 'Procurement manager' },
        deciderName: 'منى تجريبي',
        decidedAt: DECIDED.toISOString(),
      },
    ]);
  });

  it('a preview names nobody of the round that waits but who already approved', () => {
    const waits = order({
      status: 'pendingApproval',
      approvalSteps: [rung(), rung({ stepIndex: 1, outcome: 'rejected' })],
    });
    expect(purchaseOrderPaper(waits, SIGNATORIES, null).approvals).toHaveLength(1);
  });
});

describe('a line’s warehouse', () => {
  it('prints without a branch where the order stored none: one sent before the name was kept', () => {
    const { code, name } = line().deliveryWarehouse;
    const paper = purchaseOrderPaper(
      order({ lines: [line({ deliveryWarehouse: { code, name } })] }),
      SIGNATORIES,
      1,
    );
    expect(paper.lines[0]?.warehouse).toEqual({ code, name, branchName: null });
  });
});

describe('what was cancelled of it since', () => {
  it('stands beside totals that stay as approved, at the order’s prices', () => {
    const paper = purchaseOrderPaper(
      order({
        status: 'issued',
        lines: [
          line({ cancelledQty: 2 }),
          line({ itemCode: 'ITM-00002', qty: 3, unitPriceMinor: 333, cancelledQty: 3 }),
        ],
      }),
      SIGNATORIES,
      2,
    );
    expect(paper.lines.map(({ qty, cancelledQty }) => [qty, cancelledQty])).toEqual([
      [5, 2],
      [3, 3],
    ]);
    // 2 × 50.25 + 3 × 3.33.
    expect(paper.cancelledTotal).toBe(110.49);
    expect([paper.netTotal, paper.finalTotal]).toEqual([251.25, 285]);
  });
});
