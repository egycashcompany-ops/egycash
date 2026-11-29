// The daily sweep (P2 plan §11.2, §12.1; P2.7): its declaration as the manifest writes it; a
// reminder to each eligible approver only once the wait began on an earlier Cairo date — the
// submission's, or the round's latest decision's — and never to pair A1 or the round's deciders;
// with nobody eligible, P2.4's stuck notice to the audience the rungs left choose; every notice
// keyed by its request, its first unsettled rung and the Cairo day; what it hands the engine — the
// request's own Unit, its round and the chain pinned at submission; the `_id` cursor across pages,
// which a decision moving a request out mid-run neither skips past nor repeats; a send that fails
// failing the run once the rest are swept; one line of what a run did; and nothing written — no
// request, no audit row, no signal.
//
// The platform barrels are mocked, as the isolation spec admits only barrel paths, and the
// module's own adapter, rules and notices run for real on them: the engine answers the live
// rung's holders, the organization the copy, the permission service each audience. What the
// notification service then does with a key it has seen is the integration suite's.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  writes: {
    create: vi.fn(),
    updateById: vi.fn(),
    appendDecision: vi.fn(),
    archiveRound: vi.fn(),
    pushAttachment: vi.fn(),
    pullAttachment: vi.fn(),
  },
  currentApprovers: vi.fn(),
  statusFor: vi.fn(),
  findDepartment: vi.fn(),
  notify: vi.fn(),
  holders: vi.fn(),
  record: vi.fn(),
  publish: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
}));

vi.mock('./purchase-request.repository', () => ({
  PENDING_APPROVAL_PAGE: 100,
  administrationPurchaseRequestRepository: { pendingApprovalAfter: mocks.after, ...mocks.writes },
}));
vi.mock('../../../../platform/approvals', () => ({
  registerApprovalRequestType: vi.fn(),
  approvalService: { currentApprovers: mocks.currentApprovers, statusFor: mocks.statusFor },
  pinOf: vi.fn(),
  readApprovalPin: (doc: { approvalWorkflowId?: unknown; approvalChainShape?: unknown[] }) =>
    doc.approvalWorkflowId === null || doc.approvalWorkflowId === undefined
      ? null
      : { workflowId: String(doc.approvalWorkflowId), steps: doc.approvalChainShape ?? [] },
}));
vi.mock('../../../../platform/organization', () => ({
  departmentRepository: { findById: mocks.findDepartment },
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));

const { purchaseRequestSweeps, remindsOn, waitBeganAt } = await import('./purchase-request-sweeps');

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (relative: string): string => readFileSync(join(HERE, relative), 'utf8');

const BRANCH = new Types.ObjectId('64a0000000000000000000b1');
const COPY = new Types.ObjectId('64a0000000000000000000d1');
const REQUESTER = '64a0000000000000000000a1';
const APPROVER = '64a0000000000000000000a2';
const SECOND = '64a0000000000000000000a3';
const OVERRIDER = '64a0000000000000000000a4';
const OVERRIDER_2 = '64a0000000000000000000a5';
const BLIND = '64a0000000000000000000a6';
const KEY = 'administrationPurchaseRequest.approve';
const UNIT_RUNG = { permissionKey: KEY, level: 'unit' as const, label: null };
const BRANCH_RUNG = { permissionKey: KEY, level: 'branch' as const, label: null };
const DEPARTMENT_RUNG = { permissionKey: KEY, level: 'department' as const, label: null };

/** 08:00 in Cairo on 2026-11-29 (UTC+2 in November): the run's one instant. */
const NOW = new Date('2026-11-29T06:00:00.000Z');
const TODAY = '2026-11-29';
const REMINDER = 'administration.purchaseRequest.reminder';
const TYPE = 'administration.purchaseRequest';
const WORKFLOW = '64a0000000000000000000f9';
const STUCK = 'administration.purchaseRequest.stuck';

let serial = 0;
const oid = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));

/** A request waiting on its chain: submitted by its requester, with the entries a case gives. */
const waiting = (
  over: Partial<AdministrationPurchaseRequestDoc> = {},
): AdministrationPurchaseRequestDoc => {
  serial += 1;
  return {
    _id: oid(0x1000 + serial),
    number: `PR-2026-${String(serial).padStart(6, '0')}`,
    status: 'pendingApproval',
    branchId: BRANCH,
    departmentId: COPY,
    requesterUserId: new Types.ObjectId(REQUESTER),
    createdBy: new Types.ObjectId(REQUESTER),
    submittedBy: new Types.ObjectId(REQUESTER),
    submittedAt: new Date('2026-11-25T08:00:00.000Z'),
    approvalRequestType: 'administration.purchaseRequest',
    approvalWorkflowId: new Types.ObjectId(WORKFLOW),
    approvalChainShape: [UNIT_RUNG, BRANCH_RUNG],
    approvalSteps: [],
    ...over,
  } as unknown as AdministrationPurchaseRequestDoc;
};

