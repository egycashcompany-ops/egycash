// A store's stock returns over real HTTP, real grants and a real database (P6 plan §4.1 to §4.4, §7.1, §7.2,
// §7.7, §12.2; P6.4a): the draft of what comes back of a posted stock issue, who writes one, what it copies and
// what refuses it, its edit and its cancel, its evidence; and that it moves nothing of its issue, of the request
// behind it and of its store, and holds that store alone. The register, what may still come back, what an issue
// says of its returns and the returner's box are `administration-stock-return-reads.spec.ts`'s; the posting is
// `administration-stock-return-postings.spec.ts`'s; all over the same world.
//
// What a mocked spec cannot see: an issue found by the returns' own key, which opens no issue; a returner held
// to the writer's reach as HR has them, but for whoever received the goods; the order in which an act is
// refused, over rows that are really there; and a file that the platform's own routes may change or may not.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
} from '@ecms/contracts';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { administrationStockIssueRepository as issues } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.repository';
import { AdministrationStockReturnModel } from '../../src/modules/administration/warehouses/stock-returns/stock-return.model';
import { administrationStockReturnRepository as returns } from '../../src/modules/administration/warehouses/stock-returns/stock-return.repository';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import {
  administrationApi,
  plantEmployee,
  refusal,
  stockBooks,
  stopAdministration,
} from './helpers/administration-fixtures';
import {
  actsOf,
  answered,
  as,
  heldAfterEach,
  refused,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  plant as plantRequest,
  stored as requestStored,
  trail as requestTrail,
} from './helpers/material-request-world';
import { stored as issueStored, trail as issueTrail } from './helpers/stock-issue-world';
import {
  BASE,
  SHOWN,
  at,
  attach,
  back,
  begun,
  bootStockReturns,
  edit,
  fileAt,
  filesOf,
  givenInB,
  givenOut,
  letGo,
  plantIssue,
  plantReturn,
  post,
  posted,
  record,
  returnsOf,
  stored,
  takeOff,
  trail,
  write,
  type Issue,
  type Return,
  type ReturnWorld,
} from './helpers/stock-return-world';

const STALE = 'STALE_DOCUMENT';
/** An issue that has given nothing out yet, or never will. */
const NOT_POSTED = ['stockIssueId:notPosted'];

let here: ReturnWorld;
const nowhere = () => ({ id: String(new Types.ObjectId()) });
/** All that an answer says of its refusal, but which request it was. */
const told = (res: Answer) => ({ ...refusal(res), requestId: null });

/** That an act left the return as it was: its row and its trail. */
const leaves = async (doc: { id: string }, act: () => Promise<void>): Promise<void> => {
  const read = async () => [await stored(doc), await trail(doc)];
  const before = await read();
  await act();
  expect(await read()).toEqual(before);
};
/** What lies behind a return: its issue, the request of that, what every store holds, and the series. */
const behind = async (of: Issue) => {
  const ofRequest = { id: of.materialRequestId };
  return [
    ...[await issueStored(of), await issueTrail(of)],
    ...[await requestStored(ofRequest), await requestTrail(ofRequest)],
    await stockBooks(),
    await AdministrationCounterModel.find({ key: /^stockReturn:/ })
      .lean()
      .exec(),
  ];
};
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

beforeAll(async () => {
  here = await bootStockReturns('stock-returns');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Whatever a case was about: the stock is what the movements say. Some plant what came back of an issue. */
afterEach(async () => {
  vi.restoreAllMocks();
  await heldAfterEach();
});

it('the seed leaves its series in place, its indexes are built, and its files have their rule', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^stockReturn:/ })).toBe(1);
  expect(hasFileEntityAuthorizer('administration', 'stockReturn')).toBe(true);
  const built = await AdministrationStockReturnModel.collection.indexes();
  expect(built.map(({ name }) => String(name)).sort()).toEqual([
    '_id_',
    'ix_branch_status_created',
    'ix_issue',
    'ix_warehouse_posted',
    'ux_number',
  ]);
});

