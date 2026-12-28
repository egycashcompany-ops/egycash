// What is due at the stores a reader receives in (P5 plan §4.1, §9.3, §12.1), over mocked reads: which
// branches are asked for under each reach of `.create`, and that nothing is read where there are none;
// each order's drafts, at its own store; when it is late; who may post on it; and that the answer says no
// price and names no approver. Which lines are found, and in what order, is asked of a real database in
// `administration-goods-receipts-due.spec.ts`.
import { type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scopeSelector, type AuthContext } from '../../../../shared/types';
import { type PurchaseOrderLinesDue } from '../../procurement/purchase-orders/index';
import { postingPairRefusal } from '../../shared/separation-of-duties';

const mocks = vi.hoisted(() => ({ due: vi.fn(), draftsAt: vi.fn(), names: vi.fn() }));
vi.mock('../../procurement/purchase-orders/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purchaseOrderLinesDue: mocks.due,
}));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: { draftsAt: mocks.draftsAt },
}));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { receivableOf } = await import('./goods-receipt-receivable');
const { toAdministrationReceivableOrderDto } = await import('../../administration.mappers');

const CREATE = 'administrationGoodsReceipt.create';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO, GIZA, TANTA] = [
  '64a0000000000000000000b1',
  '64a0000000000000000000b2',
  '64a0000000000000000000b3',
];
const DEPARTMENT = '64a0000000000000000000d9';
const [STORE, ANNEX] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const [ORDER, ANOTHER] = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const [KEEPER, MONA, HALA, APPROVER] = [
  '64a000000000000000000011',
  '64a000000000000000000012',
  '64a000000000000000000013',
  '64a000000000000000000014',
];

const caller = (
  scope: DataScope,
  over: Partial<AuthContext> = {},
  reach?: { branchIds: string[]; departments: { id: string; branchId: string }[] },
): AuthContext => ({
  userId: KEEPER,
  sessionId: 's',
  branchId: CAIRO,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { [CREATE]: scope },
  permissionVersion: 1,
  isPrivileged: false,
  ...(reach === undefined ? {} : { reach, keyReach: { [CREATE]: reach } }),
  ...over,
});
const inDepartment = { id: DEPARTMENT, branchId: GIZA };

