// An issue's trail (P6 plan §10.1, §10.2): the literal ref the realtime registry scans for; a `create` row of
// its facts, its lines summarized, with no name of a person among them; an `update` row of what an edit
// changed, and nothing at all — no row, no signal — for a save that changed none; a `cancel` row; and after
// each row one `update` signal of the issue and one of its REQUEST, each carrying the store's branch, which a
// branch's room hears and the audit row alone never reaches. And an `assign` row of its posting, whose signal
// is the issue's alone: its request writes its own; and so an `administrationPrint` row of a print of record
// and an `update` row of its signed copy, which its request's page does not say. The platform's audit and
// realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockIssueDoc } from './stock-issue.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn(), signalRequest: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
// The index loads the whole feature; its one signal is all the trail asks of it.
vi.mock('../material-requests/index', () => ({ signalMaterialRequest: mocks.signalRequest }));

const {
  auditStockIssueCancelled,
  auditStockIssueCreated,
  auditStockIssueEdited,
  auditStockIssuePosted,
  auditStockIssuePrinted,
  auditStockIssueSignedCopy,
  signalStockIssueAndRequest,
  stockIssueEntityRef,
  stockIssueSnapshot,
} = await import('./stock-issue-audit');

const ISSUE = '64a0000000000000000000d9';
const REQUEST = '64a0000000000000000000f1';
const BRANCH = '64a0000000000000000000b1';
const PIECE = '64a0000000000000000000e1';
const [HALA, OMAR] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
/** Two lines of its request, which can be of one item. */
const [ASKED, ASKED_TOO] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  mrLineId: new Types.ObjectId(ASKED),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 3,
  returnedQty: 0,
  notes: null,
  ...over,
});
const LINE_FACTS = {
  mrLineId: ASKED,
  itemCode: 'ITM-00001',
  unitId: PIECE,
  qty: 3,
  notes: null,
};
/** The fields an issue's trail reads, with those beside them that must never reach it. */
const stockIssue = (over: object = {}): AdministrationStockIssueDoc =>
  ({
    _id: new Types.ObjectId(ISSUE),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' }, branchName: null },
    materialRequestId: new Types.ObjectId(REQUEST),
    materialRequestNumber: 'MR-2026-000004',
    department: { departmentId: new Types.ObjectId(), departmentName: null },
    recipientEmployeeId: new Types.ObjectId(HALA),
    recipientName: 'هالة عادل',
    recipient: { employeeCode: 'E-7' },
    notes: null,
    lines: [line()],
    ...over,
  }) as unknown as AdministrationStockIssueDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const ref = { moduleId: 'administration', entityType: 'stockIssue', entityId: ISSUE };
/** Exactly one row, of the issue, and then its one signal, on the store's branch. */
const ownRow = (action: string, changes: unknown[]) => {
  expect(recorded()).toEqual([{ entityRef: ref, action, changes }]);
  const at = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string;
  expect(mocks.publish.mock.calls).toEqual([
    [{ entityRef: ref, action: 'update', branchId: BRANCH, at }],
  ]);
  expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.publish.mock.invocationCallOrder[0] ?? 0,
  );
};
/** …and its request's beside it, on the same branch. */
const oneRow = (action: string, changes: unknown[]) => {
  ownRow(action, changes);
  expect(mocks.signalRequest.mock.calls).toEqual([[REQUEST, BRANCH]]);
  expect(mocks.record.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.signalRequest.mock.invocationCallOrder[0] ?? 0,
  );
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(stockIssueEntityRef(ISSUE)).toEqual(ref);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'stock-issue-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'stockIssue',");
});

