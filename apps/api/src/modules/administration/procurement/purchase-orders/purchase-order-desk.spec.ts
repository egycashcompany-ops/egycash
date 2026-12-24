// Purchase orders on management's desk (P4 plan §11.4; OD-73 A): one desk for every band; a row for an
// order whose live rung is the company's, or that the reader may decide; who buys and how many lines for
// whoever opens the page, and the supplier and the total only where the reader's own key opens the order;
// and the decision and whom it waits on, the record's own service's. The service and the repository are
// mocked: what they answer is their own specs'.
import { notificationTargetPath, type ApprovalTrailDto, type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  trailFor: vi.fn(),
  actionsFor: vi.fn(),
  decide: vi.fn(),
  awaitedApprovers: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { list: mocks.list },
}));
vi.mock('./purchase-order.service', () => ({
  administrationPurchaseOrderService: {
    trailFor: mocks.trailFor,
    actionsFor: mocks.actionsFor,
    decide: mocks.decide,
    awaitedApprovers: mocks.awaitedApprovers,
  },
}));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: { resolve: mocks.resolve },
}));

const { decisionDesk, decisionDesks } = await import('../../../../platform/approvals');
const { registerPurchaseOrderDesk } = await import('./purchase-order-desk');

const ORDER = '64a0000000000000000000f1';
const BRANCH = '64a0000000000000000000b1';
const BUYER = '64a0000000000000000000a1';
const SUPPLIER = { ar: 'مكتبة النخيل', en: 'Palm Stationers' };

const order = (over: Record<string, unknown> = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(ORDER),
    number: 'PO-2026-000001',
    branchId: new Types.ObjectId(BRANCH),
    createdBy: new Types.ObjectId(BUYER),
    supplier: { code: 'SUP-00001', name: SUPPLIER },
    lines: [{}, {}],
    finalTotalMinor: 1_250_050,
    currency: 'EGP',
    submittedAt: new Date('2026-12-20T08:00:00.000Z'),
    createdAt: new Date('2026-12-19T08:00:00.000Z'),
    __v: 4,
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

const trail = (level: 'branch' | 'organization', viewerMayDecide = false): ApprovalTrailDto =>
  ({
    steps: [{ level: 'branch' }, { level }],
    currentStep: 1,
    viewerMayDecide,
    viewerMayOverride: false,
  }) as unknown as ApprovalTrailDto;

/** A reader of the page, with the order's keys a case gives. */
const reader = (permissions: Record<string, DataScope> = {}): AuthContext =>
  ({
    userId: '64a0000000000000000000a9',
    branchId: BRANCH,
    permissions,
  }) as unknown as AuthContext;

const desk = () => {
  const found = decisionDesk('administration.purchaseOrder');
  if (found === null) throw new Error('the orders have no desk');
  return found;
};

beforeEach(() => {
  vi.resetAllMocks();
  registerPurchaseOrderDesk();
  mocks.list.mockResolvedValue({ items: [order()], total: 1 });
  mocks.trailFor.mockResolvedValue(trail('organization'));
  mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: false }]);
  mocks.resolve.mockResolvedValue(
    new Map([[BUYER, { displayName: { ar: 'منى سالم', en: 'Mona Salem' } }]]),
  );
});

