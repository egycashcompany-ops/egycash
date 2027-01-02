// A purchase request's trail (P2 plan §10, §12.1; P2.2's share): the literal ref the realtime
// registry scans for; a `create` row of the request's facts, the requester as ids and the lines
// summarized; an `update` row of what an edit changed, and nothing for a save that changed none;
// and after every audited act one `update` signal carrying the request's branch, which a
// department requester's room hears and the audit row alone (no branch) never reaches. P2.3: the
// submission's `statusChange`, with the number only when it took one. P2.6: a file linked or its
// link removed is one `update` row naming the file by its category and label, and the same branch
// signal. P2.4: a decision's `approvalDecision` row — the engine's own changes as it returned them,
// `overriddenWith` and `covers` only where it wrote them, then the type, the comment and the cuts —
// and a return's `statusChange` with its reason, its round and the lines it folded; each followed
// by the branch signal. P2.5: a cancel's `cancel` row, its reason where it gave one, and the same
// signal. P4.3: a remainder's cancel, the same verb with its scope. P5.5: the status where it closed
// the request; and a close by the end of the last order that held some of it, a `complete` row that
// names the order and no signal of its own. The `consumable-history.spec.ts` posture: the platform's
// audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

const mocks = vi.hoisted(() => ({ record: vi.fn(), publish: vi.fn() }));

vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));

const {
  auditPurchaseRequestAttachmentAdded,
  auditPurchaseRequestAttachmentRemoved,
  auditPurchaseRequestCancelled,
  auditPurchaseRequestClosed,
  auditPurchaseRequestCreated,
  auditPurchaseRequestDecided,
  auditPurchaseRequestEdited,
  auditPurchaseRequestRemainderCancelled,
  auditPurchaseRequestReturned,
  auditPurchaseRequestSubmitted,
  purchaseRequestEntityRef,
  signalPurchaseRequest,
} = await import('./purchase-request-audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const AT = new Date('2026-11-24T09:00:00.000Z');
const BRANCH = new Types.ObjectId('64a0000000000000000000b1');
const DEPARTMENT = new Types.ObjectId('64a0000000000000000000d1');
const USER = new Types.ObjectId('64a0000000000000000000a1');
const EMPLOYEE = new Types.ObjectId('64a0000000000000000000e1');
const ITEM = new Types.ObjectId('64a0000000000000000000c1');
const UNIT = new Types.ObjectId('64a0000000000000000000c9');

const request = (
  over: Partial<AdministrationPurchaseRequestDoc> = {},
): AdministrationPurchaseRequestDoc => ({
  _id: new Types.ObjectId('64a0000000000000000000f1'),
  number: null,
  status: 'draft',
  orderStatus: 'notOrdered',
  branchId: BRANCH,
  departmentId: DEPARTMENT,
  requesterUserId: USER,
  requesterEmployeeId: EMPLOYEE,
  requesterName: 'منسق الإدارة',
  requester: {
    employeeCode: 'E-1',
    jobTitle: null,
    departmentId: DEPARTMENT,
    departmentName: { ar: 'المشتريات', en: 'Purchasing' },
  },
  branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
  neededBy: new Date('2026-12-01T00:00:00.000Z'),
  justification: 'مستلزمات',
  notes: null,
  businessDate: null,
  lines: [
    {
      _id: new Types.ObjectId('64a000000000000000000011'),
      itemId: ITEM,
      itemCode: 'ITM-00001',
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitName: { ar: 'رزمة', en: 'Ream' },
      unitId: UNIT,
      qty: 5,
      orderedQty: 0,
      cancelledQty: 0,
      notes: null,
    },
  ],
  attachments: [],
  approvalRequestType: null,
  approvalWorkflowId: null,
  approvalChainShape: [],
  approvalSteps: [],
  approvalRounds: [],
  submittedBy: null,
  submittedAt: null,
  approvedAt: null,
  approvedByUserId: null,
  rejectedAt: null,
  rejectedByUserId: null,
  returnedAt: null,
  returnedByUserId: null,
  returnReason: null,
  cancelledAt: null,
  cancelledByUserId: null,
  cancelReason: null,
  schemaVersion: 1,
  isDeleted: false,
  deletedAt: null,
  deletedBy: null,
  createdBy: USER,
  updatedBy: USER,
  createdAt: AT,
  updatedAt: AT,
  __v: 0,
  ...over,
});

const recorded = () =>
  mocks.record.mock.calls.map(
    // A mock's calls are untyped; each is the one entry `auditService.record` was handed.
    ([entry]) =>
      entry as {
        entityRef: Record<string, string>;
        action: string;
        changes: { field: string; old: unknown; new: unknown }[];
      },
  );

/** Each signal sent, as `publishAuditedChange` received it. */
const signals = () =>
  // A mock's calls are untyped; each is the one change `publishAuditedChange` was handed.
  mocks.publish.mock.calls.map(([signal]) => signal as Record<string, unknown>);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the request’s entity ref', () => {
  it('is a literal pair — the realtime registry classifies `administration.purchaseRequest`', () => {
    expect(purchaseRequestEntityRef('x')).toEqual({
      moduleId: 'administration',
      entityType: 'purchaseRequest',
      entityId: 'x',
    });
    const source = readFileSync(join(HERE, 'purchase-request-audit.ts'), 'utf8');
    expect(source).toMatch(/moduleId:\s*'administration',\s*entityType:\s*'purchaseRequest'/);
  });

  it('the signal is an `update` WITH the request’s branch', () => {
    signalPurchaseRequest('r1', String(BRANCH));
    expect(signals()).toEqual([
      expect.objectContaining({
        entityRef: purchaseRequestEntityRef('r1'),
        action: 'update',
        branchId: String(BRANCH),
      }),
    ]);
  });
});

