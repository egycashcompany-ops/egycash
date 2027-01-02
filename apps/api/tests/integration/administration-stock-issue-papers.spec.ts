// The papers of goods given out and brought back, over real HTTP, real grants and a real database (P6 plan §8,
// §12.2; P6.6): a stock issue's, which previews a draft and is counted, print by print, once the issue is posted;
// and a stock return's, a form that nothing counts. The copy of either that comes back signed is
// `administration-issue-signed-copies.spec.ts`'s.
//
// What a mocked spec cannot see: the number that the database itself gives each of several prints at once;
// what of another act lands under one; the names as they were on the day it was posted, whatever became of
// them since; the branch that the printer's key really reaches; and that nothing is left behind of a
// preview, of a form, or of whoever is refused.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  type AdministrationStockIssuePaperDto,
  type AdministrationStockReturnPaperDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  administrationApi,
  plantEmployee,
  stopAdministration,
} from './helpers/administration-fixtures';
import { meanwhile } from './helpers/goods-receipt-races-world';
import { nowhere } from './helpers/goods-receipt-world';
import { BLOCKED, stored as requestStored } from './helpers/material-request-world';
import { roomsOf, toldBy } from './helpers/order-closing-world';
import {
  actsOf,
  answered,
  change,
  person,
  refused,
  type Person,
} from './helpers/stock-adjustment-world';
import * as issues from './helpers/stock-issue-world';
import {
  askedFor,
  askedInB,
  begun,
  heldFor,
  issuesHeldAfterEach,
  posted,
  print,
  record,
  some,
  type Issue,
  type MaterialRequest,
} from './helpers/stock-issue-world';
import * as returns from './helpers/stock-return-world';
import {
  back,
  bootStockReturns,
  givenOut,
  returnsHeldAfterEach,
  type ReturnWorld,
} from './helpers/stock-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const PRINT = 'administrationStockIssue.print';
const NO_PAPER = ['status:notAvailable'];
/** A print's body says nothing: whatever it does say is not known. */
const UNKNOWN = ['body:UNRECOGNIZED_KEYS'];
/** As a day begins in Cairo, which is still the day before in UTC. */
const MAY_4 = cairoDayStart('2024-05-04');

type Paper = AdministrationStockIssuePaperDto;
type Form = AdministrationStockReturnPaperDto;

let here: ReturnWorld;
let heard = 0;
/** Two who read A's issues and print them, and one who does in B. */
let keeper: Person;
let second: Person;
let far: Person;
/** Who prints over the company, and reads its returns; and who prints over a department. */
let wide: Person;
let unit: Person;
/** Who prints and may open no issue. */
let printer: Person;

beforeAll(async () => {
  here = await bootStockReturns('issue-papers');
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `issue-papers-${name}`, () => {
      heard += 1;
    });
  }
  const { wh, world } = here;
  const inA = { branchId: world.branchAId };
  const both = [issues.VIEW, PRINT];
  keeper = await person('papers-keeper', [...both, returns.VIEW], 'branch', inA);
  second = await person('papers-second', both, 'branch', inA);
  far = await person('papers-far', both, 'branch', { branchId: world.branchBId });
  wide = await person('papers-wide', [...both, returns.VIEW], 'organization');
  unit = await person('papers-unit', both, 'department', {
    ...inA,
    departmentId: wh.departmentAId,
  });
  printer = await person('papers-printer', [PRINT], 'branch', inA);
}, 300_000);
afterEach(async () => {
  await issuesHeldAfterEach();
  await returnsHeldAfterEach();
});
afterAll(stopAdministration);

const paperOf = async (who: Person, doc: { id: string }): Promise<Paper> =>
  answered<Paper>(await print(who, doc));
const formOf = async (who: Person, doc: { id: string }): Promise<Form> =>
  answered<Form>(await returns.print(who, doc));
/** The rows of its prints: whose each is, and what it says. */
const prints = async (doc: { id: string }) =>
  (await issues.trail(doc))
    .filter(({ action }) => action === 'administrationPrint')
    .map(({ actor, changes }) => [String(actor.userId), changes]);
const printRow = ({ id }: Person, number: number) => [
  id,
  [
    { field: 'paper', old: null, new: 'stockIssue' },
    { field: 'printNumber', old: null, new: number },
  ],
];

const employee = (code: string, name: string): Promise<string> =>
  plantEmployee(code, name, here.world.branchAId, here.wh.departmentAId, 'active');
