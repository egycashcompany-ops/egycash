// The posting of a stock return, over real HTTP, real grants and a real database (P6 plan §4.2, §4.4, §7.7,
// §10, §12.2; P6.4b; ADR-050): the goods back in the store that gave them out, the damaged with the sound;
// what its issue says came back; the request behind it, which hears of it and is not touched; whom it is
// refused, and why; and what each posting leaves: its names, its row, its signals and its event. Two acts at
// once are `administration-stock-return-races.spec.ts`'s, over the same world.
//
// What a mocked spec cannot see: a return, its issue and the ledger written together or not at all; and an
// attempt that the database undoes and that is run again.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdministrationEvents, type EventEnvelope } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { administrationStockMovementRepository as ledger } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { administrationStockIssueRepository as issues } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.repository';
import { administrationStockReturnRepository as returns } from '../../src/modules/administration/warehouses/stock-returns/stock-return.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import {
  administrationApi,
  plantEmployee,
  stopAdministration,
} from './helpers/administration-fixtures';
import { movementsOf } from './helpers/goods-receipt-world';
import { roomsOf, toldBy } from './helpers/order-closing-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  stored as requestStored,
  trail as requestTrail,
} from './helpers/material-request-world';
import { answered, as, person, refused, type Person } from './helpers/stock-adjustment-world';
import {
  record as issueRecord,
  stored as issueStored,
  trail as issueTrail,
} from './helpers/stock-issue-world';
import {
  CREATE,
  VIEW,
  at,
  attach,
  back,
  begun,
  bootStockReturns,
  edit,
  givenInB,
  givenOut,
  heldBy,
  numbersGiven,
  onHandOf,
  plantReturn,
  post,
  posted,
  record,
  returnsHeldAfterEach,
  stored,
  trail,
  untouched,
  type Issue,
  type Return,
  type ReturnWorld,
} from './helpers/stock-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
const heard: EventEnvelope[] = [];
beforeAll(async () => {
  here = await bootStockReturns('return-postings');
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `stock-return-postings-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await returnsHeldAfterEach();
});
afterAll(async () => {
  await stopAdministration();
}, 60_000);

const requestOf = ({ materialRequestId }: Issue) => ({ id: materialRequestId });
/** What came into the store by a return, in the order that the ledger wrote it. */
const cameIn = async (doc: { id: string }): Promise<unknown[]> =>
  (await movementsOf(doc)).map(({ kind, direction, itemId, qty, reasonCode, reason }) => [
    ...[kind, direction, String(itemId), qty, reasonCode, reason],
  ]);
/** The item that stands at `place` of an issue, written past the routes: one that has moved keeps its kind. */
const plantItem = async (of: Issue, place: number, set: object): Promise<void> => {
  await AdministrationItemModel.updateOne(
    { _id: of.lines[place]?.itemId ?? '' },
    { $set: set },
  ).exec();
};

describe('what a posted return does (P6 plan §7.7)', () => {
  it('goods come back to their store, the damaged with the sound, and their issue says so: all that one posting leaves', async () => {
    const { asker, taker, wh, world } = here;
    const keeperId = await plantEmployee(
      ...(['RTN-K1', 'نبيل حسن', world.branchAId, wh.departmentAId, 'active'] as const),
    );
    const of = await givenOut([5, 4, 3]);
    await AdministrationWarehouseModel.updateOne(
      { _id: of.warehouse.warehouseId },
      { $set: { responsibleEmployeeId: new Types.ObjectId(keeperId) } },
    ).exec();
    // Two of the first were there already; the others the store holds none of.
    await heldBy(of, 0, 2);
    const filed = answered<Return>(
      await attach(
        taker,
        await begun(of, [
          back(of, 1, 1, { condition: 'damaged', reasonCode: 'defective' }),
          back(of, 0, 3, { reasonCode: 'other', reason: 'انتهى المشروع', notes: 'رف 3' }),
        ]),
      ),
      201,
    );
    const [from, given, asItWent, said, asked] = [
      heard.length,
      await numbersGiven(),
      await issueStored(of),
      await issueTrail(of),
      [await requestStored(requestOf(of)), await requestTrail(requestOf(of))],
    ];
    let doc = filed;
    const rooms = await toldBy(async () => {
      doc = await posted(filed);
    });

    // The record: what it was, now posted, and with nothing left to do but its form and the signed copy.
    expect(doc).toEqual({
      ...filed,
      ...{ status: 'posted', version: filed.version + 1 },
      availableActions: [
        { key: 'print', permission: VIEW, enabled: true, reason: null },
        { key: 'signedCopy', permission: CREATE, enabled: true, reason: null },
      ],
      number: expect.stringMatching(/^RTN-\d{4}-\d{6}$/) as string,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      ...{ postedAt: expect.any(String) as string, postedByUserId: taker.id },
      lines: filed.lines.map((line) => ({ ...line, returnableQty: null })),
    });
    expect(await record(doc)).toEqual(doc);
    expect(doc.number?.slice(4, 8), 'its year is its day’s').toBe(doc.businessDate?.slice(0, 4));
    expect(await numbersGiven()).toBe(given + 1);
    // The names of that day, which the paper prints and no record says.
    const row = await stored(doc);
    expect([row.postedByName, String(row.keeperEmployeeId), row.keeperName]).toEqual([
      ...[expect.stringMatching(/\S/), keeperId, 'نبيل حسن'],
    ]);
    expect(JSON.stringify(doc)).not.toContain('نبيل');

    // The stock: both conditions, as two movements of the store, in the ledger's one order, which is by item;
    // the third line is asked nothing.
    const [paper, pens, clips] = of.lines;
    expect(await cameIn(doc)).toEqual([
      ['issueReturn', 'in', paper?.itemId, 3, 'other', 'انتهى المشروع'],
      ['issueReturn', 'in', pens?.itemId, 1, 'defective', null],
    ]);
    expect(await Promise.all([0, 1, 2].map((place) => onHandOf(of, place)))).toEqual([5, 1, 0]);
    expect(clips?.qty).toBe(3);

    // Its issue says what came back of each line, and is as it was in all else.
    const now = await issueStored(of);
    expect(now).toEqual({
      ...asItWent,
      ...{ __v: asItWent.__v + 1, updatedAt: now.updatedAt, updatedBy: row.updatedBy },
      lines: asItWent.lines.map((line, i) => ({ ...line, returnedQty: [3, 1, 0][i] })),
    });
    expect((await issueRecord(of)).returns).toEqual([
      {
        ...{ id: null, opens: false, number: doc.number },
        ...{ day: doc.businessDate, hasDamaged: true },
      },
    ]);
    // Its own trail says nothing, for nothing was done to it; and the request that the goods were given on is
    // neither read nor written: what it was given, it was given.
    expect(await issueTrail(of)).toEqual(said);
    expect([await requestStored(requestOf(of)), await requestTrail(requestOf(of))]).toEqual(asked);

    const last = (await trail(doc)).at(-1);
    expect([last?.action, String(last?.actor.userId)]).toEqual(['return', taker.id]);
    const summed = (place: number, over: object) => ({
      ...{ issueLineId: of.lines[place]?.lineId, itemCode: of.lines[place]?.itemCode },
      ...{ reason: null, ...over },
    });
    expect(last?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: doc.number },
      { field: 'warehouse', old: null, new: of.warehouse.code },
      { field: 'stockIssue', old: null, new: of.number },
      { field: 'returnedByEmployeeId', old: null, new: asker.employeeId },
      {
        field: 'lines',
        old: null,
        new: [
          summed(1, { qty: 1, condition: 'damaged', reasonCode: 'defective' }),
          summed(0, {
            ...{ qty: 3, condition: 'good', reasonCode: 'other', reason: 'انتهى المشروع' },
          }),
        ],
      },
    ]);
    const inA = world.branchAId;
    expect(rooms).toEqual([
      ...roomsOf('stockReturn', doc, inA),
      ...roomsOf('stock', { id: inA }, inA),
      ...roomsOf('stockIssue', of, inA),
      ...roomsOf('materialRequest', requestOf(of), inA),
    ]);
    expect(heard.slice(from).map(({ name, payload }) => ({ name, payload }))).toEqual([
      {
        name: 'administration.stockReturn.posted',
        payload: {
          ...{ stockReturnId: doc.id, number: doc.number, branchId: inA, lineCount: 2 },
          ...{ warehouseId: of.warehouse.warehouseId, stockIssueId: of.id },
          ...{ departmentId: asker.departmentId, recipientDepartmentId: asker.departmentId },
          at: doc.postedAt,
        },
      },
    ]);
  });

  it('a request that closed as its goods went out stays closed, and another department’s recipient is said beside the one that asked', async () => {
    const { neighbour, takerOfB, wh } = here;
    const of = await givenOut([5], { recipientEmployeeId: neighbour.employeeId });
    const before = await requestStored(requestOf(of));
    expect(before.status).toBe('closed');
    const from = heard.length;
    const doc = await posted(await begun(of, [back(of, 0, 5)]));
    expect(await requestStored(requestOf(of))).toEqual(before);
    expect(heard.slice(from).map(({ payload }) => payload)).toMatchObject([
      { departmentId: doc.departmentId, recipientDepartmentId: neighbour.departmentId },
    ]);
    // All of it came back: nothing is left for another.
    expect((await issueRecord(of)).lines).toMatchObject([{ returnedQty: 5, returnableQty: 0 }]);

    const ofB = await givenInB(2);
    const brought = await begun(ofB, [back(ofB, 0, 2)], takerOfB, {
      returnedByEmployeeId: wh.keeperBId,
    });
    const there = await posted(brought, undefined, takerOfB);
    expect(there).toMatchObject({ status: 'posted', branchId: here.world.branchBId });
  });

  it('whatever its item has become: one retired, and kept in no store, still comes back', async () => {
    const of = await givenOut([5, 4]);
    await plantItem(of, 0, { isActive: false });
    await plantItem(of, 1, { stockTracked: false });
    const doc = await posted(await begun(of, [back(of, 0, 1), back(of, 1, 2)]));
    await plantItem(of, 1, { stockTracked: true });
    expect(await cameIn(doc)).toHaveLength(2);
    expect([await onHandOf(of, 0), await onHandOf(of, 1)]).toEqual([1, 2]);
  });
});

describe('whoever brought the goods, and the names of its day (P6 plan §6.5, §7.7)', () => {
  it('is copied again as HR has them that day, one who has left among them; one whom HR no longer has is told', async () => {
    const { taker, wh, world } = here;
    const of = await givenOut([5]);
    const id = await plantEmployee(
      ...(['RTN-P1', 'منى سمير', world.branchAId, wh.departmentAId, 'active'] as const),
    );
    const drafts = [
      await begun(of, [back(of, 0, 1)], taker, { returnedByEmployeeId: id }),
      await begun(of, [back(of, 0, 1)], taker, { returnedByEmployeeId: id }),
    ] as const;
    // Since the save they left, from another department, and under another name.
    await EmployeeModel.updateOne(
      { _id: id },
      {
        $set: {
          ...{ status: 'exited', 'personal.fullNameAr': 'منى سمير فؤاد' },
          departmentId: new Types.ObjectId(wh.departmentBId),
        },
      },
    );
    const doc = await posted(drafts[0]);
    expect(doc).toMatchObject({
      ...{ returnedByEmployeeId: id, returnedByName: 'منى سمير فؤاد' },
      returnedBy: { departmentId: wh.departmentBId },
    });
    expect(doc.returnedBy).not.toEqual(drafts[0].returnedBy);

    await EmployeeModel.collection.deleteOne({ _id: new Types.ObjectId(id) });
    await untouched(drafts[1], async () => {
      refused(await post(taker, drafts[1]), 404, 'NOT_FOUND');
    });
  });

  it('keeps who posted it and who kept the store that day, or that nobody did; an employee erased from the files is named on none', async () => {
    const { mate, wh, world } = here;
    const place = [world.branchAId, wh.departmentAId, 'active'] as const;
    const keeperId = await plantEmployee('RTN-K2', 'فريد كامل', ...place);
    const bringerId = await plantEmployee('RTN-P2', 'هدى ماهر', ...place);
    const of = await givenOut([9]);
    const keptBy = (employeeId: string | null) =>
      AdministrationWarehouseModel.updateOne(
        { _id: of.warehouse.warehouseId },
        {
          $set: {
            responsibleEmployeeId: employeeId === null ? null : new Types.ObjectId(employeeId),
          },
        },
      ).exec();
    const named = async (doc: Return) => {
      const { postedByName, keeperName, keeperEmployeeId, returnedByName } = await stored(doc);
      return [
        ...[postedByName, returnedByName, keeperName],
        keeperEmployeeId === null ? null : String(keeperEmployeeId),
      ];
    };
    await keptBy(keeperId);
    const theirs = await posted(
      await begun(of, [back(of, 0, 1)], mate, { returnedByEmployeeId: bringerId }),
      undefined,
      mate,
    );
    const [name] = await named(theirs);
    expect(name).toMatch(/\S/);
    // Nobody keeps it from here on: a posted return keeps its own.
    await keptBy(null);
    const other = await posted(await begun(of, [back(of, 0, 1)]), undefined, mate);
    expect((await named(other)).slice(2)).toEqual([null, null]);
    expect(await named(theirs)).toEqual([name, 'هدى ماهر', 'فريد كامل', keeperId]);

    const hr = await person('return-hr', ['employee.purge'], 'organization');
    for (const id of [bringerId, keeperId]) {
      const row = await EmployeeModel.findById(id).lean().exec();
      const res = await request(world.app)
        .delete(`/api/v1/hr/employees/${id}/purge`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ confirmCode: row?.code });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    expect(await named(theirs)).toEqual([name, GONE, GONE, keeperId]);
  });

  it('takes its number and its date from Cairo’s calendar, at the turn of the year, and goes on above what a lost counter gave', async () => {
    const of = await givenOut([5]);
    const midnight = cairoDayStart('2022-01-01').getTime();
    const took: unknown[] = [];
    for (const minutes of [-1, 1, 2, 3]) {
      if (minutes === 3) await AdministrationCounterModel.deleteOne({ key: 'stockReturn:2022' });
      const doc = await begun(of, [back(of, 0, 1)]);
      const { number, businessDate } = await posted(doc, new Date(midnight + minutes * 60_000));
      took.push([number, businessDate]);
    }
    expect(took).toEqual([
      ['RTN-2021-000001', '2021-12-31'],
      ['RTN-2022-000001', '2022-01-01'],
      ['RTN-2022-000002', '2022-01-01'],
      ['RTN-2022-000003', '2022-01-01'],
    ]);
  });
});

describe('who posts one, and what it is refused for (P6 plan §4.2, §4.4)', () => {
  it('anybody who writes in its store’s branch, whoever wrote it; one who may not read is answered with no body', async () => {
    const { takerOfAll, unseeing } = here;
    const of = await givenOut([5]);
    const doc = await begun(of, [back(of, 0, 1)]);
    const res = await post(unseeing, doc);
    expect([res.status, res.text]).toEqual([204, '']);
    expect(await record(doc)).toMatchObject({ status: 'posted', postedByUserId: unseeing.id });
    const other = await posted(await begun(of, [back(of, 0, 1)]), undefined, takerOfAll);
    expect(other.postedByUserId).toBe(takerOfAll.id);
  });

  it('is asked whether it is there, the key’s reach, its status, its version, and then its lines', async () => {
    const { lister, taker, takerOfAll, takerOfB, takerOfUnit, world } = here;
    const of = await givenOut([5]);
    const done = await posted(await begun(of, [back(of, 0, 4)]));
    const doc = await begun(of);
    await untouched(doc, async () => {
      const late = { ...done, version: 9 };
      refused(await post(takerOfB, late), 404, 'NOT_FOUND');
      refused(await post(takerOfAll, late, world.branchBId), 404, 'NOT_FOUND');
      refused(
        await post(takerOfAll, { id: String(new Types.ObjectId()), version: 0 }),
        404,
        'NOT_FOUND',
      );
      for (const who of [takerOfUnit, lister]) refused(await post(who, late), 403, 'FORBIDDEN');
      refused(await post(takerOfAll, late), 422, NOT_IN_STATUS, ['status:posted']);
      refused(await post(takerOfAll, { ...doc, version: 9 }), 409, 'STALE_DOCUMENT');
      refused(await post(takerOfAll, doc), 422, BLOCKED, ['lines:noLines']);
      for (const body of [
        {},
        { version: 0, lines: [] },
        { version: 0, number: 'RTN-1' },
        { version: 0, reason: 'x' },
      ]) {
        expect((await as(taker).post(`${at(doc)}/post`, body)).status).toBe(400);
      }
    });
  });

  it('every line that it cannot be posted with, each at its place, in one answer', async () => {
    const { taker } = here;
    const of = await givenOut([5, 4, 3]);
    const doc = await begun(of, [
      back(of, 1, 1),
      back(of, 0, 4),
      back(of, 2, 3, { reasonCode: 'other' }),
    ]);
    await posted(await begun(of, [back(of, 0, 3), back(of, 2, 1)]));
    await untouched(doc, async () => {
      refused(await post(taker, doc), 422, BLOCKED, [
        ...['lines.2.reason:required', 'lines.1.qty:qtyTooLarge:2', 'lines.2.qty:qtyTooLarge:2'],
      ]);
    });
    // Written so: no save stores a line of another issue, nor one of its own twice.
    const [first, second] = (await stored(doc)).lines;
    await plantReturn(doc, {
      'lines.0.issueLineId': new Types.ObjectId(),
      'lines.2.issueLineId': second?.issueLineId,
    });
    refused(await post(taker, doc), 422, BLOCKED, [
      ...['lines.2.reason:required', 'lines.0.issueLineId:unknownLine'],
      ...['lines.1.qty:qtyTooLarge:2', 'lines.2.issueLineId:duplicateLine'],
    ]);
    await plantReturn(doc, {
      'lines.0.issueLineId': first?.issueLineId,
      'lines.2.issueLineId': new Types.ObjectId(of.lines[2]?.lineId),
    });
    const lines = [back(of, 0, 2), back(of, 2, 2, { reasonCode: 'other', reason: 'x' })];
    expect((await posted(answered<Return>(await edit(taker, doc, { lines })))).lineCount).toBe(2);
  });

  it('a store that has retired, until it is opened again; and an item counted in another unit since, which no route allows of one that has moved', async () => {
    const { box, taker, world } = here;
    const admin = administrationApi(world.app, world.adminToken);
    // All that was asked for went out, which closed its request: nothing else holds the store.
    const of = await givenOut([5, 4]);
    const inService = async (isActive: boolean): Promise<void> => {
      const path = `/warehouses/${of.warehouse.warehouseId}`;
      const { version } = answered<{ version: number }>(await admin.get(path));
      answered(await admin.patch(path, { version, isActive }));
    };
    await inService(false);
    const doc = await begun(of, [back(of, 0, 1), back(of, 1, 1)]);
    await untouched(doc, async () => {
      refused(await post(taker, doc), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await inService(true);

    await plantItem(of, 1, { unitId: new Types.ObjectId(box.id) });
    await untouched(doc, async () => {
      refused(await post(taker, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.1.itemId:unitChanged',
      ]);
    });
    await plantItem(of, 1, { unitId: new Types.ObjectId(of.lines[1]?.unitId) });
    expect((await posted(doc)).status).toBe('posted');
  });
});

describe('a posting undone whole, or run again (P6 plan §7.7)', () => {
  it('leaves the draft, its issue, its store and its series as they were when a later step cannot be written', async () => {
    const { taker } = here;
    const of = await givenOut([5]);
    const doc = await begun(of, [back(of, 0, 2)]);
    for (const fails of [
      () => vi.spyOn(issues, 'moveReturned').mockRejectedValueOnce(new Error('the disk is full')),
      () => vi.spyOn(ledger, 'insertLegs').mockRejectedValueOnce(new Error('the disk is full')),
    ]) {
      const spy = fails();
      await untouched(doc, async () => {
        expect((await post(taker, doc)).status).toBe(500);
      });
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    }
    expect((await posted(doc)).status).toBe('posted');
  });

  it('is run again whole when the database undoes an attempt: one number, one movement, one instant', async () => {
    const { taker } = here;
    const of = await givenOut([9]);
    await heldBy(of, 0, 1);
    const doc = await begun(of, [back(of, 0, 2)]);
    const [given, from] = [await numbersGiven(), heard.length];
    const move = returns.moveStatus.bind(returns);
    let met = 0;
    const spy = vi.spyOn(returns, 'moveStatus').mockImplementationOnce(async (...asked) => {
      // More of it comes in after this attempt began, so its own write of the balance conflicts.
      await heldBy(of, 0, 1);
      met = Date.now();
      return move(...asked);
    });
    const done = answered<Return>(await post(taker, doc));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await numbersGiven()).toBe(given + 1);
    // The instant is of the attempt that stood.
    expect(Date.parse(done.postedAt ?? '')).toBeGreaterThanOrEqual(met);
    expect((await movementsOf(doc)).map(({ at }) => at.toISOString())).toEqual([done.postedAt]);
    expect(await onHandOf(of, 0)).toBe(1 + 1 + 2);
    expect((await issueStored(of)).lines[0]?.returnedQty).toBe(2);
    expect(heard.slice(from)).toHaveLength(1);
  });
});

it('nobody without the returns’ own keys posts one: whoever gives goods out, or reads the returns', async () => {
  const { giver, taker } = here;
  const of = await givenOut([5]);
  const doc = await begun(of, [back(of, 0, 1)]);
  const reader: Person = await person('return-reader-of-a', [VIEW], 'branch', {
    branchId: here.world.branchAId,
  });
  await untouched(doc, async () => {
    for (const who of [giver, reader]) refused(await post(who, doc), 403, 'FORBIDDEN');
  });
  expect(CREATE).toBe('administrationStockReturn.create');
  expect((await posted(doc)).postedByUserId).toBe(taker.id);
});
