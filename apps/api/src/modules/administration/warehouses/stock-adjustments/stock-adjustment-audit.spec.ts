// An adjustment's trail (P5 plan §10; P5.3a's share): the literal ref the realtime registry scans for;
// a `create` row of its facts, its lines summarized; an `update` row of what an edit changed, and
// nothing at all — no row, no signal — for a save that changed none; an `update` row of a file linked or
// taken off; a `cancel` row with its reason; and after each row one `update` signal carrying the
// store's branch, which a keeper's room hears and the audit row alone never reaches. The platform's
// audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditStockAdjustmentAttachmentAdded,
  auditStockAdjustmentAttachmentRemoved,
  auditStockAdjustmentCancelled,
  auditStockAdjustmentCreated,
  auditStockAdjustmentEdited,
  stockAdjustmentEntityRef,
  stockAdjustmentSnapshot,
} = await import('./stock-adjustment-audit');

const ADJUSTMENT = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  kind: 'writeOff',
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(),
  unitName: null,
  qty: 3,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  ...over,
});
const LINE_FACTS = {
  itemCode: 'ITM-00001',
  kind: 'writeOff',
  qty: 3,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
};
/** The fields an adjustment's trail reads; the model's other fields never reach it. */
const adjustment = (over: object = {}): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(ADJUSTMENT),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    notes: null,
    lines: [line()],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationStockAdjustmentDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'stockAdjustment', entityId: ADJUSTMENT },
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
  expect(stockAdjustmentEntityRef(ADJUSTMENT)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'stock-adjustment-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'stockAdjustment',");
});

it('compares the adjustment’s facts, its lines summarized and no name among them', () => {
  expect(stockAdjustmentSnapshot(adjustment())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditStockAdjustmentCreated(adjustment({ notes: 'جرد الرف' }));
    const [row] = recorded();
    expect(row?.action).toBe('create');
    const said = Object.fromEntries(
      (row?.changes as { field: string; new: unknown }[]).map(({ field, new: now }) => [
        field,
        now,
      ]),
    );
    expect(said).toMatchObject({ status: 'draft', warehouse: 'WH-01', notes: 'جرد الرف' });
    expect(said.lines).toEqual([LINE_FACTS]);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = adjustment();
    // The names were called otherwise by then: the item's facts, not the adjustment's.
    const refreshed = adjustment({
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
      lines: [line({ itemName: { ar: 'ورق', en: 'Paper' } })],
    });
    await auditStockAdjustmentEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    await auditStockAdjustmentEdited(before, adjustment({ lines: [line({ qty: 4 })] }));
    oneRow('update', [{ field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, qty: 4 }] }]);
  });

  it('a cancel says the status it left, and why', async () => {
    const why = 'أُدخلت مرتين';
    await auditStockAdjustmentCancelled(
      adjustment(),
      adjustment({ status: 'cancelled', cancelReason: why }),
    );
    oneRow('cancel', [
      { field: 'status', old: 'draft', new: 'cancelled' },
      { field: 'reason', old: null, new: why },
    ]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-evidence', label: 'صورة التلف' };
    const value = 'administration-evidence:صورة التلف';
    await auditStockAdjustmentAttachmentAdded(adjustment(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.resetAllMocks();
    await auditStockAdjustmentAttachmentRemoved(adjustment(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });
});