const storeNow = async (id: string): Promise<AdministrationWarehouseDto> =>
  answered<AdministrationWarehouseDto>(
    await administrationApi(here.world.app, here.world.adminToken).get(`/warehouses/${id}`),
  );
/** Whoever keeps the store from here on; null of nobody. */
const keptBy = async (
  { warehouse }: Pick<MaterialRequest, 'warehouse'>,
  responsibleEmployeeId: string | null,
): Promise<AdministrationWarehouseDto> =>
  change('/warehouses', await storeNow(warehouse.warehouseId), { responsibleEmployeeId });
/** What a request asked for, and as many of each of it in its store. */
const inStock = async (...quantities: readonly number[]): Promise<MaterialRequest> => {
  const of = await askedFor(quantities);
  for (const [place, qty] of quantities.entries()) await heldFor(of, place, qty);
  return of;
};
/** What a paper says of the item at a place of a request, or of an issue. */
const named = ({ lines }: Pick<MaterialRequest | Issue, 'lines'>, place: number) => {
  const { itemCode, itemName, unitName } = lines[place] ?? {};
  expect(itemCode, 'the case has such a line').toMatch(/\S/);
  return { itemCode, itemName, unitName };
};
/** What it says of whose the goods are, and of the store. */
const parties = ({ departmentName, warehouse }: Pick<Issue, 'departmentName' | 'warehouse'>) => ({
  departmentName,
  warehouse: {
    ...{ code: warehouse.code, name: warehouse.name },
    branchName: { ar: 'فرع أ', en: 'Branch A' },
  },
});

