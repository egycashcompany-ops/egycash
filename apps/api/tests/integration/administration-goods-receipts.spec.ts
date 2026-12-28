// The goods receipts of a store, over real HTTP, real grants and a real database (P5 plan §4.1 to §4.4,
// §7.2, §12.2; P5.6a; ADR-050): who writes one and who reads it, the draft of what came on an order, its
// edit and its cancel, what came with the goods, and what its record says of its order. The register, and
// what a draft holds open of its order and its store, are
// `administration-goods-receipt-holds.spec.ts`'s, over the same world; and its posting, which who may ask
// for is here, is `administration-goods-receipt-postings.spec.ts`'s.
//
// What a mocked spec cannot see: a key asked of the store's branch, whoever bought; the order in which an
// act is refused, over rows that are really there; what is copied of an order, and kept; and the
// platform's own file routes asking this document's rule.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  type AdministrationCatalogItemDto,
  type AdministrationGoodsReceiptDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { AdministrationGoodsReceiptModel } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { refusal, stopAdministration } from './helpers/administration-fixtures';
import {
  BASE,
  NOTE,
  RETIRED,
  at,
  attach,
  begun,
  bootReceipts,
  came,
  change,
  copyAt,
  edit,
  endedUnder,
  fileCopy,
  filesOf,
  got,
  letGo,
  made,
  nowhere,
  orderOf,
  paperOf,
  plantReceipt,
  post,
  print,
  receiptsHeldAfterEach,
  receiptsOf,
  rowOf,
  said,
  shown,
  supplierOf,
  takeOff,
  twoStores,
  untouched,
  withdrawCopy,
  write,
  type Lines,
  type Receipt,
  type ReceiptWorld,
} from './helpers/goods-receipt-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  STALE,
  actsOf,
  answered,
  arrives,
  as,
  cancel,
  close,
  drafted,
  heardSoFar,
  leaves,
  need,
  read,
  refused,
  roomsOf,
  stored as storedOrder,
  toldBy,
  trail,
  type Answer,
  type Person,
} from './helpers/order-closing-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReceiptWorld;
beforeAll(async () => {
  here = await bootReceipts('goods-receipts');
}, 240_000);
afterEach(receiptsHeldAfterEach);
afterAll(stopAdministration);

const NOT_RECEIVABLE = ['purchaseOrderId:notReceivable'];
const OTHER_STORE = ['warehouseId:otherWarehouse'];
const TOP_BAR = ['branchId:OUT_OF_REACH:the branch is outside your reach'];

/**
 * Who is told of a receipt written or changed: its audit row tells the company's room by itself, for it
 * names no branch, and the signal after it tells that room and its branch's.
 */
const roomsOfRow = (doc: { id: string }, branchId: string): string[] => {
  const [company = '', branch = ''] = roomsOf('goodsReceipt', doc, branchId);
  return [company, company, branch];
};
/** All that an answer says of its refusal, but which request it was. */
const told = (res: Answer) => ({ ...refusal(res), requestId: null });

/** `other` lands once between what an act has read and the write that the act ends in. */
const overtaken = (
  write: 'updateById' | 'moveStatus' | 'pushAttachment',
  other: () => Promise<unknown>,
): void => {
  const writes = receipts[write].bind(receipts) as (...asked: unknown[]) => Promise<never>;
  vi.spyOn(receipts, write).mockImplementationOnce(async (...asked: unknown[]) => {
    await other();
    return writes(...asked);
  });
};
/** Past the routes, as a cancel that raised no version: only a write that asks the status misses it. */
const endedUnseen = (doc: { id: string }) =>
  plantReceipt(doc, { status: 'cancelled', cancelledAt: new Date() });

it('the seed leaves its series, its indexes, its files’ category and their rule in place', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^goodsReceipt:/ })).toBe(1);
  expect(hasFileEntityAuthorizer('administration', 'goodsReceipt')).toBe(true);
  const built = await AdministrationGoodsReceiptModel.collection.indexes();
  expect(built.map(({ name }) => String(name)).sort()).toEqual([
    '_id_',
    'ix_branch_status_created',
    'ix_po',
    'ix_supplier_posted',
    'ix_warehouse_posted',
    'ux_number',
  ]);
  const category = await FileCategoryModel.findOne({
    key: ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
  })
    .lean()
    .exec();
  expect(category).toMatchObject({
    name: { ar: 'مستندات التوريد', en: 'Delivery documents' },
    maxSizeMb: 10,
    retentionDays: null,
  });
});

