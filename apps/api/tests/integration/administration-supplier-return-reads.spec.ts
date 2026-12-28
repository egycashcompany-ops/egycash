// What is asked of the supplier returns, and of a receipt because of them (P5 plan §4.1, §6.12, §7.9,
// §7.10, §9.3, §12.2; P5.7a; ADR-050), over real HTTP, real grants and a real database: the register; what
// is left to return of a receipt, and what would become of it on the order; what the receipt's own record
// says of what went back; who sees a price; and what a draft holds of its store.
//
// The draft itself, its edits, its cancel and its files are `administration-supplier-returns.spec.ts`'s,
// and its posting `administration-supplier-return-postings.spec.ts`'s, over the same world.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { administrationApi, stopAdministration } from './helpers/administration-fixtures';
import {
  begun as receiptBegun,
  letGo as receiptLetGo,
  made,
  nowhere,
  orderOf,
  supplierOf,
} from './helpers/goods-receipt-world';
import {
  APPROVE,
  BLOCKED,
  RECEIPTS,
  VIEW,
  actsOf,
  answered,
  as,
  close,
  read,
  refused,
  signIn,
  type Answer,
  type Person,
} from './helpers/order-closing-world';
import {
  BASE,
  RETURN,
  RETURNS,
  alsoHolds,
  arrived,
  at,
  back,
  begun,
  bootReturns,
  edit,
  got,
  left,
  letGo,
  posted,
  receiptShown,
  received,
  returnsHeldAfterEach,
  shown,
  type Arrived,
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
  here = await bootReturns('supplier-return-reads');
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const entryError = { reasonCode: 'entryError' };
const leftOf = async (
  who: { token: string },
  receipt: { id: string },
  activeBranchId?: string,
): Promise<AdministrationReturnableLinesDto> => answered(await left(who, receipt, activeBranchId));

describe('the register (P5 plan §4.1)', () => {
  it('lists a reader’s branches, newest first, by status, store, supplier, receipt, days of posting and either number', async () => {
    const { adel, amira, atA, atB, company, paper, pen } = here;
    const { reader, storeA, storeB, toner, unit } = here;
    const ours = await arrived([
      [paper, 10],
      [pen, 5],
      [paper, 2],
    ]);
    const theirs = await arrived([[toner, 4, storeB]]);
    const expired = { reasonCode: 'expired' };
    // Posted a minute before a Cairo day began, and as it began.
    const midnight = cairoDayStart('2024-05-02');
    const before = new Date(midnight.getTime() - 60_000);
    const early = await posted(
      await begun(ours, [back(ours, 0, 3), back(ours, 1, 1), back(ours, 2, 2, expired)]),
      before,
    );
    const late = await posted(await begun(theirs, [back(theirs, 0, 1)]), midnight);
    const waits = await begun(ours, [back(ours, 0, 2)], { notes: 'x' });
    const ended = got(await letGo(amira, await begun(ours)));
    const there = await begun(theirs);
    const all = [early, late, waits, ended, there].map(({ id }) => id);
    const list = (who: { token: string }, query: Record<string, string> = {}, branch?: string) =>
      as(who, branch).get(
        `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
      );
    /** Which of these five it lists, in its order: another case's returns may stand beside them. */
    const found = async (
      who: { token: string },
      query: Record<string, string> = {},
      branch?: string,
    ): Promise<number[]> =>
      answered<AdministrationSupplierReturnDto[]>(await list(who, query, branch))
        .map(({ id }) => all.indexOf(id))
        .filter((i) => i >= 0);
    expect(await found(company)).toEqual([4, 3, 2, 1, 0]);
    expect(await found(company, {}, atB.branchId), 'the top bar narrows').toEqual([4, 1]);
    expect(await found(reader)).toEqual([3, 2, 0]);
    expect(await found(adel)).toEqual([4, 1]);
    // A department's reader reads their branch; whoever reads their own alone reads none.
    expect(await found(unit)).toEqual([3, 2, 0]);
    expect(await found(await signIn('own-returns', [RETURNS], 'own', atA))).toEqual([]);

    const number = String(early.number);
    for (const [who, query, those] of [
      [company, { status: 'draft,cancelled' }, [4, 3, 2]],
      [company, { status: 'posted' }, [1, 0]],
      [company, { warehouseId: storeA.id }, [3, 2, 0]],
      [amira, { warehouseId: storeB.id }, []],
      [company, { goodsReceiptId: ours.id }, [3, 2, 0]],
      [company, { goodsReceiptId: theirs.id.toUpperCase() }, [4, 1]],
      [amira, { goodsReceiptId: theirs.id }, []],
      [company, { supplierId: ours.order.supplier.supplierId }, [4, 3, 2, 1, 0]],
      [company, { supplierId: nowhere().id }, []],
      // A draft was never posted: no range of days finds it.
      [company, { from: '2024-05-01', to: '2024-05-01' }, [0]],
      [company, { from: '2024-05-02', to: '2024-05-02' }, [1]],
      [company, { from: '2024-05-01' }, [1, 0]],
      [company, { to: '2024-05-01' }, [0]],
      [company, { from: '2024-05-03' }, []],
      // The start of the return's number or of its receipt's, as typed.
      [company, { search: number.toLowerCase() }, [0]],
      [company, { search: ' srn-2024-' }, [1, 0]],
      [company, { search: theirs.number }, [4, 1]],
      [company, { search: 'grn-' }, [4, 3, 2, 1, 0]],
      [company, { search: number.slice(4) }, []],
      [company, { search: '.*' }, []],
      [amira, { search: ours.number, goodsReceiptId: ours.id, status: 'draft' }, [2]],
    ] as const) {
      expect(await found(who, query), JSON.stringify(query)).toEqual(those);
    }

    const page = await list(company, { goodsReceiptId: ours.id, pageSize: '2', page: '2' });
    // The whole row of one posted: why its lines went back, each reason once, and no price.
    expect(answered<AdministrationSupplierReturnDto[]>(page)).toEqual([
      {
        ...{ id: early.id, number, status: 'posted', warehouse: waits.warehouse },
        ...{ branchId: atA.branchId, branchName: waits.branchName },
        ...{ goodsReceiptId: ours.id, goodsReceiptNumber: ours.number },
        ...{ supplier: supplierOf(ours.order), reasons: ['damaged', 'expired'], lineCount: 3 },
        postedAt: early.postedAt,
        createdByUserId: amira.id,
        createdAt: expect.any(String) as string,
        version: 1,
      },
    ]);
    expect((page.body as { meta: unknown }).meta).toEqual({
      ...{ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 },
    });
    for (const query of [
      { status: 'pendingApproval' },
      { from: '2024-02-30' },
      { sortBy: 'number' },
      { goodsReceiptId: 'grn' },
      { purchaseOrderId: ours.order.id },
    ]) {
      expect((await list(company, query)).status, JSON.stringify(query)).toBe(400);
    }
    const record = await shown(early, reader);
    expect(record).toMatchObject({ businessDate: '2024-05-01', postedByUserId: amira.id });
  });
});

describe('what is left to return of a receipt (P5 plan §4.1, §7.9)', () => {
  it('its lines with something left, as they came in, less what was posted and nothing of a draft; it says no price', async () => {
    const { amira, mona, paper, pen, toner } = here;
    const receipt = await received(
      await orderOf([
        [paper, 10],
        [toner, 4],
        [pen, 6],
      ]),
      [
        [2, 6],
        [0, 8],
        // All that came of it was refused: none of it is there to go back.
        [1, 0],
      ],
    );
    const { unitId, unitName } = (await receiptShown(receipt)).lines[0] ?? {};
    const line = (place: number, item: typeof paper, returnableQty: number) => ({
      ...{ grnLineId: receipt.lines[place]?.lineId, itemId: item.id, itemCode: item.code },
      ...{ itemName: item.name, unitId, unitName, returnableQty },
    });
    const all = {
      ...{ goodsReceiptId: receipt.id, goodsReceiptNumber: receipt.number },
      outcome: { goods: 'comesAgain', correction: 'comesAgain' },
      lines: [line(0, pen, 6), line(1, paper, 8)],
    };
    expect(await leftOf(amira, receipt)).toEqual(all);
    const doc = await begun(receipt, [back(receipt, 0, 6), back(receipt, 1, 3)]);
    expect(await leftOf(mona, receipt), 'a draft holds none of it').toEqual(all);
    await posted(doc);
    expect(await leftOf(amira, receipt)).toEqual({ ...all, lines: [line(1, paper, 5)] });
  });

  it('is asked by whoever reads receipts or writes returns, each key within its own reach', async () => {
    const { adel, amira, atA, atB, company, hala, mona, paper, reader, storeB, toner, unit } = here;
    const [ours, theirs] = [await arrived([[paper, 5]]), await arrived([[toner, 4, storeB]])];
    const both = async (who: { token: string }, branch?: string): Promise<number[]> => [
      (await left(who, ours, branch)).status,
      (await left(who, theirs, branch)).status,
    ];
    for (const who of [amira, mona, unit]) expect(await both(who)).toEqual([200, 404]);
    for (const who of [adel, hala]) expect(await both(who)).toEqual([404, 200]);
    expect(await both(company)).toEqual([200, 200]);
    expect(await both(company, atB.branchId), 'the top bar narrows').toEqual([404, 200]);
    // Whoever only reads returns starts none; nor whoever holds nothing here.
    for (const who of [reader, { token: here.world.outsiderToken }]) {
      expect(await both(who)).toEqual([403, 403]);
    }
    // One key's reach is never lent to the other, and either is enough.
    const wide = 'organization';
    const readsAll = await alsoHolds(await signIn('l-1', [RETURN], 'branch', atA), RECEIPTS, wide);
    const givesAll = await alsoHolds(await signIn('l-2', [RECEIPTS], 'branch', atA), RETURN, wide);
    for (const who of [readsAll, givesAll]) expect(await both(who)).toEqual([200, 200]);
    const near = await alsoHolds(await signIn('l-3', [RETURN], 'branch', atA), VIEW, wide);
    expect(await both(near), 'an order’s reader opens no receipt by it').toEqual([200, 404]);
  });

  it('is asked of a posted receipt alone, by its id', async () => {
    const { amira, mona, paper } = here;
    const order = await orderOf([[paper, 5]]);
    const draft = await receiptBegun(order);
    const ended = answered<{ id: string }>(await receiptLetGo(mona, await receiptBegun(order)));
    for (const receipt of [draft, ended]) {
      refused(await left(amira, receipt), 422, BLOCKED, [
        'goodsReceiptId:notPosted:goods go back of a posted goods receipt alone',
      ]);
    }
    refused(await left(amira, nowhere()), 404, 'NOT_FOUND');
    for (const query of ['', '?goodsReceiptId=x', `?goodsReceiptId=${draft.id}&pageSize=5`]) {
      const res = await as(amira).get(`/goods-receipts/returnable-lines${query}`);
      expect(res.status, query).toBe(400);
    }
  });

  it('says what becomes of the quantity on the order as it stands, and that is what a posting does', async () => {
    const { amira, paper } = here;
    const part = async () => received(await orderOf([[paper, 10]]), [[0, 6]]);
    const short = async () => {
      const receipt = await part();
      answered(await close(await read(receipt.order)));
      return receipt;
    };
    const whole = () => arrived([[paper, 10]]);
    for (const [why, comes, outcome, ends] of [
      ['still issued', part, ['comesAgain', 'comesAgain'], [true, 'issued', true, 'issued']],
      [
        'closed as it came',
        whole,
        ['orderUnchanged', 'reopensOrder'],
        [false, 'closed', true, 'issued'],
      ],
      [
        'closed short',
        short,
        ['orderUnchanged', 'backToRequests'],
        [false, 'closed', true, 'closed'],
      ],
    ] as const) {
      const receipt = await comes();
      const [goods, correction] = outcome;
      expect((await leftOf(amira, receipt)).outcome, why).toEqual({ goods, correction });
      const done: unknown[] = [];
      for (const over of [{}, entryError]) {
        const { gaveBack } = await posted(await begun(receipt, [back(receipt, 0, 2, over)]));
        done.push(gaveBack, (await read(receipt.order)).status);
      }
      expect(done, why).toEqual(ends);
    }
  });

  it('is nothing once all of it went back, and no return is offered or written of it any more', async () => {
    const { amira, atA, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const who = await signIn('w-1', [RECEIPTS, RETURN], 'branch', atA);
    expect(actsOf(await receiptShown(receipt, who))).toEqual(['return:on']);
    await posted(await begun(receipt, [back(receipt, 0, 2)]));
    expect(actsOf(await receiptShown(receipt, who))).toEqual(['return:on']);
    await posted(await begun(receipt, [back(receipt, 0, 3)]));
    expect(await leftOf(amira, receipt)).toMatchObject({
      goodsReceiptNumber: receipt.number,
      lines: [],
    });
    const record = await receiptShown(receipt, who);
    expect(record.availableActions).toEqual([]);
    expect(record.lines).toMatchObject([{ returnedQty: 5, returnableQty: 0 }]);
    // An empty draft of it is no harm: there is nothing that it could be posted with.
    expect(await begun(receipt)).toMatchObject({ lines: [] });
  });
});

describe('what the receipt’s record says of what went back (P5 plan §6.12, §7.9)', () => {
  it('its posted returns, the oldest first, whoever may open them, and no draft nor one that was let go of', async () => {
    const { amira, atA, mona, paper, toner } = here;
    const receipt = await arrived([
      [paper, 10],
      [toner, 4],
    ]);
    expect(await receiptShown(receipt)).toMatchObject({
      lines: [
        { movedStock: true, returnedQty: 0, returnableQty: 10 },
        { movedStock: true, returnedQty: 0, returnableQty: 4 },
      ],
      returns: [],
    });
    const second = await posted(
      await begun(receipt, [
        back(receipt, 0, 2),
        back(receipt, 1, 1, { reasonCode: 'other', reason: 'مقاس آخر' }),
      ]),
      // The last minute of a Cairo day; the next is as a day begins there, still the day before in UTC.
      new Date(cairoDayStart('2024-05-03').getTime() - 60_000),
    );
    const third = await posted(
      await begun(receipt, [back(receipt, 0, 1), back(receipt, 1, 1)]),
      cairoDayStart('2024-05-04'),
    );
    const first = await posted(
      await begun(receipt, [back(receipt, 0, 1, entryError)]),
      cairoDayStart('2024-05-01'),
    );
    await begun(receipt, [back(receipt, 0, 6)]);
    got(await letGo(amira, await begun(receipt, [back(receipt, 0, 6)])));

    const said = (doc: Return, day: string, over: object) => ({
      ...{ opens: false, id: null, number: doc.number, day },
      ...{ gaveBack: false, entryError: false, reasons: ['damaged'], ...over },
    });
    const returns = [
      // By then the order had closed as the goods came, and the correction opened it again.
      said(first, '2024-05-01', { gaveBack: true, entryError: true, reasons: ['entryError'] }),
      said(second, '2024-05-02', { reasons: ['damaged', 'other'] }),
      // Each reason once, however many of its lines give it.
      said(third, '2024-05-04', {}),
    ];
    const record = await receiptShown(receipt, mona);
    expect(record.returns).toEqual(returns);
    expect(record.lines).toMatchObject([
      { acceptedQty: 10, returnedQty: 4, returnableQty: 6 },
      { acceptedQty: 4, returnedQty: 2, returnableQty: 2 },
    ]);
    const opened = returns.map((one, i) => ({
      ...one,
      opens: true,
      id: [first, second, third][i]?.id,
    }));
    const reads = await signIn('w-2', [RECEIPTS, RETURNS], 'branch', atA);
    expect((await receiptShown(receipt, reads)).returns).toEqual(opened);
  });

  it('names no return to open where the reader’s key of returns does not reach its store, and offers one to whoever writes there', async () => {
    const { atA, atB, storeB, toner } = here;
    const receipt = await arrived([[toner, 4, storeB]]);
    const doc = await posted(await begun(receipt, [back(receipt, 0, 1)]));
    const seen = async (who: Person, activeBranchId?: string) => {
      const res: Answer = await as(who, activeBranchId).get(`/goods-receipts/${receipt.id}`);
      const record = answered<Awaited<ReturnType<typeof receiptShown>>>(res);
      return [record.returns.map(({ id }) => id), ...actsOf(record)];
    };
    const everywhere = (who: string, keys: string[], scope: 'branch' | 'department', place = atB) =>
      signIn(who, keys, scope, place).then((one) => alsoHolds(one, RECEIPTS, 'organization'));
    expect(await seen(await everywhere('r-1', [RETURNS], 'branch', atA))).toEqual([[null]]);
    expect(await seen(await everywhere('r-2', [RETURNS], 'branch'))).toEqual([[doc.id]]);
    expect(await seen(await everywhere('r-3', [RETURN], 'branch'))).toEqual([[null], 'return:on']);
    expect(await seen(await everywhere('r-4', [RETURN], 'branch', atA))).toEqual([
      [null],
      'return:outOfReach',
    ]);
    // A department's writer finds the receipt and is told that it is not theirs to give back.
    expect(await seen(await everywhere('r-5', [RETURN, RETURNS], 'department'))).toEqual([
      [doc.id],
      'return:outOfReach',
    ]);
    // Whoever writes receipts there files its signed copy, and writes no return by that.
    expect(
      await seen(await everywhere('r-6', ['administrationGoodsReceipt.create'], 'branch')),
    ).toEqual([[null], 'signedCopy:on']);
  });

  it('says nothing of a return, and offers none, while it is a draft or once it was let go of', async () => {
    const { atA, mona, paper } = here;
    const reads = await signIn('w-3', [RECEIPTS, RETURN, RETURNS], 'branch', atA);
    const order = await orderOf([[paper, 5]]);
    const draft = await receiptBegun(order, [
      { poLineId: order.lines[0]?.lineId, deliveredQty: 5, acceptedQty: 5 },
    ]);
    const nothing = {
      lines: [{ movedStock: null, returnedQty: null, returnableQty: null }],
      ...{ returns: [], availableActions: [] },
    };
    expect(await receiptShown(draft, reads)).toMatchObject(nothing);
    answered(await receiptLetGo(mona, draft));
    expect(await receiptShown(draft, reads)).toMatchObject(nothing);
  });
});

describe('who sees a price (P5 plan §9.3; OD-73 A)', () => {
  /** Bought by A and delivered to B: the two branches that a price could be asked of. */
  const bought = (): Promise<Arrived> => arrived([[here.toner, 4, here.storeB]]);
  let readers: (readonly [who: string, sees: boolean, Person, branch?: string])[] = [];
  beforeAll(async () => {
    const { atA, atB, company } = here;
    const [wide, near] = ['organization', 'branch'] as const;
    const buyers = await signIn('p-buyers', [RETURNS], wide, atA).then((one) =>
      alsoHolds(one, VIEW, near),
    );
    const stores = await signIn('p-stores', [RETURNS, VIEW], near, atB);
    const everywhere = await signIn('p-everywhere', [RETURNS, VIEW], wide, atB);
    const approver = await signIn('p-approver', [RETURNS, APPROVE], wide, atA);
    readers = [
      ['the order’s reader where it was bought', true, buyers],
      ['the orders’ reader of the whole company', true, everywhere],
      ['the same, under the top bar’s other branch', false, everywhere, atB.branchId],
      ['the orders’ reader where it was delivered', false, stores],
      ['an approver who holds no key to read orders', false, approver],
      ['a reader of returns alone', false, company],
    ];
  });
  const priced = async (doc: { id: string }): Promise<unknown[]> => {
    const said: unknown[] = [];
    for (const [who, , person, branch] of readers) {
      const { currency, lines } = await shown(doc, person, branch);
      said.push([who, currency, ...lines.map((line) => [line.unitPrice, line.lineValue])]);
    }
    return said;
  };
  const none = () => readers.map(([who]) => [who, null, [null, null]]);

  it('nobody, of a draft and of one that was let go of', async () => {
    const receipt = await bought();
    const doc = await begun(receipt, [back(receipt, 0, 3)]);
    expect(await priced(doc)).toEqual(none());
    expect(await priced(got(await letGo(here.adel, doc)))).toEqual(none());
  });

  it('of a posted one, whoever reads the order that it was bought on, and nobody by the store’s branch', async () => {
    const receipt = await bought();
    const doc = await posted(await begun(receipt, [back(receipt, 0, 3)]));
    expect(await priced(doc)).toEqual(
      readers.map(([who, sees]) => (sees ? [who, 'EGP', [50, 150]] : [who, null, [null, null]])),
    );
    // The receipt's own record says them to whoever reads that order, and to nobody else.
    const all = [RECEIPTS, RETURN, RETURNS, VIEW];
    const reads = await signIn('p-reads', all, 'organization', here.atB);
    for (const [who, currency, unitPrice, lineValue] of [
      [reads, 'EGP', 50, 200],
      [here.hala, null, null, null],
    ] as const) {
      const record = await receiptShown(receipt, who);
      expect(record).toMatchObject({ currency, lines: [{ unitPrice, lineValue }] });
    }
    // What is left to return of it, and the register of its returns, say none, to whomever.
    const raw = JSON.stringify([
      await leftOf(reads, receipt),
      answered(await as(reads).get(`${BASE}?goodsReceiptId=${receipt.id}`)),
    ]);
    expect(raw).not.toMatch(/price|value|currency/i);
  });
});

describe('what a draft holds of its store (OD-70 B)', () => {
  it('it does not retire under one, and does once the draft is let go of or posted; what came in there may still go back', async () => {
    const { amira, atA, paper, visit, world } = here;
    const store = await made<AdministrationWarehouseDto>('/warehouses', {
      code: 'SR-HELD',
      name: { ar: 'مخزن يغلق', en: 'A store that closes' },
      branchId: atA.branchId,
      type: 'main',
    });
    let { version } = store;
    const active = async (isActive: boolean): Promise<Answer> => {
      const res = await administrationApi(world.app, world.adminToken).patch(
        `/warehouses/${store.id}`,
        { version, isActive },
      );
      if (res.status === 200) ({ version } = answered<AdministrationWarehouseDto>(res));
      return res;
    };
    // The visits move nothing as they come: the store holds the paper alone.
    const receipt = await arrived([
      [paper, 5, store],
      [visit, 3, store],
    ]);
    const held = async (...by: string[]) => {
      refused(
        await active(false),
        422,
        'ADMINISTRATION_DEACTIVATION_BLOCKED',
        by.map((one) => `isActive:${one}`),
      );
    };
    const whole = await begun(receipt, [back(receipt, 0, 5)]);
    await held('holdsStock', 'openDocument');
    await posted(whole);
    answered(await active(false));
    // It has retired: what came in there goes back all the same.
    const late = await begun(receipt, [back(receipt, 1, 1)]);
    expect(late.warehouse).toMatchObject({ warehouseId: store.id, code: 'SR-HELD' });
    const saved = got(await edit(amira, late, { lines: [back(receipt, 1, 2)] }));
    answered(await active(true));
    await held('openDocument');
    got(await letGo(amira, saved));
    answered(await active(false));
    expect((await as(amira).get(at(saved))).status, 'what it was is still read').toBe(200);
  });
});