describe('create (design §10.2)', () => {
  it('records one `create` row of the request’s facts, then signals its branch', async () => {
    await auditPurchaseRequestCreated(request());
    const [row] = recorded();
    expect(recorded()).toHaveLength(1);
    expect(row?.action).toBe('create');
    expect(row?.entityRef).toEqual(purchaseRequestEntityRef('64a0000000000000000000f1'));
    expect(Object.fromEntries((row?.changes ?? []).map((c) => [c.field, c.new]))).toEqual({
      status: 'draft',
      orderStatus: 'notOrdered',
      branchId: String(BRANCH),
      departmentId: String(DEPARTMENT),
      requesterUserId: String(USER),
      requesterEmployeeId: String(EMPLOYEE),
      neededBy: '2026-12-01',
      justification: 'مستلزمات',
      // The lines summarized: the item's code, the quantity, the notes (design §10.1).
      lines: [{ itemCode: 'ITM-00001', qty: 5, notes: null }],
    });
    expect(signals()).toEqual([expect.objectContaining({ branchId: String(BRANCH) })]);
  });

  it('copies no person’s name into the trail — HR’s permanent delete never rewrites it', async () => {
    await auditPurchaseRequestCreated(request());
    expect(JSON.stringify(recorded())).not.toContain('منسق الإدارة');
  });
});

describe('a draft’s edit (design §10.2)', () => {
  it('records one `update` row of what changed, then signals the branch', async () => {
    const before = request();
    const after = request({
      notes: 'تسليم المخزن الرئيسي',
      lines: [
        { ...(before.lines[0] as AdministrationPurchaseRequestDoc['lines'][number]), qty: 7 },
      ],
      __v: 1,
    });
    await auditPurchaseRequestEdited(before, after);
    expect(recorded().map((row) => row.action)).toEqual(['update']);
    expect(recorded()[0]?.changes).toEqual([
      { field: 'notes', old: null, new: 'تسليم المخزن الرئيسي' },
      {
        field: 'lines',
        old: [{ itemCode: 'ITM-00001', qty: 5, notes: null }],
        new: [{ itemCode: 'ITM-00001', qty: 7, notes: null }],
      },
    ]);
    expect(signals()).toEqual([expect.objectContaining({ branchId: String(BRANCH) })]);
  });

  it('writes nothing, and signals nothing, for a save that only refreshed the snapshots', async () => {
    const before = request();
    await auditPurchaseRequestEdited(
      before,
      request({ requesterName: 'اسم جديد', branch: { code: '80', name: { ar: 'أ', en: 'A' } } }),
    );
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});

describe('a submission (design §10.2)', () => {
  it('records one `statusChange` row — the status’s move and the number it took — then signals the branch', async () => {
    const before = request();
    await auditPurchaseRequestSubmitted(
      before,
      request({ status: 'pendingApproval', number: 'PR-2026-000001', __v: 1 }),
    );
    expect(recorded().map((row) => row.action)).toEqual(['statusChange']);
    expect(recorded()[0]?.entityRef).toEqual(purchaseRequestEntityRef('64a0000000000000000000f1'));
    expect(recorded()[0]?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'pendingApproval' },
      { field: 'number', old: null, new: 'PR-2026-000001' },
    ]);
    // `statusChange` is not a word the organization room's screens refresh on: the signal is.
    expect(signals()).toEqual([
      expect.objectContaining({ action: 'update', branchId: String(BRANCH) }),
    ]);
  });

  it('a returned request’s resubmission keeps its number, so its row names the status alone', async () => {
    await auditPurchaseRequestSubmitted(
      request({ number: 'PR-2026-000007', __v: 4 }),
      request({ status: 'pendingApproval', number: 'PR-2026-000007', __v: 5 }),
    );
    expect(recorded()[0]?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'pendingApproval' },
    ]);
    expect(signals()).toHaveLength(1);
  });
});