const names = (ar: string, en = ar) => ({ ar, en });
const due = (over: Partial<PurchaseOrderLinesDue> = {}): PurchaseOrderLinesDue => ({
  purchaseOrderId: id(ORDER),
  number: 'PO-2026-000004',
  supplierId: id('64a0000000000000000000f9'),
  supplier: { code: 'SUP-00001', name: names('النور', 'Al Nour') },
  expectedDeliveryAt: new Date('2026-12-30T00:00:00.000Z'),
  warehouseId: id(STORE),
  warehouse: {
    code: 'CAI-01',
    name: names('الرئيسي', 'Main'),
    branchName: names('القاهرة', 'Cairo'),
  },
  branchId: id(CAIRO),
  lines: [
    {
      poLineId: id('64a0000000000000000000a1'),
      itemId: id('64a0000000000000000000c1'),
      itemCode: 'ITM-00001',
      itemName: names('ورق', 'Paper'),
      unitId: id('64a0000000000000000000e1'),
      unitName: null,
      qty: 10,
      receivedQty: 3,
      cancelledQty: 1,
      toCome: 6,
    },
  ],
  approverUserIds: [APPROVER],
  ...over,
});
const draft = (purchaseOrderId: string, warehouseId: string, createdBy: string, day: string) => ({
  _id: new Types.ObjectId(),
  number: null,
  status: 'draft',
  purchaseOrderId: id(purchaseOrderId),
  warehouseId: id(warehouseId),
  createdAt: new Date(`${day}T22:30:00.000Z`),
  createdBy: id(createdBy),
  warehouse: { code: 'CAI-01' },
});
const query = { page: 1, pageSize: 25 };
const meta = { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.due.mockResolvedValue({ items: [due()], meta });
  mocks.draftsAt.mockResolvedValue([]);
  mocks.names.mockResolvedValue(
    new Map([
      [MONA, { displayName: names('منى', 'Mona') }],
      [HALA, { displayName: names('هالة', 'Hala') }],
    ]),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

describe('whose lines are due to a reader (design §7.10)', () => {
  it.each<[string, AuthContext, 'all' | string[]]>([
    ['the company', caller('organization', { branchId: null }), 'all'],
    [
      'the company, under the top bar’s branch',
      caller('organization', { activeBranchId: GIZA }),
      [GIZA],
    ],
    ['their own branch', caller('branch'), [CAIRO]],
    [
      'their own branch, whatever else the top bar names',
      caller('branch', { activeBranchId: GIZA }),
      [CAIRO],
    ],
    [
      'two branches',
      caller('branch', {}, { branchIds: [GIZA, TANTA], departments: [] }),
      [GIZA, TANTA],
    ],
    [
      'one of their two, under the top bar',
      caller('branch', { activeBranchId: TANTA }, { branchIds: [GIZA, TANTA], departments: [] }),
      [TANTA],
    ],
    // A create would be refused in the department's branch, so nothing there is offered.
    [
      'the branch they hold whole, and not that of a department beside it',
      caller('branch', {}, { branchIds: [CAIRO], departments: [inDepartment] }),
      [CAIRO],
    ],
  ])('%s', async (_, ctx, branches) => {
    await receivableOf({ ...query, search: 'قلم' }, ctx);
    expect(mocks.due.mock.calls).toEqual([
      [
        { ...query, search: 'قلم' },
        { scope: scopeSelector(ctx, CREATE), branches },
      ],
    ]);
  });

  it('are none where no branch is reached whole, and nothing is read to say so', async () => {
    for (const [why, ctx] of [
      ['a department of their own', caller('department', { departmentId: DEPARTMENT })],
      [
        'a department elsewhere',
        caller('department', {}, { branchIds: [], departments: [inDepartment] }),
      ],
      [
        'the top bar on the department’s branch',
        caller(
          'branch',
          { activeBranchId: GIZA },
          { branchIds: [CAIRO], departments: [inDepartment] },
        ),
      ],
      ['a section', caller('section', { sectionId: DEPARTMENT })],
      ['their own records', caller('own')],
      ['a branch, for whoever is placed in none', caller('branch', { branchId: null })],
      [
        'another key alone',
        caller('own', { permissions: { 'administrationGoodsReceipt.view': 'organization' } }),
      ],
    ] as const) {
      expect(await receivableOf({ page: 3, pageSize: 10 }, ctx), why).toEqual({
        items: [],
        meta: { page: 3, pageSize: 10, totalItems: 0, totalPages: 1 },
      });
    }
    for (const read of [mocks.due, mocks.draftsAt, mocks.names])
      expect(read).not.toHaveBeenCalled();
  });
});

describe('what stands beside the lines', () => {
  it('is each draft of the order at that store, in the order they were read, by one read of them and one of their writers', async () => {
    mocks.due.mockResolvedValue({
      items: [due(), due({ warehouseId: id(ANNEX) }), due({ purchaseOrderId: id(ANOTHER) })],
      meta,
    });
    const [first, second, annexed, gone] = [
      draft(ORDER, STORE, HALA, '2026-12-25'),
      draft(ORDER, STORE, MONA, '2026-12-20'),
      draft(ORDER, ANNEX, MONA, '2026-12-24'),
      draft(ANOTHER, STORE, APPROVER, '2026-12-23'),
    ];
    // One at a store that nothing more is due to is named by no group.
    const received = draft(ANOTHER, ANNEX, MONA, '2026-12-22');
    mocks.draftsAt.mockResolvedValue([first, annexed, second, received, gone]);
    const { items, meta: paged } = await receivableOf(query, caller('branch'));
    expect(paged).toEqual(meta);
    // Begun half an hour after Cairo's midnight.
    expect(items.map(({ drafts }) => drafts)).toEqual([
      [
        { id: String(first._id), writtenBy: names('هالة', 'Hala'), day: '2026-12-26' },
        { id: String(second._id), writtenBy: names('منى', 'Mona'), day: '2026-12-21' },
      ],
      [{ id: String(annexed._id), writtenBy: names('منى', 'Mona'), day: '2026-12-25' }],
      // Whoever has no account any more has no name to say.
      [{ id: String(gone._id), writtenBy: null, day: '2026-12-24' }],
    ]);
    expect(mocks.draftsAt.mock.calls).toEqual([[[ORDER, ANOTHER]]]);
    expect(mocks.names.mock.calls).toEqual([[[HALA, MONA, MONA, APPROVER]]]);
    // None of them holds a line back.
    expect(items[0]?.lines[0]?.toCome).toBe(6);
  });

  it('is that it is late from the Cairo day after its own, and never where it names no day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    mocks.due.mockResolvedValue({ items: [due(), due({ expectedDeliveryAt: null })], meta });
    for (const [now, late] of [
      ['2026-12-30T00:00:00.000Z', false],
      // The last of Cairo's day, two hours ahead of UTC's; then the first of the next.
      ['2026-12-30T21:59:59.999Z', false],
      ['2026-12-30T22:00:00.000Z', true],
    ] as const) {
      vi.setSystemTime(new Date(now));
      const { items } = await receivableOf(query, caller('branch'));
      expect(
        items.map(({ isLate }) => isLate),
        now,
      ).toEqual([late, false]);
    }
  });

  it('is whether this reader may post a receipt of it, which whoever approved the order may not (A2)', async () => {
    // An order that nobody is named on, the last.
    const approvers = [[APPROVER, KEEPER], [APPROVER], []];
    mocks.due.mockResolvedValue({
      items: approvers.map((approverUserIds) => due({ approverUserIds })),
      meta,
    });
    const { items } = await receivableOf(query, caller('branch'));
    expect(items.map(({ mayPost }) => mayPost)).toEqual([false, true, true]);
    // As the posting itself would answer them.
    for (const [i, ids] of approvers.entries()) {
      expect(postingPairRefusal('A2', ids, KEEPER) === null).toBe(items[i]?.mayPost);
    }
    // Who did approve it goes no further than this.
    expect(JSON.stringify(items)).not.toContain(APPROVER);
    expect(items.flatMap((one) => Object.keys(one))).not.toContain('approverUserIds');
  });
});

describe('the answer', () => {
  it('says the order, its supplier, its day, the store and each line with what is to come, and no price', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T09:00:00.000Z') });
    // Whatever the read carried beside it.
    const priced = { unitPriceMinor: 18_550, lineTotalMinor: 185_500 };
    const [line] = due().lines;
    mocks.due.mockResolvedValue({
      items: [
        { ...due(), currency: 'EGP', finalTotalMinor: 185_500, lines: [{ ...line, ...priced }] },
      ],
      meta,
    });
    const waits = draft(ORDER, STORE, MONA, '2026-12-25');
    mocks.draftsAt.mockResolvedValue([waits]);
    const { items } = await receivableOf(query, caller('branch'));
    expect(items.map(toAdministrationReceivableOrderDto)).toEqual([
      {
        purchaseOrderId: ORDER,
        purchaseOrderNumber: 'PO-2026-000004',
        supplier: {
          supplierId: '64a0000000000000000000f9',
          code: 'SUP-00001',
          name: names('النور', 'Al Nour'),
        },
        expectedDeliveryAt: '2026-12-30',
        isLate: true,
        warehouse: {
          warehouseId: STORE,
          code: 'CAI-01',
          name: names('الرئيسي', 'Main'),
          branchName: names('القاهرة', 'Cairo'),
        },
        branchId: CAIRO,
        lines: [
          {
            poLineId: '64a0000000000000000000a1',
            itemId: '64a0000000000000000000c1',
            itemCode: 'ITM-00001',
            itemName: names('ورق', 'Paper'),
            unitId: '64a0000000000000000000e1',
            unitName: null,
            orderedQty: 10,
            receivedQty: 3,
            cancelledQty: 1,
            toComeQty: 6,
          },
        ],
        drafts: [{ id: String(waits._id), writtenBy: names('منى', 'Mona'), day: '2026-12-26' }],
        mayPost: true,
      },
    ]);
  });

  it('says null where the order names no day, and where the store’s copy names no branch', async () => {
    const { warehouse } = due();
    mocks.due.mockResolvedValue({
      items: [due({ expectedDeliveryAt: null, warehouse: { ...warehouse, branchName: null } })],
      meta,
    });
    const { items } = await receivableOf(query, caller('branch'));
    expect(items.map(toAdministrationReceivableOrderDto)).toMatchObject([
      { expectedDeliveryAt: null, isLate: false, warehouse: { branchName: null }, drafts: [] },
    ]);
  });
});
