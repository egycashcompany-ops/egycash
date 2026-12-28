// What a posted goods receipt leaves to be done, over real HTTP, real grants and a real database (P5 plan
// §7.2, §7.9, §9.3; OD-84 B; P5.8a; ADR-050): a draft whose order has ended; how a receipt that was typed
// wrongly is put right, and a return that was; goods that came, or were used, before the system knew of
// them; and who is told what they cost, which a storekeeper, who does all of it, never is. What one posting
// does and whom it is refused is `administration-goods-receipt-postings.spec.ts`'s, over the same world.
//
// Nothing leaves `posted`, so each is a chain of other documents, and what it is worth is what the order,
// its requests and the store say at its end: no unit spec sees more than one of them.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationGoodsReceiptDto,
  type AdministrationGoodsReceiptPaperDto,
  type AdministrationReceivableOrderDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../src/modules/administration/shared/approvals';
import { addDaysYmd, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  attach,
  begun,
  came,
  edit,
  endedUnder,
  fileCopy,
  got,
  letGo,
  movementsOf,
  onHand,
  orderOf,
  post,
  posted,
  print,
  shown,
  untouched,
  type Receipt,
} from './helpers/goods-receipt-world';
import {
  APPROVE,
  BLOCKED,
  RECEIPTS,
  RECEIVE,
  VIEW,
  actsOf,
  answered,
  as,
  awarded,
  bought,
  close,
  cut,
  cutNeed,
  need,
  ordered,
  progress,
  read,
  readNeed,
  refused,
  roomsDue,
  signIn,
  toldBy,
  type Answer,
  type Person,
} from './helpers/order-closing-world';
import {
  alsoHolds,
  back,
  bootReturns,
  begun as begunReturn,
  posted as postedReturn,
  received,
  returnsHeldAfterEach,
  storeOf,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const STOCK = 'administrationStock.view';
const entryError = { reasonCode: 'entryError' };
const HELD = ['edit:notReceivable', 'post:notReceivable', 'cancel:on'];
const ENDED = 'purchaseOrderId:notReceivable:goods are received only on an issued purchase order';

let here: ReturnWorld;
/** Who counts a store and mends what it holds, and who approves that. */
let clerk: Person;
let head: Person;
beforeAll(async () => {
  here = await bootReturns('receipt-corrections');
  const { atA, world } = here;
  const adjusts = ['view', 'create'].map((act) => `administrationStockAdjustment.${act}`);
  const opens = ['view', 'openBalance'].map((act) => `administrationStock.${act}`);
  clerk = await signIn('clerk', [...adjusts, ...opens], 'organization', atA);
  head = await signIn(
    'head',
    ['administrationStockAdjustment.approve', ...opens],
    'organization',
    atA,
  );
  const chain = await request(world.app)
    .put('/api/v1/platform/approvals')
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      requestType: STOCK_ADJUSTMENT_APPROVAL_TYPE,
      ...{ departmentCatalogId: null, branchId: atA.branchId, isActive: true, basedOn: null },
      steps: [
        {
          permissionKey: 'administrationStockAdjustment.approve',
          ...{ level: 'organization', label: null },
        },
      ],
    });
  expect(chain.status, JSON.stringify(chain.body)).toBe(200);
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

type Item = Pick<ReturnWorld['paper'], 'id' | 'unitId'>;
/** What a store holds put right by an adjustment, written, sent and approved: its last approval posts it. */
const mended = async (
  store: { id: string },
  { id: itemId, unitId }: Item,
  line: { kind: 'adjustmentIn' | 'adjustmentOut'; qty: number; reasonCode: string; reason: string },
): Promise<void> => {
  type Adjustment = AdministrationStockAdjustmentDetailDto;
  const path = '/stock-adjustments';
  const draft = answered<Adjustment>(
    await as(clerk).post(path, { warehouseId: store.id, lines: [{ itemId, unitId, ...line }] }),
    201,
  );
  const sent = answered<Adjustment>(
    await as(clerk).post(`${path}/${draft.id}/submit`, { version: draft.version }),
  );
  const done = await as(head).post(`${path}/${draft.id}/decide`, {
    version: sent.version,
    decision: 'approved',
  });
  expect([200, 204], JSON.stringify(done.body)).toContain(done.status);
};
/** What was counted of an item as a store began, by one; and another posts it. */
const counted = async (
  store: { id: string },
  { id: itemId, unitId }: Item,
  qty: number,
): Promise<Answer> =>
  as(clerk).post('/opening-balances', {
    ...{ warehouseId: store.id, asOfDate: cairoYmd(new Date()) },
    lines: [{ itemId, unitId, qty }],
  });
const opened = ({ id, version }: Pick<Receipt, 'id' | 'version'>): Promise<Answer> =>
  as(head).post(`/opening-balances/${id}/post`, { version });

describe('a draft whose order has ended (P5 plan §7.2, §7.10)', () => {
  it('is neither changed nor posted, and hears of its own lines beside its order; it still takes a paper, and is let go of', async () => {
    const { affairs, mona, paper } = here;
    const order = await orderOf([[paper, 10]]);
    await received(order, [[0, 6]]);
    // Saved as the short-close was made, which had asked what stands on the order before it was there.
    const doc = await endedUnder(order, close, [came(order, 0, 3, 2)]);
    expect(actsOf(doc)).toEqual(HELD);
    await untouched(doc, async () => {
      refused(await edit(mona, doc, { notes: 'x' }), 422, BLOCKED);
      refused(await post(mona, doc), 422, BLOCKED, [
        ENDED,
        'lines.0.reasonCode:missing:goods that were refused say why',
      ]);
    });
    // Whoever approved the order hears that first: with it open again they would still not post.
    const approver = await alsoHolds(affairs, RECEIVE, 'organization');
    expect(actsOf(await shown(doc, approver))).toEqual([
      ...['edit:notReceivable', 'post:separationOfDuties', 'cancel:on'],
    ]);
    refused(await post(approver, doc), 403, 'ADMINISTRATION_SEPARATION_OF_DUTIES', ['actor:A2']);
    const filed = got(await attach(mona, doc), 201);
    expect(actsOf(filed)).toEqual(HELD);
    expect(got(await letGo(mona, filed))).toMatchObject({ status: 'cancelled', number: null });
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [6, 4]]);
  });

  it('is heard of where it stands, also where its line was cut whole before: its keeper opens no order, and their page follows it', async () => {
    const { atB, hala, paper, storeB, toner } = here;
    const order = await orderOf([
      [paper, 2],
      [toner, 4, storeB],
    ]);
    const draft = await begun(order, [came(order, 1, 4)], {}, storeB);
    answered(await cut(order, [[1, 4]]));
    const says = async () => {
      const doc = await shown(draft, hala);
      return [doc.purchaseOrderStatus, ...actsOf(doc)];
    };
    const open = ['issued', 'edit:on', 'post:on', 'cancel:on'];
    expect(await says()).toEqual(open);
    // Everything that A's store waited for comes to it, and nothing was due in B any more.
    let wrong: Awaited<ReturnType<typeof received>> | undefined;
    const closing = await toldBy(async () => (wrong = await received(order, [[0, 2]])));
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [2, 0], [0, 4]]);
    expect(await says()).toEqual(['closed', ...HELD]);
    expect(closing).toEqual(expect.arrayContaining(roomsDue(atB.branchId)));
    // One of the two never came: the order is open again, and so is what B's draft allows.
    if (wrong === undefined) throw new Error('it was posted');
    const mistake = await begunReturn(wrong, [back(wrong, 0, 1, entryError)]);
    const reopening = await toldBy(() => postedReturn(mistake));
    expect(await says()).toEqual(open);
    expect(reopening).toEqual(expect.arrayContaining(roomsDue(atB.branchId)));
  });
});

