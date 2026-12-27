// A receipt's trail (P5 plan §10): the literal ref the realtime registry scans for; a `create` row of its
// facts, its lines summarized and no price among them; an `update` row of what an edit changed, and
// nothing at all — no row, no signal — for a save that changed none; an `update` row of a file linked or
// taken off; a `cancel` row; and after each row one `update` signal carrying the store's branch, which a
// branch's room hears and the audit row alone never reaches. The platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditGoodsReceiptAttachmentAdded,
  auditGoodsReceiptAttachmentRemoved,
  auditGoodsReceiptCancelled,
  auditGoodsReceiptCreated,
  auditGoodsReceiptEdited,
  goodsReceiptEntityRef,
  goodsReceiptSnapshot,
} = await import('./goods-receipt-audit');

const RECEIPT = '64a0000000000000000000d9';
const [BRANCH, BUYERS] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const PIECE = '64a0000000000000000000e1';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  poLineId: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 40,
  acceptedQty: 38,
  rejectedQty: 2,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  returnedQty: 0,
  unitPriceMinor: 18_550,
  movedStock: null,
  ...over,
});
const LINE_FACTS = {
  itemCode: 'ITM-00001',
  unitId: PIECE,
  qty: 40,
  acceptedQty: 38,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
};
/** The fields a receipt's trail reads, with those beside them that must never reach it. */
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: new Types.ObjectId(RECEIPT),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: new Types.ObjectId(BUYERS),
    supplier: { code: 'SUP-00001', name: { ar: 'النور', en: 'Al Nour' } },
    currency: 'EGP',
    deliveryNoteNo: '4471/ب',
    notes: null,
    lines: [line()],
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'goodsReceipt', entityId: RECEIPT },
  action: 'update',
  branchId: BRANCH,
};
/** Exactly one row, and its one signal, on the store's branch. */
const oneRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: SIGNAL.entityRef, action, changes }]);
  expect(mocks.publish.mock.calls).toEqual([
    [{ ...SIGNAL, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string }],
  ]);
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(goodsReceiptEntityRef(RECEIPT)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'goods-receipt-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'goodsReceipt',");
});

it('compares the receipt’s facts, its lines summarized: no name among them, and no price (§9.3)', () => {
  expect(goodsReceiptSnapshot(receipt())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    purchaseOrder: 'PO-2026-000004',
    deliveryNoteNo: '4471/ب',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds, with the store’s branch and never the buyer’s', async () => {
    await auditGoodsReceiptCreated(receipt({ notes: 'وصلت على دفعتين' }));
    oneRow('create', [
      { field: 'status', old: null, new: 'draft' },
      { field: 'branchId', old: null, new: BRANCH },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'purchaseOrder', old: null, new: 'PO-2026-000004' },
      { field: 'deliveryNoteNo', old: null, new: '4471/ب' },
      { field: 'notes', old: null, new: 'وصلت على دفعتين' },
      { field: 'lines', old: null, new: [LINE_FACTS] },
    ]);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = receipt();
    // The store was called otherwise by then: its own fact, not the receipt's.
    const refreshed = receipt({
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
    });
    await auditGoodsReceiptEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    await auditGoodsReceiptEdited(
      before,
      receipt({ deliveryNoteNo: null, lines: [line({ acceptedQty: 30, reasonCode: 'offSpec' })] }),
    );
    oneRow('update', [
      { field: 'deliveryNoteNo', old: '4471/ب', new: null },
      {
        field: 'lines',
        old: [LINE_FACTS],
        new: [{ ...LINE_FACTS, acceptedQty: 30, reasonCode: 'offSpec' }],
      },
    ]);
  });

  it('a cancel says the status it left, and no reason', async () => {
    await auditGoodsReceiptCancelled(receipt(), receipt({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-delivery-documents', label: 'إذن التسليم' };
    const value = 'administration-delivery-documents:إذن التسليم';
    await auditGoodsReceiptAttachmentAdded(receipt(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.resetAllMocks();
    await auditGoodsReceiptAttachmentRemoved(receipt(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });
});