/** The round's entry for one rung, decided by `by` at `at`. */
const entry = (stepIndex: number, by: string, at: string) => ({
  stepIndex,
  outcome: 'approved' as const,
  deciderUserId: new Types.ObjectId(by),
  decidedAt: new Date(at),
  comment: null,
  overriddenWith: null,
  stepLabel: null,
  deciderName: 'معتمد',
});

/** The store the repository reads a page of: pending requests after `lastId`, in `_id` order. */
const pagesOf = (store: AdministrationPurchaseRequestDoc[]) =>
  mocks.after.mockImplementation((lastId: Types.ObjectId | null) =>
    // A sweep that never moved its cursor would read the first page for ever: fail it instead.
    mocks.after.mock.calls.length > 10
      ? Promise.reject(new Error('the sweep keeps reading pages'))
      : Promise.resolve(
          store
            .filter((doc) => doc.status === 'pendingApproval')
            .filter((doc) => lastId === null || String(doc._id) > String(lastId))
            .sort((a, b) => String(a._id).localeCompare(String(b._id)))
            .slice(0, 100),
        ),
  );

/** Every notice sent, as template, recipients, the request it opens and its key. */
const sent = () =>
  mocks.notify.mock.calls.map((call) => {
    const [input, options] = call as [
      { template: string; to: { userIds: string[] }; data: unknown; entityRef: unknown },
      { idempotencyKey?: string } | undefined,
    ];
    return { template: input.template, to: input.to.userIds, key: options?.idempotencyKey };
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findDepartment.mockResolvedValue({ _id: COPY, branchId: BRANCH, catalogId: null });
  mocks.currentApprovers.mockResolvedValue([APPROVER, REQUESTER, SECOND]);
  mocks.notify.mockResolvedValue([]);
  mocks.holders.mockImplementation((key: string, scope: string) => {
    const at = scope === 'organization' ? 'org' : 'branch';
    const table: Record<string, string[]> = {
      'approval.override@org': [OVERRIDER, OVERRIDER_2, BLIND],
      'administrationPurchaseRequest.view@org': [OVERRIDER, APPROVER],
      'administrationPurchaseRequest.approve@org': [OVERRIDER_2],
      'approval.override@branch': [OVERRIDER],
      'administrationPurchaseRequest.view@branch': [OVERRIDER],
      'administrationPurchaseRequest.approve@branch': [],
    };
    return Promise.resolve(table[`${key}@${at}`] ?? []);
  });
});

describe('the declaration (P2 plan §11.2)', () => {
  it('is the manifest’s first scheduled task: its key, owner, cron and handler, retried by default', () => {
    const manifest = read('../../administration.module.ts');
    const tasks = manifest.slice(manifest.indexOf('scheduledTasks: ['));
    const declaration = tasks.slice(0, tasks.indexOf('\n  ],'));
    expect(declaration).toContain("key: 'administration.purchaseRequestApprovals'");
    expect(declaration).toContain(
      "'Remind approvers of purchase requests awaiting a decision, and report the stuck ones'",
    );
    expect(declaration).toContain("cron: '0 6 * * *'");
    expect(declaration).toContain("ownerService: 'administration'");
    expect(declaration).toContain('await purchaseRequestSweeps.run();');
    expect(declaration).not.toContain('retry');
  });
});

describe('when a wait began (P2 plan §11.2)', () => {
  it('is the round’s latest decision, else the submission', () => {
    const submittedAt = new Date('2026-11-20T08:00:00.000Z');
    expect(waitBeganAt({ submittedAt, approvalSteps: [] })).toEqual(submittedAt);
    expect(
      waitBeganAt({
        submittedAt,
        approvalSteps: [
          entry(0, APPROVER, '2026-11-26T09:00:00.000Z'),
          entry(1, SECOND, '2026-11-27T09:00:00.000Z'),
        ],
      } as unknown as AdministrationPurchaseRequestDoc),
    ).toEqual(new Date('2026-11-27T09:00:00.000Z'));
    expect(waitBeganAt({ submittedAt: null, approvalSteps: [] })).toBeNull();
  });

  it.each([
    // Cairo is UTC+2 in November and UTC+3 in summer: the day turns at Cairo's midnight.
    ['2026-11-28T21:59:59.999Z', '2026-11-29', true],
    ['2026-11-28T22:00:00.000Z', '2026-11-29', false],
    ['2026-07-15T20:59:59.999Z', '2026-07-16', true],
    ['2026-07-15T21:00:00.000Z', '2026-07-16', false],
    ['2026-11-29T05:00:00.000Z', '2026-11-29', false],
  ])('a wait begun at %s is reminded on %s: %s', (at, today, reminded) => {
    expect(remindsOn({ submittedAt: new Date(at), approvalSteps: [] }, today)).toBe(reminded);
  });

  it('a request with no wait on record is never reminded', () => {
    expect(remindsOn({ submittedAt: null, approvalSteps: [] }, TODAY)).toBe(false);
  });
});