describe('a receipt that was typed wrongly (P5 plan §7.2, §7.9; OD-84 B)', () => {
  it('an order that closed on goods that never came opens again by an entry error, and a draft that was held meanwhile is posted', async () => {
    const { mona, paper } = here;
    const store = await storeOf();
    const pr = await need([[paper, 10]]);
    const order = await ordered([{ for: [[pr, 10]], store }]);
    const draft = await begun(order, [came(order, 0, 4)], {}, store);
    // Six came, and ten were typed: with that the order is closed, and its request too.
    const wrong = await received(order, [[0, 10]], { store });
    const held = await shown(draft);
    expect([held.purchaseOrderStatus, held.version, ...actsOf(held)]).toEqual([
      ...['closed', draft.version, ...HELD],
    ]);
    await untouched(draft, async () => {
      refused(await post(mona, draft), 422, BLOCKED, [ENDED]);
    });
    const mistake = await begunReturn(wrong, [back(wrong, 0, 4, entryError)]);
    expect((await postedReturn(mistake)).status).toBe('posted');
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [6, 0]]);
    expect(actsOf(await shown(draft))).toEqual(['edit:on', 'post:on', 'cancel:on']);
    // As it was written: nothing touched it while it was held.
    expect((await posted(draft)).version).toBe(draft.version + 1);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0]]);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [10, 0]]);
    expect(await onHand(store, paper)).toBe(10);
  });

  it('typed whole by mistake, it goes back whole, and the order receives as if nothing had come', async () => {
    const { paper, toner } = here;
    const store = await storeOf();
    const order = await orderOf([
      [paper, 5, store],
      [toner, 2, store],
    ]);
    const wrong = await received(order, [[0, 3]], { store });
    await postedReturn(await begunReturn(wrong, [back(wrong, 0, 3, entryError)]));
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0], [0, 0]]);
    expect(await onHand(store, paper)).toBe(0);
    await received(
      order,
      [
        [0, 5],
        [1, 2],
      ],
      { store },
    );
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 0], [2, 0]]);
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([5, 2]);
  });

  it('a return posted by mistake is put right by a new receipt alone, which puts back the order and the stock together', async () => {
    const { paper } = here;
    const store = await storeOf();
    const order = await orderOf([[paper, 10, store]]);
    const receipt = await received(order, [[0, 6]], { store });
    // Nothing went back to the supplier: the paper is on its shelf, and the system says that it left.
    await postedReturn(await begunReturn(receipt, [back(receipt, 0, 2)]));
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [4, 0]]);
    expect(await onHand(store, paper)).toBe(4);
    const again = await posted(await begun(order, [came(order, 0, 2)], {}, store));
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [6, 0]]);
    expect(await onHand(store, paper)).toBe(6);
    // What is left to come is what was left before the mistake, and may still be returned once.
    await posted(await begun(order, [came(order, 0, 4)], {}, store));
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0]]);
    expect((await shown(again)).lines).toMatchObject([{ returnedQty: 0, returnableQty: 2 }]);
    expect(await onHand(store, paper)).toBe(10);
  });

  it('a line typed for another on an order since ended short: the return, the adjustment that names the receipt, and what its requests still ask for', async () => {
    const { paper, pen, toner } = here;
    const store = await storeOf();
    const first = await need([
      [paper, 10],
      [toner, 3],
      [pen, 5],
    ]);
    const second = await need([[toner, 4]]);
    const papers = { for: [[first, 10]], store } as const;
    const toners = {
      for: [
        [first, 3, 1],
        [second, 4],
      ],
      store,
    } as const;
    const pens = { for: [[first, 5, 2]], store } as const;
    const award = await awarded([papers, toners, pens]);
    const order = await ordered([papers, toners], undefined, award);
    const waited = await ordered([pens], undefined, award);
    // Five toners came, and were typed as five reams; then nothing more was to come, and it was ended.
    const wrong = await received(order, [[0, 5]], { store });
    answered(await close(await read(order)));
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 5], [0, 7]]);

    await postedReturn(await begunReturn(wrong, [back(wrong, 0, 5, entryError)]));
    expect(await progress(order), 'ended for good: it takes no receipt again').toEqual([
      ...['closed', 'fullyReceived', [0, 10], [0, 7]],
    ]);
    const receives = await as(here.mona).post('/goods-receipts', {
      ...{ purchaseOrderId: order.id, warehouseId: store.id, lines: [came(order, 1, 5)] },
    });
    refused(receives, 422, BLOCKED);
    const words = `كتبت ورقا في إذن الاستلام ${wrong.number}`;
    await mended(store, toner, {
      ...{ kind: 'adjustmentIn', qty: 5, reasonCode: 'entryCorrection', reason: words },
    });
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([0, 5]);

    // The toners are in, so no request asks for them again. One of which something is ordered still says
    // so by the cancel of its remainder.
    expect(await bought(first)).toEqual([
      ...['approved', 'partiallyOrdered', [0, 0], [0, 0], [5, 0]],
    ]);
    answered(await cutNeed(await readNeed(first), [[1, 3]]));
    expect(await bought(first)).toEqual([
      ...['approved', 'partiallyOrdered', [0, 0], [0, 3], [5, 0]],
    ]);
    // Of the other nothing is ordered now: that cancel waits until what is still needed is.
    expect(await bought(second)).toEqual(['approved', 'notOrdered', [0, 0]]);
    refused(await cutNeed(await readNeed(second), [[0, 2]]), 422, BLOCKED, [
      'lines:nothingOrdered',
    ]);
    const rest = await ordered([{ for: [[second, 2]], store }], undefined, award);
    answered(await cutNeed(await readNeed(second), [[0, 2]]));
    await received(rest, [[0, 2]], { store });
    expect(await bought(second)).toEqual(['closed', 'fullyOrdered', [2, 2]]);
    await received(waited, [[0, 5]], { store });
    expect([await onHand(store, toner), await onHand(store, pen)]).toEqual([7, 5]);
  });
});