describe('what waits on management', () => {
  it('is one desk, whatever the band, that reads the hundred orders longest on a chain, each branch’s', async () => {
    expect(
      decisionDesks().filter(({ requestType }) =>
        requestType.startsWith('administration.purchaseOrder'),
      ),
    ).toHaveLength(1);
    await desk().waiting(reader());
    expect(mocks.list).toHaveBeenCalledWith({
      filter: { status: { $in: ['pendingApproval'] } },
      page: 1,
      pageSize: 100,
      sortBy: 'submittedAt',
      sortDir: 'asc',
      sortableFields: ['submittedAt'],
    });
  });

  it('says who buys and how many lines to whoever opens the page, and no supplier and no total', async () => {
    const rows = await desk().waiting(reader());
    expect(rows).toEqual([
      {
        id: ORDER,
        number: 'PO-2026-000001',
        requesterName: 'منى سالم',
        departmentName: null,
        branchId: BRANCH,
        detail: {
          kind: 'purchaseOrder',
          lineCount: 2,
          supplierName: null,
          finalTotal: null,
          currency: 'EGP',
        },
        waitingSince: '2026-12-20T08:00:00.000Z',
        path: `/administration/purchase-orders/${ORDER}`,
        mayDecide: false,
        version: 4,
      },
    ]);
  });

  it.each([
    ['administrationPurchaseOrder.view', 'organization', true],
    ['administrationPurchaseOrder.approve', 'organization', true],
    ['administrationPurchaseOrder.view', 'branch', true],
    ['administrationPurchaseOrder.issue', 'organization', false],
  ] as [string, DataScope, boolean][])(
    '%s at %s scope opens the order: %s, and the supplier and the total with it',
    async (key, scope, opens) => {
      const [row] = await desk().waiting(reader({ [key]: scope }));
      expect(row?.detail).toMatchObject(
        opens
          ? { supplierName: SUPPLIER, finalTotal: 12_500.5 }
          : { supplierName: null, finalTotal: null },
      );
    },
  );

  it('keeps an order of another branch to its count for a reader of one branch', async () => {
    mocks.list.mockResolvedValue({
      items: [order({ branchId: new Types.ObjectId('64a0000000000000000000b2') })],
    });
    const [row] = await desk().waiting(reader({ 'administrationPurchaseOrder.view': 'branch' }));
    expect(row?.detail).toMatchObject({ supplierName: null, finalTotal: null });
  });

  it('leaves out an order still with its branch, unless the reader may decide it, and one whose chain cannot be read', async () => {
    mocks.trailFor.mockResolvedValue(trail('branch'));
    expect(await desk().waiting(reader())).toEqual([]);
    mocks.trailFor.mockResolvedValue(null);
    expect(await desk().waiting(reader())).toEqual([]);
    mocks.trailFor.mockResolvedValue(trail('branch', true));
    mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: true }]);
    expect(await desk().waiting(reader())).toMatchObject([{ mayDecide: true }]);
  });

  it('offers a decision to nobody whom the record would refuse, nor to one who would step in by the override', async () => {
    mocks.trailFor.mockResolvedValue(trail('organization', true));
    expect(await desk().waiting(reader())).toMatchObject([{ mayDecide: false }]);
    mocks.trailFor.mockResolvedValue(trail('organization', false));
    mocks.actionsFor.mockReturnValue([{ key: 'decide', enabled: true }]);
    expect(await desk().waiting(reader())).toMatchObject([{ mayDecide: false }]);
  });

  it('names the buyer in English where no Arabic name is held, and nobody where the login is gone', async () => {
    mocks.resolve.mockResolvedValue(new Map([[BUYER, { displayName: { ar: '', en: 'Mona' } }]]));
    expect(await desk().waiting(reader())).toMatchObject([{ requesterName: 'Mona' }]);
    mocks.resolve.mockResolvedValue(new Map());
    expect(await desk().waiting(reader())).toMatchObject([{ requesterName: '' }]);
  });
});

describe('the decision and the note', () => {
  it('decides through the order’s own service, whose body it checks', async () => {
    const ctx = reader();
    await desk().decide(ORDER, { decision: 'approved', comment: null, version: 4 }, ctx);
    expect(mocks.decide).toHaveBeenCalledWith(
      ORDER,
      expect.objectContaining({ decision: 'approved', version: 4 }),
      ctx,
    );
    await expect(
      desk().decide(ORDER, { decision: 'approved', comment: null, version: -1 }, ctx),
    ).rejects.toThrow();
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('asks the service whom the order waits on, for a note', async () => {
    mocks.awaitedApprovers.mockResolvedValue([BUYER]);
    expect(await desk().waitsOn(ORDER)).toEqual([BUYER]);
    expect(mocks.awaitedApprovers).toHaveBeenCalledWith(ORDER);
  });

  it('opens the order itself from a note: who decides it may not open the page', () => {
    expect(notificationTargetPath(desk().recordOf?.(ORDER), 'n1')).toBe(
      `/administration/purchase-orders/${ORDER}`,
    );
  });
});
