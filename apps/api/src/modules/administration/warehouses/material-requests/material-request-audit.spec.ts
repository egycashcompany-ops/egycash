// A material request's trail (P6 plan §10.1, §10.2): the literal ref the realtime registry scans for; a `create`
// row of its facts, its lines summarized; an `update` row of what an edit changed, and nothing at all (no
// row, no signal) for a save that changed none; an `update` row of a file linked or taken off; a submission's
// move and its number, a decision's with the engine's own changes, and a return's with what it folded; a
// `cancel` row with its reason where there is one, and one that says what was cut of what is left, under which
// key, and whether that closed it; a `complete` row of the issue that left nothing of it, and
// none of one that did; and after each row one `update` signal carrying the
// request's branch, which the rooms of its department and its store hear and the audit row alone never
// reaches. The platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditMaterialRequestAttachmentAdded,
  auditMaterialRequestAttachmentRemoved,
  auditMaterialRequestCancelled,
  auditMaterialRequestCreated,
  auditMaterialRequestDecided,
  auditMaterialRequestEdited,
  auditMaterialRequestIssued,
  auditMaterialRequestRemainderCancelled,
  auditMaterialRequestReturned,
  auditMaterialRequestSubmitted,
  materialRequestEntityRef,
  materialRequestSnapshot,
} = await import('./material-request-audit');

const REQUEST = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';
const COPY = '64a0000000000000000000d1';
const PIECE = '64a0000000000000000000e1';
const ASKER = '64a0000000000000000000a1';
const EMPLOYEE = '64a0000000000000000000a2';

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: new Types.ObjectId(PIECE),
  unitName: null,
  qty: 3,
  issuedQty: 0,
  cancelledQty: 0,
  notes: null,
  ...over,
});
const LINE_FACTS = { itemCode: 'ITM-00001', unitId: PIECE, qty: 3, notes: null };
/** The fields a request's trail reads; the model's other fields never reach it. */
const request = (over: object = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: new Types.ObjectId(REQUEST),
    number: null,
    status: 'draft',
    issueStatus: 'notIssued',
    branchId: new Types.ObjectId(BRANCH),
    departmentId: new Types.ObjectId(COPY),
    requesterUserId: new Types.ObjectId(ASKER),
    requesterEmployeeId: new Types.ObjectId(EMPLOYEE),
    requesterName: 'صاحب الطلب',
    warehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' } },
    notes: null,
    lines: [line()],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;

const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Record<string, unknown>);
const SIGNAL = {
  entityRef: { moduleId: 'administration', entityType: 'materialRequest', entityId: REQUEST },
  action: 'update',
  branchId: BRANCH,
};
/**
 * Exactly one row, and its one signal, on the request's branch. The row names no actor, so the audit takes
 * whoever asked for the act, unless the case says `by` whom.
 */
const oneRow = (action: string, changes: unknown[], by: object = {}) => {
  expect(recorded()).toEqual([{ entityRef: SIGNAL.entityRef, action, changes, ...by }]);
  expect(mocks.publish.mock.calls).toEqual([
    [{ ...SIGNAL, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string }],
  ]);
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('is the literal pair the realtime registry’s scan reads', () => {
  expect(materialRequestEntityRef(REQUEST)).toEqual(SIGNAL.entityRef);
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'material-request-audit.ts'),
    'utf8',
  );
  expect(source).toContain("entityType: 'materialRequest',");
});

it('compares the request’s facts, its lines summarized and no name among them', () => {
  expect(materialRequestSnapshot(request())).toEqual({
    number: null,
    status: 'draft',
    issueStatus: 'notIssued',
    branchId: BRANCH,
    departmentId: COPY,
    requesterUserId: ASKER,
    requesterEmployeeId: EMPLOYEE,
    warehouse: 'WH-01',
    notes: null,
    lines: [LINE_FACTS],
  });
});

