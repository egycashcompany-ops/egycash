// The supplier returns of a store, over real HTTP, real grants and a real database (P5 plan §4.1 to §4.4,
// §7.2, §7.9, §12.2; P5.7a; ADR-050): who writes one and who reads it, the draft of what goes back of a
// posted receipt, its edit and its cancel, and the evidence of it. The register, what a receipt says of
// its returns, who sees a price, and what a draft holds of its store are
// `administration-supplier-return-reads.spec.ts`'s, over the same world; and its posting, which who may
// and what it is refused for is here, is `administration-supplier-return-postings.spec.ts`'s.
//
// What a mocked spec cannot see: a receipt found by the returns' own key, whoever bought and whoever
// received; the order in which an act is refused, over rows that are really there; what is copied of a
// receipt, and kept; and the platform's own file routes asking this document's rule.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  type AdministrationSupplierReturnDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { AdministrationSupplierReturnModel } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { administrationSupplierReturnRepository as returns } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.repository';
import { refusal, stopAdministration } from './helpers/administration-fixtures';
import {
  begun as receiptBegun,
  change,
  letGo as receiptLetGo,
  made,
  nowhere,
  orderOf,
  rowOf as receiptRowOf,
  supplierOf,
} from './helpers/goods-receipt-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  STALE,
  actsOf,
  answered,
  as,
  heardSoFar,
  leaves,
  refused,
  roomsOf,
  toldBy,
  trail,
  type Answer,
  type Person,
} from './helpers/order-closing-world';
import {
  BASE,
  FINDING,
  arrived,
  at,
  attach,
  back,
  begun,
  bootReturns,
  changeItem,
  copyAt,
  edit,
  fileCopy,
  filesOf,
  got,
  left,
  letGo,
  paperOf,
  plantItem,
  plantReturn,
  post,
  posted,
  print,
  received,
  returnsHeldAfterEach,
  returnsOf,
  rowOf,
  shown,
  takeOff,
  untouched,
  withdrawCopy,
  write,
  type Return,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
beforeAll(async () => {
  here = await bootReturns('supplier-returns');
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

/** Why a draft is refused, as the answer spells it: where, by what code, and in words or a figure. */
const NOT_POSTED = ['goodsReceiptId:notPosted:goods go back of a posted goods receipt alone'];
const UNKNOWN = 'unknownLine:the goods receipt has no such line';

/**
 * Who is told of a return written or changed: its audit row tells the company's room by itself, for it
 * names no branch, and the signal after it tells that room and its branch's. Neither its receipt nor its
 * order is told of a draft: it changes nothing of either.
 */
const roomsOfRow = (doc: { id: string }, branchId: string): string[] => {
  const [company = '', branch = ''] = roomsOf('supplierReturn', doc, branchId);
  return [company, company, branch];
};
/** All that an answer says of its refusal, but which request it was. */
const told = (res: Answer) => ({ ...refusal(res), requestId: null });

/** `other` lands once between what an act has read and the write that the act ends in. */
const overtaken = (
  method: 'updateById' | 'moveStatus' | 'pushAttachment',
  other: () => Promise<unknown>,
): void => {
  const writes = returns[method].bind(returns) as (...asked: unknown[]) => Promise<never>;
  vi.spyOn(returns, method).mockImplementationOnce(async (...asked: unknown[]) => {
    await other();
    return writes(...asked);
  });
};
/** Past the routes, as a cancel that raised no version: only a write that asks the status misses it. */
const endedUnseen = (doc: { id: string }) =>
  plantReturn(doc, { status: 'cancelled', cancelledAt: new Date() });

it('the seed leaves its series, its indexes, its files’ category and their rule in place', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^supplierReturn:/ })).toBe(1);
  expect(hasFileEntityAuthorizer('administration', 'supplierReturn')).toBe(true);
  const built = await AdministrationSupplierReturnModel.collection.indexes();
  expect(built.map(({ name }) => String(name)).sort()).toEqual([
    '_id_',
    'ix_branch_status_created',
    'ix_po',
    'ix_receipt',
    'ix_warehouse_posted',
    'ux_number',
  ]);
  const category = await FileCategoryModel.findOne({ key: ADMINISTRATION_EVIDENCE_FILE_CATEGORY })
    .lean()
    .exec();
  expect(category).toMatchObject({ retentionDays: null });
});