it('compares the issue’s facts, its lines summarized: whom it is for by their id, and no name (§10.1)', () => {
  expect(stockIssueSnapshot(stockIssue())).toEqual({
    number: null,
    status: 'draft',
    branchId: BRANCH,
    warehouse: 'WH-01',
    materialRequest: 'MR-2026-000004',
    recipientEmployeeId: HALA,
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditStockIssueCreated(stockIssue({ notes: 'يستلم صباحًا' }));
    oneRow('create', [
      { field: 'status', old: null, new: 'draft' },
      { field: 'branchId', old: null, new: BRANCH },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'materialRequest', old: null, new: 'MR-2026-000004' },
      { field: 'recipientEmployeeId', old: null, new: HALA },
      { field: 'notes', old: null, new: 'يستلم صباحًا' },
      { field: 'lines', old: null, new: [LINE_FACTS] },
    ]);
  });

  it('an edit says what it changed, and a save that changed no fact says nothing', async () => {
    const before = stockIssue({ notes: 'للمراجعة' });
    // The store and the recipient were called otherwise by then: their own facts, not the issue's.
    const refreshed = stockIssue({
      notes: 'للمراجعة',
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' }, branchName: null },
      recipientName: 'هالة عادل حسن',
    });
    await auditStockIssueEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(mocks.signalRequest).not.toHaveBeenCalled();

    const changed = { qty: 2, notes: 'الرف 2' };
    await auditStockIssueEdited(
      before,
      stockIssue({ recipientEmployeeId: new Types.ObjectId(OMAR), lines: [line(changed)] }),
    );
    oneRow('update', [
      { field: 'recipientEmployeeId', old: HALA, new: OMAR },
      { field: 'notes', old: 'للمراجعة', new: null },
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, ...changed }] },
    ]);
  });

  it('an edit that names the request’s other line of the same item says which, all else as it was', async () => {
    const moved = line({ mrLineId: new Types.ObjectId(ASKED_TOO) });
    await auditStockIssueEdited(stockIssue(), stockIssue({ lines: [moved] }));
    oneRow('update', [
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, mrLineId: ASKED_TOO }] },
    ]);
  });

  it('a posting says its number, its store, its request and how much of it is issued, who took the goods by id, code and department, and of each line what went out', async () => {
    const theirs = new Types.ObjectId();
    const lines = [
      line({ notes: 'الرف 2' }),
      line({ mrLineId: new Types.ObjectId(ASKED_TOO), qty: 1 }),
    ];
    const recipient = { employeeCode: 'E-7', departmentId: theirs };
    const posted = { status: 'posted', number: 'ISS-2027-000001', keeperName: 'نبيل' };
    const post = async (over: object) => {
      await auditStockIssuePosted(
        stockIssue({ lines }),
        stockIssue({ ...posted, lines, recipient: { ...recipient, ...over } }),
        { issueStatus: 'partiallyIssued' },
      );
    };
    await post({});
    const changes = [
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: 'ISS-2027-000001' },
      { field: 'warehouse', old: null, new: 'WH-01' },
      { field: 'materialRequest', old: null, new: 'MR-2026-000004' },
      { field: 'issueStatus', old: null, new: 'partiallyIssued' },
      { field: 'recipientEmployeeId', old: null, new: HALA },
      { field: 'recipientCode', old: null, new: 'E-7' },
      { field: 'recipientDepartmentId', old: null, new: String(theirs) },
      {
        field: 'lines',
        old: null,
        new: [
          { mrLineId: ASKED, itemCode: 'ITM-00001', qty: 3 },
          { mrLineId: ASKED_TOO, itemCode: 'ITM-00001', qty: 1 },
        ],
      },
    ];
    ownRow('assign', changes);
    // What it gave of its request is the request's to signal, with the row that is its own.
    expect(mocks.signalRequest).not.toHaveBeenCalled();
    // One whom HR has placed nowhere has none.
    vi.resetAllMocks();
    await post({ departmentId: null });
    expect(recorded()[0]?.changes).toContainEqual({
      field: 'recipientDepartmentId',
      old: null,
      new: null,
    });
  });

  it('a cancel says the status it left, and no reason', async () => {
    await auditStockIssueCancelled(stockIssue(), stockIssue({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a print of record says which paper and which print of it, and tells nobody of the request', async () => {
    await auditStockIssuePrinted(stockIssue({ status: 'posted', printCount: 2 }));
    ownRow('administrationPrint', [
      { field: 'paper', old: null, new: 'stockIssue' },
      { field: 'printNumber', old: null, new: 2 },
    ]);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
  });

  it('a signed copy filed, replaced or withdrawn says its file, old and new, and tells nobody of the request', async () => {
    const [first, second] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
    const holding = (fileId: string | null) =>
      stockIssue({
        status: 'posted',
        signedCopy: fileId === null ? null : { fileId: new Types.ObjectId(fileId) },
      });
    for (const [old, now] of [
      [null, first],
      [first, second],
      [second, null],
    ] as const) {
      vi.resetAllMocks();
      await auditStockIssueSignedCopy(holding(old), holding(now));
      ownRow('update', [{ field: 'signedCopy', old, new: now }]);
      expect(mocks.signalRequest).not.toHaveBeenCalled();
    }
  });
});

it('a return posted of it signals the issue and its request on the store’s branch, and writes no row of either', () => {
  signalStockIssueAndRequest(stockIssue({ status: 'posted' }));
  const at = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string;
  expect(mocks.publish.mock.calls).toEqual([
    [{ entityRef: ref, action: 'update', branchId: BRANCH, at }],
  ]);
  expect(mocks.signalRequest.mock.calls).toEqual([[REQUEST, BRANCH]]);
  expect(mocks.record).not.toHaveBeenCalled();
});
