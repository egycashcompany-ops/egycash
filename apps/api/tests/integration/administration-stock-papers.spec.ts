// The papers of the stores, over real HTTP, real grants and a real database (P5 plan §8.1, §12.2; P5.9a):
// a goods receipt's, which previews a draft and is counted, print by print, once the receipt is posted;
// and a supplier return's, a form that nothing counts (OD-59 A). A stock adjustment's form is
// `administration-stock-adjustments.spec.ts`'s, over its own world, whose chain approves it; and the copy
// that comes back signed is `administration-stock-signed-copies.spec.ts`'s.
//
// What a mocked spec cannot see: the number that the database itself gives each of several prints at once;
// what of another act lands under one; the names as they were on the day it was posted, whatever became of
// them since; the branch that the printer's key really reaches; and that nothing is left behind of a
// preview, of a form, or of whoever is refused.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AdministrationGoodsReceiptPaperDto,
  AdministrationItemDto,
  AdministrationSupplierReturnPaperDto,
  AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { plantEmployee, stopAdministration } from './helpers/administration-fixtures';
import { meanwhile } from './helpers/goods-receipt-races-world';
import {
  begun,
  came,
  change,
  edit,
  endedUnder,
  fileCopy,
  got,
  letGo,
  nowhere,
  orderOf,
  plantReceipt,
  post,
  posted,
  print,
  rowOf,
  shown,
  twoStores,
  untouched,
  type Receipt,
} from './helpers/goods-receipt-world';
import {
  BLOCKED,
  RECEIPTS,
  RECEIVE,
  VIEW,
  actsOf,
  answered,
  arrives,
  as,
  called,
  cancel,
  heardSoFar,
  refused,
  roomsOf,
  signIn,
  toldBy,
  trail,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import {
  RETURN,
  RETURNS,
  alsoHolds,
  back,
  begun as returnBegun,
  bootReturns,
  changeItem,
  got as returnGot,
  letGo as returnLetGo,
  movementsOf,
  plantStore,
  post as returnPost,
  posted as returnPosted,
  print as printForm,
  received,
  returnsHeldAfterEach,
  shown as returnShown,
  storeOf,
  untouched as returnUntouched,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const PRINT = 'administrationGoodsReceipt.print';
const NO_PAPER = ['status:notAvailable'];
const BRANCH_A = { ar: 'فرع أ', en: 'Branch A' };
const REAM = { ar: 'رزمة', en: 'Ream' };
/** As a day begins in Cairo, which is still the day before in UTC. */
const MAY_4 = cairoDayStart('2024-05-04');

let here: ReturnWorld;
/** The ready-made storekeeper, in A; another who prints there; and one who does in B. */
let keeper: Person;
let second: Person;
let far: Person;
/** Who prints over the company, and reads its orders and so their prices; and who does over a department. */
let wide: Person;
let unit: Person;
/** A store of A's that نبيل keeps. */
let store: AdministrationWarehouseDto;

beforeAll(async () => {
  here = await bootReturns('stock-papers');
  const { atA, atB, world } = here;
  const role = await RoleModel.findOne({ key: 'administration-storekeeper' }).lean().exec();
  const signed = await signIn('papers-keeper', [], 'own', atA);
  await rbacService.ensureAssignment(signed.id, String(role?._id), 'branch');
  keeper = { ...signed, token: await world.login(signed.email) };
  second = await signIn('papers-second', [RECEIPTS, PRINT], 'branch', atA);
  far = await signIn('papers-far', [RECEIPTS, PRINT], 'branch', atB);
  wide = await signIn('papers-wide', [RECEIPTS, PRINT, RETURNS, VIEW], 'organization', atB);
  unit = await signIn('papers-unit', [RECEIPTS, PRINT], 'department', atA);
  store = await storeOf({ responsibleEmployeeId: await employee('SP-K-1', 'نبيل حسن') });
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const employee = (code: string, name: string): Promise<string> =>
  plantEmployee(code, name, here.atA.branchId, here.atA.departmentId, 'active');

type Paper = AdministrationGoodsReceiptPaperDto;
type Form = AdministrationSupplierReturnPaperDto;
const paperOf = async (who: { token: string }, doc: { id: string }): Promise<Paper> =>
  answered(await print(who, doc));
const formOf = async (who: { token: string }, doc: { id: string }): Promise<Form> =>
  answered(await printForm(who, doc));
/** What a paper says of an item, beside how many of it and why. */
const named = ({ code, name }: AdministrationItemDto) => ({
  ...{ itemCode: code, itemName: name, unitName: REAM },
});
/** What it says of whoever sold the goods, and of where they went. */
const parties = ({ supplier: { code, name } }: Order, to = store) => ({
  supplier: { code, name },
  warehouse: { code: to.code, name: to.name, branchName: BRANCH_A },
});
/** The rows of its prints: whose each is, and what it says. */
const prints = async (doc: { id: string }) =>
  (await trail('goodsReceipt', doc))
    .filter(({ action }) => action === 'administrationPrint')
    .map(({ by, changes }) => [by, changes]);
const printRow = ({ id }: Person, number: number) => [
  id,
  [
    { field: 'paper', old: null, new: 'goodsReceipt' },
    { field: 'printNumber', old: null, new: number },
  ],
];
/** So many reams into A's own store, on a posted receipt. */
const tenReams = async (): Promise<Receipt> =>
  arrives(await orderOf([[here.paper, 10]]), [[0, 10]]);

describe('a goods receipt’s paper (P5 plan §8.1)', () => {
  it('of a draft is a preview of what it says by now: not counted, on no trail, and told to nobody', async () => {
    const { mona, paper, pen } = here;
    const order = await orderOf([
      [paper, 10, store],
      [pen, 5, store],
    ]);
    const draft = await begun(order, [came(order, 0, 9, 7)], { deliveryNoteNo: 'DN-1' }, store);
    const preview: Paper = {
      ...{ number: null, businessDate: null, status: 'draft', printNumber: null },
      ...{ purchaseOrderNumber: order.number, deliveryNoteNo: 'DN-1', ...parties(order) },
      lines: [
        {
          ...{ ...named(paper), deliveredQty: 9, acceptedQty: 7, rejectedQty: 2 },
          // Nobody has said yet why two were refused: its posting asks.
          ...{ reasonCode: null, reason: null },
        },
      ],
      // The store has a keeper, who signs what is posted.
      ...{ notes: null, keeperName: null, postedByName: null },
    };
    await untouched(draft, async () => {
      for (const who of [keeper, second, wide]) expect(await paperOf(who, draft)).toEqual(preview);
    });

    const saved = got(
      await edit(mona, draft, { deliveryNoteNo: null, notes: 'مع السائق', lines: [] }),
    );
    expect(await paperOf(keeper, saved)).toEqual({
      ...preview,
      ...{ deliveryNoteNo: null, notes: 'مع السائق', lines: [] },
    });
    const last = got(await edit(mona, saved, { lines: [came(order, 1, 5)] }));
    expect(await paperOf(keeper, last)).toMatchObject({
      lines: [{ ...named(pen), acceptedQty: 5 }],
    });
    const record = await shown(last, keeper);
    expect(record).toMatchObject({ printCount: 0, lastPrintedAt: null, version: 2 });
    // However often it was previewed, the first of the posted one is the original.
    const doc = await posted(last);
    expect(await paperOf(keeper, doc)).toMatchObject({ status: 'posted', printNumber: 1 });
  });

  it('of a posted one is counted: the original, then each copy by its number, on the record and in the trail', async () => {
    const { atA, mona, paper, pen, toner } = here;
    const order = await orderOf([
      [paper, 10, store],
      [toner, 4, store],
      [pen, 5, store],
    ]);
    const draft = await begun(
      order,
      [
        came(order, 2, 5),
        came(order, 0, 9, 8, { reasonCode: 'other', reason: 'علب مفتوحة', notes: 'رف 3' }),
        came(order, 1, 4, 0, { reasonCode: 'offSpec' }),
      ],
      { deliveryNoteNo: '4471/ب', notes: 'وصلت على دفعتين' },
      store,
    );
    const doc = await posted(draft, MAY_4);
    expect(doc).toMatchObject({ printCount: 0, lastPrintedAt: null });
    const [row, ordered, from] = [
      await rowOf(doc),
      await trail('purchaseOrder', order),
      heardSoFar(),
    ];
    let original = {} as Paper;
    const rooms = await toldBy(async () => {
      original = await paperOf(keeper, doc);
    });
    expect(original).toEqual({
      ...{ number: doc.number, businessDate: '2024-05-04', status: 'posted', printNumber: 1 },
      ...{ purchaseOrderNumber: order.number, deliveryNoteNo: '4471/ب', ...parties(order) },
      // As they were counted, and what the store wrote for itself beside a line is not on it.
      lines: [
        {
          ...{ ...named(pen), deliveredQty: 5, acceptedQty: 5, rejectedQty: 0 },
          ...{ reasonCode: null, reason: null },
        },
        {
          ...{ ...named(paper), deliveredQty: 9, acceptedQty: 8, rejectedQty: 1 },
          ...{ reasonCode: 'other', reason: 'علب مفتوحة' },
        },
        {
          ...{ ...named(toner), deliveredQty: 4, acceptedQty: 0, rejectedQty: 4 },
          ...{ reasonCode: 'offSpec', reason: null },
        },
      ],
      notes: 'وصلت على دفعتين',
      ...{ keeperName: 'نبيل حسن', postedByName: mona.name.ar },
    });
    expect(original.number).toMatch(/^GRN-2024-\d{6}$/);
    // Whoever has the record open hears of it; its order does not, for whom it changes nothing.
    expect(rooms).toEqual(roomsOf('goodsReceipt', doc, atA.branchId));
    expect(await trail('purchaseOrder', order)).toEqual(ordered);
    expect(heardSoFar(), 'a print is no event').toBe(from);
    // The count and the instant alone: not the version, nor who last changed it.
    const counted = await rowOf(doc);
    expect(counted).toEqual({
      ...row,
      ...{ printCount: 1, lastPrintedAt: expect.any(Date) as Date, updatedAt: counted.updatedAt },
    });

    expect(await paperOf(second, doc)).toEqual({ ...original, printNumber: 2 });
    const record = await shown(doc);
    expect(record).toMatchObject({ printCount: 2, version: doc.version });
    const [first, last] = [
      counted.lastPrintedAt?.getTime(),
      Date.parse(record.lastPrintedAt ?? ''),
    ];
    expect(last).toBeGreaterThan(first ?? Infinity);
    expect(Date.now() - last, 'now, and not when it was posted').toBeLessThan(60_000);
    expect(await prints(doc)).toEqual([printRow(keeper, 1), printRow(second, 2)]);

    // It raised no version: whoever read the receipt before it was printed still files its signed copy.
    const copied = got(await fileCopy(mona, doc));
    expect(copied).toMatchObject({ version: doc.version + 1, printCount: 2 });
    expect(await paperOf(keeper, copied)).toEqual({ ...original, printNumber: 3 });
  });

  it('of two or four printed at once one is the original, and each has a number of its own', async () => {
    for (const at of [
      [keeper, second],
      [second, keeper, wide, keeper],
    ]) {
      const doc = await tenReams();
      const papers = await Promise.all(at.map((who) => paperOf(who, doc)));
      const numbers = papers.map(({ printNumber }) => printNumber ?? 0);
      expect([...numbers].sort()).toEqual(at.map((_, i) => i + 1));
      // The row of each says the number that its own printer holds.
      const rows = at.map((who, i) => printRow(who, numbers[i] ?? 0));
      expect(await prints(doc)).toHaveLength(at.length);
      expect(await prints(doc)).toEqual(expect.arrayContaining(rows));
      expect(await shown(doc)).toMatchObject({ printCount: at.length, version: doc.version });
    }
  });

  it('says no price, to whoever reads them on the record itself', async () => {
    const { paper } = here;
    const order = await orderOf([[paper, 10]]);
    const draft = await begun(order, [came(order, 0, 3)]);
    const said = [JSON.stringify(await paperOf(wide, draft))];
    const receipt = await posted(draft);
    const doc = await returnPosted(
      await returnBegun(
        { ...receipt, number: receipt.number ?? '', order, storeId: here.storeA.id },
        [back(receipt, 0, 2)],
      ),
    );
    const prices = { currency: 'EGP', lines: [{ unitPrice: 50 }] };
    expect(await shown(receipt, wide)).toMatchObject(prices);
    expect(await returnShown(doc, wide)).toMatchObject(prices);
    said.push(JSON.stringify([await paperOf(wide, receipt), await formOf(wide, doc)]));
    for (const one of said) {
      expect(one).toContain(paper.code);
      expect(one).not.toMatch(/price|value|cost|total|amount|minor|currency|EGP/i);
    }
  });
});

describe('what lands under a print', () => {
  it('another print, which has the number before it', async () => {
    const doc = await tenReams();
    let under = {} as Paper;
    meanwhile(async () => {
      under = await paperOf(second, doc);
    }, 'goodsReceipt.print.beforeWrite');
    const over = await paperOf(keeper, doc);
    expect([under.printNumber, over.printNumber]).toEqual([1, 2]);
    expect(await prints(doc)).toEqual([printRow(second, 1), printRow(keeper, 2)]);
  });

  it('a posting of goods that go back, and the copy that was signed: the paper says what came, and all of them land', async () => {
    const { mona, paper, storeA } = here;
    const receipt = await received(await orderOf([[paper, 10]]), [[0, 8]]);
    const returned = (qty: number) => returnBegun(receipt, [back(receipt, 0, qty)]);
    const draft = await returned(2);
    meanwhile(() => returnPosted(draft), 'goodsReceipt.print.beforeWrite');
    const original = await paperOf(keeper, receipt);
    expect(original).toMatchObject({ printNumber: 1, lines: [{ acceptedQty: 8 }] });
    const now = await shown(receipt);
    expect(now).toMatchObject({ printCount: 1, lines: [{ returnedQty: 2, returnableQty: 6 }] });

    meanwhile(async () => got(await fileCopy(mona, now)), 'goodsReceipt.print.beforeWrite');
    expect(await paperOf(keeper, receipt)).toEqual({ ...original, printNumber: 2 });
    // And the other way round: a print holds back no return that is being posted.
    const last = await returned(3);
    meanwhile(() => paperOf(second, receipt), 'supplierReturn.post.beforeWrite');
    expect((await returnPosted(last)).status).toBe('posted');
    const after = await shown(receipt);
    expect(after).toMatchObject({
      ...{ printCount: 3, version: now.version + 2, lines: [{ returnedQty: 5 }] },
      ...{ signedCopy: { fileName: expect.any(String) as string } },
    });
    expect(await movementsOf(last)).toMatchObject([{ qty: 3 }]);
    expect(original.warehouse.code).toBe(storeA.code);
  });

  it('its own posting: what was asked of the draft is a preview, and takes no number of the posted one', async () => {
    const order = await orderOf([[here.paper, 10, store]]);
    const draft = await begun(order, [came(order, 0, 4)], {}, store);
    let before = {} as Paper;
    meanwhile(async () => {
      before = await paperOf(keeper, draft);
    });
    const doc = await posted(draft);
    expect(before).toMatchObject({ number: null, status: 'draft', printNumber: null });
    expect(await shown(doc)).toMatchObject({ printCount: 0, lastPrintedAt: null });
    expect(await paperOf(keeper, doc)).toMatchObject({ number: doc.number, printNumber: 1 });
  });

  it('the end of its keeper’s file: the paper is of the receipt as its count found it, and names nobody erased', async () => {
    const { atA, paper, world } = here;
    const keeperId = await employee('SP-K-2', 'فريد كامل');
    const kept = await storeOf({ responsibleEmployeeId: keeperId });
    const receipt = await received(await orderOf([[paper, 5, kept]]), [[0, 5]], { store: kept });
    const doc = await returnPosted(await returnBegun(receipt, [back(receipt, 0, 1)]));
    expect((await formOf(keeper, doc)).keeperName).toBe('فريد كامل');
    const hr = await signIn('papers-hr', ['employee.purge'], 'organization', atA);
    meanwhile(async () => {
      const file = await EmployeeModel.findById(keeperId).lean().exec();
      const res = await request(world.app)
        .delete(`/api/v1/hr/employees/${keeperId}/purge`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ confirmCode: file?.code });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }, 'goodsReceipt.print.beforeWrite');
    expect((await paperOf(keeper, receipt)).keeperName).toBe(GONE);
    expect((await formOf(keeper, doc)).keeperName).toBe(GONE);
  });

  it('and one that is no longer there, or posted, or where the printer’s key reaches is not found, nor counted', async () => {
    const doc = await tenReams();
    // No route does any of this to a posted receipt: it is what the count would meet if one ever did.
    const { branchId, status } = await rowOf(doc);
    const elsewhere = new Types.ObjectId(here.atB.branchId);
    for (const lost of [{ isDeleted: true }, { status: 'cancelled' }, { branchId: elsewhere }]) {
      meanwhile(() => plantReceipt(doc, lost), 'goodsReceipt.print.beforeWrite');
      refused(await print(keeper, doc), 404, 'NOT_FOUND');
      await plantReceipt(doc, { isDeleted: false, status, branchId });
    }
    expect(await shown(doc)).toMatchObject({ printCount: 0, lastPrintedAt: null });
  });
});

describe('who prints a goods receipt, and when there is nothing to print', () => {
  it('whoever is refused is told in the plan’s order, and nothing is written of it', async () => {
    const { affairs, atB, auditor, mona, officer, storeB } = here;
    const order = await twoStores();
    const [draft, done, gone] = [
      await begun(order, [came(order, 0, 3)]),
      await arrives(order, [[0, 2]]),
      got(await letGo(mona, await begun(order))),
    ];
    for (const doc of [draft, done, gone]) {
      await untouched(doc, async () => {
        // The key, before what is sent and before whether there is such a receipt.
        for (const who of [mona, auditor, officer, affairs]) {
          refused(await print(who, doc), 403, 'FORBIDDEN');
          refused(await print(who, nowhere(), { printNumber: 1 }), 403, 'FORBIDDEN');
        }
        for (const body of [{ printNumber: 1 }, { version: doc.version }]) {
          refused(await print(keeper, doc, body), 400, 'VALIDATION_FAILED');
        }
        refused(await print(far, doc), 404, 'NOT_FOUND');
        refused(await print(wide, doc, {}, atB.branchId), 404, 'NOT_FOUND');
        // A department's holder finds what is in their branch, and prints none of it, a preview neither.
        refused(await print(unit, doc), 403, 'FORBIDDEN');
      });
    }
    await untouched(gone, async () => {
      for (const who of [keeper, wide]) refused(await print(who, gone), 422, BLOCKED, NO_PAPER);
    });
    for (const who of [keeper, unit]) refused(await print(who, nowhere()), 404, 'NOT_FOUND');
    // B's is found by neither of A's, whatever their key reaches at home.
    const theirs = await begun(order, [came(order, 1, 4)], {}, storeB);
    for (const who of [keeper, unit]) refused(await print(who, theirs), 404, 'NOT_FOUND');
    expect(await paperOf(far, theirs)).toMatchObject({ warehouse: { code: storeB.code } });

    // The record offers it where the route would give it, and says why where it would not.
    const offered = async (who: Person): Promise<string[][]> =>
      Promise.all([draft, done, gone].map(async (doc) => actsOf(await shown(doc, who))));
    expect(await offered(keeper)).toEqual([
      ['edit:on', 'post:on', 'cancel:on', 'print:on'],
      ['print:on', 'signedCopy:on', 'return:on'],
      [],
    ]);
    expect(await offered(wide)).toEqual([['print:on'], ['print:on'], []]);
    expect(await offered(unit)).toEqual([['print:outOfReach'], ['print:outOfReach'], []]);
    expect(await offered(auditor)).toEqual([[], [], []]);
    expect(await offered(mona)).toEqual([
      ['edit:on', 'post:on', 'cancel:on'],
      ['signedCopy:on'],
      [],
    ]);
  });

  it('nothing its order says holds it back: not its end, nor that the printer approved it', async () => {
    const { affairs, mona, paper } = here;
    let approver = await alsoHolds(affairs, RECEIVE, 'organization');
    approver = await alsoHolds(approver, PRINT, 'organization');
    const order = await twoStores();
    const draft = await endedUnder(order, cancel, [came(order, 0, 3)]);
    expect(actsOf(await shown(draft, approver))).toEqual([
      ...['edit:notReceivable', 'post:separationOfDuties', 'cancel:on', 'print:on'],
    ]);
    await untouched(draft, async () => {
      for (const who of [approver, keeper]) {
        expect(await paperOf(who, draft)).toMatchObject({ status: 'draft', printNumber: null });
      }
    });
    got(await letGo(mona, draft));
    // This one's order closed as its goods came.
    const doc = await arrives(await orderOf([[paper, 2]]), [[0, 2]]);
    expect(actsOf(await shown(doc, approver))).toEqual(['print:on', 'signedCopy:on']);
    expect((await paperOf(approver, doc)).printNumber).toBe(1);
  });
});

describe('a supplier return’s form (P5 plan §8.1; OD-59 A)', () => {
  it('of a posted one says what went back and why, as often as whoever reads it asks, and leaves no trace', async () => {
    const { adel, affairs, amira, atB, auditor, blind, paper, toner } = here;
    const order = await orderOf([
      [paper, 10, store],
      [toner, 4, store],
    ]);
    const receipt = await received(
      order,
      [
        [0, 8],
        [1, 4],
      ],
      { store },
    );
    const draft = await returnBegun(
      receipt,
      [
        back(receipt, 1, 1, { reasonCode: 'expired' }),
        back(receipt, 0, 3, { reasonCode: 'other', reason: 'مقاس آخر', notes: 'رف 3' }),
      ],
      { notes: 'مع مندوب المورد' },
    );
    const doc = await returnPosted(draft, MAY_4);
    const form: Form = {
      ...{ number: doc.number, businessDate: '2024-05-04', goodsReceiptNumber: receipt.number },
      ...{ purchaseOrderNumber: order.number, ...parties(order) },
      lines: [
        { ...named(toner), qty: 1, reasonCode: 'expired', reason: null },
        { ...named(paper), qty: 3, reasonCode: 'other', reason: 'مقاس آخر' },
      ],
      notes: 'مع مندوب المورد',
      ...{ keeperName: 'نبيل حسن', postedByName: amira.name.ar },
    };
    expect(form.number).toMatch(/^SRN-2024-\d{6}$/);
    // Whoever reads it prints it, twice over too: the store's own, a department's, and the ready-made roles.
    await returnUntouched(doc, async () => {
      for (const who of [amira, amira, here.unit, keeper, affairs, auditor, wide]) {
        expect(await formOf(who, doc)).toEqual(form);
      }
      for (const body of [{ version: doc.version }, { printNumber: 1 }]) {
        refused(await printForm(amira, doc, body), 400, 'VALIDATION_FAILED');
      }
      // Whoever writes them and may read none.
      refused(await printForm(blind, doc), 403, 'FORBIDDEN');
      refused(await printForm(adel, doc), 404, 'NOT_FOUND');
      refused(await printForm(wide, doc, {}, atB.branchId), 404, 'NOT_FOUND');
    });
    for (const [who, acts] of [
      [amira, ['print:on', 'signedCopy:on']],
      [here.unit, ['print:on', 'signedCopy:outOfReach']],
      [here.reader, ['print:on']],
    ] as const) {
      expect(actsOf(await returnShown(doc, who))).toEqual(acts);
    }
    // What was entered by mistake has the same form, and says so.
    const wrong = await returnPosted(
      await returnBegun(receipt, [back(receipt, 0, 1, { reasonCode: 'entryError' })]),
    );
    expect(await formOf(keeper, wrong)).toMatchObject({
      ...{ goodsReceiptNumber: receipt.number, notes: null },
      lines: [{ qty: 1, reasonCode: 'entryError', reason: null }],
    });
  });

  it('there is none of a draft, nor of one that was let go of', async () => {
    const { amira, paper } = here;
    const receipt = await received(await orderOf([[paper, 10]]), [[0, 8]]);
    const [draft, gone] = [
      await returnBegun(receipt, [back(receipt, 0, 2)]),
      returnGot(await returnLetGo(amira, await returnBegun(receipt))),
    ];
    for (const doc of [draft, gone]) {
      await returnUntouched(doc, async () => {
        for (const who of [amira, here.unit, keeper]) {
          refused(await printForm(who, doc), 422, BLOCKED, NO_PAPER);
        }
      });
      expect(actsOf(await returnShown(doc, here.reader))).toEqual([]);
    }
  });
});

describe('the names of the day (P5 plan §6.9, §8.1)', () => {
  it('both papers say what was posted, whatever its goods, its store, its supplier and its people are called since', async () => {
    const { atA, glue, world } = here;
    const admin = as({ token: world.adminToken });
    const keys = [RECEIPTS, RECEIVE, RETURNS, RETURN];
    let poster = await called(await signIn('papers-poster', keys, 'branch', atA), [
      ...(['ليلى', 'Laila'] as const),
    ]);
    const old = await storeOf({ responsibleEmployeeId: await employee('SP-K-3', 'سامي فوزي') });
    const order = await orderOf([[glue, 9, old]]);
    const receives = async (qty: number): Promise<Receipt> =>
      got(await post(poster, await begun(order, [came(order, 0, qty)], {}, old, poster)));
    const receipt = await receives(4);
    const doc = returnGot(
      await returnPost(
        poster,
        await returnBegun(
          { ...receipt, number: receipt.number ?? '', order, storeId: old.id },
          [back(receipt, 0, 1)],
          {},
          poster,
        ),
      ),
    );
    const [paper, form] = [await paperOf(keeper, receipt), await formOf(keeper, doc)];
    const people = { keeperName: 'سامي فوزي', postedByName: poster.name.ar };
    for (const one of [paper, form]) {
      expect(one).toMatchObject({ ...parties(order, old), lines: [named(glue)], ...people });
    }

    const renamed = (ar: string) => ({ ar, en: `${ar} (new)` });
    const now = async (path: string, id: string, body: Record<string, unknown>) =>
      change(
        path,
        answered<{ id: string; version: number }>(await admin.get(`${path}/${id}`)),
        body,
      );
    await changeItem(glue, { name: renamed('لاصق') });
    await now('/warehouses', old.id, { name: renamed('مخزن الدور الثاني') });
    await now('/suppliers', order.supplier.supplierId, { name: renamed('مكتبة الواحة') });
    poster = await called(poster, ['لمياء', 'Lamia']);
    const nobody = await now('/warehouses', old.id, { responsibleEmployeeId: null });
    expect(nobody).toMatchObject({ name: renamed('مخزن الدور الثاني') });
    expect(await paperOf(keeper, receipt)).toEqual({ ...paper, printNumber: 2 });
    expect(await formOf(keeper, doc)).toEqual(form);

    // One posted since is of its own day: the store's name by then, and nobody who keeps it, which leaves
    // the line for them to be filled in by hand.
    const since = { warehouse: { name: renamed('مخزن الدور الثاني') }, postedByName: 'لمياء سالم' };
    expect(await paperOf(keeper, await receives(2))).toMatchObject({ ...since, keeperName: null });
    // An id that HR names nobody by, which no route enters, leaves it too.
    await plantStore(old, { responsibleEmployeeId: new Types.ObjectId() });
    expect(await paperOf(keeper, await receives(1))).toMatchObject({ ...since, keeperName: null });
    // And one who is named after a posting is on none of those before.
    await plantStore(old, {
      responsibleEmployeeId: new Types.ObjectId(await employee('SP-K-4', 'هاني نور')),
    });
    expect((await paperOf(keeper, receipt)).keeperName).toBe('سامي فوزي');
    expect((await paperOf(keeper, await receives(1))).keeperName).toBe('هاني نور');
  });
});
