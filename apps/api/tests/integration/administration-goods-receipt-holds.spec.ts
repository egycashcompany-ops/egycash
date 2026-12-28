// What is asked of the goods receipts by others than whoever writes one (P5 plan §4.1, §6.12, §7.5, §7.10,
// §12.2; P5.6a, P5.8a, P5.8b; ADR-050), over real HTTP, real grants and a real MongoDB replica set: the
// register; what a record says of whatever stands beside it, the other drafts of its order and store, the
// receipts under the same note's number and what a store keeps of its items; whom it lets post, and to whom
// it says a price; and what a draft holds open, its order from both acts that end one and its store from
// retiring, with the two raced against its first save.
//
// The draft itself, its edits, its cancel and its files are `administration-goods-receipts.spec.ts`'s, and
// its posting `administration-goods-receipt-postings.spec.ts`'s, over the same world.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationGoodsReceiptDto,
  type AdministrationGoodsReceiptNoteDto,
  type AdministrationItemDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { UserModel } from '../../src/platform/users/user.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { purchaseOrderReceiptsOf } from '../../src/modules/administration/procurement/purchase-orders/purchase-order-receipts';
import { cairoDayStart, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { administrationApi, refusal, stopAdministration } from './helpers/administration-fixtures';
import {
  BASE,
  at,
  begun,
  bootReceipts,
  came,
  change,
  edit,
  endedUnder,
  got,
  letGo,
  made,
  nowhere,
  orderOf,
  plantReceipt,
  posted,
  receiptsHeldAfterEach,
  shown,
  supplierOf,
  twoStores,
  write,
  type Receipt,
  type ReceiptWorld,
} from './helpers/goods-receipt-world';
import {
  BLOCKED,
  VIEW,
  RECEIPTS,
  RECEIVE,
  answered,
  arrives,
  as,
  cancel,
  close,
  cut,
  draftSaid,
  endsOf,
  giveBack,
  leaves,
  need,
  ordered,
  progress,
  read,
  receive,
  refused,
  signIn,
  type Answer,
  type Order,
  type Person,
} from './helpers/order-closing-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReceiptWorld;
beforeAll(async () => {
  here = await bootReceipts('goods-receipt-holds');
}, 240_000);
afterEach(receiptsHeldAfterEach);
afterAll(stopAdministration);

const drafts = (...said: string[]): string[] => said.map((one) => `receipts:draft:${one}`);

describe('the register (P5 plan §4.1)', () => {
  it('lists a reader’s branches, newest first, by status, store, supplier, order, item, days of posting and number', async () => {
    const { atA, atB, company, hala, mona, paper, pen, reader, storeA, storeB, toner } = here;
    const order = await twoStores();
    const other = await orderOf([[pen, 6]]);
    // Posted a minute before a Cairo day began, and as it began.
    const midnight = cairoDayStart('2024-05-02');
    const before = new Date(midnight.getTime() - 60_000);
    const early = await posted(await begun(order, [came(order, 0, 3)]), before);
    const late = await posted(await begun(order, [came(order, 1, 1)], {}, storeB), midnight);
    const waits = await begun(order, [came(order, 0, 2)], { deliveryNoteNo: 'Dn.7-a' });
    const ended = got(await letGo(mona, await begun(order)));
    const there = await begun(order, [came(order, 1, 3, 2)], {}, storeB);
    const pens = await begun(other, [came(other, 0, 6)]);
    const all = [early, late, waits, ended, there, pens].map(({ id }) => id);
    const list = (who: { token: string }, query: Record<string, string> = {}, branch?: string) =>
      as(who, branch).get(
        `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
      );
    /** Which of these six it lists, in its order: another case's receipts may stand beside them. */
    const ours = async (
      who: { token: string },
      query: Record<string, string> = {},
      branch?: string,
    ): Promise<number[]> =>
      answered<AdministrationGoodsReceiptDto[]>(await list(who, query, branch))
        .map(({ id }) => all.indexOf(id))
        .filter((i) => i >= 0);
    expect(await ours(company)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(await ours(company, {}, atB.branchId), 'the top bar narrows').toEqual([4, 1]);
    expect(await ours(reader)).toEqual([5, 3, 2, 0]);
    expect(await ours(hala)).toEqual([4, 1]);
    // A department's reader reads their branch; whoever reads their own alone reads none.
    expect(await ours(here.unit)).toEqual([5, 3, 2, 0]);
    expect(await ours(await signIn('own-reader', [RECEIPTS], 'own', atA))).toEqual([]);

    const number = String(early.number);
    for (const [who, query, found] of [
      [company, { status: 'draft,cancelled' }, [5, 4, 3, 2]],
      [company, { status: 'posted' }, [1, 0]],
      [company, { warehouseId: storeA.id }, [5, 3, 2, 0]],
      [mona, { warehouseId: storeB.id }, []],
      [company, { purchaseOrderId: other.id }, [5]],
      [hala, { purchaseOrderId: order.id }, [4, 1]],
      [company, { supplierId: order.supplier.supplierId }, [5, 4, 3, 2, 1, 0]],
      [company, { supplierId: nowhere().id }, []],
      [company, { itemId: paper.id }, [2, 0]],
      [company, { itemId: toner.id.toUpperCase() }, [4, 1]],
      // A draft was never posted: no range of days finds it.
      [company, { from: '2024-05-01', to: '2024-05-01' }, [0]],
      [company, { from: '2024-05-02', to: '2024-05-02' }, [1]],
      [company, { from: '2024-05-01' }, [1, 0]],
      [company, { to: '2024-05-01' }, [0]],
      [company, { from: '2024-05-03' }, []],
      // The start of the receipt's number, of its order's or of its note's, as typed.
      [company, { search: number.toLowerCase() }, [0]],
      [company, { search: 'grn-2024-' }, [1, 0]],
      [company, { search: other.number }, [5]],
      [company, { search: ' dn.7' }, [2]],
      [company, { search: 'dnx7' }, []],
      [company, { search: 'd..7' }, []],
      [company, { search: '7-a' }, []],
      // What MongoDB refuses in a pattern is read as a space, and alone is no search.
      [company, { search: '\u0000dn.7' }, [2]],
      [company, { search: 'dn.7\u2028' }, [2]],
      [company, { search: 'dn\u0000.7' }, []],
      [company, { search: '\u2028\u0000' }, [5, 4, 3, 2, 1, 0]],
      [mona, { search: order.number, itemId: paper.id, status: 'draft' }, [2]],
    ] as const) {
      expect(await ours(who, query), JSON.stringify(query)).toEqual(found);
    }

    const page = await list(company, { purchaseOrderId: order.id, pageSize: '2', page: '3' });
    // The whole row of one posted: it says no price.
    expect(answered<AdministrationGoodsReceiptDto[]>(page)).toEqual([
      {
        ...{ id: early.id, number, status: 'posted', warehouse: waits.warehouse },
        ...{ branchId: atA.branchId, branchName: waits.branchName },
        ...{ purchaseOrderId: order.id, purchaseOrderNumber: order.number },
        ...{ supplier: supplierOf(order), deliveryNoteNo: null, lineCount: 1, hasRejected: false },
        postedAt: early.postedAt,
        createdByUserId: mona.id,
        createdAt: expect.any(String) as string,
        version: 1,
      },
    ]);
    expect((page.body as { meta: unknown }).meta).toEqual({
      ...{ page: 3, pageSize: 2, totalItems: 5, totalPages: 3 },
    });
    for (const query of [
      { status: 'pendingApproval' },
      { from: '2024-02-30' },
      { sortBy: 'number' },
      { itemId: 'pen' },
    ]) {
      expect((await list(company, query)).status, JSON.stringify(query)).toBe(400);
    }
    expect((await shown(early, reader)).businessDate).toBe('2024-05-01');
  });
});

describe('what a record says of what stands beside it (P5 plan §6.12)', () => {
  /** Begun as a Cairo day had: still the day before in UTC. */
  const begunAt = (doc: Receipt, ymd: string) =>
    plantReceipt(doc, { createdAt: cairoDayStart(ymd) });

  it('the other drafts of its order at its store, by whoever began each and the Cairo day, the oldest first', async () => {
    const { karim, mona, storeA, storeB } = here;
    const [order, another] = [await twoStores(), await twoStores()];
    const first = await begun(order);
    const second = await begun(order, [], {}, storeA, karim);
    await begunAt(second, '2026-05-02');
    // Neither another store's, another order's, one that was let go of, nor one that was posted.
    await begun(order, [], {}, storeB);
    await begun(another);
    got(await letGo(mona, await begun(order)));
    await arrives(order, [[0, 1]]);
    // Whoever saved it last did not begin it.
    got(await edit(mona, second, { notes: 'x' }));
    const doc = await begun(order);
    expect(doc.otherDrafts).toEqual([
      { id: second.id, writtenBy: karim.name, day: '2026-05-02' },
      { id: first.id, writtenBy: mona.name, day: cairoYmd(new Date(first.createdAt)) },
    ]);
    expect((await shown(first)).otherDrafts.map(({ id }) => id)).toEqual([second.id, doc.id]);
    // An account that is gone has no name left to say.
    await plantReceipt(second, { createdBy: new Types.ObjectId() });
    expect((await shown(doc)).otherDrafts[0]?.writtenBy).toBeNull();
  });

  it('whatever else stands under the same note of the same supplier, and of one out of reach no more than that', async () => {
    const { company, hala, mona, storeB } = here;
    const [order, another] = [await twoStores(), await twoStores()];
    const under = (deliveryNoteNo: string, of = order, store?: AdministrationWarehouseDto) =>
      begun(of, [], { deliveryNoteNo }, store);
    const there = await under('DN-9', order, storeB);
    await begunAt(there, '2026-05-02');
    const { id, number } = await posted(
      await begun(another, [came(another, 0, 2)], { deliveryNoteNo: 'DN-9' }),
    );
    // Posted today, and told by the day it was begun.
    await plantReceipt({ id }, { createdAt: cairoDayStart('2026-05-03') });
    // Neither another number, however near, nor a receipt that never came to be, nor another supplier's.
    await under('dn-9');
    await under('DN-90');
    got(await letGo(mona, await under('DN-9')));
    const elsewhere = await under('DN-9', another);
    await plantReceipt(elsewhere, { supplierId: new Types.ObjectId() });

    const doc = await under(' DN-9 ');
    const filed: AdministrationGoodsReceiptNoteDto = {
      ...{ opens: true, number, status: 'posted', id, writtenBy: mona.name, day: '2026-05-03' },
    };
    const kept = { number: null, status: 'draft' } as const;
    // The warning is the company's: whoever may not open it is not told whose, when, or where.
    expect(doc.sameNoteReceipts).toEqual([
      { opens: false, ...kept, id: null, writtenBy: null, day: null },
      filed,
    ]);
    expect((await shown(doc, company)).sameNoteReceipts).toEqual([
      { opens: true, ...kept, id: there.id, writtenBy: hala.name, day: '2026-05-02' },
      filed,
    ]);
    expect((await shown(doc, company, here.atA.branchId)).sameNoteReceipts[0]?.opens).toBe(false);
    expect((await shown(there, hala)).sameNoteReceipts.map(({ opens }) => opens)).toEqual([
      false,
      false,
    ]);
    expect((await begun(order)).sameNoteReceipts, 'no note, no warning').toEqual([]);
  });

  it('what is to come of its lines as its order stands now, and that whoever approved the order posts nothing on it', async () => {
    const { affairs, company, officer, paper, toner } = here;
    const order = await orderOf([
      [paper, 10],
      [toner, 4],
    ]);
    const doc = await begun(order, [came(order, 0, 9), came(order, 1, 4)]);
    const toCome = async (): Promise<(number | null)[]> =>
      (await shown(doc)).lines.map(({ toComeQty }) => toComeQty);
    await arrives(order, [[0, 3]]);
    answered(await cut(await read(order), [[1, 1]]));
    // A draft holds back nothing: another may name the same goods.
    await begun(order, [came(order, 0, 7)]);
    expect(await toCome()).toEqual([7, 3]);
    const may = async (who: Person) => (await shown(doc, who)).mayPost;
    expect([await may(affairs), await may(company), await may(officer)]).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('whether a store keeps each of its items now, which says what a posting adds to the balance; and once it has ended, of none', async () => {
    const { mona, paper, reader, visit } = here;
    // The case's own: one whose kind changes and that retires, and one that is no longer on file.
    const item = (ar: string, en: string): Promise<AdministrationItemDto> =>
      made('/items', { name: { ar, en }, categoryId: paper.categoryId, unitId: paper.unitId });
    const [folder, stamp] = [await item('ملف', 'Folder'), await item('ختم', 'Stamp')];
    const pr = await need([
      [paper, 5],
      [visit, 2],
      [folder, 4],
      [stamp, 3],
    ]);
    const order = await ordered([5, 2, 4, 3].map((qty, i) => ({ for: [[pr, qty, i]] })));
    const kept = ({ lines }: Receipt) => lines.map(({ stockTracked }) => stockTracked);
    const lines = [came(order, 0, 5), came(order, 1, 2), came(order, 2, 4), came(order, 3, 3)];
    // As it is saved, and to whoever reads it.
    const doc = await begun(order, lines);
    expect(kept(doc)).toEqual([true, false, true, true]);
    expect(kept(await shown(doc, reader))).toEqual([true, false, true, true]);
    // As the posting would find them now: of one on file no more, nothing is known.
    const without = await change('/items', folder, { stockTracked: false });
    await AdministrationItemModel.deleteOne({ _id: stamp.id }).exec();
    expect(kept(await shown(doc))).toEqual([true, false, false, null]);
    // One that has retired is still of its kind.
    await change('/items', without, { stockTracked: true, isActive: false });
    expect(kept(await shown(doc))).toEqual([true, false, true, null]);
    // As it is changed: it is of the item, whether or not any of the line was accepted.
    const none = { reasonCode: 'damaged' };
    const saved = got(
      await edit(mona, doc, {
        lines: [
          came(order, 3, 3, 0, none),
          came(order, 2, 4, 0, none),
          came(order, 0, 5),
          came(order, 1, 2),
        ],
      }),
    );
    expect(kept(saved)).toEqual([null, true, true, false]);
    // Ended, it asks nobody: of a posted one, what the posting did is said instead.
    const cancelled = got(await letGo(mona, await begun(order, [came(order, 0, 1)])));
    expect(kept(cancelled)).toEqual([null]);
    const filed = await posted(saved);
    expect(filed.lines).toMatchObject([
      { movedStock: false, stockTracked: null },
      { movedStock: false, stockTracked: null },
      { movedStock: true, stockTracked: null },
      { movedStock: false, stockTracked: null },
    ]);
    expect(kept(await shown(filed))).toEqual([null, null, null, null]);
  });

  it('the prices of what was posted, to whoever sees the order’s; and on every other answer none, to anybody', async () => {
    const { affairs, atA, mona } = here;
    const buyer = await signIn('buyer', [RECEIPTS, VIEW], 'organization', atA);
    const order = await twoStores();
    expect(JSON.stringify(await read(order, buyer))).toContain('"unitPrice":50');
    const doc = await begun(order, [came(order, 0, 5, 4)]);
    const filed = await arrives(order, [[0, 2]]);
    const none = [null, null, null] as const;
    const says: unknown[] = [filed];
    for (const [who, prices] of [
      [buyer, ['EGP', 50, 100]],
      [affairs, ['EGP', 50, 100]],
      [mona, none],
    ] as const) {
      const [draft, now] = [await shown(doc, who), await shown(filed, who)];
      for (const [{ currency, lines }, seen] of [
        [draft, none],
        [now, prices],
      ] as const) {
        expect([currency, lines[0]?.unitPrice, lines[0]?.lineValue]).toEqual(seen);
      }
      says.push(draft, answered<unknown>(await as(who).get(BASE)));
    }
    says.push(await shown(filed), got(await edit(mona, doc, { notes: 'x' })));
    says.push(await receipts.standingOn(order.id));
    // A field that names one may stand there, and says nothing.
    const priced = /"[a-z]*(price|cost|value|currency|total)[a-z]*":(?!null)/i;
    expect(JSON.stringify(says)).not.toMatch(priced);
  });
});

describe('what a draft holds of its order (P5 plan §7.10)', () => {
  it('neither its cancel nor its close lands over one, which is named by its store, its writer and its day', async () => {
    const { hala, karim, mona, storeA, storeB } = here;
    const order = await twoStores();
    const ours = await begun(order, [came(order, 0, 3)]);
    const there = await begun(order, [], {}, storeB);
    // Begun as a Cairo day began, the day before in UTC; and saved last by another than its writer.
    await plantReceipt(ours, { createdAt: cairoDayStart('2026-05-02') });
    const kept = got(await edit(karim, ours, { notes: 'x' }));
    const both = drafts(
      `${storeA.code} · ${mona.name.ar} · 2026-05-02`,
      draftSaid(storeB, hala, new Date(there.createdAt)),
    );
    expect(endsOf(await read(order))).toEqual(['cancel:draftReceipt', 'cancelRemainder:on']);
    await leaves({ orders: [order] }, async () => {
      refused(await cancel(order), 422, BLOCKED, both);
      refused(await close(order), 422, BLOCKED, ['receipts:none', ...both]);
    });
    got(await letGo(mona, kept));
    refused(await cancel(order), 422, BLOCKED, both.slice(1));
    got(await letGo(hala, there));
    expect(endsOf(await read(order))).toEqual(['cancel:on', 'cancelRemainder:on']);
    expect(answered(await cancel(order)).status).toBe('cancelled');
  });

  it('names a writer in Arabic, else in English, and one whose account is gone by a dash', async () => {
    const { atA, storeA } = here;
    const order = await twoStores();
    const nour = await signIn('nour', [RECEIPTS, RECEIVE], 'branch', atA);
    const doc = await begun(order, [], {}, storeA, nour);
    const said = (name: string) =>
      drafts(`${storeA.code} · ${name} · ${cairoYmd(new Date(doc.createdAt))}`);
    const [firstName, lastName] = [
      { ar: '', en: 'Nour' },
      { ar: '', en: 'Salem' },
    ];
    // Past the account's own form, which asks for both: a row that some import left half filled.
    await UserModel.collection.updateOne(
      { _id: new Types.ObjectId(nour.id) },
      { $set: { 'profile.firstName': firstName, 'profile.lastName': lastName } },
    );
    refused(await cancel(order), 422, BLOCKED, said('Nour Salem'));
    await plantReceipt(doc, { createdBy: new Types.ObjectId() });
    refused(await cancel(order), 422, BLOCKED, said('—'));
  });

  it('once something was posted the close alone is offered, the cancel names the last posted, and one undone since still counts', async () => {
    const { mona } = here;
    const order = await twoStores();
    const last = await arrives(order, [[0, 2]]);
    // Written last, and posted first: neither its number nor when it was filed says which was the last.
    const yesterday = new Date(Date.now() - 86_400_000);
    await posted(await begun(order, [came(order, 0, 1)]), yesterday);
    const named = (number: string): string[] => [`receipts:posted:${number}`];
    refused(await cancel(await read(order)), 422, BLOCKED, named(last.number));
    // Of two of one instant, which no route can be asked for, the one written last.
    const together = await receive(order, [[0, 1]], { at: new Date(last.postedAt ?? 0) });
    refused(await cancel(await read(order)), 422, BLOCKED, named(together.number));

    const doc = await begun(order);
    expect(endsOf(await read(order))).toEqual(['close:draftReceipt', 'cancelRemainder:on']);
    const said = drafts(draftSaid(here.storeA, mona, new Date(doc.createdAt)));
    refused(await close(await read(order)), 422, BLOCKED, said);
    refused(await cancel(await read(order)), 422, BLOCKED, [...named(together.number), ...said]);
    got(await letGo(mona, doc));
    await giveBack(order, [[0, 4]], true);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0], [0, 0]]);
    refused(await cancel(await read(order)), 422, BLOCKED, named(together.number));
    expect(answered(await close(await read(order))).status).toBe('closed');
  });

  it('is asked on the session of whoever ends it, and a read that fails is never “none”', async () => {
    const order = await twoStores();
    const doc = await begun(order);
    const undone = new Error('nothing of it stands');
    await expect(
      unitOfWork(async (session) => {
        const { version } = doc;
        const from = { draft: true, posted: false, cancelled: false };
        const everywhere = { scope: 'organization', userId: here.mona.id } as const;
        const scope = { ...everywhere, branchId: null, departmentId: null, sectionId: null };
        const set = { status: 'cancelled', cancelledAt: new Date() } as const;
        await receipts.moveStatus(doc.id, { version, from }, set, here.mona.id, scope, session);
        // What the transaction has written is what it is told, and nobody else is yet.
        expect((await purchaseOrderReceiptsOf(order.id, session)).drafts).toEqual([]);
        expect((await purchaseOrderReceiptsOf(order.id)).drafts).toHaveLength(1);
        throw undone;
      }),
    ).rejects.toThrow(undone.message);
    got(await letGo(here.mona, await shown(doc)));

    vi.spyOn(receipts, 'standingOn').mockRejectedValue(new Error('the receipts are gone'));
    await leaves({ orders: [order] }, async () => {
      refused(await cancel(order), 500, 'INTERNAL');
      refused(await close(order), 500, 'INTERNAL');
    });
  });

  it('one begun as the act was on its way stops it, whatever the act had checked', async () => {
    const { mona, storeA } = here;
    for (const [point, ends, before] of [
      ['purchaseOrder.cancel.beforeWrite', cancel, 0],
      ['purchaseOrder.close.beforeWrite', close, 2],
    ] as const) {
      const order = await twoStores();
      if (before > 0) await arrives(order, [[0, before]]);
      const now = await read(order);
      const saved: Receipt[] = [];
      setAdministrationHookForTests(point, async () => {
        saved.push(await begun(order));
      });
      const res = await ends(now);
      const day = new Date(saved[0]?.createdAt ?? 0);
      refused(res, 422, BLOCKED, drafts(draftSaid(storeA, mona, day)));
      expect((await read(order)).status).toBe('issued');
    }
  });

  it.each<[string, (order: Order) => Promise<Answer>, number]>([
    ['a cancel', cancel, 0],
    ['a close', close, 2],
  ])(
    'left to themselves, %s and the first save of a draft leave the act refused, or a draft that nothing more comes of',
    async (_, ends, before) => {
      const { mona, storeA } = here;
      const after = (ms: number) => new Promise((go) => setTimeout(go, Math.max(ms, 0)));
      // Sent together both of them land, every time: so one sets out before the other as well, by enough
      // to be done first and by less. Which of the three comes of a round is nowhere asked.
      for (const lead of [-60, -20, -8, 0, 8, 20, 60]) {
        const order = await twoStores();
        if (before > 0) await arrives(order, [[0, before]]);
        const now = await read(order);
        const [act, save] = await Promise.all([
          after(-lead).then(() => ends(now)),
          after(lead).then(() => write(mona, order, storeA, [came(order, 0, 1)])),
        ]);
        const heard = [act, save].map((res) =>
          res.status < 300 ? 'done' : (refusal(res).details?.[0]?.code ?? refusal(res).code),
        );
        expect(['draft done', 'done done', 'done notReceivable']).toContain(heard.join(' '));
        const status = act.status === 200 ? (before > 0 ? 'closed' : 'cancelled') : 'issued';
        expect((await read(order)).status).toBe(status);
        if (save.status !== 201) continue;
        // Whichever it was, the draft is there, and is let go of.
        const doc = await shown(got(save, 201));
        expect(doc).toMatchObject({ status: 'draft', purchaseOrderStatus: status });
        if (status !== 'issued') {
          refused(await edit(mona, doc, { notes: 'x' }), 422, BLOCKED, [
            'purchaseOrderId:notReceivable',
          ]);
        }
        expect(got(await letGo(mona, doc)).status).toBe('cancelled');
      }
    },
  );
});

describe('what a draft holds of its store (OD-70 B)', () => {
  it('it does not retire under one, though its order has ended, and does once the draft is let go of', async () => {
    const { atA, mona, paper, world } = here;
    const store = await made<AdministrationWarehouseDto>('/warehouses', {
      code: 'GR-HELD',
      name: { ar: 'مخزن يغلق', en: 'A store that closes' },
      branchId: atA.branchId,
      type: 'main',
    });
    const retire = () =>
      administrationApi(world.app, world.adminToken).patch(`/warehouses/${store.id}`, {
        version: store.version,
        isActive: false,
      });
    const order = await orderOf([[paper, 5, store]]);
    // An order still open holds its store by itself: only one that has ended leaves the draft to.
    const doc = await endedUnder(order, cancel, [], store);
    expect((await read(order)).status).toBe('cancelled');
    refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', ['isActive:openDocument']);
    got(await letGo(mona, doc));
    answered(await retire());
    expect((await as(mona).get(at(doc))).status, 'what it was is still read').toBe(200);
  });
});
