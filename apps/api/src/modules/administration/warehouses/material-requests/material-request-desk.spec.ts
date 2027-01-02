// Material requests on management's desk (P6 plan §11.3; P6.2): a row for one whose live rung is the
// company's, or that the reader may decide, the longest wait first; who asked, for which department, how
// many lines and of which store, for whoever opens the page, since nothing in it is priced; and the
// decision and whom it waits on, the record's own service's. The service and the repository are mocked:
// what they answer is their own specs'.
import { notificationTargetPath, type ApprovalTrailDto, type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  trailFor: vi.fn(),
  actionsFor: vi.fn(),
  decide: vi.fn(),
  awaitedApprovers: vi.fn(),
}));
vi.mock('./material-request.repository', () => ({
  administrationMaterialRequestRepository: { list: mocks.list },
}));
vi.mock('./material-request.service', () => ({
  administrationMaterialRequestService: {
    trailFor: mocks.trailFor,
    actionsFor: mocks.actionsFor,
    decide: mocks.decide,
    awaitedApprovers: mocks.awaitedApprovers,
  },
}));

const { decisionDesk, decisionDesks } = await import('../../../../platform/approvals');
const { registerMaterialRequestDesk } = await import('./material-request-desk');

const REQUEST = '64a0000000000000000000f1';
const NEWER = '64a0000000000000000000f2';
const BRANCH = '64a0000000000000000000b1';
const APPROVER = '64a0000000000000000000a1';
const WAREHOUSE = { ar: 'مخزن المطبوعات', en: 'Stationery warehouse' };
const DEPARTMENT = { ar: 'خدمة العملاء', en: 'Customer service' };

const waiting = (over: Record<string, unknown> = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: new Types.ObjectId(REQUEST),
    number: 'MR-2026-000001',
    branchId: new Types.ObjectId(BRANCH),
    requesterName: 'منى سالم',
    requester: { departmentName: DEPARTMENT },
    warehouse: { code: 'WH-1', name: WAREHOUSE },
    lines: [
      { itemCode: 'ITM-00001', qty: 7, notes: 'للمكتب الأمامي' },
      { itemCode: 'ITM-00002', qty: 2, notes: null },
    ],
    notes: 'احتياج الشهر',
    submittedAt: new Date('2026-12-20T08:00:00.000Z'),
    createdAt: new Date('2026-12-19T08:00:00.000Z'),
    __v: 4,
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;

const trail = (level: 'branch' | 'organization', viewerMayDecide = false): ApprovalTrailDto =>
  ({
    steps: [{ level: 'branch' }, { level }],
    currentStep: 1,
    viewerMayDecide,
    viewerMayOverride: false,
  }) as unknown as ApprovalTrailDto;

/** A reader of the page, of another branch, with the requests' keys a case gives. */
const reader = (permissions: Record<string, DataScope> = {}): AuthContext =>
  ({
    userId: '64a0000000000000000000a9',
    branchId: '64a0000000000000000000b2',
    permissions,
  }) as unknown as AuthContext;

const desk = () => {
  const found = decisionDesk('administration.materialRequest');
  if (found === null) throw new Error('the requests have no desk');
  return found;
};

const row = {
  id: REQUEST,
  number: 'MR-2026-000001',
  requesterName: 'منى سالم',
  departmentName: DEPARTMENT,
  branchId: BRANCH,
  // No item, no quantity and no note.
  detail: { kind: 'materialRequest', lineCount: 2, warehouseName: WAREHOUSE },
  waitingSince: '2026-12-20T08:00:00.000Z',
  path: `/administration/material-requests/${REQUEST}`,
  mayDecide: false,
  version: 4,
};

beforeEach(() => {
  vi.resetAllMocks();
  registerMaterialRequestDesk();
  mocks.list.mockResolvedValue({ items: [waiting()], total: 1 });
  mocks.trailFor.mockResolvedValue(trail('organization'));
  mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: false }]);
});