describe('a decision (OD-82 A; design §10.2; P2.4)', () => {
  const TYPE = 'administration.purchaseRequest';
  /** The engine's changes for a rung decided as its own (ADR-041 decision 7). */
  const engine = (over: { field: string; old: null; new: string }[] = []) => [
    { field: 'decision', old: null, new: 'approved' },
    { field: 'step', old: null, new: '0' },
    { field: 'level', old: null, new: 'unit' },
    { field: 'permissionKey', old: null, new: 'administrationPurchaseRequest.approve' },
    ...over,
  ];
  const pending = request({ status: 'pendingApproval', number: 'PR-2026-000001', __v: 1 });

  it('an intermediate rung: one `approvalDecision` row of the engine’s changes, the type, the comment, the cuts — no status, it did not move', async () => {
    await auditPurchaseRequestDecided(
      pending,
      { ...pending, __v: 2 },
      {
        auditChanges: engine(),
        requestType: TYPE,
        comment: 'خفّضت الكمية',
        cuts: [{ itemCode: 'ITM-00001', qty: 2 }],
      },
    );
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'approvalDecision',
        changes: [
          ...engine(),
          { field: 'requestType', old: null, new: TYPE },
          { field: 'comment', old: null, new: 'خفّضت الكمية' },
          { field: 'cuts', old: null, new: [{ itemCode: 'ITM-00001', qty: 2 }] },
        ],
      },
    ]);
    // `approvalDecision` is no broadcast verb: the branch signal is what refreshes the record.
    expect(signals()).toEqual([
      expect.objectContaining({ action: 'update', branchId: String(BRANCH) }),
    ]);
  });

  it('the settling rung: the status’s move first; an override’s `overriddenWith` and an early decision’s `covers` as the engine wrote them', async () => {
    const changes = engine([
      { field: 'overriddenWith', old: null, new: 'approval.override' },
      { field: 'covers', old: null, new: '0,1' },
    ]);
    await auditPurchaseRequestDecided(
      pending,
      { ...pending, status: 'approved', __v: 2 },
      {
        auditChanges: changes,
        requestType: TYPE,
        comment: null,
        cuts: [],
      },
    );
    expect(recorded()[0]?.changes).toEqual([
      { field: 'status', old: 'pendingApproval', new: 'approved' },
      ...changes,
      { field: 'requestType', old: null, new: TYPE },
      { field: 'comment', old: null, new: null },
    ]);
    // No cut, no `cuts`; and nothing the engine did not hand back is invented.
    expect(recorded()[0]?.changes.map((c) => c.field)).not.toContain('cuts');
  });

  it('a decision with neither: no `overriddenWith`, no `covers` — the module adds none of the engine’s', async () => {
    await auditPurchaseRequestDecided(
      pending,
      { ...pending, status: 'rejected', __v: 2 },
      {
        auditChanges: engine(),
        requestType: TYPE,
        comment: 'خارج الخطة',
        cuts: [],
      },
    );
    const fields = recorded()[0]?.changes.map((c) => c.field);
    expect(fields).toEqual([
      'status',
      'decision',
      'step',
      'level',
      'permissionKey',
      'requestType',
      'comment',
    ]);
  });
});