describe('a stock issue’s paper (P6 plan §8)', () => {
  it('of a draft is a preview of what it says by now: not counted, on no trail, and told to nobody', async () => {
    const { asker, giver } = here;
    const of = await askedFor([5, 3]);
    await keptBy(of, await employee('IP-K-1', 'نبيل حسن'));
    const draft = await begun(of, [some(of, 0, 2, { notes: 'رف 3' })]);
    const preview: Paper = {
      ...{ number: null, businessDate: null, status: 'draft', printNumber: null },
      ...{ materialRequestNumber: of.number ?? '', ...parties(draft) },
      ...{ recipientName: 'موظف asker', recipient: expect.anything() as Paper['recipient'] },
      lines: [{ ...(named(of, 0) as Paper['lines'][number]), qty: 2, notes: 'رف 3' }],
      // The store has a keeper, who signs what is posted.
      ...{ notes: null, keeperName: null, postedByName: null },
    };
    expect(preview.materialRequestNumber).toMatch(/^MR-\d{4}-\d{6}$/);
    expect(draft.recipientEmployeeId).toBe(asker.employeeId);
    await issues.untouched(draft, async () => {
      for (const who of [keeper, second, wide, printer]) {
        expect(await paperOf(who, draft)).toEqual(preview);
      }
    });
    const { departmentId, ...recipient } = draft.recipient;
    expect((await paperOf(keeper, draft)).recipient).toEqual(recipient);
    expect(JSON.stringify(await paperOf(keeper, draft))).not.toContain(departmentId);

    const saved = answered<Issue>(
      await issues.edit(giver, draft, { notes: 'مع السائق', lines: [some(of, 1, 3)] }),
    );
    expect(await paperOf(keeper, saved)).toEqual({
      ...{ ...preview, notes: 'مع السائق' },
      lines: [{ ...named(of, 1), qty: 3, notes: null }],
    });
    expect(await record(saved)).toMatchObject({ printCount: 0, lastPrintedAt: null, version: 1 });
    // However often it was previewed, the first of the posted one is the original.
    await heldFor(of, 1, 3);
    expect(await paperOf(keeper, await posted(saved))).toMatchObject({
      ...{ status: 'posted', printNumber: 1 },
    });
  });

  it('of a posted one is counted: the original, then each copy by its number, on the record and in the trail; and it says no price and no id', async () => {
    const { giver, world } = here;
    const of = await askedFor([5, 4]);
    await keptBy(of, await employee('IP-K-2', 'فريد كامل'));
    const taker = await employee('IP-P-1', 'هدى ماهر');
    const draft = await begun(
      of,
      [some(of, 1, 4), some(of, 0, 2, { notes: 'علبة مفتوحة' })],
      giver,
      { recipientEmployeeId: taker, notes: 'تسلم على دفعتين' },
    );
    for (const place of [0, 1]) await heldFor(of, place, 5);
    const doc = await posted(draft, MAY_4);
    expect(doc).toMatchObject({ printCount: 0, lastPrintedAt: null });
    const [row, asked, from] = [await issues.stored(doc), await requestStored(of), heard];
    let original = {} as Paper;
    const rooms = await toldBy(async () => {
      original = await paperOf(keeper, doc);
    });
    expect(original).toEqual({
      ...{ number: doc.number, businessDate: '2024-05-04', status: 'posted', printNumber: 1 },
      ...{ materialRequestNumber: of.number, ...parties(doc) },
      recipientName: 'هدى ماهر',
      recipient: {
        ...{ employeeCode: 'IP-P-1', jobTitle: doc.recipient.jobTitle },
        departmentName: doc.recipient.departmentName,
      },
      // As they were written, each with what was noted beside it.
      lines: [
        { ...named(of, 1), qty: 4, notes: null },
        { ...named(of, 0), qty: 2, notes: 'علبة مفتوحة' },
      ],
      notes: 'تسلم على دفعتين',
      ...{ keeperName: 'فريد كامل', postedByName: row.postedByName },
    });
    expect(original.number).toMatch(/^ISS-2024-\d{6}$/);
    expect(original.postedByName).toMatch(/\S/);
    const said = JSON.stringify(original);
    expect(said).not.toMatch(/price|value|cost|total|amount|minor|currency|EGP/i);
    expect(said, 'an id is no one’s to read on paper').not.toMatch(/[0-9a-f]{24}/);
    // Whoever has the record open hears of it; its request does not, for which it changes nothing.
    expect(rooms).toEqual(roomsOf('stockIssue', doc, world.branchAId));
    expect(await requestStored(of)).toEqual(asked);
    expect(heard, 'a print is no event').toBe(from);
    // The count and the instant alone: not the version, nor who last changed it.
    const counted = await issues.stored(doc);
    expect(counted).toEqual({
      ...row,
      ...{ printCount: 1, lastPrintedAt: expect.any(Date) as Date, updatedAt: counted.updatedAt },
    });

    expect(await paperOf(second, doc)).toEqual({ ...original, printNumber: 2 });
    const now = await record(doc);
    expect(now).toMatchObject({ printCount: 2, version: doc.version });
    const last = Date.parse(now.lastPrintedAt ?? '');
    expect(last).toBeGreaterThan(counted.lastPrintedAt?.getTime() ?? Infinity);
    expect(Date.now() - last, 'now, and not when it was posted').toBeLessThan(60_000);
    expect(await prints(doc)).toEqual([printRow(keeper, 1), printRow(second, 2)]);

    // It raised no version: whoever read the issue before it was printed still files its signed copy.
    const copied = answered<Issue>(await issues.fileCopy(giver, doc));
    expect(copied).toMatchObject({ version: doc.version + 1, printCount: 2 });
    expect(await paperOf(keeper, copied)).toEqual({ ...original, printNumber: 3 });
  });

  it('of two or four printed at once one is the original, and each has a number of its own', async () => {
    const of = await inStock(5);
    for (const at of [
      [keeper, second],
      [second, keeper, wide, keeper],
    ]) {
      const doc = await posted(await begun(of, [some(of, 0, 1)]));
      const papers = await Promise.all(at.map((who) => paperOf(who, doc)));
      const numbers = papers.map(({ printNumber }) => printNumber ?? 0);
      expect([...numbers].sort()).toEqual(at.map((_, i) => i + 1));
      // The row of each says the number that its own printer holds.
      const rows = at.map((who, i) => printRow(who, numbers[i] ?? 0));
      expect(await prints(doc)).toHaveLength(at.length);
      expect(await prints(doc)).toEqual(expect.arrayContaining(rows));
      expect(await record(doc)).toMatchObject({ printCount: at.length, version: doc.version });
    }
  });
});