describe('who writes one, and who reads it (P6 plan §4.1, §4.2; OD-10 A)', () => {
  const routes = (of: { id: string }, doc: Return) => ({
    reads: [
      (who: Person) => as(who).get(BASE),
      (who: Person) => as(who).get(at(doc)),
      (who: Person) => as(who).get(fileAt(doc)),
    ],
    creates: (who: Person) => write(who, of),
    writes: [
      (who: Person) => edit(who, doc, { notes: 'x' }),
      (who: Person) => post(who, doc),
      (who: Person) => letGo(who, doc),
      (who: Person) => attach(who, doc),
      (who: Person) => takeOff(who, doc),
    ],
  });

  it('every route asks its own key before it says whether there is such a return: whoever gives goods out, asks for them or reads takes none back', async () => {
    const { asker, auditor, giver, keeper, lister, taker, takerOfUnit, unseeing } = here;
    const of = await givenOut();
    const doc = answered<Return>(await attach(taker, await begun(of)), 201);
    const { reads, creates, writes } = routes(of, doc);
    const unknown = routes(nowhere(), { ...doc, ...nowhere() });
    await leaves(doc, async () => {
      for (const one of [creates, unknown.creates, ...writes, ...unknown.writes]) {
        for (const who of [lister, giver, auditor, asker, keeper]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      for (const one of [...reads, ...unknown.reads]) {
        for (const who of [unseeing, giver, auditor, asker, keeper]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      expect((await as({ ...taker, token: 'none' }).get(BASE)).status).toBe(401);
      expect(actsOf(await record(doc))).toEqual(['edit:on', 'post:on', 'cancel:on']);
      expect(actsOf(await record(doc, lister))).toEqual([]);
      // A department's holder finds what is in their branch, and their key writes in none.
      for (const one of [creates, ...writes]) refused(await one(takerOfUnit), 403, 'FORBIDDEN');
      expect(actsOf(await record(doc, takerOfUnit))).toEqual([
        'edit:outOfReach',
        'post:outOfReach',
        'cancel:outOfReach',
      ]);
    });
    expect(await returnsOf(of)).toBe(1);
  });

  it('is its issue’s store, whose keeper need open no issue, and one of another branch is none', async () => {
    const { taker, takerOfAll, takerOfB, world } = here;
    const of = await givenOut();
    refused(await as(taker).get(`/stock-issues/${of.id}`), 403, 'FORBIDDEN');
    const doc = answered<Return>(await attach(taker, await begun(of, [back(of, 0, 2)])), 201);
    expect(doc.branchId).toBe(world.branchAId);

    const out = await write(takerOfB, of, [back(of, 0, 99)]);
    refused(out, 404, 'NOT_FOUND');
    expect(told(out)).toEqual(told(await write(takerOfB, nowhere())));
    await leaves(doc, async () => {
      for (const res of [
        await as(takerOfB).get(at(doc)),
        await as(takerOfB).get(fileAt(doc)),
        await edit(takerOfB, doc, { notes: 'x' }),
        await letGo(takerOfB, doc),
        await attach(takerOfB, doc),
        await takeOff(takerOfB, doc),
        // Nor under the top bar's other branch, to whoever writes for the company.
        await as(takerOfAll, world.branchBId).get(at(doc)),
        await edit(takerOfAll, doc, { notes: 'x' }, world.branchBId),
        await letGo(takerOfAll, doc, world.branchBId),
      ]) {
        refused(res, 404, 'NOT_FOUND');
      }
      refused(await write(takerOfAll, of, [], {}, world.branchBId), 404, 'NOT_FOUND');
    });
    answered(await edit(takerOfAll, doc, { notes: 'x' }, world.branchAId));
    const inB = await givenInB();
    expect((await begun(inB, [back(inB, 0, 1)], takerOfAll)).branchId).toBe(world.branchBId);
  });

  it('a writer who may not open returns is answered with no body, and writes on what another began', async () => {
    const { taker, unseeing } = here;
    const of = await givenOut();
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(unseeing, of, [back(of, 0, 3)]));
    const row = await AdministrationStockReturnModel.findOne({
      stockIssueId: new Types.ObjectId(of.id),
    })
      .lean()
      .exec();
    const doc = { id: String(row?._id) };
    written(await edit(unseeing, { ...doc, version: 0 }, { notes: 'x' }));
    written(await attach(unseeing, { ...doc, version: 1 }));
    written(await takeOff(unseeing, await record(doc)));
    written(await letGo(unseeing, { ...doc, version: 3 }));
    expect(await stored(doc)).toMatchObject({ status: 'cancelled', notes: 'x', attachments: [] });

    const other = await begun(of);
    written(await edit(unseeing, other, { notes: 'y' }));
    expect(await record(other)).toMatchObject({ notes: 'y', createdByUserId: taker.id });
  });
});

describe('a draft of what comes back (P6 plan §4.2, §6.3, §6.6, §7.7)', () => {
  it('is its issue’s store, department, items and units, in the order its lines were sent, and moves nothing of that issue, of its request or of the store', async () => {
    const { asker, lister, taker, wh, world } = here;
    const of = await givenOut([5, 4, 3]);
    const from = await behind(of);
    const doc = await begun(
      of,
      [
        back(of, 2, 1, {
          ...{ condition: 'damaged', reasonCode: 'other' },
          ...{ reason: ' وصل مكسورًا ', notes: ' كرتونة واحدة ' },
        }),
        back(of, 0, 5),
      ],
      taker,
      { notes: ' أعاده السائق ' },
    );
    expect(await behind(of)).toEqual(from);

    const inA = { ar: 'فرع أ', en: 'Branch A' };
    const { departmentName } = of;
    expect(departmentName).not.toBeNull();
    const named = (place: number) => {
      const { lineId, itemId, itemCode, itemName, unitId, unitName } = of.lines[place] ?? {};
      return { issueLineId: lineId, itemId, itemCode, itemName, unitId, unitName, unitNow: null };
    };
    expect(doc).toEqual({
      ...{ id: doc.id, number: null, status: 'draft', version: 0 },
      warehouse: of.warehouse,
      ...{ branchId: world.branchAId, branchName: inA },
      ...{ stockIssueId: of.id, stockIssueNumber: of.number },
      ...{ departmentId: wh.departmentAId, departmentName },
      ...{ returnedByEmployeeId: asker.employeeId, returnedByName: 'موظف asker' },
      ...{ hasDamaged: true, lineCount: 2 },
      ...{ postedAt: null, businessDate: null, postedByUserId: null },
      ...{ createdByUserId: taker.id, createdAt: (await stored(doc)).createdAt.toISOString() },
      ...{ cancelledAt: null, cancelledByUserId: null },
      notes: 'أعاده السائق',
      returnedBy: {
        employeeCode: (await stored(doc)).returnedBy.employeeCode,
        jobTitle: null,
        departmentId: wh.departmentAId,
        departmentName,
      },
      lines: [
        {
          ...{ lineId: expect.any(String) as string, ...named(2) },
          ...{ qty: 1, condition: 'damaged', reasonCode: 'other' },
          ...{ reason: 'وصل مكسورًا', notes: 'كرتونة واحدة', returnableQty: 3 },
        },
        {
          ...{ lineId: expect.any(String) as string, ...named(0) },
          ...{ qty: 5, condition: 'good', reasonCode: 'surplus' },
          ...{ reason: null, notes: null, returnableQty: 5 },
        },
      ],
      attachments: [],
      availableActions: ['edit', 'post', 'cancel'].map((key) => ({
        ...{ key, permission: 'administrationStockReturn.create', enabled: true, reason: null },
      })),
    });
    // Whoever reads the returns alone is told all of it, and offered nothing.
    expect(await record(doc, lister)).toEqual({ ...doc, availableActions: [] });
    const [row, ...more] = await trail(doc);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      action: 'create',
      actor: { userId: new Types.ObjectId(taker.id) },
    });
  });

  it('may hold no line, and takes ‘other’ before its words are written, which its posting will ask for', async () => {
    const of = await givenOut();
    expect(await begun(of)).toMatchObject({
      lines: [],
      lineCount: 0,
      notes: null,
      hasDamaged: false,
    });
    const doc = await begun(of, [back(of, 0, 1, { reasonCode: 'other' })]);
    expect(doc.lines).toMatchObject([{ reasonCode: 'other', reason: null }]);
  });

  it('is brought by anybody its writer’s key reaches, one who has left among them, and by whoever received the goods, wherever they work', async () => {
    const { neighbour, taker, takerOfAll, wh, world } = here;
    const of = await givenOut();
    const doc = await begun(of, [], taker, { returnedByEmployeeId: neighbour.employeeId });
    expect(doc).toMatchObject({ returnedByName: 'موظف neighbour' });
    // B's worker: to A's taker they are nobody, and the company's may name them.
    const ofB = { returnedByEmployeeId: wh.keeperBId };
    refused(await write(taker, of, [], ofB), 404, 'NOT_FOUND');
    refused(await edit(taker, doc, ofB), 404, 'NOT_FOUND');
    const brought = await begun(of, [], takerOfAll, ofB);
    // Named again by A's taker, they stand: another keeper chose them within their own reach.
    expect(answered<Return>(await edit(taker, brought, { ...ofB, notes: 'x' }))).toMatchObject({
      ...{ ...ofB, returnedByName: brought.returnedByName, notes: 'x' },
    });
    // The goods went to them: they are who brings them back, at a create and at an edit.
    const received = await givenOut([5], { recipientEmployeeId: neighbour.employeeId });
    await plantIssue(received, { recipientEmployeeId: new Types.ObjectId(wh.keeperBId) });
    expect(await begun(received, [], taker, ofB)).toMatchObject(ofB);
    answered(await edit(taker, await begun(received), ofB));

    // Nobody is held to work here still: what they had comes back all the same (OD-44 A).
    const left = { returnedByEmployeeId: wh.leaverAId };
    expect(await begun(of, [], taker, left)).toMatchObject(left);
    const id = await plantEmployee(
      ...(['RTN-L1', 'منى سمير', world.branchAId, wh.departmentAId, 'active'] as const),
    );
    const hers = await begun(of, [], taker, { returnedByEmployeeId: id });
    await EmployeeModel.updateOne({ _id: id }, { $set: { status: 'exited' } });
    const again = { returnedByEmployeeId: id, notes: 'x' };
    expect(answered<Return>(await edit(taker, hers, again))).toMatchObject({
      ...again,
      returnedByName: 'منى سمير',
    });
  });

  it('tells the unit its item is counted in now, once that is another', async () => {
    const { box } = here;
    const of = await givenOut();
    const doc = await begun(of, [back(of, 0, 1)]);
    expect(doc.lines[0]?.unitNow).toBeNull();
    // Past the routes: a request that is not over holds its items' units.
    await AdministrationItemModel.collection.updateOne(
      { _id: new Types.ObjectId(of.lines[0]?.itemId) },
      { $set: { unitId: new Types.ObjectId(box.id) } },
    );
    const now = await record(doc);
    expect(now.lines[0]?.unitNow).toMatchObject({ unitId: box.id });
    expect(now.lines[0]?.unitId).toBe(of.lines[0]?.unitId);
  });
});

describe('what refuses a draft, and in what order (P6 plan §4.2, §4.4)', () => {
  it('its body, its issue, whether that was posted, its returner, and then every line at once', async () => {
    const { taker } = here;
    const of = await givenOut([5, 4, 3]);
    await plantIssue(of, { 'lines.2.returnedQty': 2 });
    const unknown = String(new Types.ObjectId());
    const wrong = [
      back(of, 0, 6),
      back(of, 1, 4),
      back(of, 1, 1),
      back(of, 0, 1, { issueLineId: unknown }),
      back(of, 2, 2),
    ];
    const why = [
      'lines.0.qty:qtyTooLarge:5',
      'lines.2.issueLineId:duplicateLine',
      'lines.3.issueLineId:unknownLine',
      'lines.4.qty:qtyTooLarge:1',
    ];
    const nobody = { returnedByEmployeeId: unknown };
    const doc = await begun(of);
    const attempts = [
      (lines: typeof wrong, over: Record<string, unknown> = {}) => write(taker, of, lines, over),
      (lines: typeof wrong, over: Record<string, unknown> = {}) =>
        edit(taker, doc, { lines, ...over }),
    ];
    await leaves(doc, async () => {
      for (const bad of [{ itemId: unknown }, { qty: 0 }, { qty: 1.5 }, { condition: 'new' }]) {
        const res = await write(taker, nowhere(), [back(of, 0, 1, bad)]);
        expect(res.status, JSON.stringify(bad)).toBe(400);
      }
      // A return is its issue's for good: an edit that names one is refused, and not passed over.
      expect((await edit(taker, doc, { stockIssueId: of.id })).status).toBe(400);
      refused(await write(taker, nowhere(), wrong, nobody), 404, 'NOT_FOUND');
      for (const attempt of attempts) {
        refused(await attempt(wrong), 422, BLOCKED, why);
        refused(await attempt(wrong, nobody), 404, 'NOT_FOUND');
      }
      // Nothing comes back of one that gave nothing out, whoever brings it and whatever it names.
      for (const status of ['draft', 'cancelled'] as const) {
        await plantIssue(of, { status });
        refused(await write(taker, of, wrong, nobody), 422, BLOCKED, NOT_POSTED);
        refused(await write(taker, of), 422, BLOCKED, NOT_POSTED);
      }
      await plantIssue(of, { status: 'posted' });
    });
    expect(await returnsOf(of)).toBe(1);
  });

  it('holds nothing of its issue: two may bring back all of a line, and each is judged by what may still come when its lines are saved', async () => {
    const { mate, taker } = here;
    const of = await givenOut([5, 2]);
    const first = await begun(of, [back(of, 0, 5)]);
    const other = await begun(of, [back(of, 0, 3)], mate);
    expect((await record(first)).lines).toMatchObject([{ qty: 5, returnableQty: 5 }]);

    await posted(other);
    expect((await record(first)).lines).toMatchObject([{ qty: 5, returnableQty: 2 }]);
    // Its lines are judged when they are sent: a save about anything else is not.
    const noted = answered<Return>(await edit(taker, first, { notes: 'x' }));
    refused(await edit(taker, noted, { lines: [back(of, 0, 3)] }), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:2',
    ]);
    answered(await edit(taker, noted, { lines: [back(of, 0, 2)] }));

    // All of its first line has come back: a draft is written of the other, and names none of that one.
    await plantIssue(of, { 'lines.0.returnedQty': 5 });
    refused(await write(taker, of, [back(of, 1, 1), back(of, 0, 1)]), 422, BLOCKED, [
      'lines.1.qty:qtyTooLarge:0',
    ]);
    expect((await begun(of, [back(of, 1, 1)])).lines).toMatchObject([{ qty: 1, returnableQty: 2 }]);
  });
});

