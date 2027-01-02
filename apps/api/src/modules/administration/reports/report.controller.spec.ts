// What the reports' routes answer (P5 plan §4.1, §6.12, §7.13): each card asked by its own route's key, a
// page of it on the screen and the whole of it for its file, and written out as it is told, field by field,
// so that nothing a row holds beside is told with it. Whose stock a card is of is `stock.service.spec.ts`'s,
// what its file says `card-export.spec.ts`'s, and what the integrity report finds `stock-integrity.spec.ts`'s.
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../shared/types';

const mocks = vi.hoisted(() => ({
  itemCard: vi.fn(),
  warehouseCard: vi.fn(),
  otherSide: vi.fn(),
  sendItem: vi.fn(),
  sendWarehouse: vi.fn(),
  integrity: vi.fn(),
}));
vi.mock('../warehouses/stock/index', () => ({
  administrationStockService: { itemCard: mocks.itemCard, warehouseCard: mocks.warehouseCard },
}));
vi.mock('./item-card', () => ({ otherSideOf: mocks.otherSide }));
vi.mock('./card-export', () => ({
  sendItemCardExport: mocks.sendItem,
  sendWarehouseCardExport: mocks.sendWarehouse,
}));
vi.mock('./stock-integrity', () => ({ stockIntegrityFor: mocks.integrity }));

const {
  exportAdministrationItemCard,
  exportAdministrationWarehouseCard,
  getAdministrationItemCard,
  getAdministrationStockIntegrity,
  getAdministrationWarehouseCard,
} = await import('./report.controller');

const VIEW = 'administrationStock.view';
const EXPORT = 'administrationStock.export';
const [STORE, PEN, PIECE, OFFICE, RECEIPT, ADJUSTMENT, SUPPLIER, ROW, ISSUE] = [
  '64a0000000000000000000d1',
  '64a0000000000000000000c1',
  '64a0000000000000000000e1',
  '64a0000000000000000000a7',
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a000000000000000000051',
  '64a000000000000000000061',
  '64a0000000000000000000b2',
];
const id = (hex: string) => new Types.ObjectId(hex);
const named = (en: string) => ({ ar: `اسم ${en}`, en });

const store = {
  warehouseId: id(STORE),
  branchId: id('64a0000000000000000000b1'),
  isActive: true,
  snap: { code: 'CAI-1', name: named('Main store'), branchName: named('Cairo') },
};
/** The same store, as an answer names what a card is of. */
const STORE_SAID = {
  ...{ id: STORE, code: 'CAI-1', name: named('Main store'), branchName: named('Cairo') },
};
const received = {
  _id: id(ROW),
  warehouseId: id(STORE),
  branchId: store.branchId,
  kind: 'goodsReceipt',
  direction: 'in',
  qty: 12,
  source: { docType: 'goodsReceipt', docId: id(RECEIPT), docNumber: 'GRN-2026-000007' },
  at: new Date('2026-12-20T22:05:00.000Z'),
  reasonCode: null,
  reason: null,
  after: 17,
  // No read of a card selects them; an answer names what it tells, so they would not get out.
  unitCostMinor: 98_76,
  currency: 'EGP',
};
const writtenOff = {
  ...received,
  ...{
    kind: 'writeOff',
    direction: 'out',
    qty: 4,
    reasonCode: 'damaged',
    reason: 'سقط',
    after: 13,
  },
  source: { docType: 'stockAdjustment', docId: id(ADJUSTMENT), docNumber: 'ADJ-2026-000003' },
};
const issued = {
  ...received,
  ...{ kind: 'issue', direction: 'out', qty: 3, after: 10 },
  source: { docType: 'stockIssue', docId: id(ISSUE), docNumber: 'ISS-2027-000001' },
};
const itemCard = (over: object = {}) => ({
  item: {
    id: PEN,
    snap: { itemCode: 'ITM-1', itemName: named('Pen'), unitName: named('Piece'), minQty: 5 },
  },
  warehouse: store,
  openingQty: 5,
  closingQty: 40,
  rows: [received, writtenOff, issued],
  totalItems: 41,
  stores: new Map([[STORE, store]]),
  opens: ({ source }: { source: { docType: string } }) => source.docType === 'goodsReceipt',
  ...over,
});
const warehouseCard = {
  warehouse: store,
  rows: [
    {
      itemId: id(PEN),
      item: { code: 'ITM-1', name: named('Pen'), unitId: id(PIECE), categoryId: id(OFFICE) },
      ...{ openingQty: 5, inQty: 21, outQty: 9, closingQty: 17 },
      byKind: { goodsReceipt: 21, writeOff: 9 },
    },
    {
      itemId: id(ROW),
      item: { code: 'ITM-2', name: named('Ink'), unitId: id(ROW), categoryId: id(ROW) },
      ...{ openingQty: 3, inQty: 0, outQty: 0, closingQty: 3 },
      byKind: {},
    },
  ],
  totalItems: 2,
  categories: new Map([[OFFICE, { name: named('Stationery') }]]),
  units: new Map([[PIECE, named('Piece')]]),
};
const otherSide = {
  suppliers: new Map([
    [
      RECEIPT,
      {
        supplierId: id(SUPPLIER),
        supplier: { code: 'SUP-1', name: named('Palm'), taxNumber: '123-456-789', address: 'Giza' },
      },
    ],
  ]),
  departments: new Map([[ISSUE, named('Accounts')]]),
};