describe('a return for amendment (OD-72 B; design §10.2; P2.4)', () => {
  const pending = request({ status: 'pendingApproval', number: 'PR-2026-000003', __v: 3 });

  it('one `statusChange` row: back to draft, the reason, the round it archived, the lines it folded — then the signal', async () => {
    await auditPurchaseRequestReturned(
      pending,
      { ...pending, status: 'draft', __v: 4 },
      {
        reason: 'أضف المواصفات',
        round: 1,
        folded: [
          { itemCode: 'ITM-00001', from: 5, to: 3 },
          { itemCode: 'ITM-00002', from: 2, to: 0 },
        ],
      },
    );
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'statusChange',
        changes: [
          { field: 'status', old: 'pendingApproval', new: 'draft' },
          { field: 'reason', old: null, new: 'أضف المواصفات' },
          { field: 'round', old: null, new: 1 },
          {
            field: 'folded',
            old: null,
            new: [
              { itemCode: 'ITM-00001', from: 5, to: 3 },
              { itemCode: 'ITM-00002', from: 2, to: 0 },
            ],
          },
        ],
      },
    ]);
    expect(signals()).toEqual([expect.objectContaining({ branchId: String(BRANCH) })]);
  });

  it('a round with no cut folds nothing, and names no `folded`', async () => {
    await auditPurchaseRequestReturned(
      pending,
      { ...pending, status: 'draft', __v: 4 },
      {
        reason: 'راجع الكميات',
        round: 2,
        folded: [],
      },
    );
    expect(recorded()[0]?.changes.map((c) => c.field)).toEqual(['status', 'reason', 'round']);
  });
});

describe('a cancel or a withdrawal (OD-28 A; design §10.2; P2.5)', () => {
  const cancelled = { status: 'cancelled' as const, cancelledAt: AT, cancelledByUserId: USER };

  it('one `cancel` row: the status’s move and the reason — then the branch signal', async () => {
    const pending = request({ status: 'pendingApproval', number: 'PR-2026-000004', __v: 2 });
    await auditPurchaseRequestCancelled(pending, {
      ...pending,
      ...cancelled,
      cancelReason: 'اشتُري خارجيًا',
      __v: 3,
    });
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'cancel',
        changes: [
          { field: 'status', old: 'pendingApproval', new: 'cancelled' },
          { field: 'reason', old: null, new: 'اشتُري خارجيًا' },
        ],
      },
    ]);
    // `cancel` is not a broadcast verb: the signal is what reaches the requester's branch room.
    expect(signals()).toEqual([
      expect.objectContaining({
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'update',
        branchId: String(BRANCH),
      }),
    ]);
  });

  it('a draft that never took a number ends with no reason, and its row names none', async () => {
    await auditPurchaseRequestCancelled(request(), {
      ...request(),
      ...cancelled,
      cancelReason: null,
      __v: 1,
    });
    expect(recorded()[0]?.changes).toEqual([{ field: 'status', old: 'draft', new: 'cancelled' }]);
    expect(signals()).toHaveLength(1);
  });

  it('one that a scheduled task did names the task, and no person as its actor (P6 plan §7.10)', async () => {
    const [why, task] = ['انتهاء خدمة مقدم الطلب', 'administration.leaverDrafts'];
    const after = { ...request(), ...cancelled, cancelledByUserId: null, cancelReason: why };
    await auditPurchaseRequestCancelled({ status: 'draft' }, after, task);
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'cancel',
        actor: { userId: null, ip: null, userAgent: null },
        changes: [
          { field: 'status', old: 'draft', new: 'cancelled' },
          { field: 'reason', old: null, new: why },
          { field: 'source', old: null, new: task },
        ],
      },
    ]);
    expect(signals()).toHaveLength(1);
  });
});