describe('who writes one, and who reads it (P5 plan §4.1, §4.2; OD-10 A)', () => {
  const routes = (order: { id: string }, doc: Receipt) => ({
    reads: [
      (who: { token: string }) => as(who).get(BASE),
      (who: { token: string }) => as(who).get(at(doc)),
      (who: { token: string }) => as(who).get(paperOf(doc)),
    ],
    readsCopy: (who: { token: string }) => as(who).get(copyAt(doc)),
    prints: (who: { token: string }) => print(who, doc),
    creates: (who: { token: string }) => write(who, order, here.storeA),
    writes: [
      (who: { token: string }) => edit(who, doc, { notes: 'x' }),
      (who: { token: string }) => post(who, doc),
      (who: { token: string }) => letGo(who, doc),
      (who: { token: string }) => attach(who, doc),
      (who: { token: string }) => takeOff(who, doc),
      (who: { token: string }) => fileCopy(who, doc),
      (who: { token: string }) => withdrawCopy(who, doc),
    ],
  });

  it('every route asks its own key before it says whether there is such a receipt; the ready-made roles read, and none but the storekeeper’s writes', async () => {
    const order = await twoStores();
    const doc = got(await attach(here.mona, await begun(order)), 201);
    const { reads, readsCopy, prints, creates, writes } = routes(order, doc);
    const unknown = routes(nowhere(), { ...doc, ...nowhere() });
    const outsider = { token: here.world.outsiderToken };
    await untouched(doc, async () => {
      for (const one of [creates, unknown.creates, ...writes, ...unknown.writes]) {
        for (const who of [here.reader, here.officer, here.affairs, outsider]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      for (const one of [...reads, ...unknown.reads, readsCopy, unknown.readsCopy]) {
        for (const who of [here.blind, outsider]) refused(await one(who), 403, 'FORBIDDEN');
      }
      // Its paper has a key of its own, which nobody here holds.
      for (const one of [prints, unknown.prints]) {
        for (const who of [here.mona, here.reader, here.officer, here.affairs, outsider]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      for (const one of reads) {
        for (const who of [here.reader, here.officer, here.auditor]) {
          expect((await one(who)).status).toBe(200);
        }
      }
      refused(await readsCopy(here.reader), 404, 'NOT_FOUND');
      expect((await as({ token: 'none' }).get(BASE)).status).toBe(401);
      expect(actsOf(await shown(doc, here.mona))).toEqual(['edit:on', 'post:on', 'cancel:on']);
      expect(actsOf(await shown(doc, here.reader))).toEqual([]);
      // A department's holder finds what is in their branch, and their key writes in none.
      refused(await creates(here.unit), 404, 'NOT_FOUND');
      for (const one of writes) refused(await one(here.unit), 403, 'FORBIDDEN');
      expect(actsOf(await shown(doc, here.unit))).toEqual([
        'edit:outOfReach',
        'post:outOfReach',
        'cancel:outOfReach',
      ]);
    });
    expect(await receiptsOf(order)).toBe(1);
  });

  it('is the store’s, whoever bought: its keeper receives on an order of another branch, and nobody of the buyer’s does', async () => {
    const order = await orderOf([[here.toner, 4, here.storeB]]);
    // Whoever buys in A sends all of it to B, whose keeper opens no order.
    refused(await as(here.hala).get(`/purchase-orders/${order.id}`), 403, 'FORBIDDEN');
    let doc = {} as Receipt;
    const rooms = await toldBy(async () => {
      doc = await begun(order, [came(order, 0, 4)], {}, here.storeB);
    });
    expect(doc).toMatchObject({ branchId: here.atB.branchId, purchaseOrderNumber: order.number });
    // A's buyer hears nothing of B's receipts: their order's own room says that something stands on it.
    expect(rooms).toEqual([
      ...roomsOfRow(doc, here.atB.branchId),
      ...roomsOf('purchaseOrder', order, here.atA.branchId),
    ]);

    // An order that sends A nothing is, to whoever keeps A's store, one that does not exist.
    const out = await write(here.mona, order, here.storeB, [came(order, 0, 4)]);
    refused(out, 404, 'NOT_FOUND');
    const unknown = await write(here.mona, nowhere(), here.storeB);
    expect(told(out)).toEqual(told(unknown));
    expect(said(out)).toBe('purchase order not found');
    await untouched(doc, async () => {
      for (const one of [...routes(order, doc).writes, ...routes(order, doc).reads.slice(1)]) {
        refused(await one(here.mona), 404, 'NOT_FOUND');
      }
    });
    // Nor under the top bar's other branch, to whoever writes for the company.
    const { atA, atB, company, storeA } = here;
    for (const res of [
      await as(company, atA.branchId).get(at(doc)),
      await edit(company, doc, { notes: 'x' }, atA.branchId),
      await post(company, doc, atA.branchId),
      await letGo(company, doc, atA.branchId),
      await attach(company, doc, { activeBranchId: atA.branchId }),
    ]) {
      refused(res, 404, 'NOT_FOUND');
    }
    expect(got(await edit(company, doc, { notes: 'x' }, atB.branchId)).notes).toBe('x');
    const both = await twoStores();
    refused(
      await write(company, both, storeA, [], {}, atB.branchId),
      400,
      'VALIDATION_FAILED',
      TOP_BAR,
    );
    expect(await receiptsOf(both)).toBe(0);
  });

  it('a writer who may not read is answered with no body, and writes on what another began', async () => {
    const order = await twoStores();
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(here.blind, order, here.storeA, [came(order, 0, 3)]));
    const row = await AdministrationGoodsReceiptModel.findOne({ purchaseOrderId: order.id })
      .lean()
      .exec();
    const doc = { id: String(row?._id) };
    written(await edit(here.blind, { ...doc, version: 0 }, { notes: 'x' }));
    written(await attach(here.blind, { ...doc, version: 1 }));
    written(await takeOff(here.blind, await shown(doc)));
    written(await letGo(here.blind, { ...doc, version: 3 }));
    expect(await rowOf(doc)).toMatchObject({ status: 'cancelled', notes: 'x', attachments: [] });

    const other = await begun(order);
    written(await edit(here.blind, other, { notes: 'y' }));
    expect(await shown(other)).toMatchObject({ notes: 'y', createdByUserId: here.mona.id });
  });
});

describe('a draft of what came (P5 plan §4.2, §6.4, §6.12)', () => {
  it('copies its order’s lines and its store, in the order they were counted, and moves nothing of its order, whose buyer is told', async () => {
    const { atA, mona, pen, paper, toner, storeA, storeB } = here;
    const order = await orderOf([
      [paper, 10],
      [toner, 4, storeB],
      [pen, 6],
    ]);
    const from = heardSoFar();
    let doc = {} as Receipt;
    let rooms: string[] = [];
    await leaves({ orders: [order] }, async () => {
      rooms = await toldBy(async () => {
        doc = await begun(
          order,
          [
            came(order, 2, 6, 4, {
              reasonCode: 'damaged',
              reason: ' كسر في العبوة ',
              notes: 'رف 3',
            }),
            came(order, 0, 12, 10, { reasonCode: 'surplus' }),
          ],
          { deliveryNoteNo: ' DN-77 ', notes: 'مع السائق' },
        );
      });
    });
    const unit = { unitId: paper.unitId, unitName: order.lines[0]?.unitName };
    const row: AdministrationGoodsReceiptDto = {
      id: doc.id,
      number: null,
      status: 'draft',
      warehouse: {
        warehouseId: storeA.id,
        code: storeA.code,
        name: storeA.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: atA.branchId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      purchaseOrderId: order.id,
      purchaseOrderNumber: order.number,
      supplier: supplierOf(order),
      deliveryNoteNo: 'DN-77',
      lineCount: 2,
      hasRejected: true,
      postedAt: null,
      createdByUserId: mona.id,
      createdAt: (await rowOf(doc)).createdAt.toISOString(),
      version: 0,
    };
    const lineId = expect.any(String) as string;
    const noPrice = { unitPrice: null, lineValue: null };
    expect(doc).toEqual({
      ...row,
      ...{ businessDate: null, currency: null },
      notes: 'مع السائق',
      lines: [
        {
          lineId,
          poLineId: order.lines[2]?.lineId,
          ...{ itemId: pen.id, itemCode: pen.code, itemName: pen.name, ...unit },
          ...{ deliveredQty: 6, acceptedQty: 4, rejectedQty: 2 },
          ...{ reasonCode: 'damaged', reason: 'كسر في العبوة', notes: 'رف 3' },
          ...{ toComeQty: 6, unitNow: null, stockTracked: true },
          ...{ movedStock: null, returnedQty: null, returnableQty: null, ...noPrice },
        },
        {
          lineId,
          poLineId: order.lines[0]?.lineId,
          ...{ itemId: paper.id, itemCode: paper.code, itemName: paper.name, ...unit },
          ...{ deliveredQty: 12, acceptedQty: 10, rejectedQty: 2 },
          ...{ reasonCode: 'surplus', reason: null, notes: null },
          ...{ toComeQty: 10, unitNow: null, stockTracked: true },
          ...{ movedStock: null, returnedQty: null, returnableQty: null, ...noPrice },
        },
      ],
      purchaseOrderStatus: 'issued',
      expectedDeliveryAt: '2099-03-01',
      mayPost: true,
      ...{ otherDrafts: [], sameNoteReceipts: [], returns: [], attachments: [] },
      ...{ postedByUserId: null, cancelledAt: null, cancelledByUserId: null },
      ...{ printCount: 0, lastPrintedAt: null, signedCopy: null },
      availableActions: ['edit', 'post', 'cancel'].map((key) => ({
        key,
        permission: 'administrationGoodsReceipt.create',
        enabled: true,
        reason: null,
      })),
    });
    expect(await shown(doc)).toEqual(doc);
    expect(
      answered<AdministrationGoodsReceiptDto[]>(
        await as(mona).get(`${BASE}?purchaseOrderId=${order.id}`),
      ),
    ).toEqual([row]);

    // What it keeps and says to nobody: the order's price of each line, its currency and its branch, and
    // all that the order copied of its supplier.
    const stored = await rowOf(doc);
    expect(stored.lines.map(({ unitPriceMinor }) => unitPriceMinor)).toEqual([5_000, 5_000]);
    expect(stored).toMatchObject({ currency: 'EGP', signedCopy: null, printCount: 0 });
    expect(String(stored.purchaseOrderBranchId)).toBe(atA.branchId);
    expect(stored.supplier).toEqual((await storedOrder(order)).supplier);
    expect(rooms).toEqual([
      ...roomsOfRow(doc, atA.branchId),
      ...roomsOf('purchaseOrder', order, atA.branchId),
    ]);
    expect(heardSoFar(), 'a draft is no event').toBe(from);
    const counted = (
      place: number,
      itemCode: string,
      qty: number,
      acceptedQty: number,
      over: object,
    ) => ({
      ...{ poLineId: order.lines[place]?.lineId, itemCode, unitId: paper.unitId },
      ...{ qty, acceptedQty, reason: null, notes: null },
      ...over,
    });
    expect(await trail('goodsReceipt', doc)).toEqual([
      {
        action: 'create',
        by: mona.id,
        changes: [
          { field: 'status', old: null, new: 'draft' },
          { field: 'branchId', old: null, new: atA.branchId },
          { field: 'warehouse', old: null, new: storeA.code },
          { field: 'purchaseOrder', old: null, new: order.number },
          { field: 'deliveryNoteNo', old: null, new: 'DN-77' },
          { field: 'notes', old: null, new: 'مع السائق' },
          {
            field: 'lines',
            old: null,
            new: [
              counted(2, pen.code, 6, 4, {
                ...{ reasonCode: 'damaged', reason: 'كسر في العبوة', notes: 'رف 3' },
              }),
              counted(0, paper.code, 12, 10, { reasonCode: 'surplus' }),
            ],
          },
        ],
      },
    ]);
  });

  it('may hold no line, and leave for its posting why something was refused', async () => {
    const order = await twoStores();
    expect(await begun(order)).toMatchObject({ lineCount: 0, lines: [], hasRejected: false });
    for (const [what, over] of [
      ['no reason', {}],
      ['another reason without its words', { reasonCode: 'other' }],
      ['words without a reason', { reason: 'مبلل' }],
    ] as const) {
      const doc = await begun(order, [came(order, 0, 9, 0, over)]);
      expect(doc.lines[0], what).toMatchObject({
        ...{ deliveredQty: 9, acceptedQty: 0, rejectedQty: 9, reasonCode: null, reason: null },
        ...over,
      });
      expect(doc.hasRejected, what).toBe(true);
    }
  });

  it('says what the server alone decides in no body, and takes no figure that is none', async () => {
    const order = await twoStores();
    const doc = await begun(order, [came(order, 0, 5)]);
    const sends = (line: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      write(here.mona, order, here.storeA, [line], over);
    for (const [why, res] of [
      ['more accepted than delivered', await sends(came(order, 0, 2, 3))],
      ['a reason with nothing refused', await sends(came(order, 0, 2, 2, { reasonCode: 'other' }))],
      ['nothing delivered', await sends(came(order, 0, 0))],
      ['half a unit', await sends(came(order, 0, 2, 1.5))],
      ['what was refused', await sends(came(order, 0, 5, 3, { rejectedQty: 1 }))],
      ['a price', await sends(came(order, 0, 5, 5, { unitPrice: 1 }))],
      ['an item', await sends(came(order, 0, 5, 5, { itemId: here.paper.id }))],
      ['a unit', await sends(came(order, 0, 5, 5, { unitId: here.paper.unitId }))],
      ['a branch', await sends(came(order, 0, 5), { branchId: here.atB.branchId })],
      ['a supplier', await sends(came(order, 0, 5), { supplierId: order.supplier.supplierId })],
      ['a number', await sends(came(order, 0, 5), { number: 'GRN-1' })],
      ['another order', await edit(here.mona, doc, { purchaseOrderId: order.id })],
      ['another store', await edit(here.mona, doc, { warehouseId: here.storeA.id })],
      ['a status', await edit(here.mona, doc, { status: 'posted' })],
      ['no version', await as(here.mona).patch(at(doc), { notes: 'x' })],
      ['a reason', await as(here.mona).post(`${at(doc)}/cancel`, { version: 0, reason: 'x' })],
    ] as const) {
      expect(res.status, why).toBe(400);
    }
    expect(await shown(doc)).toEqual(doc);
    expect(await receiptsOf(order)).toBe(1);
  });
});

describe('what refuses a draft, and in what order (P5 plan §4.2, §4.4)', () => {
  it('the body, the order, its stores, the store’s branch, the top bar, then whether the order still receives', async () => {
    const { atB, company, hala, mona, paper, storeA, storeB, toner } = here;
    const [toA, both, waiting] = [
      await orderOf([[paper, 5]]),
      await twoStores(),
      await twoStores('approved'),
    ];
    const other = await made<AdministrationWarehouseDto>('/warehouses', {
      code: 'GR-OTHER',
      name: { ar: 'مخزن آخر', en: 'Another store' },
      branchId: here.atA.branchId,
      type: 'main',
    });
    const [none, wrong] = [
      nowhere(),
      [{ poLineId: nowhere().id, deliveredQty: 1, acceptedQty: 1 }],
    ];

    refused(await write(mona, none, none, [came(both, 0, 0)]), 400, 'VALIDATION_FAILED');
    // An order that sends B nothing says so of no store, not even of one that is wrong for it too.
    refused(await write(hala, toA, storeB, wrong), 404, 'NOT_FOUND');
    // A store that no line goes to: before whether there is one, and whether the key writes there.
    for (const store of [other, none]) {
      refused(await write(hala, both, store, wrong), 422, BLOCKED, OTHER_STORE);
    }
    refused(await write(mona, toA, other), 422, BLOCKED, OTHER_STORE);
    // The key, before what the top bar has chosen, and that before what the order says.
    refused(await write(hala, waiting, storeA, wrong, {}, atB.branchId), 403, 'FORBIDDEN');
    refused(
      await write(company, waiting, storeA, wrong, {}, atB.branchId),
      400,
      'VALIDATION_FAILED',
      TOP_BAR,
    );
    // The top bar hides no order: this one sends B nothing, and is still the company's to receive.
    refused(
      await write(company, toA, storeA, [], {}, atB.branchId),
      400,
      'VALIDATION_FAILED',
      TOP_BAR,
    );
    // An order that receives nothing is judged by none of the lines, and needs none to be refused.
    for (const lines of [[], wrong]) {
      refused(await write(mona, waiting, storeA, lines), 422, BLOCKED, NOT_RECEIVABLE);
    }
    // One that has no number yet, too.
    const draft = await drafted([{ for: [[await need([[toner, 1]]), 1]] }]);
    refused(await write(mona, draft, storeA), 422, BLOCKED, NOT_RECEIVABLE);
    for (const order of [toA, both, waiting, draft]) expect(await receiptsOf(order)).toBe(0);
  });

  it('every line that the order does not take as it was sent, each at its place, in one answer', async () => {
    const { mona, paper, pen, storeA, storeB, toner } = here;
    const order = await orderOf([
      [paper, 10],
      [toner, 4, storeB],
      [pen, 5],
    ]);
    await arrives(order, [[0, 7]]);
    const lines: Lines = [
      came(order, 2, 9, 5),
      came(order, 0, 8, 4),
      { ...came(order, 0, 1), poLineId: order.lines[0]?.lineId.toUpperCase() },
      came(order, 1, 1),
      { poLineId: nowhere().id, deliveredQty: 1, acceptedQty: 1 },
    ];
    const four = [
      'lines.1.acceptedQty:qtyTooLarge:3',
      'lines.2.poLineId:duplicateLine',
      'lines.3.poLineId:otherWarehouse',
      'lines.4.poLineId:unknownLine',
    ];
    refused(await write(mona, order, storeA, lines), 422, BLOCKED, four);
    // What is to come bounds what is accepted, and not what was brought.
    const doc = await begun(order, [came(order, 0, 8, 3)]);
    await untouched(doc, async () => {
      refused(await edit(mona, doc, { lines }), 422, BLOCKED, four);
      refused(await edit(mona, doc, { lines: [came(order, 0, 8, 4)] }), 422, BLOCKED, [
        'lines.0.acceptedQty:qtyTooLarge:3',
      ]);
    });
  });

  it('a retired item enters no store, and one that was refused whole is still written', async () => {
    const { glue, mona, paper, pen, storeA } = here;
    const order = await orderOf([
      [paper, 10],
      [pen, 5],
      [glue, 5],
    ]);
    await change('/items', glue, { isActive: false });
    // Named by its place in the body, whatever stands before it.
    const lines = [came(order, 0, 3, 0), came(order, 1, 2), came(order, 2, 5, 1)];
    refused(await write(mona, order, storeA, lines), 422, RETIRED, ['lines.2.itemId:inactive']);
    // What the order says of the lines comes first.
    refused(await write(mona, order, storeA, [came(order, 2, 6)]), 422, BLOCKED, [
      'lines.0.acceptedQty:qtyTooLarge:5',
    ]);
    const doc = await begun(order, [came(order, 0, 3), came(order, 2, 5, 0)]);
    expect(doc.lines.map(({ acceptedQty }) => acceptedQty)).toEqual([3, 0]);
    await untouched(doc, async () => {
      refused(await edit(mona, doc, { lines }), 422, RETIRED, ['lines.2.itemId:inactive']);
    });
  });
});

describe('a draft changed (P5 plan §4.2)', () => {
  it('under its version: a field left out is kept, null clears it, a line sent again keeps its id, and its store is copied afresh', async () => {
    const { atA, karim, mona, paper, pen, toner } = here;
    const store = await made<AdministrationWarehouseDto>('/warehouses', {
      code: 'GR-EDIT',
      name: { ar: 'مخزن الدور الأول', en: 'First floor' },
      branchId: atA.branchId,
      type: 'main',
    });
    const order = await orderOf([
      [paper, 10, store],
      [pen, 5, store],
      [toner, 4, store],
    ]);
    const created = await begun(
      order,
      [came(order, 0, 3), came(order, 1, 5, 4, { reasonCode: 'offSpec', notes: 'رف' })],
      { deliveryNoteNo: 'DN-1', notes: 'أولى' },
      store,
    );
    const [first, second] = created.lines;
    const renamed = { ar: 'مخزن الدور الثاني', en: 'Second floor' };
    await change('/warehouses', store, { name: renamed });
    // As if its branch had been renamed since the draft was saved.
    await plantReceipt(created, { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } });

    const noted = got(await edit(karim, created, { notes: 'ثانية' }));
    expect(noted).toEqual({
      ...created,
      version: 1,
      notes: 'ثانية',
      warehouse: { ...created.warehouse, name: renamed },
    });
    // The whole list, in the order it is sent: what is sent again of a line is all that is kept of it.
    const relined = got(
      await edit(mona, noted, {
        lines: [
          came(order, 2, 4),
          { ...came(order, 1, 2), poLineId: second?.poLineId.toUpperCase() },
        ],
      }),
    );
    expect(relined).toMatchObject({ notes: 'ثانية', deliveryNoteNo: 'DN-1', hasRejected: false });
    expect(relined.lines).toEqual([
      expect.objectContaining({ itemId: toner.id, acceptedQty: 4 }),
      {
        ...second,
        ...{ deliveredQty: 2, acceptedQty: 2, rejectedQty: 0, reasonCode: null, notes: null },
      },
    ]);
    expect([first?.lineId, second?.lineId]).not.toContain(relined.lines[0]?.lineId);

    const cleared = got(await edit(mona, relined, { deliveryNoteNo: null, notes: null }));
    expect(cleared).toEqual({ ...relined, version: 3, deliveryNoteNo: null, notes: null });
    // A save that changes nothing is a version more, and is told to nobody.
    let same = cleared;
    const quiet = await toldBy(async () => {
      same = got(await edit(mona, cleared, { notes: null }));
    });
    expect([same.version, quiet]).toEqual([4, []]);
    const emptied = got(await edit(mona, same, { lines: [] }));
    expect(emptied).toMatchObject({ lineCount: 0, lines: [], createdByUserId: mona.id });
    const rows = (await trail('goodsReceipt', created)).slice(1);
    expect(
      rows.map(({ action, by, changes }) => [action, by, changes.map(({ field }) => field)]),
    ).toEqual([
      ['update', karim.id, ['notes']],
      ['update', mona.id, ['lines']],
      ['update', mona.id, ['deliveryNoteNo', 'notes']],
      ['update', mona.id, ['lines']],
    ]);
  });

  it('names what was ordered, whatever its item has been called or counted in since, and says the unit of now', async () => {
    const { mona, pen, storeA } = here;
    const order = await orderOf([[pen, 6]]);
    const box = await made<AdministrationCatalogItemDto>('/catalog-items', {
      kind: 'unit',
      name: { ar: 'علبة', en: 'Box' },
    });
    await change('/items', pen, { name: { ar: 'قلم أحمر', en: 'Red pen' } });
    // No route changes the unit of an item that is on an order: this is what one stored before that says.
    const countedIn = (unitId: string) =>
      AdministrationItemModel.updateOne({ _id: pen.id }, { $set: { unitId } }).exec();
    await countedIn(box.id);
    const doc = got(await write(mona, order, storeA, [came(order, 0, 6, 2)]), 201);
    const ordered = { itemName: pen.name, itemCode: pen.code, unitId: pen.unitId };
    const inBoxes = { unitNow: { unitId: box.id, unitName: box.name } };
    expect(doc.lines).toMatchObject([{ ...ordered, ...inBoxes }]);
    const saved = got(await edit(mona, doc, { lines: [came(order, 0, 5)] }));
    expect(saved.lines).toMatchObject([{ ...ordered, ...inBoxes, deliveredQty: 5 }]);
    // Ended, it asks nobody what its items are counted in now.
    expect(got(await letGo(mona, saved)).lines).toMatchObject([{ ...ordered, unitNow: null }]);
    await countedIn(pen.unitId);
  });

  it('is refused by whether it is found, the reach, the status, the version, and then by its order', async () => {
    const { atB, company, hala, mona, unit } = here;
    const order = await twoStores();
    const doc = await begun(order, [came(order, 0, 3)]);
    const wrong = { lines: [{ poLineId: nowhere().id, deliveredQty: 1, acceptedQty: 1 }] };
    const stale = { ...doc, version: 7 };
    await untouched(doc, async () => {
      refused(await edit(mona, { ...stale, ...nowhere() }, wrong), 404, 'NOT_FOUND');
      refused(await edit(hala, stale, wrong), 404, 'NOT_FOUND');
      refused(await edit(company, stale, wrong, atB.branchId), 404, 'NOT_FOUND');
      refused(await edit(unit, stale, wrong), 403, 'FORBIDDEN');
      refused(await edit(mona, stale, wrong), 409, STALE);
      refused(await letGo(mona, stale), 409, STALE);
      refused(await edit(mona, doc, wrong), 422, BLOCKED, ['lines.0.poLineId:unknownLine']);
    });
    const edited = got(await edit(mona, doc, { notes: 'x' }));
    refused(await edit(mona, doc, { notes: 'y' }), 409, STALE);
    const ended = got(await letGo(mona, edited));
    // A retry under a fresh version could not help it: the status is said first.
    for (const at of [stale, ended]) {
      refused(await edit(mona, at, wrong), 422, NOT_IN_STATUS, ['status:cancelled']);
    }
    refused(await edit(unit, stale, wrong), 403, 'FORBIDDEN');
  });

  it.each([
    ['an edit', 'updateById', (doc: Receipt) => edit(here.mona, doc, { notes: 'x' })],
    ['a cancel', 'moveStatus', (doc: Receipt) => letGo(here.mona, doc)],
  ] as const)(
    '%s that another act overtook writes nothing, and says what became of the draft',
    async (_, write, act) => {
      const order = await twoStores();
      const [edited, ended, unseen] = [await begun(order), await begun(order), await begun(order)];
      overtaken(write, async () => got(await edit(here.karim, edited, { notes: 'y' })));
      refused(await act(edited), 409, STALE);
      expect(await shown(edited)).toMatchObject({ status: 'draft', notes: 'y', version: 1 });
      overtaken(write, async () => got(await letGo(here.karim, ended)));
      refused(await act(ended), 422, NOT_IN_STATUS, ['status:cancelled']);
      expect(await shown(ended)).toMatchObject({ notes: null, cancelledByUserId: here.karim.id });
      overtaken(write, () => endedUnseen(unseen));
      refused(await act(unseen), 422, NOT_IN_STATUS, ['status:cancelled']);
      expect(await shown(unseen)).toMatchObject({ notes: null, version: 0 });
    },
  );

  it.each([
    ['cancelled', cancel],
    ['closed short', close],
  ] as const)(
    'left on an order that was %s as it was saved, it is changed no more, with lines or without, nor posted, and is let go of',
    async (_, ends) => {
      const { mona } = here;
      const order = await twoStores();
      if (ends === close) await arrives(order, [[0, 7]]);
      const doc = await endedUnder(order, ends, [came(order, 0, 3)]);
      const { status } = await read(order);
      expect(doc).toMatchObject({ status: 'draft', purchaseOrderStatus: status });
      expect(doc.lines).toMatchObject([{ acceptedQty: 3, toComeQty: 0 }]);
      expect(actsOf(doc)).toEqual(['edit:notReceivable', 'post:notReceivable', 'cancel:on']);
      await untouched(doc, async () => {
        for (const body of [{ notes: 'x' }, { lines: [] }, { lines: [came(order, 0, 1)] }]) {
          refused(await edit(mona, doc, body), 422, BLOCKED, NOT_RECEIVABLE);
        }
        refused(await post(mona, doc), 422, BLOCKED, [
          `${String(NOT_RECEIVABLE)}:goods are received only on an issued purchase order`,
        ]);
      });
      await leaves({ orders: [order] }, async () => {
        expect(got(await letGo(mona, doc)).status).toBe('cancelled');
      });
    },
  );
});

describe('a cancel, and what has ended', () => {
  it('ends a draft for good, by anybody who writes in its store’s branch, and its record says no more of its order', async () => {
    const { atA, karim, mona } = here;
    const order = await twoStores();
    const beside = await begun(order, [], { deliveryNoteNo: 'DN-END' });
    const doc = await begun(order, [came(order, 0, 5, 4)], { deliveryNoteNo: 'DN-END' });
    expect([doc.otherDrafts, doc.sameNoteReceipts].map(({ length }) => length)).toEqual([1, 1]);
    refused(await letGo(karim, { ...nowhere(), version: 0 }), 404, 'NOT_FOUND');
    const from = heardSoFar();
    let ended = {} as Receipt;
    const rooms = await toldBy(async () => {
      ended = got(await letGo(karim, doc));
    });
    // The row of a cancel announces nothing of itself: only the signals do, the order's after its own.
    expect(rooms).toEqual([
      ...roomsOf('goodsReceipt', doc, atA.branchId),
      ...roomsOf('purchaseOrder', order, atA.branchId),
    ]);
    expect(ended).toEqual({
      ...doc,
      status: 'cancelled',
      cancelledAt: (await rowOf(doc)).cancelledAt?.toISOString(),
      cancelledByUserId: karim.id,
      version: 1,
      lines: doc.lines.map((line) => ({ ...line, toComeQty: null, stockTracked: null })),
      ...{ purchaseOrderStatus: null, expectedDeliveryAt: null, mayPost: null },
      ...{ otherDrafts: [], sameNoteReceipts: [], availableActions: [] },
    });
    expect((await trail('goodsReceipt', doc)).at(-1)).toEqual({
      action: 'cancel',
      by: karim.id,
      changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
    });
    expect(heardSoFar(), 'nobody was told of it, so nobody is told of its end').toBe(from);
    expect(await shown(beside, mona)).toMatchObject({ otherDrafts: [], sameNoteReceipts: [] });
  });

  it('nothing is written on one that is posted or cancelled, by any of its routes, at any version, but the signed copy of a posted one', async () => {
    const { karim, mona } = here;
    const order = await twoStores();
    const posted = await arrives(order, [[0, 6]]);
    expect(posted).toMatchObject({
      ...{ status: 'posted', lineCount: 1, hasRejected: false, mayPost: null, otherDrafts: [] },
      ...{ purchaseOrderStatus: null, expectedDeliveryAt: null, sameNoteReceipts: [] },
      ...{ version: 1, postedByUserId: mona.id, currency: null, signedCopy: null },
    });
    expect(actsOf(posted)).toEqual(['signedCopy:on']);
    // Its keeper reads no order, so neither do they read its prices.
    expect(posted.lines).toMatchObject([
      {
        ...{ acceptedQty: 6, toComeQty: null, unitNow: null, unitPrice: null, lineValue: null },
        ...{ movedStock: true, returnedQty: 0, returnableQty: 6 },
      },
    ]);
    expect(await shown(posted)).toEqual(posted);
    const filed = got(await attach(mona, await begun(order)), 201);
    for (const ended of [posted, got(await letGo(mona, filed))]) {
      await untouched(ended, async () => {
        for (const doc of [ended, { ...ended, version: 9 }]) {
          for (const res of [
            await edit(karim, doc, { notes: 'x' }),
            await post(karim, doc),
            await letGo(karim, doc),
            await attach(karim, doc),
            await takeOff(karim, doc),
            ...(ended === posted
              ? []
              : [await fileCopy(karim, doc), await withdrawCopy(karim, doc)]),
          ]) {
            refused(res, 422, NOT_IN_STATUS, [`status:${ended.status}`]);
          }
        }
      });
    }
  });
});

describe('what came with the goods (P5 plan §4.3)', () => {
  /** The platform's own routes of one file, as a person who holds its keys. */
  const platform = (who: Person, fileId: unknown) => {
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${who.token}`);
    const path = `/api/v1/platform/files/${String(fileId)}`;
    return {
      read: () => signed(request(here.world.app).get(path)),
      replace: () =>
        signed(request(here.world.app).post(`${path}/replace`)).attach(
          'file',
          Buffer.from('%PDF-1.4 another'),
          { filename: 'another.pdf', contentType: 'application/pdf' },
        ),
      archive: () => signed(request(here.world.app).post(`${path}/archive`)),
      delete: () => signed(request(here.world.app).delete(path)),
    };
  };
  const label = `${ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY}:${NOTE}`;

  it('is filed under a draft by its version, read by whoever reads the record, and taken off', async () => {
    const { atA, karim, mona, reader } = here;
    const doc = await begun(await twoStores());
    let filed = doc;
    const rooms = await toldBy(async () => {
      filed = got(await attach(mona, doc), 201);
    });
    expect(rooms).toEqual(roomsOfRow(doc, atA.branchId));
    expect(filed.version).toBe(1);
    expect(filed.attachments).toEqual([
      {
        attachmentId: expect.any(String) as string,
        categoryKey: ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
        ...{
          label: NOTE,
          fileName: `${NOTE}.pdf`,
          mime: 'application/pdf',
          scanStatus: 'unscanned',
        },
        size: expect.any(Number) as number,
        addedByUserId: mona.id,
        addedAt: expect.any(String) as string,
      },
    ]);
    expect((await filesOf(doc)).map(({ entityRef }) => entityRef)).toEqual([
      { moduleId: 'administration', entityType: 'goodsReceipt', entityId: doc.id },
    ]);
    const bytes = await as(reader).get(paperOf(filed)).buffer(true);
    expect([bytes.status, bytes.headers['cache-control']]).toEqual([200, 'private, no-store']);
    refused(await attach(mona, doc), 409, STALE);
    refused(await takeOff(mona, { ...filed, version: 0 }), 409, STALE);
    const none = got(await takeOff(karim, filed));
    expect(none).toMatchObject({ version: 2, attachments: [] });
    refused(await as(reader).get(paperOf(filed)), 404, 'NOT_FOUND');
    refused(await takeOff(mona, { ...filed, version: 2 }), 404, 'NOT_FOUND');
    expect((await trail('goodsReceipt', doc)).slice(1)).toEqual([
      {
        action: 'update',
        by: mona.id,
        changes: [{ field: 'attachment', old: null, new: label }],
      },
      {
        action: 'update',
        by: karim.id,
        changes: [{ field: 'attachment', old: label, new: null }],
      },
    ]);
  });

  it('is a PDF or a picture, twenty and no more, and nothing is kept of the one refused', async () => {
    const { mona } = here;
    const doc = await begun(await twoStores());
    const sheet = { buffer: Buffer.from('a,b'), filename: 'x.csv', contentType: 'text/csv' };
    refused(await attach(mona, doc, { file: sheet }), 422, 'FILE_TYPE_NOT_ALLOWED');
    const entry = (i: number) => ({
      ...{ attachmentId: new Types.ObjectId(), fileId: new Types.ObjectId() },
      categoryKey: ADMINISTRATION_DELIVERY_DOCUMENT_FILE_CATEGORY,
      ...{ label: `ورقة ${String(i)}`, fileName: `${String(i)}.pdf`, mime: 'application/pdf' },
      ...{ size: 1, addedByUserId: new Types.ObjectId(mona.id), addedAt: new Date() },
    });
    const most = ADMINISTRATION_MAX_LIST_ATTACHMENTS;
    const holds = (files: number) =>
      plantReceipt(doc, { attachments: Array.from({ length: files }, (_, i) => entry(i)) });
    const isFull = (res: Answer) => {
      refused(res, 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', ['attachments:limit']);
    };
    await holds(most - 1);
    const full = got(await attach(mona, doc), 201);
    expect(full.attachments).toHaveLength(most);
    isFull(await attach(mona, full));
    expect(await filesOf(doc)).toHaveLength(1);
    // As a write that counted no version: the link holds the list to its bound too.
    await holds(0);
    overtaken('pushAttachment', () => holds(most));
    isFull(await attach(mona, full));
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([false, true]);
  });

  it('is what the receipt rests on: once it has ended, no route of the platform changes it', async () => {
    const { hala, karim, mona, reader, storeB } = here;
    const order = await twoStores();
    const [filed, other] = [
      got(await attach(mona, await begun(order)), 201),
      got(await attach(hala, await begun(order, [], {}, storeB)), 201),
    ];
    const fileOf = async (doc: { id: string }) => (await filesOf(doc))[0]?._id;
    refused(await platform(karim, await fileOf(other)).read(), 404, 'NOT_FOUND');
    const file = platform(karim, await fileOf(filed));
    expect((await file.read()).status).toBe(200);
    expect((await file.replace()).status, 'a draft’s may still be replaced').toBe(201);

    const kept = got(await attach(mona, filed), 201);
    const paper = platform(karim, (await filesOf(kept)).at(-1)?._id);
    const ended = got(await letGo(mona, kept));
    for (const one of ['replace', 'archive', 'delete'] as const) {
      refused(await paper[one](), 403, 'FORBIDDEN');
    }
    expect((await filesOf(kept)).at(-1)).toMatchObject({ isDeleted: false, status: 'active' });
    const last = `${at(ended)}/attachments/${ended.attachments.at(-1)?.attachmentId ?? ''}`;
    expect((await as(reader).get(last)).status).toBe(200);
  });

  it('that another act overtook is not filed, and the upload is taken back', async () => {
    const { karim, mona } = here;
    const order = await twoStores();
    const withdrawn = async (doc: Receipt): Promise<void> => {
      expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
      expect((await shown(doc)).attachments).toEqual([]);
    };
    const [ends, edited] = [await begun(order), await begun(order)];
    overtaken('pushAttachment', async () => got(await letGo(karim, ends)));
    refused(await attach(mona, ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(ends);
    overtaken('pushAttachment', async () => got(await edit(karim, edited, { notes: 'x' })));
    refused(await attach(mona, edited), 409, STALE);
    await withdrawn(edited);
    const unseen = await begun(order);
    overtaken('pushAttachment', () => endedUnseen(unseen));
    refused(await attach(mona, unseen), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(unseen);
  });
});