describe('a draft changed (P6 plan §4.2)', () => {
  it('under its version: a field left out is kept, null clears it, a line sent again keeps its id, and its store is copied afresh', async () => {
    const { mate, neighbour, taker } = here;
    const of = await givenOut([5, 4, 3]);
    const created = await begun(of, [back(of, 0, 2), back(of, 1, 1)], taker, { notes: 'أولى' });
    const [one, two] = created.lines;
    const store = { ar: 'المخزن بعد نقله', en: 'The store, moved' };
    answered(
      await administrationApi(here.world.app, here.world.adminToken).patch(
        `/warehouses/${of.warehouse.warehouseId}`,
        { version: 0, name: store },
      ),
    );
    const noted = answered<Return>(await edit(mate, created, { notes: 'ثانية' }));
    expect(noted).toMatchObject({ version: 1, notes: 'ثانية', returnedByName: 'موظف asker' });
    expect(noted.warehouse.name).toEqual(store);
    expect(noted.lines).toEqual(created.lines);

    const relined = answered<Return>(
      await edit(taker, noted, {
        returnedByEmployeeId: neighbour.employeeId,
        lines: [
          back(of, 2, 3),
          back(of, 0, 4, { condition: 'damaged', reasonCode: 'defective', notes: 'كلها' }),
        ],
      }),
    );
    expect(relined).toMatchObject({
      ...{ notes: 'ثانية', returnedByName: 'موظف neighbour', lineCount: 2, hasDamaged: true },
    });
    expect(
      relined.lines.map(({ issueLineId, qty, condition, reasonCode, notes }) => [
        ...[issueLineId, qty, condition, reasonCode, notes],
      ]),
    ).toEqual([
      [of.lines[2]?.lineId, 3, 'good', 'surplus', null],
      [of.lines[0]?.lineId, 4, 'damaged', 'defective', 'كلها'],
    ]);
    expect(relined.lines[1]?.lineId).toBe(one?.lineId);
    expect([one?.lineId, two?.lineId]).not.toContain(relined.lines[0]?.lineId);

    const emptied = answered<Return>(await edit(taker, relined, { notes: null, lines: [] }));
    expect(emptied).toMatchObject({ notes: null, lines: [], version: 3, hasDamaged: false });
    // One row for each act, and none for a save that changed no fact.
    answered(await edit(taker, emptied, { notes: null }));
    expect((await trail(created)).map(({ action }) => action)).toEqual([
      ...['create', 'update', 'update', 'update'],
    ]);
  });

  it('is refused by whether it is found, the reach, the status, the version, and then by its issue', async () => {
    const { taker, takerOfB, takerOfUnit } = here;
    const of = await givenOut([5]);
    const doc = await begun(of);
    const stale = { ...doc, version: 7 };
    const wrong = { lines: [back(of, 0, 6)] };
    await leaves(doc, async () => {
      refused(await edit(taker, { ...stale, ...nowhere() }, wrong), 404, 'NOT_FOUND');
      refused(await edit(takerOfB, stale, wrong), 404, 'NOT_FOUND');
      refused(await edit(takerOfUnit, stale, wrong), 403, 'FORBIDDEN');
      refused(await edit(taker, stale, wrong), 409, STALE);
      refused(await edit(taker, doc, wrong), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:5']);
    });
    answered(await edit(taker, doc, { notes: 'x' }));
    refused(await edit(taker, doc, { notes: 'y' }), 409, STALE);
    refused(await letGo(taker, doc), 409, STALE);
    // Once it has ended the status is said first, whatever the version and the lines.
    answered(await letGo(taker, { ...doc, version: 1 }));
    refused(await edit(taker, stale, wrong), 422, NOT_IN_STATUS, ['status:cancelled']);
  });

  it('that another act overtook is refused by what the return became', async () => {
    const { mate, taker } = here;
    const of = await givenOut([5]);
    const doc = await begun(of);
    overtaken('updateById', async () => answered(await edit(mate, doc, { notes: 'x' })));
    refused(await edit(taker, doc, { notes: 'y' }), 409, STALE);
    const noted = await record(doc);
    overtaken('moveStatus', async () => answered(await edit(mate, noted, { notes: 'z' })));
    refused(await letGo(taker, noted), 409, STALE);
    const last = await record(doc);
    overtaken('updateById', async () => answered(await letGo(mate, last)));
    refused(await edit(taker, last, { notes: 'y' }), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(await stored(doc)).toMatchObject({ status: 'cancelled', notes: 'z' });
  });

  it('that was posted while its lines were being judged says that, and not that it brought back its own goods', async () => {
    const { taker } = here;
    const of = await givenOut([5]);
    const doc = await begun(of, [back(of, 0, 5)]);
    const reads = issues.findById.bind(issues);
    vi.spyOn(issues, 'findById').mockImplementationOnce(async (...asked) => {
      await posted(doc);
      return reads(...asked);
    });
    refused(await edit(taker, doc, { lines: [back(of, 0, 5)] }), 422, NOT_IN_STATUS, [
      'status:posted',
    ]);
  });
});

it('a cancel ends a draft for good, by anybody who writes in its store’s branch, and nothing is written on one that has ended', async () => {
  const { mate, taker } = here;
  const of = await givenOut([5]);
  const from = await behind(of);
  const doc = await begun(of, [back(of, 0, 2)]);
  // It asks no reason, and takes none.
  expect((await as(mate).post(`${at(doc)}/cancel`, { version: 0, reason: 'x' })).status).toBe(400);
  const ended = answered<Return>(await letGo(mate, doc));
  expect(ended).toMatchObject({
    ...{ status: 'cancelled', number: null, version: 1, cancelledByUserId: mate.id },
    availableActions: [],
  });
  expect(ended.lines[0]).toMatchObject({ qty: 2, returnableQty: null, unitNow: null });
  expect((await trail(doc)).map(({ action }) => action)).toEqual(['create', 'cancel']);
  expect(await behind(of)).toEqual(from);

  const brought = await begun(of, [back(of, 0, 2)]);
  const done = await posted(brought);
  expect(done.lines[0]).toMatchObject({ qty: 2, returnableQty: null, unitNow: null });
  for (const one of [ended, done]) {
    await leaves(one, async () => {
      for (const version of [0, 1, 9]) {
        for (const res of [
          await edit(taker, { ...one, version }, { notes: 'x' }),
          await letGo(taker, { ...one, version }),
          await attach(taker, { ...one, version }),
          await takeOff(taker, { ...one, version }),
        ]) {
          refused(res, 422, NOT_IN_STATUS, [`status:${one.status}`]);
        }
      }
    });
  }
  // The issue is as it was but for what came back, and another draft of it may begin.
  await begun(of, [back(of, 0, 3)]);
});

describe('what a draft does to its store (P6 plan §4.4, §7.3; OD-70 B)', () => {
  const retire = (of: Issue) =>
    administrationApi(here.world.app, here.world.adminToken).patch(
      `/warehouses/${of.warehouse.warehouseId}`,
      { version: 0, isActive: false },
    );
  const held = (res: Answer) => {
    refused(res, 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', ['isActive:openDocument']);
  };

  it('holds it in service till it ends, and is written all the same in one that has retired', async () => {
    const { taker } = here;
    const of = await givenOut([5]);
    // The request that asked for the goods holds the store too, until it is over.
    await plantRequest({ id: of.materialRequestId }, { status: 'closed' });
    const doc = await begun(of, [back(of, 0, 2)]);
    held(await retire(of));
    answered(await letGo(taker, doc));
    answered(await retire(of));

    // What went out may come back: the store is asked whether it takes it by the posting alone.
    const late = await begun(of, [back(of, 0, 2)]);
    const written = answered<Return>(await edit(taker, late, { lines: [back(of, 0, 3)] }));
    refused(await post(taker, written), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
      'warehouseId:inactive',
    ]);
  });
});

describe('its evidence (P6 plan §4.3)', () => {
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
  const label = `${ADMINISTRATION_EVIDENCE_FILE_CATEGORY}:${SHOWN}`;

  it('is filed under a draft by its version, read by whoever reads the record, and taken off', async () => {
    const { lister, mate, taker } = here;
    const doc = await begun(await givenOut());
    const filed = answered<Return>(await attach(taker, doc), 201);
    expect(filed.version).toBe(1);
    expect(filed.attachments).toEqual([
      {
        attachmentId: expect.any(String) as string,
        categoryKey: ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
        ...{ label: SHOWN, fileName: `${SHOWN}.pdf`, mime: 'application/pdf' },
        size: expect.any(Number) as number,
        addedByUserId: taker.id,
        addedAt: expect.any(String) as string,
        scanStatus: 'unscanned',
      },
    ]);
    expect((await filesOf(doc)).map(({ entityRef }) => entityRef)).toEqual([
      { moduleId: 'administration', entityType: 'stockReturn', entityId: doc.id },
    ]);
    const bytes = await as(lister).get(fileAt(filed)).buffer(true);
    expect([bytes.status, bytes.headers['cache-control']]).toEqual([200, 'private, no-store']);
    refused(await attach(taker, doc), 409, STALE);
    refused(await takeOff(taker, { ...filed, version: 0 }), 409, STALE);
    const none = answered<Return>(await takeOff(mate, filed));
    expect(none).toMatchObject({ version: 2, attachments: [] });
    refused(await as(lister).get(fileAt(filed)), 404, 'NOT_FOUND');
    refused(await takeOff(taker, { ...filed, version: 2 }), 404, 'NOT_FOUND');
    expect((await trail(doc)).slice(1)).toMatchObject([
      {
        ...{ action: 'update', actor: { userId: new Types.ObjectId(taker.id) } },
        changes: [{ field: 'attachment', old: null, new: label }],
      },
      {
        ...{ action: 'update', actor: { userId: new Types.ObjectId(mate.id) } },
        changes: [{ field: 'attachment', old: label, new: null }],
      },
    ]);
  });

  it('is a PDF or a picture, twenty and no more, and nothing is kept of the one refused', async () => {
    const { taker } = here;
    const doc = await begun(await givenOut());
    const sheet = { buffer: Buffer.from('a,b'), filename: 'x.csv', contentType: 'text/csv' };
    refused(await attach(taker, doc, sheet), 422, 'FILE_TYPE_NOT_ALLOWED');
    const entry = (i: number) => ({
      ...{ attachmentId: new Types.ObjectId(), fileId: new Types.ObjectId() },
      categoryKey: ADMINISTRATION_EVIDENCE_FILE_CATEGORY,
      ...{ label: `ورقة ${String(i)}`, fileName: `${String(i)}.pdf`, mime: 'application/pdf' },
      ...{ size: 1, addedByUserId: new Types.ObjectId(taker.id), addedAt: new Date() },
    });
    const most = ADMINISTRATION_MAX_LIST_ATTACHMENTS;
    const holds = (files: number) =>
      plantReturn(doc, { attachments: Array.from({ length: files }, (_, i) => entry(i)) });
    const isFull = (res: Answer) => {
      refused(res, 422, 'ADMINISTRATION_ATTACHMENT_LIMIT', ['attachments:limit']);
    };
    await holds(most - 1);
    const full = answered<Return>(await attach(taker, doc), 201);
    expect(full.attachments).toHaveLength(most);
    isFull(await attach(taker, full));
    expect(await filesOf(doc)).toHaveLength(1);
    // As a write that counted no version: the link holds the list to its bound too.
    await holds(0);
    overtaken('pushAttachment', () => holds(most));
    isFull(await attach(taker, full));
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([false, true]);
  });

  it('is what the return rests on: once it has ended, no route of the platform changes it', async () => {
    const { lister, taker, takerOfAll } = here;
    const [ofA, ofB] = [await givenOut(), await givenInB()];
    const filed = answered<Return>(await attach(taker, await begun(ofA)), 201);
    const other = answered<Return>(await attach(takerOfAll, await begun(ofB, [], takerOfAll)), 201);
    const fileOf = async (doc: { id: string }) => (await filesOf(doc))[0]?._id;
    refused(await platform(taker, await fileOf(other)).read(), 404, 'NOT_FOUND');
    const file = platform(taker, await fileOf(filed));
    expect((await file.read()).status).toBe(200);
    expect((await file.replace()).status, 'a draft’s may still be replaced').toBe(201);

    const kept = answered<Return>(await attach(taker, filed), 201);
    const evidence = platform(taker, (await filesOf(kept)).at(-1)?._id);
    const ended = answered<Return>(await letGo(taker, kept));
    for (const one of ['replace', 'archive', 'delete'] as const) {
      refused(await evidence[one](), 403, 'FORBIDDEN');
    }
    expect((await filesOf(kept)).at(-1)).toMatchObject({ isDeleted: false, status: 'active' });
    expect((await as(lister).get(fileAt(ended, 1))).status).toBe(200);
  });

  it('that another act overtook is not filed, and the upload is taken back', async () => {
    const { mate, taker } = here;
    const of = await givenOut();
    const withdrawn = async (doc: Return): Promise<void> => {
      expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
      expect((await record(doc)).attachments).toEqual([]);
    };
    const [ends, edited] = [await begun(of), await begun(of)];
    overtaken('pushAttachment', async () => answered(await letGo(mate, ends)));
    refused(await attach(taker, ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    await withdrawn(ends);
    overtaken('pushAttachment', async () => answered(await edit(mate, edited, { notes: 'x' })));
    refused(await attach(taker, edited), 409, STALE);
    await withdrawn(edited);
  });
});