describe('a cancel of what is left (P4 plan §7.7; P4.3)', () => {
  const cuts = [{ itemCode: 'STN-000001', qty: 3 }];

  it('one `cancel` row that says its scope: the lines and how much of each, the order status it settled, the reason — then the branch signal', async () => {
    const partly = request({ status: 'approved', orderStatus: 'partiallyOrdered', __v: 4 });
    const after = { ...partly, orderStatus: 'fullyOrdered' as const, __v: 5 };
    // What the service hands over holds the line's id too; the row names no id.
    const chosen = cuts.map((cut) => ({ ...cut, lineId: ITEM }));
    await auditPurchaseRequestRemainderCancelled(partly, after, {
      reason: 'الباقي متوفر',
      cuts: chosen,
    });
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'cancel',
        changes: [
          { field: 'scope', old: null, new: 'remainder' },
          { field: 'lines', old: null, new: cuts },
          { field: 'orderStatus', old: 'partiallyOrdered', new: 'fullyOrdered' },
          { field: 'reason', old: null, new: 'الباقي متوفر' },
        ],
      },
    ]);
    expect(signals()).toEqual([
      expect.objectContaining({
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'update',
        branchId: String(BRANCH),
      }),
    ]);
  });

  it('names no order status while something is still open', async () => {
    const partly = request({ status: 'approved', orderStatus: 'partiallyOrdered', __v: 4 });
    await auditPurchaseRequestRemainderCancelled(
      partly,
      { ...partly, __v: 5 },
      { reason: 'x', cuts },
    );
    const [row] = recorded() as { changes: { field: string }[] }[];
    expect(row?.changes.map((change) => change.field)).toEqual(['scope', 'lines', 'reason']);
  });

  it('says where the cancel closed the request, for its last order had ended before it (P5 plan §10.2)', async () => {
    const partly = request({ status: 'approved', orderStatus: 'partiallyOrdered', __v: 4 });
    await auditPurchaseRequestRemainderCancelled(
      partly,
      { ...partly, status: 'closed', orderStatus: 'fullyOrdered', __v: 5 },
      { reason: 'x', cuts },
    );
    const [row] = recorded() as { action: string; changes: { field: string }[] }[];
    expect(row?.action).toBe('cancel');
    expect(row?.changes).toContainEqual({ field: 'status', old: 'approved', new: 'closed' });
    expect(row?.changes).toHaveLength(5);
  });
});

describe('a request closed by the end of its last order (P5 plan §10.2)', () => {
  it('is one `complete` row that names the order, and its signal is the order’s act to send', async () => {
    const purchaseOrder = { id: '64a0000000000000000000e7', number: 'PO-2026-000001' };
    await auditPurchaseRequestClosed(request({ status: 'closed', orderStatus: 'fullyOrdered' }), {
      purchaseOrder,
    });
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'complete',
        changes: [
          { field: 'status', old: 'approved', new: 'closed' },
          { field: 'purchaseOrder', old: null, new: purchaseOrder },
        ],
      },
    ]);
    expect(signals()).toEqual([]);
  });
});

describe('a file linked or its link removed (P2.6; design §10.2, §11.4)', () => {
  const file = { categoryKey: 'administration-request-attachments', label: 'مواصفات الطابعة' };

  it('a link is one `update` row, `attachment` from nothing to the file, then the branch signal', async () => {
    await auditPurchaseRequestAttachmentAdded(request({ __v: 1 }), file);
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'update',
        changes: [
          {
            field: 'attachment',
            old: null,
            new: 'administration-request-attachments:مواصفات الطابعة',
          },
        ],
      },
    ]);
    expect(signals()).toEqual([
      expect.objectContaining({
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'update',
        branchId: String(BRANCH),
      }),
    ]);
  });

  it('a removal is one `update` row, `attachment` from the file to nothing, then the branch signal', async () => {
    await auditPurchaseRequestAttachmentRemoved(request({ __v: 2 }), file);
    expect(recorded()).toEqual([
      {
        entityRef: purchaseRequestEntityRef('64a0000000000000000000f1'),
        action: 'update',
        changes: [
          {
            field: 'attachment',
            old: 'administration-request-attachments:مواصفات الطابعة',
            new: null,
          },
        ],
      },
    ]);
    expect(signals()).toEqual([expect.objectContaining({ branchId: String(BRANCH) })]);
  });

  it('records before it signals, so a screen that reads again finds the row', async () => {
    const order: string[] = [];
    mocks.record.mockImplementation(async () => {
      order.push('record');
    });
    mocks.publish.mockImplementation(() => {
      order.push('signal');
    });
    await auditPurchaseRequestAttachmentAdded(request(), file);
    await auditPurchaseRequestAttachmentRemoved(request(), file);
    expect(order).toEqual(['record', 'signal', 'record', 'signal']);
  });
});