describe('the rows', () => {
  it('a create says what it holds', async () => {
    await auditMaterialRequestCreated(request({ notes: 'للوردية' }));
    const [row] = recorded();
    expect(row?.action).toBe('create');
    const said = Object.fromEntries(
      (row?.changes as { field: string; new: unknown }[]).map(({ field, new: now }) => [
        field,
        now,
      ]),
    );
    expect(said).toMatchObject({
      ...{ status: 'draft', warehouse: 'WH-01', notes: 'للوردية' },
      ...{ requesterUserId: ASKER, requesterEmployeeId: EMPLOYEE },
    });
    expect(said.lines).toEqual([LINE_FACTS]);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it('an edit says what it changed, and a save that only took new names says nothing', async () => {
    const before = request();
    const refreshed = request({
      requesterName: 'الاسم بعد تعديله',
      warehouse: { code: 'WH-01', name: { ar: 'المركزي', en: 'Central' } },
      lines: [line({ itemName: { ar: 'ورق', en: 'Paper' } })],
    });
    await auditMaterialRequestEdited(before, refreshed);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    await auditMaterialRequestEdited(before, request({ lines: [line({ qty: 4 })] }));
    oneRow('update', [{ field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, qty: 4 }] }]);
    vi.clearAllMocks();
    // Another store of the branch.
    await auditMaterialRequestEdited(
      before,
      request({ warehouse: { code: 'WH-02', name: { ar: 'الفرعي', en: 'Sub' } } }),
    );
    oneRow('update', [{ field: 'warehouse', old: 'WH-01', new: 'WH-02' }]);
    vi.clearAllMocks();
    // Three of another unit are not the three that were asked for.
    const box = '64a0000000000000000000e2';
    await auditMaterialRequestEdited(
      before,
      request({ lines: [line({ unitId: new Types.ObjectId(box) })] }),
    );
    oneRow('update', [
      { field: 'lines', old: [LINE_FACTS], new: [{ ...LINE_FACTS, unitId: box }] },
    ]);
  });

  const NUMBER = 'MR-2027-000001';
  const pending = request({ number: NUMBER, status: 'pendingApproval' });

  it('a submission says the status’s move, and the number when it took it', async () => {
    await auditMaterialRequestSubmitted(request(), pending);
    oneRow('statusChange', [
      { field: 'status', old: 'draft', new: 'pendingApproval' },
      { field: 'number', old: null, new: NUMBER },
    ]);
    vi.clearAllMocks();
    // One that was returned keeps its number.
    await auditMaterialRequestSubmitted(request({ number: NUMBER }), pending);
    oneRow('statusChange', [{ field: 'status', old: 'draft', new: 'pendingApproval' }]);
  });

  it('a decision says the engine’s changes, the type, the comment and each cut by its item, and the status only when it settled', async () => {
    const TYPE = 'administration.materialRequest';
    const engine = [
      { field: 'decision', old: null, new: 'approved' },
      { field: 'step', old: null, new: '0' },
    ];
    const cut = line();
    const before = { ...pending, lines: [cut] } as unknown as AdministrationMaterialRequestDoc;
    await auditMaterialRequestDecided(before, before, {
      auditChanges: engine,
      requestType: TYPE,
      comment: 'خفّضت الكمية',
      // A client may write an id in capitals.
      cuts: [{ lineId: String(cut._id).toUpperCase(), qty: 2 }],
    });
    oneRow('approvalDecision', [
      ...engine,
      { field: 'requestType', old: null, new: TYPE },
      { field: 'comment', old: null, new: 'خفّضت الكمية' },
      { field: 'cuts', old: null, new: [{ itemCode: 'ITM-00001', qty: 2 }] },
    ]);
    vi.clearAllMocks();
    await auditMaterialRequestDecided(
      before,
      { ...before, status: 'approved' },
      { auditChanges: engine, requestType: TYPE, comment: null, cuts: [] },
    );
    oneRow('approvalDecision', [
      { field: 'status', old: 'pendingApproval', new: 'approved' },
      ...engine,
      { field: 'requestType', old: null, new: TYPE },
      { field: 'comment', old: null, new: null },
    ]);
  });

  it('a return says why, which round it archived, and each quantity it folded', async () => {
    const back = request({ number: NUMBER });
    const folded = [{ itemCode: 'ITM-00001', from: 3, to: 1 }];
    await auditMaterialRequestReturned(pending, back, { reason: 'حدّد الغرض', round: 2, folded });
    oneRow('statusChange', [
      { field: 'status', old: 'pendingApproval', new: 'draft' },
      { field: 'reason', old: null, new: 'حدّد الغرض' },
      { field: 'round', old: null, new: 2 },
      { field: 'folded', old: null, new: folded },
    ]);
    vi.clearAllMocks();
    await auditMaterialRequestReturned(pending, back, {
      reason: 'حدّد الغرض',
      round: 1,
      folded: [],
    });
    oneRow('statusChange', [
      { field: 'status', old: 'pendingApproval', new: 'draft' },
      { field: 'reason', old: null, new: 'حدّد الغرض' },
      { field: 'round', old: null, new: 1 },
    ]);
  });

  it('a cancel says the status it left and why; a draft nobody had seen says no reason', async () => {
    const why = 'طُلب مرتين';
    await auditMaterialRequestCancelled(
      request({ number: 'MR-2027-000001' }),
      request({ number: 'MR-2027-000001', status: 'cancelled', cancelReason: why }),
    );
    oneRow('cancel', [
      { field: 'status', old: 'draft', new: 'cancelled' },
      { field: 'reason', old: null, new: why },
    ]);
    vi.clearAllMocks();
    await auditMaterialRequestCancelled(request(), request({ status: 'cancelled' }));
    oneRow('cancel', [{ field: 'status', old: 'draft', new: 'cancelled' }]);
  });

  it('a cancel that a scheduled task did names the task, and no person as its actor (P6 plan §7.10)', async () => {
    const [why, task] = ['انتهاء خدمة مقدم الطلب', 'administration.leaverDrafts'];
    const after = request({ status: 'cancelled', cancelReason: why });
    await auditMaterialRequestCancelled({ status: 'draft' }, after, task);
    oneRow(
      'cancel',
      [
        { field: 'status', old: 'draft', new: 'cancelled' },
        { field: 'reason', old: null, new: why },
        { field: 'source', old: null, new: task },
      ],
      { actor: { userId: null, ip: null, userAgent: null } },
    );
  });

  it('a cancel of what is left says its scope, its key, each cut by its item and why, and a close where nothing is left', async () => {
    const pen = line({ itemCode: 'ITM-00002', issuedQty: 1 });
    const facts = { number: NUMBER, status: 'approved', issueStatus: 'partiallyIssued' };
    const why = 'لم يتوفر في المخزن';
    const before = request({ ...facts, lines: [line({ issuedQty: 3 }), pen] });
    const cut = { ...before, remainderCancelReason: why };
    // A client may write an id in capitals.
    const cuts = [{ lineId: String(pen._id).toUpperCase(), qty: 1 }];
    const KEEPER = 'administrationStockIssue.create';
    await auditMaterialRequestRemainderCancelled(before, cut, { permission: KEEPER, cuts });
    const said = [
      { field: 'scope', old: null, new: 'remainder' },
      { field: 'permission', old: null, new: KEEPER },
      { field: 'lines', old: null, new: [{ itemCode: 'ITM-00002', qty: 1 }] },
    ];
    const reason = { field: 'reason', old: null, new: why };
    oneRow('cancel', [...said, reason]);
    vi.clearAllMocks();
    const closed = { ...cut, status: 'closed' as const, issueStatus: 'fullyIssued' as const };
    await auditMaterialRequestRemainderCancelled(before, closed, { permission: KEEPER, cuts });
    oneRow('cancel', [
      ...said,
      { field: 'status', old: 'approved', new: 'closed' },
      { field: 'issueStatus', old: 'partiallyIssued', new: 'fullyIssued' },
      reason,
    ]);
  });

  it('an issue that completed it says so, and which one it was; one that left something signals it, and writes no row', async () => {
    const issue = { id: '64a0000000000000000000d9', number: 'ISS-2027-000004' };
    const closed = request({ number: NUMBER, status: 'closed', issueStatus: 'fullyIssued' });
    await auditMaterialRequestIssued({ request: closed, closed: true }, issue);
    oneRow('complete', [
      { field: 'status', old: 'approved', new: 'closed' },
      { field: 'stockIssue', old: null, new: issue },
    ]);
    vi.clearAllMocks();
    const open = request({ number: NUMBER, status: 'approved', issueStatus: 'partiallyIssued' });
    await auditMaterialRequestIssued({ request: open, closed: false }, issue);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish.mock.calls).toEqual([[expect.objectContaining(SIGNAL)]]);
  });

  it('a file linked, or taken off, says its category and its label', async () => {
    const entry = { categoryKey: 'administration-request-attachments', label: 'مذكرة' };
    const value = 'administration-request-attachments:مذكرة';
    await auditMaterialRequestAttachmentAdded(request(), entry);
    oneRow('update', [{ field: 'attachment', old: null, new: value }]);
    vi.clearAllMocks();
    await auditMaterialRequestAttachmentRemoved(request(), entry);
    oneRow('update', [{ field: 'attachment', old: value, new: null }]);
  });
});
