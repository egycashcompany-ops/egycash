// A return's trail (P6 plan §10.1, §10.2): the literal ref the realtime registry scans for; a `create` row of
// its facts, its lines summarized, with no name of a person among them; an `update` row of what an edit
// changed, of a file put on it or taken off or of its signed copy, and nothing at all — no row, no signal —
// for a save that changed none; a `return` row of what came back; a `cancel` row; and after each row one
// `update` signal of the return alone, carrying the store's branch, which a branch's room hears and the audit
// row alone never reaches. The platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockReturnDoc } from './stock-return.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditStockReturnAttachmentAdded,
  auditStockReturnAttachmentRemoved,
  auditStockReturnCancelled,
  auditStockReturnCreated,
  auditStockReturnEdited,
  auditStockReturnPosted,
  auditStockReturnSignedCopy,
  stockReturnEntityRef,
  stockReturnSnapshot,
} = await import('./stock-return-audit');

const RETURN = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';
const PIECE = '64a0000000000000000000e1';
const [HALA, OMAR] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
/** Two lines of its issue, which can be of one item. */
const [GIVEN, GIVEN_TOO] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  issueLineId: new Types.ObjectId(GIVEN),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 3,
  condition: 'good',
  reasonCode: 'surplus',
  reason: null,
  notes: null,
  ...over,
});
const LINE_FACTS = {
  issueLineId: GIVEN,
  itemCode: 'ITM-00001',
  unitId: PIECE,
  qty: 3,
  condition: 'good',
  reasonCode: 'surplus',
  reason: null,
  notes: null,
};
/** The fields a return's trail reads, with those beside them that must never reach it. */
const stockReturn = (over: object = {}): AdministrationStockReturnDoc =>
  ({
    _id: new Types.ObjectId(RETURN),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    stockIssueId: new Types.ObjectId(),
    stockIssueNumber: 'ISS-2027-000004',
    department: { departmentId: new Types.ObjectId(), departmentName: null },
    returnedByEmployeeId: new Types.ObjectId(HALA),
    returnedByName: 'هالة عادل',
    returnedBy: { employeeCode: 'E-7' },
    notes: null,
    lines: [line()],
    ...over,
  }) as unknown as AdministrationStockReturnDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const ref = { moduleId: 'administration', entityType: 'stockReturn', entityId: RETURN };
/** Exactly one row, of the return, and then its one signal, on the store's branch. */
const oneRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: ref, action, changes }]);
  const at = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string;
  expect(mocks.publish.mock.calls).toEqual([
    [{ entityRef: ref, action: 'update', branchId: BRANCH, at }],
  ]);
  expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.publish.mock.invocationCallOrder[0] ?? 0,
  );
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(stockReturnEntityRef(RETURN)).toEqual(ref);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'stock-return-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'stockReturn',");
});

it('compares the return’s facts, its lines summarized: who brought it by their id, and no name (§10.1)', () => {
  expect(stockReturnSnapshot(stockReturn())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    stockIssue: 'ISS-2027-000004',
    returnedByEmployeeId: HALA,
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditStockReturnCreated(stockReturn({ notes: 'العلبة مفتوحة' }));
    oneRow('create', [
      { field: 'status', old: null, new: 'draft' },
      { field: 'branchId', old: null, new: BRANCH },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'stockIssue', old: null, new: 'ISS-2027-000004' },
      { field: 'returnedByEmployeeId', old: null, new: HALA },
      { field: 'notes', old: null, new: 'العلبة مفتوحة' },
      { field: 'lines', old: null, new: [LINE_FACTS] },
    ]);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = stockReturn({ notes: 'للمراجعة' });
    // The store and whoever brought the goods were called otherwise by then: their own facts.
    const refreshed = stockReturn({
      notes: 'للمراجعة',
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
      returnedByName: 'هالة عادل حسن',
    });
    await auditStockReturnEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    const changed = { condition: 'damaged', reasonCode: 'other', reason: 'ابتلّ' };
    await auditStockReturnEdited(
      before,
      stockReturn({ returnedByEmployeeId: new Types.ObjectId(OMAR), lines: [line(changed)] }),
    );
    oneRow('update', [
      { field: 'returnedByEmployeeId', old: HALA, new: OMAR },
      { field: 'notes', old: 'للمراجعة', new: null },
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, ...changed }] },
    ]);
  });

  it('an edit that names the issue’s other line of the same item says which, all else as it was', async () => {
    const moved = line({ issueLineId: new Types.ObjectId(GIVEN_TOO) });
    await auditStockReturnEdited(stockReturn(), stockReturn({ lines: [moved] }));
    oneRow('update', [
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, issueLineId: GIVEN_TOO }] },
    ]);
  });

  it('a posting says its number, its store, its issue, who brought the goods by their id, and of each line what came back, how and why', async () => {
    const told = { condition: 'damaged', reasonCode: 'other', reason: 'ابتلّ' };
    const lines = [
      line({ notes: 'الرف 2' }),
      line({ ...told, issueLineId: new Types.ObjectId(GIVEN_TOO), qty: 1 }),
    ];
    const posted = { status: 'posted', number: 'RTN-2027-000001', keeperName: 'نبيل' };
    await auditStockReturnPosted(stockReturn({ lines }), stockReturn({ ...posted, lines }));
    const first = {
      issueLineId: GIVEN,
      itemCode: 'ITM-00001',
      qty: 3,
      condition: 'good',
      reasonCode: 'surplus',
      reason: null,
    };
    oneRow('return', [
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: 'RTN-2027-000001' },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'stockIssue', old: null, new: 'ISS-2027-000004' },
      { field: 'returnedByEmployeeId', old: null, new: HALA },
      {
        field: 'lines',
        old: null,
        new: [first, { ...first, ...told, issueLineId: GIVEN_TOO, qty: 1 }],
      },
    ]);
  });

  it('a cancel says the status it left, and no reason', async () => {
    await auditStockReturnCancelled(stockReturn(), stockReturn({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a file says its category and its label, as it comes and as it goes', async () => {
    const entry = { categoryKey: 'administration-evidence', label: 'صورة العلبة' };
    const said = 'administration-evidence:صورة العلبة';
    await auditStockReturnAttachmentAdded(stockReturn(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: said }]);
    vi.resetAllMocks();
    await auditStockReturnAttachmentRemoved(stockReturn(), entry);
    oneRow('update', [{ field: 'attachment', old: said, new: null }]);
  });

  it('a signed copy filed, replaced or withdrawn says its file, old and new', async () => {
    const [first, second] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
    const holding = (fileId: string | null) =>
      stockReturn({
        status: 'posted',
        signedCopy: fileId === null ? null : { fileId: new Types.ObjectId(fileId) },
      });
    for (const [old, now] of [
      [null, first],
      [first, second],
      [second, null],
    ] as const) {
      vi.resetAllMocks();
      await auditStockReturnSignedCopy(holding(old), holding(now));
      oneRow('update', [{ field: 'signedCopy', old, new: now }]);
    }
  });
});