/** Who reads in English: Arabic is what a file that asked nobody would be in. */
const ctx = { locale: 'en', permissions: {} } as AuthContext;
/** What `handler` answers a request that passed the route's checks with `query`. */
const answer = async (
  handler: (req: Request, res: Response) => Promise<void>,
  query: object,
): Promise<{ res: Response; body: unknown }> => {
  const json = vi.fn();
  const res = { status: vi.fn().mockReturnThis(), json } as unknown as Response;
  await handler({ validated: { query }, authContext: ctx } as unknown as Request, res);
  return { res, body: json.mock.calls[0]?.[0] };
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.itemCard.mockResolvedValue(itemCard());
  mocks.warehouseCard.mockResolvedValue(warehouseCard);
  mocks.otherSide.mockResolvedValue(otherSide);
});

describe('an item’s card on the screen', () => {
  it('is a page of it under `.view`, each row with its other side and the balance after it, and no cost', async () => {
    const query = { itemId: PEN, warehouseId: STORE, from: '2026-12-01', page: 2, pageSize: 20 };
    const { body } = await answer(getAdministrationItemCard, query);
    const { page, pageSize, ...filters } = query;
    expect(mocks.itemCard.mock.calls).toEqual([[filters, { page, pageSize }, ctx, VIEW]]);
    // The other sides of the page's rows, and of no more than those.
    expect(mocks.otherSide.mock.calls).toEqual([[[received, writtenOff, issued]]]);
    expect(body).toEqual({
      success: true,
      data: {
        item: { id: PEN, code: 'ITM-1', name: named('Pen'), unitName: named('Piece') },
        warehouse: STORE_SAID,
        ...{ from: '2026-12-01', to: null, openingQty: 5, closingQty: 40 },
        rows: [
          {
            id: ROW,
            at: '2026-12-20T22:05:00.000Z',
            ...{ warehouseId: STORE, warehouseCode: 'CAI-1', warehouseName: named('Main store') },
            ...{ kind: 'goodsReceipt', direction: 'in', qty: 12 },
            document: {
              ...{ kind: 'goodsReceipt', id: RECEIPT, number: 'GRN-2026-000007', opens: true },
            },
            supplier: { supplierId: SUPPLIER, code: 'SUP-1', name: named('Palm') },
            ...{ department: null, reasonCode: null, reason: null, balanceAfter: 17 },
          },
          {
            id: ROW,
            at: '2026-12-20T22:05:00.000Z',
            ...{ warehouseId: STORE, warehouseCode: 'CAI-1', warehouseName: named('Main store') },
            ...{ kind: 'writeOff', direction: 'out', qty: 4 },
            document: {
              ...{ kind: 'stockAdjustment', id: ADJUSTMENT, number: 'ADJ-2026-000003' },
              opens: false,
            },
            ...{ supplier: null, department: null },
            ...{ reasonCode: 'damaged', reason: 'سقط', balanceAfter: 13 },
          },
          {
            id: ROW,
            at: '2026-12-20T22:05:00.000Z',
            ...{ warehouseId: STORE, warehouseCode: 'CAI-1', warehouseName: named('Main store') },
            ...{ kind: 'issue', direction: 'out', qty: 3 },
            document: { kind: 'stockIssue', id: ISSUE, number: 'ISS-2027-000001', opens: false },
            ...{ supplier: null, department: named('Accounts') },
            ...{ reasonCode: null, reason: null, balanceAfter: 10 },
          },
        ],
      },
      meta: { page: 2, pageSize: 20, totalItems: 41, totalPages: 3 },
    });
  });

  it('of every store names none, and one where nothing moved is a page of nothing', async () => {
    mocks.itemCard.mockResolvedValue(itemCard({ warehouse: null, rows: [], totalItems: 0 }));
    const days = { from: '2026-12-01', to: '2026-12-31' };
    const { body } = await answer(getAdministrationItemCard, {
      ...{ itemId: PEN, ...days, page: 1, pageSize: 25 },
    });
    expect(body).toMatchObject({
      data: { warehouse: null, ...days, rows: [] },
      meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 },
    });
  });
});