describe('a run (P2 plan §11.2)', () => {
  it('reminds each eligible approver once the wait began on an earlier Cairo date — never the same day, never pair A1 or the round’s deciders', async () => {
    const yesterday = waiting({ submittedAt: new Date('2026-11-28T21:59:59.000Z') });
    const today = waiting({ submittedAt: new Date('2026-11-28T22:00:00.000Z') });
    const movedOnToday = waiting({
      submittedAt: new Date('2026-11-20T08:00:00.000Z'),
      approvalSteps: [entry(0, SECOND, '2026-11-29T05:00:00.000Z')],
    } as Partial<AdministrationPurchaseRequestDoc>);
    const movedOnBefore = waiting({
      submittedAt: new Date('2026-11-20T08:00:00.000Z'),
      approvalSteps: [entry(0, SECOND, '2026-11-28T10:00:00.000Z')],
    } as Partial<AdministrationPurchaseRequestDoc>);
    pagesOf([yesterday, today, movedOnToday, movedOnBefore]);

    await purchaseRequestSweeps.run(NOW);

    expect(sent()).toEqual([
      {
        template: REMINDER,
        // The holders less the requester (pair A1), in the engine's order.
        to: [APPROVER, SECOND],
        key: `${REMINDER}:${String(yesterday._id)}:0:${TODAY}`,
      },
      {
        template: REMINDER,
        // Less the rung-0 decider too (pair B1), and keyed by the rung it waits on now.
        to: [APPROVER],
        key: `${REMINDER}:${String(movedOnBefore._id)}:1:${TODAY}`,
      },
    ]);
    const [input] = mocks.notify.mock.calls[0] as [{ data: unknown; entityRef: unknown }];
    expect(input.data).toEqual({ number: yesterday.number });
    expect(input.entityRef).toEqual({
      moduleId: 'administration',
      entityType: 'purchaseRequest',
      entityId: String(yesterday._id),
    });

    // What the engine is handed (P2 plan §1.2 item 17): the request's own Unit, its round as the
    // engine reads entries, and the chain pinned at submission — never the live one.
    const unit = {
      branchId: String(BRANCH),
      departmentId: String(COPY),
      departmentCatalogId: null,
    };
    const pin = { workflowId: WORKFLOW, steps: [UNIT_RUNG, BRANCH_RUNG] };
    expect(mocks.currentApprovers).toHaveBeenNthCalledWith(1, {
      requestType: TYPE,
      unit,
      decisions: [],
      pin,
    });
    expect(mocks.currentApprovers).toHaveBeenNthCalledWith(4, {
      requestType: TYPE,
      unit,
      decisions: [
        {
          stepIndex: 0,
          outcome: 'approved',
          deciderUserId: SECOND,
          decidedAt: new Date('2026-11-28T10:00:00.000Z'),
          comment: null,
          overriddenWith: null,
        },
      ],
      pin,
    });
    expect(mocks.findDepartment).toHaveBeenCalledWith(String(COPY));
    expect(mocks.info).toHaveBeenCalledWith(
      {
        module: 'administration',
        swept: 4,
        reminded: 2,
        stuck: 0,
        notDue: 2,
        copyMoved: 0,
        failed: 0,
      },
      'the purchase-request sweep is done',
    );
  });

  it('a rerun the same day sends with the same keys — the notification service’s no-op — and a run the next day with that day’s', async () => {
    const doc = waiting();
    pagesOf([doc]);
    await purchaseRequestSweeps.run(NOW);
    await purchaseRequestSweeps.run(new Date('2026-11-29T21:59:00.000Z'));
    await purchaseRequestSweeps.run(new Date('2026-11-29T22:00:00.000Z'));
    expect(sent().map((notice) => notice.key)).toEqual([
      `${REMINDER}:${String(doc._id)}:0:2026-11-29`,
      `${REMINDER}:${String(doc._id)}:0:2026-11-29`,
      `${REMINDER}:${String(doc._id)}:0:2026-11-30`,
    ]);
  });

  it('with nobody eligible, sends P2.4’s stuck notice: the organization’s override holders who can open it, when a department rung is left, keyed by its stop — whatever day its wait began', async () => {
    const stuck = waiting({
      submittedAt: new Date('2026-11-29T05:00:00.000Z'),
      approvalChainShape: [UNIT_RUNG, DEPARTMENT_RUNG],
      approvalSteps: [entry(0, APPROVER, '2026-11-29T05:30:00.000Z')],
    } as Partial<AdministrationPurchaseRequestDoc>);
    pagesOf([stuck]);
    // An unstaffed chain: the engine names nobody.
    mocks.currentApprovers.mockResolvedValue([]);

    await purchaseRequestSweeps.run(NOW);

    expect(sent()).toEqual([
      {
        template: STUCK,
        // The override holders who also hold `.view` or `.approve` there; not one with neither.
        to: [OVERRIDER, OVERRIDER_2],
        key: `${STUCK}:${String(stuck._id)}:1:${TODAY}`,
      },
    ]);
    expect(mocks.holders.mock.calls.map((call) => call[1] as string)).toEqual([
      'organization',
      'organization',
      'organization',
    ]);
  });

  it('a live rung held by pair A1 alone is stuck too; with only branch-level rungs left, the branch’s audience hears', async () => {
    const stuck = waiting({
      approvalSteps: [entry(0, APPROVER, '2026-11-26T09:00:00.000Z')],
    } as Partial<AdministrationPurchaseRequestDoc>);
    pagesOf([stuck]);
    // `statusFor` would read this chain as pending: its live rung is held — by the requester alone.
    mocks.currentApprovers.mockResolvedValue([REQUESTER]);

    await purchaseRequestSweeps.run(NOW);

    expect(sent()).toEqual([
      { template: STUCK, to: [OVERRIDER], key: `${STUCK}:${String(stuck._id)}:1:${TODAY}` },
    ]);
    expect(mocks.holders).toHaveBeenCalledWith('approval.override', 'branch', String(BRANCH));
    expect(mocks.statusFor).not.toHaveBeenCalled();
  });

  it('leaves pair A1 out of the stuck notice and keeps pair B1 (the owner’s answer of 2026-11-29): a requester holding the override and `.view` is not told, the round’s decider who holds them is', async () => {
    const stuck = waiting({
      approvalChainShape: [UNIT_RUNG, DEPARTMENT_RUNG],
      // The override holder settled rung 0: pair B1 bars their decision, never their return.
      approvalSteps: [entry(0, OVERRIDER, '2026-11-26T09:00:00.000Z')],
    } as Partial<AdministrationPurchaseRequestDoc>);
    pagesOf([stuck]);
    mocks.currentApprovers.mockResolvedValue([]);
    mocks.holders.mockImplementation((key: string) => {
      const table: Record<string, string[]> = {
        'approval.override': [REQUESTER, OVERRIDER],
        'administrationPurchaseRequest.view': [REQUESTER, OVERRIDER],
        'administrationPurchaseRequest.approve': [],
      };
      return Promise.resolve(table[key] ?? []);
    });

    await purchaseRequestSweeps.run(NOW);

    // One sender: a decision's stuck notice is this send swallowed, so it leaves them out alike.
    expect(sent()).toEqual([
      { template: STUCK, to: [OVERRIDER], key: `${STUCK}:${String(stuck._id)}:1:${TODAY}` },
    ]);
  });

  it('pages by `_id`: a request a decision moves out mid-run skips none after it, and none is swept twice', async () => {
    const store = Array.from({ length: 205 }, () => waiting());
    pagesOf(store);
    let asked = 0;
    mocks.currentApprovers.mockImplementation(() => {
      asked += 1;
      // While the 50th is swept, decisions move out one already swept and one not yet reached: an
      // offset would then start the second page one late and skip the 101st, and a re-read from
      // the start would remind the first 49 again.
      if (asked === 50) {
        for (const doc of [store[29], store[119]]) if (doc !== undefined) doc.status = 'approved';
      }
      return Promise.resolve([APPROVER]);
    });

    await purchaseRequestSweeps.run(NOW);

    const reminded = sent().map((notice) => notice.key?.split(':')[1]);
    const expected = store
      .map((doc) => String(doc._id))
      .filter((id) => id !== String(store[119]?._id));
    expect(reminded).toEqual(expected);
    expect(new Set(reminded).size).toBe(reminded.length);
    // Three pages: from the start, after the 100th, after the last of the second page.
    expect(
      mocks.after.mock.calls.map((call) => (call[0] === null ? null : String(call[0]))),
    ).toEqual([null, String(store[99]?._id), String(store[200]?._id)]);
  });

  it('writes nothing: no request, no audit row, no signal — it only notifies', async () => {
    pagesOf([waiting(), waiting({ approvalSteps: [] })]);
    mocks.currentApprovers.mockResolvedValueOnce([APPROVER]).mockResolvedValueOnce([]);
    await purchaseRequestSweeps.run(NOW);
    expect(mocks.notify).toHaveBeenCalledTimes(2);
    for (const write of Object.values(mocks.writes)) expect(write).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    // And by source: the one repository call is the page read, and no audit is reached for.
    const source = read('purchase-request-sweeps.ts');
    expect([...source.matchAll(/repository\.(\w+)\(/g)].map((m) => m[1])).toEqual([
      'pendingApprovalAfter',
    ]);
    expect(source).not.toMatch(/purchase-request-audit|platform\/audit|unitOfWork/);
  });

  it('a request whose copy left its branch is passed over and logged: nobody can act on it', async () => {
    const moved = waiting();
    pagesOf([moved, waiting()]);
    mocks.findDepartment
      .mockResolvedValueOnce({ _id: COPY, branchId: oid(0xbb), catalogId: null })
      .mockResolvedValue({ _id: COPY, branchId: BRANCH, catalogId: null });
    await purchaseRequestSweeps.run(NOW);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.key).not.toContain(String(moved._id));
    expect(mocks.warn).toHaveBeenCalledWith(
      { module: 'administration', purchaseRequestId: String(moved._id) },
      expect.any(String),
    );
  });

  it('a request the engine cannot be read for is logged and passed over; the rest are swept, and then the run fails, for the scheduler to retry', async () => {
    const broken = waiting();
    const after = waiting();
    pagesOf([broken, after]);
    mocks.currentApprovers
      .mockRejectedValueOnce(new Error('engine unavailable'))
      .mockResolvedValue([APPROVER]);
    await expect(purchaseRequestSweeps.run(NOW)).rejects.toThrow(/could not sweep 1 request/);
    expect(sent().map((notice) => notice.key)).toEqual([
      `${REMINDER}:${String(after._id)}:0:${TODAY}`,
    ]);
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({ purchaseRequestId: String(broken._id) }),
      expect.any(String),
    );
  });

  it('a send that fails — the notice, or the read of who to tell — is logged and passed over; the rest are told, and then the run fails, for the scheduler to retry', async () => {
    const unsent = waiting();
    const unread = waiting();
    const told = waiting();
    const stuck = waiting();
    pagesOf([unsent, unread, told, stuck]);
    mocks.currentApprovers
      .mockResolvedValueOnce([APPROVER])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([APPROVER])
      .mockResolvedValueOnce([]);
    // The first reminder's send fails, and so does the first stuck notice's read of its audience.
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    mocks.holders.mockRejectedValueOnce(new Error('permissions unavailable'));

    await expect(purchaseRequestSweeps.run(NOW)).rejects.toThrow(/could not sweep 2 request/);

    expect(sent().map((notice) => notice.key)).toEqual([
      `${REMINDER}:${String(unsent._id)}:0:${TODAY}`,
      `${REMINDER}:${String(told._id)}:0:${TODAY}`,
      `${STUCK}:${String(stuck._id)}:0:${TODAY}`,
    ]);
    for (const doc of [unsent, unread]) {
      expect(mocks.warn).toHaveBeenCalledWith(
        expect.objectContaining({ purchaseRequestId: String(doc._id) }),
        expect.any(String),
      );
    }
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ swept: 4, reminded: 1, stuck: 1, failed: 2 }),
      'the purchase-request sweep is done',
    );
  });

  it('the page read is the repository’s: pending only, after the cursor, in `_id` order, 100 rows, unscoped', () => {
    const source = read('purchase-request.repository.ts');
    expect(source).toContain('export const PENDING_APPROVAL_PAGE = 100;');
    const method = source.slice(source.indexOf('async pendingApprovalAfter('));
    const body = method.slice(0, method.indexOf('\n  }\n'));
    expect(body).toContain('this.baseFilter(undefined, {');
    expect(body).toContain('status: { $in: statusesWhere(APPROVAL_PENDING) }');
    expect(body).toContain('_id: { $gt: lastId }');
    expect(body).toContain('.sort({ _id: 1 })');
    expect(body).toContain('.limit(PENDING_APPROVAL_PAGE)');
    expect(body).not.toMatch(/\.skip\(/);
  });
});