describe('what lands under a print', () => {
  const HOOK = 'stockIssue.print.beforeWrite';

  it('another print, which has the number before it', async () => {
    const of = await inStock(5);
    const doc = await posted(await begun(of, [some(of, 0, 1)]));
    let under = {} as Paper;
    meanwhile(async () => {
      under = await paperOf(second, doc);
    }, HOOK);
    const over = await paperOf(keeper, doc);
    expect([under.printNumber, over.printNumber]).toEqual([1, 2]);
    expect(await prints(doc)).toEqual([printRow(second, 1), printRow(keeper, 2)]);
  });

  it('a posting of goods that come back, and the copy that was signed: the paper says what went out, and all of them land', async () => {
    const { giver } = here;
    const doc = await record(await givenOut([8]));
    const returned = (qty: number) => returns.begun(doc, [back(doc, 0, qty)]);
    const draft = await returned(2);
    meanwhile(() => returns.posted(draft), HOOK);
    const original = await paperOf(keeper, doc);
    expect(original).toMatchObject({ printNumber: 1, lines: [{ qty: 8 }] });
    const now = await record(doc);
    expect(now).toMatchObject({ printCount: 1, lines: [{ returnedQty: 2, returnableQty: 6 }] });

    meanwhile(async () => answered(await issues.fileCopy(giver, now)), HOOK);
    expect(await paperOf(keeper, doc)).toEqual({ ...original, printNumber: 2 });
    // And the other way round: a print holds back no return that is being posted.
    const last = await returned(3);
    meanwhile(() => paperOf(second, doc), 'stockReturn.post.beforeWrite');
    expect((await returns.posted(last)).status).toBe('posted');
    expect(await record(doc)).toMatchObject({
      ...{ printCount: 3, version: now.version + 2, lines: [{ returnedQty: 5 }] },
      ...{ signedCopy: { fileName: expect.any(String) as string } },
    });
  });

  it('its own posting: what was asked of the draft is a preview, and takes no number of the posted one', async () => {
    const of = await inStock(5);
    const draft = await begun(of, [some(of, 0, 4)]);
    let before = {} as Paper;
    meanwhile(async () => {
      before = await paperOf(keeper, draft);
    }, 'stockIssue.post.beforeWrite');
    const doc = await posted(draft);
    expect(before).toMatchObject({ number: null, status: 'draft', printNumber: null });
    expect(await record(doc)).toMatchObject({ printCount: 0, lastPrintedAt: null });
    expect(await paperOf(keeper, doc)).toMatchObject({ number: doc.number, printNumber: 1 });
  });

  it('the end of the files of whoever took the goods, and of whoever keeps the store: the paper is of the issue as its count found it, and names nobody erased', async () => {
    const { giver, world } = here;
    const [keeps, takes] = [
      await employee('IP-K-3', 'سامي فوزي'),
      await employee('IP-P-2', 'منى سمير'),
    ];
    const of = await inStock(5);
    await keptBy(of, keeps);
    const doc = await posted(
      await begun(of, [some(of, 0, 3)], giver, { recipientEmployeeId: takes }),
    );
    const done = await returns.posted(
      await returns.begun(doc, [back(doc, 0, 1)], here.taker, { returnedByEmployeeId: takes }),
    );
    expect(await formOf(keeper, done)).toMatchObject({
      ...{ keeperName: 'سامي فوزي', returnedByName: 'منى سمير' },
    });
    const hr = await person('papers-hr', ['employee.purge'], 'organization');
    meanwhile(async () => {
      for (const id of [takes, keeps]) {
        const file = await EmployeeModel.findById(id).lean().exec();
        const res = await request(world.app)
          .delete(`/api/v1/hr/employees/${id}/purge`)
          .set('Authorization', `Bearer ${hr.token}`)
          .send({ confirmCode: file?.code });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
    }, HOOK);
    expect(await paperOf(keeper, doc)).toMatchObject({ keeperName: GONE, recipientName: GONE });
    expect(await formOf(keeper, done)).toMatchObject({ keeperName: GONE, returnedByName: GONE });
  });

  it('and one that is no longer there, or posted, or where the printer’s key reaches is not found, nor counted', async () => {
    const of = await inStock(5);
    const doc = await posted(await begun(of, [some(of, 0, 1)]));
    // No route does any of this to a posted issue: it is what the count would meet if one ever did.
    const { branchId, status } = await issues.stored(doc);
    const elsewhere = new Types.ObjectId(here.world.branchBId);
    for (const lost of [{ isDeleted: true }, { status: 'cancelled' }, { branchId: elsewhere }]) {
      meanwhile(() => issues.plantIssue(doc, lost), HOOK);
      refused(await print(keeper, doc), 404, 'NOT_FOUND');
      await issues.plantIssue(doc, { isDeleted: false, status, branchId });
    }
    expect(await record(doc)).toMatchObject({ printCount: 0, lastPrintedAt: null });
    expect(await prints(doc)).toEqual([]);
  });
});

describe('who prints a stock issue, and when there is nothing to print', () => {
  it('whoever is refused is told in the plan’s order, and nothing is written of it', async () => {
    const { auditor, company, giver, taker, wh, world } = here;
    const of = await inStock(5);
    const [draft, done, gone] = [
      await begun(of, [some(of, 0, 1)]),
      await posted(await begun(of, [some(of, 0, 2)])),
      answered<Issue>(await issues.letGo(giver, await begun(of))),
    ];
    for (const doc of [draft, done, gone]) {
      await issues.untouched(doc, async () => {
        // The key, before what is sent and before whether there is such an issue.
        for (const who of [giver, auditor, taker]) {
          refused(await print(who, doc), 403, 'FORBIDDEN');
          refused(await print(who, nowhere(), { printNumber: 1 }), 403, 'FORBIDDEN');
        }
        for (const body of [{ printNumber: 1 }, { version: doc.version }]) {
          refused(await print(keeper, doc, body), 400, 'VALIDATION_FAILED', UNKNOWN);
        }
        refused(await print(far, doc), 404, 'NOT_FOUND');
        refused(await print(wide, doc, {}, world.branchBId), 404, 'NOT_FOUND');
        // A department's holder finds what is in their branch, and prints none of it, a preview neither.
        refused(await print(unit, doc), 403, 'FORBIDDEN');
      });
    }
    await issues.untouched(gone, async () => {
      for (const who of [keeper, wide]) refused(await print(who, gone), 422, BLOCKED, NO_PAPER);
    });
    for (const who of [keeper, unit]) refused(await print(who, nowhere()), 404, 'NOT_FOUND');
    // B's is found by neither of A's, whatever their key reaches at home.
    const inB = await askedInB();
    const theirs = await begun(inB, [some(inB, 0, 1)], company, {
      recipientEmployeeId: wh.keeperBId,
    });
    for (const who of [keeper, unit]) refused(await print(who, theirs), 404, 'NOT_FOUND');
    expect(await paperOf(far, theirs)).toMatchObject({ warehouse: { code: inB.warehouse.code } });

    // The record offers it where the route would give it, and says why where it would not.
    const offered = async (who: Person): Promise<string[][]> =>
      Promise.all([draft, done, gone].map(async (doc) => actsOf(await record(doc, who))));
    expect(await offered(keeper)).toEqual([['print:on'], ['print:on'], []]);
    expect(await offered(wide)).toEqual([['print:on'], ['print:on'], []]);
    expect(await offered(unit)).toEqual([['print:outOfReach'], ['print:outOfReach'], []]);
    expect(await offered(auditor)).toEqual([[], [], []]);
    expect(await offered(giver)).toEqual([
      ['edit:on', 'post:on', 'cancel:on'],
      ['signedCopy:on'],
      [],
    ]);
  });
});

describe('a stock return’s form (P6 plan §8)', () => {
  it('of a posted one says what came back, in what state and why, as often as whoever reads it asks, and leaves no trace', async () => {
    const { lister, mate, taker, takerOfB, takerOfUnit, unseeing, world } = here;
    const of = await givenOut([8, 4]);
    const bringer = await employee('IP-P-3', 'هاني نور');
    await keptBy(of, await employee('IP-K-4', 'نادر صبري'));
    const draft = await returns.begun(
      of,
      [
        back(of, 1, 1, { condition: 'damaged', reasonCode: 'defective' }),
        back(of, 0, 3, { reasonCode: 'other', reason: 'مقاس آخر', notes: 'رف 3' }),
      ],
      taker,
      { returnedByEmployeeId: bringer, notes: 'بعد انتهاء المأمورية' },
    );
    const doc = await returns.posted(draft, MAY_4);
    const form: Form = {
      ...{ number: doc.number, businessDate: '2024-05-04', stockIssueNumber: of.number ?? '' },
      ...{ ...parties(of), returnedByName: 'هاني نور' },
      // As they were written; what the store wrote for itself beside a line is not on it.
      lines: [
        {
          ...(named(of, 1) as Form['lines'][number]),
          ...{ qty: 1, condition: 'damaged', reasonCode: 'defective', reason: null },
        },
        {
          ...(named(of, 0) as Form['lines'][number]),
          ...{ qty: 3, condition: 'good', reasonCode: 'other', reason: 'مقاس آخر' },
        },
      ],
      notes: 'بعد انتهاء المأمورية',
      ...{ keeperName: 'نادر صبري', postedByName: (await returns.stored(doc)).postedByName },
    };
    expect(form.number).toMatch(/^RTN-2024-\d{6}$/);
    expect(form.postedByName).toMatch(/\S/);
    const from = heard;
    // Whoever reads it prints it, twice over too: the store's own, a department's, and the company's.
    await returns.untouched(doc, async () => {
      for (const who of [taker, taker, mate, takerOfUnit, lister, keeper, wide]) {
        expect(await formOf(who, doc)).toEqual(form);
      }
      for (const body of [{ version: doc.version }, { printNumber: 1 }]) {
        refused(await returns.print(taker, doc, body), 400, 'VALIDATION_FAILED', UNKNOWN);
      }
      // Whoever writes them and may read none, and whoever reads the issue alone.
      for (const who of [unseeing, second]) {
        refused(await returns.print(who, doc), 403, 'FORBIDDEN');
      }
      refused(await returns.print(takerOfB, doc), 404, 'NOT_FOUND');
      refused(await returns.print(wide, doc, {}, world.branchBId), 404, 'NOT_FOUND');
      refused(await returns.print(taker, nowhere()), 404, 'NOT_FOUND');
    });
    expect(heard).toBe(from);
    const said = JSON.stringify(form);
    expect(said).not.toMatch(/price|value|cost|total|amount|minor|currency|EGP|[0-9a-f]{24}/i);
    for (const [who, acts] of [
      [taker, ['print:on', 'signedCopy:on']],
      [takerOfUnit, ['print:on', 'signedCopy:outOfReach']],
      [lister, ['print:on']],
    ] as const) {
      expect(actsOf(await returns.record(doc, who))).toEqual(acts);
    }
  });

  it('there is none of a draft, nor of one that was let go of', async () => {
    const { lister, taker, takerOfUnit } = here;
    const of = await givenOut([8]);
    const [draft, gone] = [
      await returns.begun(of, [back(of, 0, 2)]),
      answered<returns.Return>(await returns.letGo(taker, await returns.begun(of))),
    ];
    for (const doc of [draft, gone]) {
      await returns.untouched(doc, async () => {
        for (const who of [taker, takerOfUnit, keeper]) {
          refused(await returns.print(who, doc), 422, BLOCKED, NO_PAPER);
        }
      });
      expect(actsOf(await returns.record(doc, lister))).toEqual([]);
    }
  });
});

describe('the names of the day (P6 plan §6.5, §8)', () => {
  it('both papers say what was posted, whatever its goods, its store and its people are called since', async () => {
    const { giver, taker } = here;
    const takes = await employee('IP-P-4', 'ليلى سالم');
    const of = await inStock(9);
    const store = await keptBy(of, await employee('IP-K-5', 'حازم عادل'));
    const gives = (qty: number) =>
      begun(of, [some(of, 0, qty)], giver, { recipientEmployeeId: takes });
    const doc = await posted(await gives(4));
    const done = await returns.posted(
      await returns.begun(doc, [back(doc, 0, 1)], taker, { returnedByEmployeeId: takes }),
    );
    const [paper, form] = [await paperOf(keeper, doc), await formOf(keeper, done)];
    for (const one of [paper, form]) {
      expect(one).toMatchObject({
        ...parties(doc),
        lines: [named(of, 0)],
        keeperName: 'حازم عادل',
      });
    }
    expect([paper.recipientName, form.returnedByName]).toEqual(['ليلى سالم', 'ليلى سالم']);

    const renamed = (ar: string) => ({ ar, en: `${ar} (new)` });
    await change('/items', await issues.itemOf(of), { name: renamed('لاصق') });
    const again = await change('/warehouses', store, {
      ...{ name: renamed('مخزن الدور الثاني'), responsibleEmployeeId: null },
    });
    expect(again.name).toEqual(renamed('مخزن الدور الثاني'));
    await EmployeeModel.updateOne(
      { _id: takes },
      { $set: { 'personal.fullNameAr': 'ليلى سالم عمر' } },
    ).exec();
    expect(await paperOf(keeper, doc)).toEqual({ ...paper, printNumber: 2 });
    expect(await formOf(keeper, done)).toEqual(form);

    // One posted since is of its own day: the store's name by then, whoever took the goods as HR has them, and
    // nobody who keeps the store, which leaves the line for them to be filled in by hand. Its goods are called
    // what the request that it answers calls them.
    const since = await paperOf(keeper, await posted(await gives(2)));
    expect(since).toMatchObject({
      ...{ warehouse: { name: renamed('مخزن الدور الثاني') }, recipientName: 'ليلى سالم عمر' },
      ...{ lines: [named(of, 0)], keeperName: null },
    });
  });
});