describe('goods that the system hears of late (P5 plan §7.2, §15)', () => {
  it('that came before their store was counted: it opens with the count less what the order is still to bring, and never after', async () => {
    const { paper } = here;
    const store = await storeOf();
    const order = await orderOf([[paper, 5, store]]);
    // Twelve are on the shelf, five of them of an order whose receipt is not entered yet.
    answered(await opened(answered(await counted(store, paper, 12 - 5), 201)));
    const doc = await posted(await begun(order, [came(order, 0, 5)], {}, store));
    expect(await onHand(store, paper)).toBe(12);
    expect((await movementsOf(doc)).map(({ qty, moveSeq }) => [qty, moveSeq])).toEqual([[5, 2]]);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 0]]);
    // Where the receipt came first the item has moved, and the count is an adjustment's from then on: one
    // written before it is not posted, and none is written after.
    const late = await storeOf();
    const other = await orderOf([[paper, 5, late]]);
    const draft = answered<Receipt>(await counted(late, paper, 7), 201);
    await received(other, [[0, 5]], { store: late });
    for (const res of [await opened(draft), await counted(late, paper, 7)]) {
      refused(res, 422, 'ADMINISTRATION_OPENING_BALANCE_NOT_FIRST', [
        'lines.0.itemId:alreadyMoved',
      ]);
    }
    expect(await onHand(late, paper)).toBe(5);
  });

  it('that were used before they were entered: all that came is received, and what was given out on paper leaves by an adjustment', async () => {
    const { glue } = here;
    const store = await storeOf();
    const order = await orderOf([[glue, 10, store]]);
    await received(order, [[0, 10]], { store });
    await mended(store, glue, {
      ...{ kind: 'adjustmentOut', qty: 6, reasonCode: 'issuedOnPaper', reason: 'صرف بإذن ورقي' },
    });
    expect(await onHand(store, glue)).toBe(4);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0]]);
  });
});

