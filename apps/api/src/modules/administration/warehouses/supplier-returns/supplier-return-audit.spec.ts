// A return's trail (P5 plan §10): the literal ref the realtime registry scans for; a `create` row of its
// facts, its lines summarized and no price among them; an `update` row of what an edit changed, and
// nothing at all — no row, no signal — for a save that changed none; an `update` row of a file linked or
// taken off, and of the signed copy; a `return` row of a posting, with which requests got a line back
// where any did; a `cancel` row; and after each row one `update` signal carrying the store's branch, which a
// branch's room hears and the audit row alone never reaches. A draft tells neither its receipt nor its
// order of itself. The platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditSupplierReturnAttachmentAdded,
  auditSupplierReturnAttachmentRemoved,
  auditSupplierReturnCancelled,
  auditSupplierReturnCreated,
  auditSupplierReturnEdited,
  auditSupplierReturnPosted,
  auditSupplierReturnSignedCopy,
  supplierReturnEntityRef,
  supplierReturnSnapshot,
} = await import('./supplier-return-audit');

const RETURN = '64a0000000000000000000d9';
const [BRANCH, BUYERS] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const PIECE = '64a0000000000000000000e1';
/** Two lines of its receipt, which can be of one item: an order may buy it twice for one store. */
const [CAME, CAME_TOO] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  grnLineId: new Types.ObjectId(CAME),
  poLineId: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 3,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
const LINE_FACTS = {
  grnLineId: CAME,
  itemCode: 'ITM-00001',
  unitId: PIECE,
  qty: 3,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
};
/** The fields a return's trail reads, with those beside them that must never reach it. */
const supplierReturn = (over: object = {}): AdministrationSupplierReturnDoc =>
  ({
    _id: new Types.ObjectId(RETURN),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    goodsReceiptId: new Types.ObjectId(),
    goodsReceiptNumber: 'GRN-2026-000007',
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: new Types.ObjectId(BUYERS),
    supplier: { code: 'SUP-00001', name: { ar: 'النور', en: 'Al Nour' } },
    currency: 'EGP',
    notes: null,
    lines: [line()],
    ...over,
  }) as unknown as AdministrationSupplierReturnDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'supplierReturn', entityId: RETURN },
  action: 'update',
  branchId: BRANCH,
};
/** Exactly one row, and its one signal, on the store's branch and of no document but the return. */
const oneRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: SIGNAL.entityRef, action, changes }]);
  expect(mocks.publish.mock.calls).toEqual([
    [{ ...SIGNAL, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string }],
  ]);
  expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.publish.mock.invocationCallOrder[0] ?? 0,
  );
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(supplierReturnEntityRef(RETURN)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'supplier-return-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'supplierReturn',");
});