describe('a store’s card on the screen', () => {
  it('is a page of it under `.view`, a row an item, and no cost', async () => {
    const query = { warehouseId: STORE, from: '2026-12-01', to: '2026-12-31', categoryId: OFFICE };
    const { body } = await answer(getAdministrationWarehouseCard, {
      ...{ ...query, page: 1, pageSize: 25 },
    });
    expect(mocks.warehouseCard.mock.calls).toEqual([[query, { page: 1, pageSize: 25 }, ctx, VIEW]]);
    expect(body).toEqual({
      success: true,
      data: {
        warehouse: STORE_SAID,
        ...{ from: '2026-12-01', to: '2026-12-31' },
        rows: [
          {
            ...{ itemId: PEN, itemCode: 'ITM-1', itemName: named('Pen') },
            ...{ categoryName: named('Stationery'), unitName: named('Piece') },
            ...{ openingQty: 5, inQty: 21, outQty: 9, closingQty: 17 },
            byKind: { goodsReceipt: 21, writeOff: 9 },
          },
          {
            // Neither its category nor its unit has a name any more.
            ...{ itemId: ROW, itemCode: 'ITM-2', itemName: named('Ink') },
            ...{ categoryName: null, unitName: null },
            ...{ openingQty: 3, inQty: 0, outQty: 0, closingQty: 3, byKind: {} },
          },
        ],
      },
      meta: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
    });
  });
});

describe('a card’s file', () => {
  it('is the whole item’s card under `.export`, with the other side of every row, in the reader’s language', async () => {
    const card = itemCard();
    mocks.itemCard.mockResolvedValue(card);
    const query = { itemId: PEN, warehouseId: STORE };
    const { res } = await answer(exportAdministrationItemCard, query);
    expect(mocks.itemCard.mock.calls).toEqual([[query, null, ctx, EXPORT]]);
    expect(mocks.otherSide.mock.calls).toEqual([[card.rows]]);
    expect(mocks.sendItem.mock.calls).toEqual([[res, { card, otherSide }, query, 'en']]);
  });

  it('is the whole store’s card under `.export`, in the reader’s language', async () => {
    const query = { warehouseId: STORE, from: '2026-12-01', to: '2026-12-31' };
    const { res } = await answer(exportAdministrationWarehouseCard, query);
    expect(mocks.warehouseCard.mock.calls).toEqual([[query, null, ctx, EXPORT]]);
    expect(mocks.sendWarehouse.mock.calls).toEqual([[res, warehouseCard, query, 'en']]);
  });

  it('is not begun where the card, or whom it names, cannot be read', async () => {
    mocks.otherSide.mockRejectedValueOnce(new Error('no primary'));
    await expect(answer(exportAdministrationItemCard, { itemId: PEN })).rejects.toThrow();
    mocks.itemCard.mockRejectedValueOnce(new Error('item not found'));
    await expect(answer(exportAdministrationItemCard, { itemId: PEN })).rejects.toThrow();
    mocks.warehouseCard.mockRejectedValueOnce(new Error('warehouse not found'));
    await expect(answer(exportAdministrationWarehouseCard, {})).rejects.toThrow();
    for (const send of [mocks.sendItem, mocks.sendWarehouse]) expect(send).not.toHaveBeenCalled();
  });
});

it('the integrity report is asked by its reader, and answered as it is', async () => {
  const report = { checkedAt: '2026-12-27T10:00:00.000Z', warehouse: null, checks: [] };
  mocks.integrity.mockResolvedValue(report);
  const { body } = await answer(getAdministrationStockIntegrity, { warehouseId: STORE });
  expect(mocks.integrity.mock.calls).toEqual([[{ warehouseId: STORE }, ctx]]);
  expect(body).toEqual({ success: true, data: report });
});