describe('what is told of its prices (P5 plan §9.3, exit criterion 14)', () => {
  it('the posting’s answer and the record say the order’s prices to whoever sees the orders of the buyer’s branch, and to nobody else', async () => {
    const { atA, atB, hala, paper, storeB } = here;
    // Bought by A, and brought to B; a part of it refused.
    const order = await orderOf([[paper, 30, storeB]]);
    const both = [RECEIPTS, RECEIVE];
    const over = (who: string, keys: string[], place = atB) =>
      signIn(`prices-${who}`, [...both, ...keys], 'organization', place);
    const all = await over('company', [VIEW]);
    const [seen, none] = [
      ['EGP', 50, 150],
      [null, null, null],
    ];
    const said = ({ currency, lines: [line] }: Receipt) => [
      ...[currency, line?.unitPrice, line?.lineValue],
    ];
    const part = [came(order, 0, 4, 3, { reasonCode: 'damaged' })];
    for (const [who, prices, activeBranchId] of [
      [hala, none],
      [await over('approves', [APPROVE]), none],
      // Who sees the orders of the store's branch alone; and of the buyer's.
      [await alsoHolds(await over('stores', []), VIEW, 'branch'), none],
      [await alsoHolds(await over('buyers', [], atA), VIEW, 'branch'), seen],
      [all, seen],
      // The top bar on the store's branch leaves the buyer's out.
      [all, none, atB.branchId],
    ] as const) {
      const draft = await begun(order, part, {}, storeB);
      expect(said(await shown(draft, who, activeBranchId)), 'a draft says none').toEqual(none);
      const answer = got(await post(who, draft, activeBranchId));
      expect(said(answer), who.email).toEqual(prices);
      expect(await shown(draft, who, activeBranchId)).toEqual(answer);
    }
    const gone = got(await letGo(all, await begun(order, part, {}, storeB)));
    expect([gone.status, ...said(gone)], 'nor does one let go of').toEqual(['cancelled', ...none]);
  });

  it('a movement says what it cost to whoever sees the orders of the whole company, and not to a reader of stock alone', async () => {
    const { atA, paper } = here;
    const store = await storeOf();
    const order = await orderOf([[paper, 3, store]]);
    const { number } = await posted(await begun(order, [came(order, 0, 2)], {}, store));
    const stockman = await signIn('stock-reads', [STOCK], 'organization', atA);
    const [from, to] = [-1, 1].map((days) => addDaysYmd(cairoYmd(new Date()), days));
    const path = `/stock-movements?warehouseId=${store.id}&from=${String(from)}&to=${String(to)}`;
    const cost = async (who: Person) =>
      answered<AdministrationStockMovementDto[]>(await as(who).get(path)).map((one) => [
        ...[one.document.kind, one.document.number, one.qty, one.unitCost, one.currency],
      ]);
    const moved = ['goodsReceipt', number, 2];
    expect(await cost(stockman)).toEqual([[...moved, null, null]]);
    expect(await cost(await alsoHolds(stockman, VIEW, 'branch'))).toEqual([[...moved, null, null]]);
    expect(await cost(await alsoHolds(stockman, VIEW, 'organization'))).toEqual([
      [...moved, 50, 'EGP'],
    ]);
  });

  it('whoever holds the storekeeper’s bundle and the key that receives does all of it, from what is due to what is in store, and is told no price', async () => {
    const { atA, paper, toner, world } = here;
    const store = await storeOf();
    const order = await orderOf([
      [paper, 5, store],
      [toner, 2, store],
    ]);
    const signed = await signIn('storekeeper', [RECEIVE], 'branch', atA);
    const bundle = await RoleModel.findOne({ key: 'administration-storekeeper' }).lean().exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'branch');
    const keeper = { ...signed, token: await world.login(signed.email) };
    const page = `page=1&pageSize=50&warehouseId=${store.id}`;
    const answers: unknown[] = [];
    const told = <T>(what: T): T => {
      answers.push(what);
      return what;
    };
    const list = async <T>(path: string): Promise<T[]> =>
      told(answered<T[]>(await as(keeper).get(path)));

    const receivable = `/goods-receipts/receivable?${page}`;
    const [due] = await list<AdministrationReceivableOrderDto>(receivable);
    if (due === undefined) throw new Error('the order is due at the store');
    expect([due.purchaseOrderId, ...due.lines.map(({ toComeQty }) => toComeQty)]).toEqual([
      ...[order.id, 5, 2],
    ]);
    // All that they write comes from what they were told of it.
    const draft = told(
      got(
        await as(keeper).post('/goods-receipts', {
          ...{ purchaseOrderId: due.purchaseOrderId, warehouseId: due.warehouse.warehouseId },
          lines: due.lines.map(({ poLineId, toComeQty }) => ({
            ...{ poLineId, deliveredQty: toComeQty, acceptedQty: toComeQty },
          })),
        }),
        201,
      ),
    );
    const filed = told(got(await attach(keeper, draft), 201));
    expect(actsOf(filed)).toEqual(['edit:on', 'post:on', 'cancel:on', 'print:on']);
    // Its paper before it is posted, and after, which they sign and file (P5 plan §8.1; P5.9).
    const paperOf = async (): Promise<AdministrationGoodsReceiptPaperDto> =>
      told(answered<AdministrationGoodsReceiptPaperDto>(await print(keeper, filed)));
    expect(await paperOf()).toMatchObject({ number: null, printNumber: null });
    const done: Receipt = told(got(await post(keeper, filed)));
    expect(told(await shown(done, keeper))).toEqual(done);
    expect(await paperOf()).toMatchObject({ number: done.number, printNumber: 1 });
    const copied = told(got(await fileCopy(keeper, done)));
    expect(copied).toMatchObject({ printCount: 1, signedCopy: { fileName: expect.any(String) } });
    expect(
      (await list<AdministrationGoodsReceiptDto>(`/goods-receipts?${page}`)).map(
        ({ number, status }) => [number, status],
      ),
    ).toEqual([[done.number, 'posted']]);
    expect(await list(receivable), 'nothing more is due').toEqual([]);
    expect(
      (await list<AdministrationStockBalanceDto>(`/stock-balances?${page}`)).map(
        ({ itemId, onHandQty }) => [itemId, onHandQty],
      ),
    ).toEqual([
      [paper.id, 5],
      [toner.id, 2],
    ]);
    const [from, to] = [-1, 1].map((days) => String(addDaysYmd(cairoYmd(new Date()), days)));
    const moved = await list<AdministrationStockMovementDto>(
      `/stock-movements?${page}&from=${String(from)}&to=${String(to)}`,
    );
    expect(moved.map((one) => [one.document.number, one.document.opens, one.qty]).sort()).toEqual([
      [done.number, true, 2],
      [done.number, true, 5],
    ]);
    refused(await as(keeper).get(`/purchase-orders/${order.id}`), 403, 'FORBIDDEN');
    // A field that names one may stand there, and says nothing.
    const priced = /"[a-z]*(price|cost|value|currency|total)[a-z]*":(?!null)/i;
    expect(JSON.stringify(answers)).not.toMatch(priced);
    expect(answers).toHaveLength(12);
  });
});