describe('what waits on management', () => {
  it('is one desk, that reads the hundred requests longest on a chain, each branch’s', async () => {
    expect(
      decisionDesks().filter(({ requestType }) =>
        requestType.startsWith('administration.materialRequest'),
      ),
    ).toHaveLength(1);
    await desk().waiting(reader({ 'administrationMaterialRequest.approve': 'branch' }));
    // No scope handed in: the page's own permission opened the whole company's.
    expect(mocks.list.mock.calls).toEqual([
      [
        {
          filter: { status: { $in: ['pendingApproval'] } },
          page: 1,
          pageSize: 100,
          sortBy: 'submittedAt',
          sortDir: 'asc',
          sortableFields: ['submittedAt'],
        },
      ],
    ]);
  });

  it.each([
    ['nobody’s key', {}],
    ['the key that reads them', { 'administrationMaterialRequest.view': 'organization' }],
  ] as [string, Record<string, DataScope>][])(
    'says who asked, for which department, how many lines and of which store, and nothing more, to whoever opens the page with %s',
    async (_, keys) => {
      expect(await desk().waiting(reader(keys))).toEqual([row]);
    },
  );

  it('keeps them as they were read, the longest wait first, each since it was sent', async () => {
    mocks.list.mockResolvedValue({
      items: [
        waiting(),
        waiting({
          _id: new Types.ObjectId(NEWER),
          submittedAt: new Date('2026-12-22T08:00:00.000Z'),
        }),
      ],
      total: 2,
    });
    const rows = await desk().waiting(reader());
    expect(rows.map(({ id, waitingSince }) => [id, waitingSince])).toEqual([
      [REQUEST, '2026-12-20T08:00:00.000Z'],
      [NEWER, '2026-12-22T08:00:00.000Z'],
    ]);
  });

  it('leaves out one still with its branch, unless the reader may decide it, and one whose chain cannot be read', async () => {
    mocks.trailFor.mockResolvedValue(trail('branch'));
    expect(await desk().waiting(reader())).toEqual([]);
    mocks.trailFor.mockResolvedValue(null);
    expect(await desk().waiting(reader())).toEqual([]);
    mocks.trailFor.mockResolvedValue(trail('branch', true));
    mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: true }]);
    expect(await desk().waiting(reader())).toEqual([{ ...row, mayDecide: true }]);
  });

  it('offers a decision to nobody whom the record would refuse, nor to one who would step in by the override', async () => {
    mocks.trailFor.mockResolvedValue(trail('organization', true));
    expect(await desk().waiting(reader())).toMatchObject([{ mayDecide: false }]);
    mocks.trailFor.mockResolvedValue(trail('organization', false));
    mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: true }]);
    expect(await desk().waiting(reader())).toMatchObject([{ mayDecide: false }]);
  });

  it('asks the record what this reader may do, by the trail read for them', async () => {
    const ctx = reader({ 'administrationMaterialRequest.approve': 'organization' });
    const seen = trail('organization', true);
    mocks.trailFor.mockResolvedValue(seen);
    mocks.actionsFor.mockReturnValue([
      { key: 'cancel', enabled: true },
      { key: 'decide', enabled: true },
    ]);
    expect(await desk().waiting(ctx)).toMatchObject([{ mayDecide: true }]);
    expect(mocks.trailFor).toHaveBeenCalledWith(
      expect.objectContaining({ number: 'MR-2026-000001' }),
      ctx,
    );
    expect(mocks.actionsFor).toHaveBeenCalledWith(
      expect.objectContaining({ number: 'MR-2026-000001' }),
      ctx,
      // The desk offers no cancel, so it asks neither whether `.view` reads the request nor whether a stock
      // issue of it is in draft.
      { trail: seen, viewReads: false, draftIssue: false },
    );
  });

  it('names no department where the copy of its requester has none', async () => {
    mocks.list.mockResolvedValue({ items: [waiting({ requester: {} })], total: 1 });
    expect(await desk().waiting(reader())).toMatchObject([{ departmentName: null }]);
  });
});

describe('the decision and the note', () => {
  it('decides through the request’s own service, whose body it checks', async () => {
    const ctx = reader();
    await desk().decide(
      REQUEST,
      { decision: 'rejected', comment: 'الكمية أكبر من الحاجة', version: 4 },
      ctx,
    );
    expect(mocks.decide.mock.calls).toEqual([
      [REQUEST, { decision: 'rejected', comment: 'الكمية أكبر من الحاجة', version: 4 }, ctx],
    ]);
    await expect(
      desk().decide(REQUEST, { decision: 'approved', comment: null, version: -1 }, ctx),
    ).rejects.toThrow();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('lets the service’s refusal through, for the page to say', async () => {
    mocks.decide.mockRejectedValue(new Error('not your step'));
    await expect(
      desk().decide(REQUEST, { decision: 'approved', comment: null, version: 4 }, reader()),
    ).rejects.toThrow('not your step');
  });

  it.each([[[APPROVER]], [[]], [null]])(
    'asks the service whom it waits on, for a note, and answers as it does: %j',
    async (answer) => {
      mocks.awaitedApprovers.mockResolvedValue(answer);
      expect(await desk().waitsOn(REQUEST)).toEqual(answer);
      expect(mocks.awaitedApprovers).toHaveBeenCalledWith(REQUEST);
    },
  );

  it('opens the request itself from a note: who decides it may not open the page', () => {
    expect(notificationTargetPath(desk().recordOf?.(REQUEST), 'n1')).toBe(
      `/administration/material-requests/${REQUEST}`,
    );
  });
});