describe('who writes one, and who reads it (P5 plan §4.1, §4.2; OD-10 A)', () => {
  const routes = (receipt: { id: string }, doc: Return) => ({
    reads: [
      (who: { token: string }) => as(who).get(BASE),
      (who: { token: string }) => as(who).get(at(doc)),
      (who: { token: string }) => as(who).get(paperOf(doc)),
    ],
    readsCopy: (who: { token: string }) => as(who).get(copyAt(doc)),
    prints: (who: { token: string }) => print(who, doc),
    creates: (who: { token: string }) => write(who, receipt),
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

  it('every route asks its own key before it says whether there is such a return; the ready-made roles read and write none', async () => {
    const { affairs, amira, auditor, blind, mona, officer, paper, reader, unit } = here;
    const receipt = await arrived([[paper, 10]]);
    const doc = got(await attach(amira, await begun(receipt)), 201);
    const { reads, readsCopy, prints, creates, writes } = routes(receipt, doc);
    const unknown = routes(nowhere(), { ...doc, ...nowhere() });
    const outsider = { token: here.world.outsiderToken };
    await untouched(doc, async () => {
      // Whoever receives in A gives nothing back by that key.
      for (const one of [creates, unknown.creates, ...writes, ...unknown.writes]) {
        for (const who of [reader, mona, officer, affairs, outsider]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      const asked = [...reads, ...unknown.reads, readsCopy, unknown.readsCopy];
      for (const one of [...asked, prints, unknown.prints]) {
        for (const who of [blind, mona, officer, outsider]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      for (const one of reads) {
        for (const who of [reader, affairs, auditor]) expect((await one(who)).status).toBe(200);
      }
      refused(await readsCopy(reader), 404, 'NOT_FOUND');
      expect((await as({ token: 'none' }).get(BASE)).status).toBe(401);
      expect(actsOf(await shown(doc, amira))).toEqual(['edit:on', 'post:on', 'cancel:on']);
      expect(actsOf(await shown(doc, reader))).toEqual([]);
      // A department's holder finds what is in their branch, and their key writes in none.
      for (const one of [creates, ...writes]) refused(await one(unit), 403, 'FORBIDDEN');
      expect(actsOf(await shown(doc, unit))).toEqual([
        'edit:outOfReach',
        'post:outOfReach',
        'cancel:outOfReach',
      ]);
    });
    expect(await returnsOf(receipt)).toBe(1);
  });

  it('is the store’s, whoever bought and whoever received: its keeper opens neither the order nor the receipt', async () => {
    const { adel, amira, atA, atB, company, hala, storeB, toner } = here;
    const receipt = await arrived([[toner, 4, storeB]]);
    refused(await as(adel).get(`/purchase-orders/${receipt.order.id}`), 403, 'FORBIDDEN');
    refused(await as(adel).get(`/goods-receipts/${receipt.id}`), 403, 'FORBIDDEN');
    refused(await write(hala, receipt), 403, 'FORBIDDEN');
    let doc = {} as Return;
    const rooms = await toldBy(async () => {
      doc = await begun(receipt, [back(receipt, 0, 4)]);
    });
    expect(doc).toMatchObject({
      ...{ branchId: atB.branchId, goodsReceiptNumber: receipt.number },
      purchaseOrderNumber: receipt.order.number,
    });
    // A's buyer hears nothing of it.
    expect(rooms).toEqual(roomsOfRow(doc, atB.branchId));

    // A receipt of another branch is, to whoever keeps A's store, one that does not exist.
    const out = await write(amira, receipt, [back(receipt, 0, 99)]);
    refused(out, 404, 'NOT_FOUND');
    expect(told(out)).toEqual(told(await write(amira, nowhere())));
    await untouched(doc, async () => {
      const { reads, writes } = routes(receipt, doc);
      for (const one of [...writes, ...reads.slice(1)]) refused(await one(amira), 404, 'NOT_FOUND');
    });
    // Nor under the top bar's other branch, to whoever writes for the company.
    for (const res of [
      await write(company, receipt, [], {}, atA.branchId),
      await as(company, atA.branchId).get(at(doc)),
      await edit(company, doc, { notes: 'x' }, atA.branchId),
      await post(company, doc, atA.branchId),
      await letGo(company, doc, atA.branchId),
      await attach(company, doc, { activeBranchId: atA.branchId }),
    ]) {
      refused(res, 404, 'NOT_FOUND');
    }
    expect(got(await edit(company, doc, { notes: 'x' }, atB.branchId)).notes).toBe('x');
    got(await write(company, receipt, [], {}, atB.branchId), 201);
    expect(await returnsOf(receipt)).toBe(2);
  });

  it('a writer who may not read is answered with no body, and writes on what another began', async () => {
    const { amira, blind, paper } = here;
    const receipt = await arrived([[paper, 10]]);
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(blind, receipt, [back(receipt, 0, 3)]));
    const row = await AdministrationSupplierReturnModel.findOne({ goodsReceiptId: receipt.id })
      .lean()
      .exec();
    const doc = { id: String(row?._id) };
    written(await edit(blind, { ...doc, version: 0 }, { notes: 'x' }));
    written(await attach(blind, { ...doc, version: 1 }));
    written(await takeOff(blind, await shown(doc)));
    written(await letGo(blind, { ...doc, version: 3 }));
    expect(await rowOf(doc)).toMatchObject({ status: 'cancelled', notes: 'x', attachments: [] });

    const other = await begun(receipt);
    written(await edit(blind, other, { notes: 'y' }));
    expect(await shown(other)).toMatchObject({ notes: 'y', createdByUserId: amira.id });
  });
});

describe('a draft of what goes back (P5 plan §4.2, §6.5, §6.12)', () => {
  it('copies its receipt’s lines and its store, in the order they were sent, and moves nothing of its receipt or its order, neither of whom is told', async () => {
    const { amira, atA, paper, storeA, toner, visit } = here;
    const receipt = await received(
      await orderOf([
        [paper, 10],
        [toner, 4],
        [visit, 6],
      ]),
      [
        [0, 8],
        [1, 4],
        [2, 6],
      ],
    );
    const { order } = receipt;
    const [from, asItCame] = [heardSoFar(), await receiptRowOf(receipt)];
    let doc = {} as Return;
    let rooms: string[] = [];
    await leaves({ orders: [order] }, async () => {
      rooms = await toldBy(async () => {
        doc = await begun(
          receipt,
          [
            back(receipt, 2, 2, {
              reasonCode: 'other',
              reason: ' لون غير المتفق عليه ',
              notes: 'رف 3',
            }),
            // Words stand beside any reason, not beside `other` alone.
            back(receipt, 0, 8, { reasonCode: 'expired', reason: 'انتهت قبل شهر' }),
          ],
          { notes: 'مع مندوب المورد' },
        );
      });
    });
    expect(await receiptRowOf(receipt), 'its receipt is as it was').toEqual(asItCame);
    const unit = { unitId: paper.unitId, unitName: order.lines[0]?.unitName };
    const row: AdministrationSupplierReturnDto = {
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
      goodsReceiptId: receipt.id,
      goodsReceiptNumber: receipt.number,
      supplier: supplierOf(order),
      reasons: ['other', 'expired'],
      lineCount: 2,
      postedAt: null,
      createdByUserId: amira.id,
      createdAt: (await rowOf(doc)).createdAt.toISOString(),
      version: 0,
    };
    const lineId = expect.any(String) as string;
    const noPrice = { unitPrice: null, lineValue: null };
    expect(doc).toEqual({
      ...row,
      businessDate: null,
      notes: 'مع مندوب المورد',
      ...{ purchaseOrderId: order.id, purchaseOrderNumber: order.number },
      ...{ gaveBack: null, currency: null },
      lines: [
        {
          ...{ lineId, grnLineId: receipt.lines[2]?.lineId, poLineId: order.lines[2]?.lineId },
          ...{ itemId: visit.id, itemCode: visit.code, itemName: visit.name, ...unit },
          ...{ qty: 2, reasonCode: 'other', reason: 'لون غير المتفق عليه', notes: 'رف 3' },
          // No store keeps it: what moved none in moves none out.
          ...{ movedStock: false, returnableQty: 6, ...noPrice },
        },
        {
          ...{ lineId, grnLineId: receipt.lines[0]?.lineId, poLineId: order.lines[0]?.lineId },
          ...{ itemId: paper.id, itemCode: paper.code, itemName: paper.name, ...unit },
          ...{ qty: 8, reasonCode: 'expired', reason: 'انتهت قبل شهر', notes: null },
          ...{ movedStock: true, returnableQty: 8, ...noPrice },
        },
      ],
      attachments: [],
      ...{ postedByUserId: null, cancelledAt: null, cancelledByUserId: null, signedCopy: null },
      availableActions: ['edit', 'post', 'cancel'].map((key) => ({
        key,
        permission: 'administrationSupplierReturn.create',
        enabled: true,
        reason: null,
      })),
    });
    expect(await shown(doc, amira)).toEqual(doc);
    expect(
      answered<AdministrationSupplierReturnDto[]>(
        await as(amira).get(`${BASE}?goodsReceiptId=${receipt.id}`),
      ),
    ).toEqual([row]);

    // What it keeps and says to nobody: the order's price of each line, its currency and its branch, and
    // all that the receipt copied of its supplier.
    const stored = await rowOf(doc);
    expect(stored.lines.map(({ unitPriceMinor }) => unitPriceMinor)).toEqual([5_000, 5_000]);
    expect(stored).toMatchObject({ currency: 'EGP', signedCopy: null, keeperName: null });
    expect(String(stored.purchaseOrderBranchId)).toBe(atA.branchId);
    expect(stored.supplier).toEqual(asItCame.supplier);
    expect(rooms).toEqual(roomsOfRow(doc, atA.branchId));
    expect(heardSoFar(), 'a draft is no event').toBe(from);
    const summed = (place: number, itemCode: string, qty: number, over: object) => ({
      ...{ grnLineId: receipt.lines[place]?.lineId, itemCode, unitId: paper.unitId, qty },
      notes: null,
      ...over,
    });
    expect(await trail('supplierReturn', doc)).toEqual([
      {
        action: 'create',
        by: amira.id,
        changes: [
          { field: 'status', old: null, new: 'draft' },
          { field: 'branchId', old: null, new: atA.branchId },
          { field: 'warehouse', old: null, new: storeA.code },
          { field: 'goodsReceipt', old: null, new: receipt.number },
          { field: 'notes', old: null, new: 'مع مندوب المورد' },
          {
            field: 'lines',
            old: null,
            new: [
              summed(2, visit.code, 2, {
                ...{ reasonCode: 'other', reason: 'لون غير المتفق عليه', notes: 'رف 3' },
              }),
              summed(0, paper.code, 8, { reasonCode: 'expired', reason: 'انتهت قبل شهر' }),
            ],
          },
        ],
      },
    ]);
  });

  it('may hold no line, correct the receipt whole, and leave for its posting the words of «other»', async () => {
    const { paper, toner } = here;
    const receipt = await arrived([
      [paper, 10],
      [toner, 4],
    ]);
    expect(await begun(receipt)).toMatchObject({ lineCount: 0, lines: [], notes: null });
    const wordless = await begun(receipt, [back(receipt, 0, 1, { reasonCode: 'other' })]);
    expect(wordless.lines).toMatchObject([{ reasonCode: 'other', reason: null }]);
    const entryError = { reasonCode: 'entryError' };
    const correction = await begun(receipt, [
      back(receipt, 0, 10, entryError),
      back(receipt, 1, 4, entryError),
    ]);
    expect(correction.lines).toMatchObject([entryError, entryError]);
  });

  it('says what the server alone decides in no body, and takes no figure that is none', async () => {
    const { amira, atB, paper, storeA } = here;
    const receipt = await arrived([[paper, 10]]);
    const doc = await begun(receipt, [back(receipt, 0, 5)]);
    const sends = (line: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      write(amira, receipt, [line], over);
    for (const [why, res] of [
      ['nothing back', await sends(back(receipt, 0, 0))],
      ['half a unit', await sends(back(receipt, 0, 1.5))],
      ['no reason', await sends(back(receipt, 0, 1, { reasonCode: undefined }))],
      ['a reason of the door’s', await sends(back(receipt, 0, 1, { reasonCode: 'surplus' }))],
      ['a price', await sends(back(receipt, 0, 1, { unitPrice: 1 }))],
      ['an item', await sends(back(receipt, 0, 1, { itemId: paper.id }))],
      ['whether it moved stock', await sends(back(receipt, 0, 1, { movedStock: false }))],
      ['a store', await sends(back(receipt, 0, 1), { warehouseId: storeA.id })],
      ['a branch', await sends(back(receipt, 0, 1), { branchId: atB.branchId })],
      ['an order', await sends(back(receipt, 0, 1), { purchaseOrderId: receipt.order.id })],
      ['a number', await sends(back(receipt, 0, 1), { number: 'SRN-1' })],
      ['another receipt', await edit(amira, doc, { goodsReceiptId: receipt.id })],
      ['another store', await edit(amira, doc, { warehouseId: storeA.id })],
      ['a status', await edit(amira, doc, { status: 'posted' })],
      ['no version', await as(amira).patch(at(doc), { notes: 'x' })],
      ['a reason', await as(amira).post(`${at(doc)}/cancel`, { version: 0, reason: 'x' })],
    ] as const) {
      expect(res.status, why).toBe(400);
    }
    expect(await shown(doc, amira)).toEqual(doc);
    expect(await returnsOf(receipt)).toBe(1);
  });

  it('names what was received, whatever its item has become since, and is written of one that has retired and is kept in no store', async () => {
    const { amira, glue, paper } = here;
    const receipt = await arrived([[glue, 6]]);
    await changeItem(glue, { name: { ar: 'صمغ أبيض', en: 'White glue' }, isActive: false });
    // No route says it of an item that has moved. It is the receipt that is asked, not the item.
    await plantItem(glue, { stockTracked: false });
    const asReceived = {
      ...{ itemId: glue.id, itemCode: glue.code, itemName: glue.name },
      ...{ unitId: paper.unitId, movedStock: true },
    };
    const doc = await begun(receipt, [back(receipt, 0, 2)]);
    expect(doc.lines).toMatchObject([asReceived]);
    const saved = got(await edit(amira, doc, { lines: [back(receipt, 0, 6)] }));
    expect(saved.lines).toMatchObject([{ ...asReceived, qty: 6 }]);
  });
});

describe('what refuses a draft, and in what order (P5 plan §4.2, §4.4)', () => {
  it('the body, the receipt where the key and the top bar find it, the key’s reach, then whether it is posted, then its lines', async () => {
    const { amira, atB, company, mona, paper, unit } = here;
    const order = await orderOf([[paper, 5]]);
    const draft = await receiptBegun(order);
    const ended = answered<{ id: string }>(await receiptLetGo(mona, await receiptBegun(order)));
    const wrong = [
      { grnLineId: nowhere().id, qty: 9, reasonCode: 'damaged' },
      { grnLineId: nowhere().id, qty: 9, reasonCode: 'entryError' },
    ];
    refused(await write(amira, nowhere(), [back({ lines: [] }, 0, 0)]), 400, 'VALIDATION_FAILED');
    refused(await write(amira, nowhere(), wrong), 404, 'NOT_FOUND');
    refused(await write(company, draft, wrong, {}, atB.branchId), 404, 'NOT_FOUND');
    refused(await write(unit, draft, wrong), 403, 'FORBIDDEN');
    // A receipt that is not posted is judged by none of the lines, and needs none to be refused.
    for (const receipt of [draft, ended]) {
      for (const lines of [[], wrong]) {
        refused(await write(amira, receipt, lines), 422, BLOCKED, NOT_POSTED);
      }
      expect(await returnsOf(receipt)).toBe(0);
    }
  });

  it('every line that it cannot give back as it was sent, each at its place, in one answer', async () => {
    const { amira, paper, pen, toner } = here;
    const receipt = await arrived([
      [paper, 10],
      [toner, 4],
      [pen, 5],
    ]);
    await posted(await begun(receipt, [back(receipt, 0, 7)]));
    const lines = [
      back(receipt, 2, 5),
      back(receipt, 0, 4),
      { ...back(receipt, 0, 1), grnLineId: receipt.lines[0]?.lineId.toUpperCase() },
      { ...back(receipt, 0, 1), grnLineId: nowhere().id },
      back(receipt, 1, 4, { reasonCode: 'entryError' }),
    ];
    const four = [
      'lines.1.qty:qtyTooLarge:3',
      'lines.2.grnLineId:duplicateLine:a line of the receipt stands once on a return',
      `lines.3.grnLineId:${UNKNOWN}`,
      'lines.4.reasonCode:mixed:a correction of the receipt stands on every line of its return or on none',
    ];
    refused(await write(amira, receipt, lines), 422, BLOCKED, four);
    const doc = await begun(receipt, [back(receipt, 0, 3)]);
    await untouched(doc, async () => {
      refused(await edit(amira, doc, { lines }), 422, BLOCKED, four);
      for (const [one, why] of [
        [back(receipt, 0, 4), 'lines.0.qty:qtyTooLarge:3'],
        [{ ...back(receipt, 0, 1), grnLineId: nowhere().id }, `lines.0.grnLineId:${UNKNOWN}`],
      ] as const) {
        refused(await edit(amira, doc, { lines: [one] }), 422, BLOCKED, [why]);
      }
    });
    expect(await returnsOf(receipt)).toBe(2);
  });

  it('holds nothing: two together may name more than is left, and once one is posted the other is judged by what is', async () => {
    const { amira, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const [first, second] = [
      await begun(receipt, [back(receipt, 0, 4)]),
      await begun(receipt, [back(receipt, 0, 4)]),
    ];
    const leftNow = async (doc: Return) =>
      (await shown(doc)).lines.map(({ qty, returnableQty }) => [qty, returnableQty]);
    expect(await leftNow(second)).toEqual([[4, 5]]);
    expect((await posted(first)).lines).toMatchObject([{ qty: 4, returnableQty: null }]);
    expect(await leftNow(second)).toEqual([[4, 1]]);
    // What an edit leaves out is judged by its posting alone.
    const noted = got(await edit(amira, second, { notes: 'x' }));
    refused(await edit(amira, noted, { lines: [back(receipt, 0, 4)] }), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:1',
    ]);
    const saved = got(await edit(amira, noted, { lines: [back(receipt, 0, 1)] }));
    expect(saved.lines).toMatchObject([{ qty: 1, returnableQty: 1 }]);
    await posted(saved);
    refused(await write(amira, receipt, [back(receipt, 0, 1)]), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:0',
    ]);
  });
});

describe('a draft changed (P5 plan §4.2)', () => {
  it('under its version: a field left out is kept, null clears it, a line sent again keeps its id, and its store is copied afresh', async () => {
    const { adel, amira, atA, company, paper, pen, toner } = here;
    const store = await made<AdministrationWarehouseDto>('/warehouses', {
      code: 'SR-EDIT',
      name: { ar: 'مخزن الدور الأول', en: 'First floor' },
      branchId: atA.branchId,
      type: 'main',
    });
    const receipt = await arrived([
      [paper, 10, store],
      [pen, 5, store],
      [toner, 4, store],
    ]);
    const created = await begun(
      receipt,
      [back(receipt, 0, 3), back(receipt, 1, 5, { reasonCode: 'offSpec', notes: 'رف' })],
      { notes: 'أولى' },
    );
    const [first, second] = created.lines;
    const renamed = { ar: 'مخزن الدور الثاني', en: 'Second floor' };
    await change('/warehouses', store, { name: renamed });
    // As if its branch had been renamed since the draft was saved.
    await plantReturn(created, { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } });

    const noted = got(await edit(company, created, { notes: 'ثانية' }));
    expect(noted).toEqual({
      ...created,
      version: 1,
      notes: 'ثانية',
      warehouse: { ...created.warehouse, name: renamed },
    });
    // The whole list, in the order it is sent: what is sent again of a line is all that is kept of it.
    const relined = got(
      await edit(amira, noted, {
        lines: [
          back(receipt, 2, 4),
          { ...back(receipt, 1, 2), grnLineId: second?.grnLineId.toUpperCase() },
        ],
      }),
    );
    expect(relined.notes).toBe('ثانية');
    expect(relined.lines).toEqual([
      expect.objectContaining({ itemId: toner.id, qty: 4 }),
      { ...second, qty: 2, reasonCode: 'damaged', notes: null },
    ]);
    expect([first?.lineId, second?.lineId]).not.toContain(relined.lines[0]?.lineId);

    const cleared = got(await edit(amira, relined, { notes: null }));
    expect(cleared).toEqual({ ...relined, version: 3, notes: null });
    // A save that changes nothing is a version more, and is told to nobody.
    let same = cleared;
    const quiet = await toldBy(async () => {
      same = got(await edit(amira, cleared, { notes: null }));
    });
    expect([same.version, quiet]).toEqual([4, []]);
    let emptied = same;
    const rooms = await toldBy(async () => {
      emptied = got(await edit(amira, same, { lines: [] }));
    });
    expect(rooms).toEqual(roomsOfRow(created, atA.branchId));
    expect(emptied).toMatchObject({ lineCount: 0, lines: [], createdByUserId: amira.id });
    refused(await edit(adel, emptied, { notes: 'x' }), 404, 'NOT_FOUND');
    const rows = (await trail('supplierReturn', created)).slice(1);
    expect(
      rows.map(({ action, by, changes }) => [action, by, changes.map(({ field }) => field)]),
    ).toEqual([
      ['update', company.id, ['notes']],
      ['update', amira.id, ['lines']],
      ['update', amira.id, ['notes']],
      ['update', amira.id, ['lines']],
    ]);
  });

  it('is refused by whether it is found, the reach, the status, the version, and then by its receipt', async () => {
    const { adel, amira, atB, company, paper, unit } = here;
    const receipt = await arrived([[paper, 5]]);
    const doc = await begun(receipt, [back(receipt, 0, 3)]);
    const wrong = { lines: [back(receipt, 0, 99)] };
    const stale = { ...doc, version: 7 };
    await untouched(doc, async () => {
      refused(await edit(amira, { ...stale, ...nowhere() }, wrong), 404, 'NOT_FOUND');
      refused(await edit(adel, stale, wrong), 404, 'NOT_FOUND');
      refused(await edit(company, stale, wrong, atB.branchId), 404, 'NOT_FOUND');
      refused(await edit(unit, stale, wrong), 403, 'FORBIDDEN');
      refused(await edit(amira, stale, wrong), 409, STALE);
      refused(await letGo(amira, stale), 409, STALE);
      refused(await edit(amira, doc, wrong), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:5']);
    });
    const edited = got(await edit(amira, doc, { notes: 'x' }));
    refused(await edit(amira, doc, { notes: 'y' }), 409, STALE);
    const ended = got(await letGo(amira, edited));
    // A retry under a fresh version could not help it: the status is said first.
    for (const one of [stale, ended]) {
      refused(await edit(amira, one, wrong), 422, NOT_IN_STATUS, ['status:cancelled']);
    }
    refused(await edit(unit, stale, wrong), 403, 'FORBIDDEN');
  });

  it.each([
    ['an edit', 'updateById', (doc: Return) => edit(here.amira, doc, { notes: 'x' })],
    ['a cancel', 'moveStatus', (doc: Return) => letGo(here.amira, doc)],
  ] as const)(
    '%s that another act overtook writes nothing, and says what became of the draft',
    async (_, method, act) => {
      const { company, paper } = here;
      const receipt = await arrived([[paper, 5]]);
      const [edited, ended, unseen] = [
        await begun(receipt),
        await begun(receipt),
        await begun(receipt),
      ];
      overtaken(method, async () => got(await edit(company, edited, { notes: 'y' })));
      refused(await act(edited), 409, STALE);
      expect(await shown(edited)).toMatchObject({ status: 'draft', notes: 'y', version: 1 });
      overtaken(method, async () => got(await letGo(company, ended)));
      refused(await act(ended), 422, NOT_IN_STATUS, ['status:cancelled']);
      expect(await shown(ended)).toMatchObject({ notes: null, cancelledByUserId: company.id });
      overtaken(method, () => endedUnseen(unseen));
      refused(await act(unseen), 422, NOT_IN_STATUS, ['status:cancelled']);
      expect(await shown(unseen)).toMatchObject({ notes: null, version: 0 });
    },
  );
});

describe('a cancel, and what has ended', () => {
  it('ends a draft for good, by anybody who writes in its store’s branch, and its record says no more of its receipt', async () => {
    const { amira, atA, company, paper } = here;
    const receipt = await arrived([[paper, 10]]);
    const doc = await begun(receipt, [back(receipt, 0, 5)]);
    refused(await letGo(company, { ...nowhere(), version: 0 }), 404, 'NOT_FOUND');
    const from = heardSoFar();
    let ended = {} as Return;
    const rooms = await toldBy(async () => {
      ended = got(await letGo(company, doc));
    });
    // The row of a cancel announces nothing of itself: only the signal does.
    expect(rooms).toEqual(roomsOf('supplierReturn', doc, atA.branchId));
    expect(ended).toEqual({
      ...doc,
      status: 'cancelled',
      cancelledAt: (await rowOf(doc)).cancelledAt?.toISOString(),
      cancelledByUserId: company.id,
      version: 1,
      lines: doc.lines.map((line) => ({ ...line, returnableQty: null })),
      availableActions: [],
    });
    expect((await trail('supplierReturn', doc)).at(-1)).toEqual({
      action: 'cancel',
      by: company.id,
      changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
    });
    expect(heardSoFar(), 'nobody was told of it, so nobody is told of its end').toBe(from);
    // The goods are there to return as they were.
    expect(answered<{ lines: unknown[] }>(await left(amira, receipt)).lines).toMatchObject([
      { returnableQty: 10 },
    ]);
  });

  it('nothing is written on one that is posted or cancelled, by any of its routes, at any version, but the signed copy of a posted one', async () => {
    const { amira, company, paper } = here;
    const receipt = await arrived([[paper, 10]]);
    const filed = async () =>
      got(await attach(amira, await begun(receipt, [back(receipt, 0, 2)])), 201);
    const [done, gone] = [await posted(await filed()), got(await letGo(amira, await filed()))];
    expect([actsOf(done), actsOf(gone)]).toEqual([['print:on', 'signedCopy:on'], []]);
    for (const ended of [done, gone]) {
      await untouched(ended, async () => {
        for (const doc of [ended, { ...ended, version: 9 }]) {
          for (const res of [
            await edit(company, doc, { notes: 'x' }),
            await post(company, doc),
            await letGo(company, doc),
            await attach(company, doc),
            await takeOff(company, doc),
            ...(ended === done
              ? []
              : [await fileCopy(company, doc), await withdrawCopy(company, doc)]),
          ]) {
            refused(res, 422, NOT_IN_STATUS, [`status:${ended.status}`]);
          }
        }
      });
    }
  });
});

describe('its evidence (P5 plan §4.3)', () => {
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
  const label = `${ADMINISTRATION_EVIDENCE_FILE_CATEGORY}:${FINDING}`;

  it('is filed under a draft by its version, read by whoever reads the record, and taken off', async () => {
    const { amira, atA, company, paper, reader } = here;
    const doc = await begun(await arrived([[paper, 5]]));
    let filed = doc;
    const rooms = await toldBy(async () => {
      filed = got(await attach(amira, doc), 201);
    });
    expect(rooms).toEqual(roomsOfRow(doc, atA.branchId));
    expect(filed.version).toBe(1);
    expect(filed.attachments).toEqual([
      {
        attachmentId: expect.any(String) as string,
        categoryKey: ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
        ...{ label: FINDING, fileName: `${FINDING}.pdf`, mime: 'application/pdf' },
        size: expect.any(Number) as number,
        addedByUserId: amira.id,
        addedAt: expect.any(String) as string,
        scanStatus: 'unscanned',
      },
    ]);
    expect((await filesOf(doc)).map(({ entityRef }) => entityRef)).toEqual([
      { moduleId: 'administration', entityType: 'supplierReturn', entityId: doc.id },
    ]);
    const bytes = await as(reader).get(paperOf(filed)).buffer(true);
    expect([bytes.status, bytes.headers['cache-control']]).toEqual([200, 'private, no-store']);
    refused(await attach(amira, doc), 409, STALE);
    refused(await takeOff(amira, { ...filed, version: 0 }), 409, STALE);
    const none = got(await takeOff(company, filed));
    expect(none).toMatchObject({ version: 2, attachments: [] });
    refused(await as(reader).get(paperOf(filed)), 404, 'NOT_FOUND');
    refused(await takeOff(amira, { ...filed, version: 2 }), 404, 'NOT_FOUND');
    expect((await trail('supplierReturn', doc)).slice(1)).toEqual([
      {
        action: 'update',
        by: amira.id,
        changes: [{ field: 'attachment', old: null, new: label }],
      },
      {
        action: 'update',
        by: company.id,
        changes: [{ field: 'attachment', old: label, new: null }],
      },
    ]);
  });

  it('is a PDF or a picture, twenty and no more, and nothing is kept of the one refused', async () => {
    const { amira, paper } = here;
    const doc = await begun(await arrived([[paper, 5]]));
    const sheet = { buffer: Buffer.from('a,b'), filename: 'x.csv', contentType: 'text/csv' };
    refused(await attach(amira, doc, { file: sheet }), 422, 'FILE_TYPE_NOT_ALLOWED');
    const entry = (i: number) => ({
      ...{ attachmentId: new Types.ObjectId(), fileId: new Types.ObjectId() },
      categoryKey: ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
      ...{ label: `ورقة ${String(i)}`, fileName: `${String(i)}.pdf`, mime: 'application/pdf' },
      ...{ size: 1, addedByUserId: new Types.ObjectId(amira.id), addedAt: new Date() },
    });
    const most = ADMINISTRATION_MAX_LIST_ATTACHMENTS;
    const holds = (files: number) =>
      plantReturn(doc, { attachments: Array.from({ length: files }, (_, i) => entry(i)) });
    const isFull = (res: Answer) => {
      refused(res, 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', ['attachments:limit']);
    };
    await holds(most - 1);
    const full = got(await attach(amira, doc), 201);
    expect(full.attachments).toHaveLength(most);
    isFull(await attach(amira, full));
    expect(await filesOf(doc)).toHaveLength(1);
    // As a write that counted no version: the link holds the list to its bound too.
    await holds(0);
    overtaken('pushAttachment', () => holds(most));
    isFull(await attach(amira, full));
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([false, true]);
  });

  it('is what the return rests on: once it has ended, no route of the platform changes it', async () => {
    const { adel, amira, paper, reader, storeB } = here;
    const [ours, theirs] = [await arrived([[paper, 5]]), await arrived([[paper, 5, storeB]])];
    const [filed, other] = [
      got(await attach(amira, await begun(ours)), 201),
      got(await attach(adel, await begun(theirs)), 201),
    ];
    const fileOf = async (doc: { id: string }) => (await filesOf(doc))[0]?._id;
    refused(await platform(amira, await fileOf(other)).read(), 404, 'NOT_FOUND');
    const file = platform(amira, await fileOf(filed));
    expect((await file.read()).status).toBe(200);
    expect((await file.replace()).status, 'a draft’s may still be replaced').toBe(201);

    const kept = got(await attach(amira, filed), 201);
    const evidence = platform(amira, (await filesOf(kept)).at(-1)?._id);
    const ended = got(await letGo(amira, kept));
    for (const one of ['replace', 'archive', 'delete'] as const) {
      refused(await evidence[one](), 403, 'FORBIDDEN');
    }
    expect((await filesOf(kept)).at(-1)).toMatchObject({ isDeleted: false, status: 'active' });
    const last = `${at(ended)}/attachments/${ended.attachments.at(-1)?.attachmentId ?? ''}`;
    expect((await as(reader).get(last)).status).toBe(200);
  });

  it('that another act overtook is not filed, and the upload is taken back', async () => {
    const { amira, company, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const withdrawn = async (doc: Return): Promise<void> => {
      expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
      expect((await shown(doc)).attachments).toEqual([]);
    };
    const [ends, edited] = [await begun(receipt), await begun(receipt)];
    overtaken('pushAttachment', async () => got(await letGo(company, ends)));
    refused(await attach(amira, ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(ends);
    overtaken('pushAttachment', async () => got(await edit(company, edited, { notes: 'x' })));
    refused(await attach(amira, edited), 409, STALE);
    await withdrawn(edited);
    const unseen = await begun(receipt);
    overtaken('pushAttachment', () => endedUnseen(unseen));
    refused(await attach(amira, unseen), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(unseen);
  });
});