it('compares the return’s facts, its lines summarized: no name among them, and no price (§9.3)', () => {
  expect(supplierReturnSnapshot(supplierReturn())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    goodsReceipt: 'GRN-2026-000007',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds, with the store’s branch and never the buyer’s', async () => {
    await auditSupplierReturnCreated(supplierReturn({ notes: 'أُعيد مع مندوب المورد' }));
    oneRow('create', [
      { field: 'status', old: null, new: 'draft' },
      { field: 'branchId', old: null, new: BRANCH },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'goodsReceipt', old: null, new: 'GRN-2026-000007' },
      { field: 'notes', old: null, new: 'أُعيد مع مندوب المورد' },
      { field: 'lines', old: null, new: [LINE_FACTS] },
    ]);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = supplierReturn({ notes: 'للمراجعة' });
    // The store was called otherwise by then: its own fact, not the return's.
    const refreshed = supplierReturn({
      notes: 'للمراجعة',
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
    });
    await auditSupplierReturnEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    const changed = { qty: 2, reasonCode: 'other', reason: 'لون غير المتفق عليه', notes: 'الرف 2' };
    await auditSupplierReturnEdited(before, supplierReturn({ lines: [line(changed)] }));
    oneRow('update', [
      { field: 'notes', old: 'للمراجعة', new: null },
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, ...changed }] },
    ]);
  });

  it('an edit that names the receipt’s other line of the same item says which, all else as it was', async () => {
    const moved = line({ grnLineId: new Types.ObjectId(CAME_TOO) });
    await auditSupplierReturnEdited(supplierReturn(), supplierReturn({ lines: [moved] }));
    oneRow('update', [
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, grnLineId: CAME_TOO }] },
    ]);
  });

  describe('a posting', () => {
    const PAPER = new Types.ObjectId('64a0000000000000000000c1');
    const PAPER_TOO = new Types.ObjectId('64a0000000000000000000c2');
    const lines = [
      line({ poLineId: PAPER }),
      line({
        ...{ grnLineId: new Types.ObjectId(CAME_TOO), poLineId: PAPER_TOO, qty: 1 },
        ...{ reasonCode: 'other', reason: 'لون غير المتفق عليه' },
      }),
    ];
    const posted = (gaveBack: boolean) =>
      supplierReturn({ status: 'posted', number: 'SRN-2026-000001', gaveBack, lines });
    const draft = supplierReturn({ gaveBack: null, lines });
    const OF_IT = [
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: 'SRN-2026-000001' },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'goodsReceipt', old: null, new: 'GRN-2026-000007' },
    ];
    const [first, second] = [
      { grnLineId: CAME, itemCode: 'ITM-00001', qty: 3, reasonCode: 'damaged', reason: null },
      {
        ...{ grnLineId: CAME_TOO, itemCode: 'ITM-00001', qty: 1 },
        ...{ reasonCode: 'other', reason: 'لون غير المتفق عليه' },
      },
    ];
    type Source = Parameters<typeof auditSupplierReturnPosted>[2][number];
    const source = (over: Partial<Source>): Source => ({
      poLineId: String(PAPER),
      purchaseRequestId: '64a0000000000000000000d1',
      purchaseRequestNumber: 'PR-2026-000001',
      prLineId: '64a0000000000000000000d2',
      itemCode: 'ITM-00001',
      qty: 2,
      ...over,
    });

    it('says its number, what went back and why, and whether its order got it back', async () => {
      for (const gaveBack of [true, false]) {
        vi.resetAllMocks();
        await auditSupplierReturnPosted(draft, posted(gaveBack), []);
        oneRow('return', [
          ...OF_IT,
          { field: 'gaveBack', old: null, new: gaveBack },
          { field: 'lines', old: null, new: [first, second] },
        ]);
      }
    });

    it('on an order ended short, says of each line which requests got it back, by the order’s line and not the item', async () => {
      const [older, newer] = [
        source({}),
        source({
          ...{ purchaseRequestId: '64a0000000000000000000d3', purchaseRequestNumber: null },
          ...{ prLineId: '64a0000000000000000000d4', qty: 1 },
        }),
      ];
      const other = source({ poLineId: String(PAPER_TOO), qty: 1 });
      await auditSupplierReturnPosted(draft, posted(true), [older, newer, other]);
      const took = (from: Source, purchaseRequest = 'PR-2026-000001') => ({
        ...{ purchaseRequest, prLineId: from.prLineId, qty: from.qty },
      });
      oneRow('return', [
        ...OF_IT,
        { field: 'gaveBack', old: null, new: true },
        {
          field: 'lines',
          old: null,
          new: [
            // One without a number is said by its id.
            { ...first, givenBack: [took(older), took(newer, newer.purchaseRequestId)] },
            { ...second, givenBack: [took(other)] },
          ],
        },
      ]);
    });
  });

  it('a cancel says the status it left, and no reason', async () => {
    await auditSupplierReturnCancelled(supplierReturn(), supplierReturn({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-evidence', label: 'صورة العبوة التالفة' };
    const value = 'administration-evidence:صورة العبوة التالفة';
    await auditSupplierReturnAttachmentAdded(supplierReturn(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.resetAllMocks();
    await auditSupplierReturnAttachmentRemoved(supplierReturn(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });

  it('a signed copy filed, replaced or withdrawn says its file, old and new', async () => {
    const [first, second] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
    const holding = (fileId: string | null) =>
      supplierReturn({
        status: 'posted',
        signedCopy: fileId === null ? null : { fileId: new Types.ObjectId(fileId) },
      });
    for (const [old, now] of [
      [null, first],
      [first, second],
      [second, null],
    ] as const) {
      vi.resetAllMocks();
      await auditSupplierReturnSignedCopy(holding(old), holding(now));
      oneRow('update', [{ field: 'signedCopy', old, new: now }]);
    }
  });
});
