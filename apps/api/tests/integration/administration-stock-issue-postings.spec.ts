// The posting of a stock issue, over real HTTP, real grants and a real database (P6 plan §4.2, §4.4, §7.4,
// §7.6, §10, §12.2; P6.5a; ADR-050): the goods out of their store and into somebody's hands; what its request
// says was given of it, and how that closes it; whom it is refused, and why; whom it tells; and what each
// posting leaves: its names, its rows, its signals and its events. Two acts at once are
// `administration-stock-issue-races.spec.ts`'s, over the same world.
//
// What a mocked spec cannot see: an issue, its request and the ledger written together or not at all; and an
// attempt that the database undoes and that is run again.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  type AdministrationItemDto,
  type EventEnvelope,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { administrationMaterialRequestRepository as requests } from '../../src/modules/administration/warehouses/material-requests/material-request.repository';
import { administrationStockMovementRepository as ledger } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { administrationStockIssueRepository as issues } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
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
  cancelLeft,
  plant as plantRequest,
  record as requestRecord,
  stored as requestStored,
  trail as requestTrail,
} from './helpers/material-request-world';
import {
  answered,
  as,
  change,
  person,
  refused,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  CREATE,
  VIEW,
  askedFor,
  askedInB,
  at,
  begun,
  bootIssues,
  edit,
  heldFor,
  issuesHeldAfterEach,
  numbersGiven,
  onHandFor,
  plantIssue,
  post,
  posted,
  record,
  some,
  stored,
  trail,
  untouched,
  type Issue,
  type IssueWorld,
  type MaterialRequest,
} from './helpers/stock-issue-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';
/** A request that gives nothing out now. */
const NOT_ISSUABLE = ['materialRequestId:notIssuable'];

let here: IssueWorld;
const heard: EventEnvelope[] = [];
/** What was told since `from` of whatever `names` gives, the module's own events alone. */
const since = (from: number) => heard.slice(from).map(({ name, payload }) => ({ name, payload }));
beforeAll(async () => {
  here = await bootIssues('issue-postings');
  for (const name of Object.values(AdministrationEvents)) {
    subscribe(name, `stock-issue-postings-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await issuesHeldAfterEach();
});
afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** What a request asked for, and so many of each of it in its store. */
const inStock = async (
  asked: readonly number[],
  held: readonly number[] = asked,
): Promise<MaterialRequest> => {
  const of = await askedFor(asked);
  for (const [place, qty] of held.entries()) if (qty > 0) await heldFor(of, place, qty);
  return of;
};
/** What went out of the store by an issue, in the order that the ledger wrote it. */
const wentOut = async (doc: { id: string }): Promise<unknown[]> =>
  (await movementsOf(doc)).map(({ kind, direction, itemId, qty, reasonCode, reason }) => [
    ...[kind, direction, String(itemId), qty, reasonCode, reason],
  ]);
/** The item that stands at `place` of a request, written past the routes: one that has moved keeps its kind. */
const plantItem = async (of: MaterialRequest, place: number, set: object): Promise<void> => {
  await AdministrationItemModel.updateOne(
    { _id: of.lines[place]?.itemId ?? '' },
    { $set: set },
  ).exec();
};
const plantStore = async (of: MaterialRequest, set: object): Promise<void> => {
  await AdministrationWarehouseModel.updateOne(
    { _id: of.warehouse.warehouseId },
    { $set: set },
  ).exec();
};
/** Whom a request's notice was sent to, as often as it was, since a date. */
const toldOf = async (of: { id: string }, after: Date): Promise<unknown[]> =>
  (
    await NotificationModel.find({ 'entityRef.entityId': of.id, createdAt: { $gt: after } })
      .sort({ _id: 1 })
      .lean()
      .exec()
  ).map(({ templateKey, recipientUserId }) => [templateKey, String(recipientUserId)]);

describe('what a posted issue does (P6 plan §7.4, §7.6)', () => {
  it('goods leave their store, and their request says so and closes once all of it is given: all that two postings leave', async () => {
    const { asker, giver, neighbour, second, wh, world } = here;
    const inA = world.branchAId;
    const keeperId = await plantEmployee(
      ...(['ISS-K1', 'نبيل حسن', inA, wh.departmentAId, 'active'] as const),
    );
    const of = await inStock([5, 4, 3], [7, 4, 3]);
    await plantStore(of, { responsibleEmployeeId: new Types.ObjectId(keeperId) });
    const filed = await begun(of, [some(of, 1, 4), some(of, 0, 2, { notes: 'رف 3' })]);
    const [from, given, asItWent, said, before] = [
      ...[heard.length, await numbersGiven(), await requestStored(of)],
      ...[await requestTrail(of), new Date()],
    ] as const;
    let doc = filed;
    const rooms = await toldBy(async () => {
      doc = await posted(filed);
    });

    // The record: what it was, now posted, and with its signed copy alone left to the key that wrote it.
    expect(doc).toEqual({
      ...filed,
      ...{ status: 'posted', version: filed.version + 1, issuable: null },
      availableActions: [{ key: 'signedCopy', permission: CREATE, enabled: true, reason: null }],
      number: expect.stringMatching(/^ISS-\d{4}-\d{6}$/) as string,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      ...{ postedAt: expect.any(String) as string, postedByUserId: giver.id },
      lines: filed.lines.map((line) => ({
        ...line,
        ...{ leftQty: null, onHandQty: null, returnedQty: 0, returnableQty: line.qty },
      })),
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

    // The stock: two movements out of the store, in the ledger's one order, which is by item; the third line
    // is asked nothing.
    const [paper, pens] = of.lines;
    expect(await wentOut(doc)).toEqual([
      ['issue', 'out', paper?.itemId, 2, null, null],
      ['issue', 'out', pens?.itemId, 4, null, null],
    ]);
    expect(await Promise.all([0, 1, 2].map((place) => onHandFor(of, place)))).toEqual([5, 0, 3]);

    // Its request says what went out of each line, and is as it was in all else.
    const partly = await requestStored(of);
    expect(partly).toEqual({
      ...asItWent,
      ...{ __v: asItWent.__v + 1, updatedAt: partly.updatedAt, updatedBy: row.updatedBy },
      issueStatus: 'partiallyIssued',
      lines: asItWent.lines.map((line, i) => ({ ...line, issuedQty: [2, 4, 0][i] })),
    });
    // Its own trail says nothing yet: what was given is the issue's to tell, which its page lists.
    expect(await requestTrail(of)).toEqual(said);

    const last = (await trail(doc)).at(-1);
    expect([last?.action, String(last?.actor.userId)]).toEqual(['assign', giver.id]);
    expect(last?.changes).toEqual([
      { field: 'status', old: 'draft', new: 'posted' },
      { field: 'number', old: null, new: doc.number },
      { field: 'warehouse', old: null, new: of.warehouse.code },
      { field: 'materialRequest', old: null, new: of.number },
      { field: 'issueStatus', old: null, new: 'partiallyIssued' },
      { field: 'recipientEmployeeId', old: null, new: asker.employeeId },
      { field: 'recipientCode', old: null, new: doc.recipient.employeeCode },
      { field: 'recipientDepartmentId', old: null, new: asker.departmentId },
      {
        field: 'lines',
        old: null,
        new: [
          { mrLineId: pens?.lineId, itemCode: pens?.itemCode, qty: 4 },
          { mrLineId: paper?.lineId, itemCode: paper?.itemCode, qty: 2 },
        ],
      },
    ]);
    expect(rooms).toEqual([
      ...roomsOf('stockIssue', doc, inA),
      ...roomsOf('materialRequest', of, inA),
      ...roomsOf('stock', { id: inA }, inA),
    ]);
    const payload = (of_: Issue, over: object) => ({
      ...{ stockIssueId: of_.id, number: of_.number, branchId: inA },
      ...{ warehouseId: of.warehouse.warehouseId, materialRequestId: of.id },
      ...{ departmentId: asker.departmentId, at: of_.postedAt, ...over },
    });
    const event = (of_: Issue, over: object) => ({
      name: 'administration.stockIssue.posted',
      payload: payload(of_, over),
    });
    expect(since(from)).toEqual([
      event(doc, {
        ...{ lineCount: 2, recipientEmployeeId: asker.employeeId },
        recipientDepartmentId: asker.departmentId,
      }),
    ]);

    // The rest of it, by another keeper and into another department's hands: the request is over.
    const rest = [some(of, 0, 3), some(of, 2, 3)];
    const draft = await begun(of, rest, second, { recipientEmployeeId: neighbour.employeeId });
    const [then, moment] = [heard.length, new Date()];
    let end = draft;
    const told = await toldBy(async () => {
      end = await posted(draft, undefined, second);
    });
    const over = await requestStored(of);
    expect(over).toEqual({
      ...partly,
      ...{
        __v: partly.__v + 1,
        updatedAt: over.updatedAt,
        updatedBy: new Types.ObjectId(second.id),
      },
      ...{ status: 'closed', issueStatus: 'fullyIssued' },
      closedAt: new Date(end.postedAt ?? ''),
      lines: partly.lines.map((line, i) => ({ ...line, issuedQty: [5, 4, 3][i] })),
    });
    expect(await requestRecord(of)).toMatchObject({
      ...{ status: 'closed', closedAt: end.postedAt },
      availableActions: [],
    });
    const closing = (await requestTrail(of)).slice(said.length);
    expect(closing.map(({ action, actor }) => [action, String(actor.userId)])).toEqual([
      ['complete', second.id],
    ]);
    expect(closing[0]?.changes).toEqual([
      { field: 'status', old: 'approved', new: 'closed' },
      { field: 'stockIssue', old: null, new: { id: end.id, number: end.number } },
    ]);
    expect(told).toEqual([
      ...roomsOf('stockIssue', end, inA),
      ...roomsOf('materialRequest', of, inA),
      ...roomsOf('stock', { id: inA }, inA),
    ]);
    expect(since(then)).toMatchObject([
      { name: 'administration.materialRequest.closed', payload: { materialRequestId: of.id } },
      event(end, {
        ...{ lineCount: 2, recipientEmployeeId: neighbour.employeeId },
        recipientDepartmentId: neighbour.departmentId,
      }),
    ]);
    // Whoever asked is told of each, whoever took the goods; and nobody else of either.
    const issued = ['administration.materialRequest.issued', asker.id];
    expect(await toldOf(of, moment)).toEqual([issued]);
    expect(await toldOf(of, before)).toEqual([issued, issued]);
  });

  it('what was cancelled of a request is not waited for: it closes on the last that is left', async () => {
    const of = await inStock([5, 2]);
    await posted(await begun(of, [some(of, 0, 1)]));
    const cuts = [0, 1].map((place) => ({ lineId: of.lines[place]?.lineId, qty: 2 }));
    answered(await cancelLeft(here.keeper, await requestRecord(of), cuts));
    expect(await requestStored(of)).toMatchObject({ status: 'approved' });
    await posted(await begun(of, [some(of, 0, 2)]));
    expect(await requestStored(of)).toMatchObject({
      ...{ status: 'closed', issueStatus: 'fullyIssued' },
      lines: [{ issuedQty: 3 }, { issuedQty: 0 }],
    });
  });

  it('another branch’s goes out of its own store, in its own branch’s rooms', async () => {
    const { company, elsewhere, wh, world } = here;
    const of = await askedInB(2);
    await heldFor(of, 0, 2);
    const draft = await begun(of, [some(of, 0, 1)], company, {
      recipientEmployeeId: wh.keeperBId,
    });
    const rooms = await toldBy(async () => {
      expect((await posted(draft, undefined, elsewhere)).branchId).toBe(world.branchBId);
    });
    expect(rooms.slice(0, 2)).toEqual(roomsOf('stockIssue', draft, world.branchBId));
    expect(rooms.slice(-2)).toEqual(roomsOf('stock', { id: world.branchBId }, world.branchBId));
  });

  it('tells last that an item went down to its minimum, once, and nothing of one that was there already', async () => {
    const of = await inStock([9]);
    const [line] = of.lines;
    await plantItem(of, 0, { minQty: 4 });
    const told = async (qty: number): Promise<unknown[]> => {
      const from = heard.length;
      const { id, number } = await posted(await begun(of, [some(of, 0, qty)]));
      return since(from).map(({ name, payload }) => [name, payload, id, number]);
    };
    const names = (all: unknown[]) => all.map((one) => (one as unknown[])[0]);
    expect(names(await told(4))).toEqual(['administration.stockIssue.posted']);
    const crossing = await told(1);
    expect(names(crossing)).toEqual([
      'administration.stockIssue.posted',
      'administration.item.belowMin',
    ]);
    const [, payload, id, number] = crossing[1] as unknown[];
    expect(payload).toEqual({
      ...{ warehouseId: of.warehouse.warehouseId, warehouseCode: of.warehouse.code },
      ...{ branchId: here.world.branchAId, docType: 'stockIssue', docId: id, number },
      items: [{ itemId: line?.itemId, itemCode: line?.itemCode, onHandQty: 4, minQty: 4 }],
    });
    expect(names(await told(1))).toEqual(['administration.stockIssue.posted']);
  });
});

describe('whoever takes the goods, and the names of its day (P6 plan §6.5, §7.6)', () => {
  it('is copied again as HR has them that day; one who has left takes nothing, and one whom HR no longer has is told', async () => {
    const { giver, wh, world } = here;
    const of = await inStock([5]);
    const id = await plantEmployee(
      ...(['ISS-P1', 'منى سمير', world.branchAId, wh.departmentAId, 'active'] as const),
    );
    const asNow = (set: object) => EmployeeModel.updateOne({ _id: id }, { $set: set }).exec();
    const drafts = [
      await begun(of, [some(of, 0, 1)], giver, { recipientEmployeeId: id }),
      await begun(of, [some(of, 0, 1)], giver, { recipientEmployeeId: id }),
    ] as const;
    // Since the save, in another branch's department, which its writer does not reach, and under another name.
    await asNow({
      'personal.fullNameAr': 'منى سمير فؤاد',
      departmentId: new Types.ObjectId(wh.departmentBId),
    });
    const doc = await posted(drafts[0]);
    expect(doc).toMatchObject({
      ...{ recipientEmployeeId: id, recipientName: 'منى سمير فؤاد' },
      recipient: { departmentId: wh.departmentBId },
    });
    expect(doc.recipient).not.toEqual(drafts[0].recipient);

    await asNow({ status: 'exited' });
    await untouched(drafts[1], async () => {
      refused(await post(giver, drafts[1]), 422, 'ADMINISTRATION_EMPLOYEE_EXITED', [
        'recipientEmployeeId:exited',
      ]);
    });
    await EmployeeModel.collection.deleteOne({ _id: new Types.ObjectId(id) });
    await untouched(drafts[1], async () => {
      refused(await post(giver, drafts[1]), 404, 'NOT_FOUND');
    });
  });

  it('keeps who posted it and who kept the store that day, or that nobody did; an employee erased from the files is named on none', async () => {
    const { giver, second, wh, world } = here;
    const place = [world.branchAId, wh.departmentAId, 'active'] as const;
    const keeperId = await plantEmployee('ISS-K2', 'فريد كامل', ...place);
    const takerId = await plantEmployee('ISS-P2', 'هدى ماهر', ...place);
    const of = await inStock([9]);
    const named = async (doc: Issue) => {
      const { postedByName, keeperName, keeperEmployeeId, recipientName } = await stored(doc);
      return [
        ...[postedByName, recipientName, keeperName],
        keeperEmployeeId === null ? null : String(keeperEmployeeId),
      ];
    };
    await plantStore(of, { responsibleEmployeeId: new Types.ObjectId(keeperId) });
    const theirs = await posted(
      await begun(of, [some(of, 0, 1)], giver, { recipientEmployeeId: takerId }),
      undefined,
      second,
    );
    const [name] = await named(theirs);
    expect(name).toMatch(/\S/);
    // Nobody keeps it from here on: a posted issue keeps its own.
    await plantStore(of, { responsibleEmployeeId: null });
    const other = await posted(await begun(of, [some(of, 0, 1)]));
    expect((await named(other)).slice(2)).toEqual([null, null]);
    expect(await named(theirs)).toEqual([name, 'هدى ماهر', 'فريد كامل', keeperId]);

    const hr = await person('issue-hr', ['employee.purge'], 'organization');
    for (const id of [takerId, keeperId]) {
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
    const of = await askedFor([5]);
    const midnight = cairoDayStart('2022-01-01').getTime();
    await heldFor(of, 0, 5);
    const took: unknown[] = [];
    for (const minutes of [-1, 1, 2, 3]) {
      if (minutes === 3) await AdministrationCounterModel.deleteOne({ key: 'stockIssue:2022' });
      const doc = await begun(of, [some(of, 0, 1)]);
      const { number, businessDate } = await posted(doc, new Date(midnight + minutes * 60_000));
      took.push([number, businessDate]);
    }
    expect(took).toEqual([
      ['ISS-2021-000001', '2021-12-31'],
      ['ISS-2022-000001', '2022-01-01'],
      ['ISS-2022-000002', '2022-01-01'],
      ['ISS-2022-000003', '2022-01-01'],
    ]);
  });
});

describe('who posts one, and what it is refused for (P6 plan §4.2, §4.4)', () => {
  it('anybody who writes in its store’s branch, whoever wrote it; one who may not read is answered with no body', async () => {
    const { blind, company } = here;
    const of = await inStock([5]);
    const doc = await begun(of, [some(of, 0, 1)]);
    const res = await post(blind, doc);
    expect([res.status, res.text]).toEqual([204, '']);
    expect(await record(doc)).toMatchObject({ status: 'posted', postedByUserId: blind.id });
    const other = await posted(await begun(of, [some(of, 0, 1)]), undefined, company);
    expect(other.postedByUserId).toBe(company.id);
  });

  it('is asked whether it is there, the key’s reach, its status, its version, and then its lines', async () => {
    const { auditor, company, elsewhere, giver, unit, world } = here;
    const of = await inStock([5]);
    const done = await posted(await begun(of, [some(of, 0, 4)]));
    const doc = await begun(of);
    await untouched(doc, async () => {
      const late = { ...done, version: 9 };
      refused(await post(elsewhere, late), 404, 'NOT_FOUND');
      refused(await post(company, late, world.branchBId), 404, 'NOT_FOUND');
      refused(
        await post(company, { id: String(new Types.ObjectId()), version: 0 }),
        404,
        'NOT_FOUND',
      );
      for (const who of [unit, auditor]) refused(await post(who, late), 403, 'FORBIDDEN');
      refused(await post(company, late), 422, NOT_IN_STATUS, ['status:posted']);
      refused(await post(company, { ...doc, version: 9 }), 409, 'STALE_DOCUMENT');
      refused(await post(company, doc), 422, BLOCKED, ['lines:noLines']);
      for (const body of [
        {},
        { version: 0, lines: [] },
        { version: 0, number: 'ISS-1' },
        { version: 0, reason: 'x' },
      ]) {
        expect((await as(giver).post(`${at(doc)}/post`, body)).status).toBe(400);
      }
    });
  });

  it('every line that it cannot be posted with, each at its place, in one answer: by its request first, then by its store', async () => {
    const { giver } = here;
    const of = await inStock([5, 4, 3], [9, 1, 2]);
    const doc = await begun(of, [some(of, 1, 2), some(of, 0, 4), some(of, 2, 3)]);
    await posted(await begun(of, [some(of, 0, 3)]));
    await untouched(doc, async () => {
      // Two of its lines ask for more than the store holds, which waits until its request gives all of it.
      refused(await post(giver, doc), 422, BLOCKED, ['lines.1.qty:qtyTooLarge:2']);
    });
    // Written so: no save stores a line of another request, nor one of its own twice.
    const [first, other] = (await stored(doc)).lines;
    await plantIssue(doc, {
      'lines.0.mrLineId': new Types.ObjectId(),
      'lines.2.mrLineId': other?.mrLineId,
    });
    refused(await post(giver, doc), 422, BLOCKED, [
      ...['lines.0.mrLineId:unknownLine', 'lines.1.qty:qtyTooLarge:2'],
      'lines.2.mrLineId:duplicateLine',
    ]);
    await plantIssue(doc, {
      'lines.0.mrLineId': first?.mrLineId,
      'lines.2.mrLineId': new Types.ObjectId(of.lines[2]?.lineId),
    });
    const lines = [some(of, 1, 2), some(of, 0, 2), some(of, 2, 3)];
    const fits = answered<Issue>(await edit(giver, doc, { lines }));
    await untouched(fits, async () => {
      refused(await post(giver, fits), 422, SHORT, [
        ...['lines.0.qty:insufficientStock:1', 'lines.2.qty:insufficientStock:2'],
      ]);
    });
    await heldFor(of, 1, 1);
    await heldFor(of, 2, 1);
    expect((await posted(fits)).lineCount).toBe(3);
  });

  it('a request that has ended since, or that gives nothing out now', async () => {
    const { giver } = here;
    const of = await inStock([5]);
    const doc = await begun(of, [some(of, 0, 1)]);
    // Planted: no route cancels one that has a draft on it or sends it back to its chain. What closes one is
    // another issue (the races).
    for (const status of ['pendingApproval', 'rejected', 'cancelled', 'closed'] as const) {
      await plantRequest(of, { status });
      await untouched(doc, async () => {
        refused(await post(giver, doc), 422, BLOCKED, NOT_ISSUABLE);
      });
    }
    await plantRequest(of, { status: 'approved' });
    expect((await posted(doc)).status).toBe('posted');
  });

  it('an item that no store keeps any more, as such and not as a shortage of it: nothing holds the kind of one that never moved', async () => {
    const { giver } = here;
    const of = await inStock([2, 3], [2, 0]);
    const doc = await begun(of, [some(of, 0, 2), some(of, 1, 3)]);
    await untouched(doc, async () => {
      refused(await post(giver, doc), 422, SHORT, ['lines.1.qty:insufficientStock:0']);
    });
    const { app, adminToken } = here.world;
    const path = `/items/${of.lines[1]?.itemId ?? ''}`;
    const { id, version } = answered<AdministrationItemDto>(
      await administrationApi(app, adminToken).get(path),
    );
    await change('/items', { id, version }, { stockTracked: false });
    await untouched(doc, async () => {
      refused(await post(giver, doc), 422, BLOCKED, ['lines.1.itemId:notStocked']);
    });
  });

  it('a store that has retired, an item counted in another unit and one kept in no store, as no route leaves them once they moved; a retired item still goes out', async () => {
    const { box, giver } = here;
    const of = await inStock([5, 4]);
    const doc = await begun(of, [some(of, 0, 1), some(of, 1, 1)]);
    for (const [change, back, status, code, detail] of [
      [
        () => plantStore(of, { isActive: false }),
        () => plantStore(of, { isActive: true }),
        ...([422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', 'warehouseId:inactive'] as const),
      ],
      [
        () => plantItem(of, 1, { unitId: new Types.ObjectId(box.id) }),
        () => plantItem(of, 1, { unitId: new Types.ObjectId(of.lines[1]?.unitId) }),
        ...([409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', 'lines.1.itemId:unitChanged'] as const),
      ],
      [
        () => plantItem(of, 1, { stockTracked: false }),
        () => plantItem(of, 1, { stockTracked: true }),
        ...([422, BLOCKED, 'lines.1.itemId:notStocked'] as const),
      ],
    ] as const) {
      await change();
      await untouched(doc, async () => {
        refused(await post(giver, doc), status, code, [detail]);
      });
      await back();
    }
    await plantItem(of, 0, { isActive: false });
    expect((await posted(doc)).status).toBe('posted');
  });
});

describe('a posting undone whole, or run again (P6 plan §7.6)', () => {
  it('leaves the draft, its request, its store and its series as they were when a later step cannot be written', async () => {
    const { giver } = here;
    const of = await inStock([5]);
    const doc = await begun(of, [some(of, 0, 5)]);
    for (const fails of [
      () => vi.spyOn(requests, 'moveIssued').mockRejectedValueOnce(new Error('the disk is full')),
      () => vi.spyOn(requests, 'storeIssued').mockRejectedValueOnce(new Error('the disk is full')),
      () => vi.spyOn(ledger, 'insertLegs').mockRejectedValueOnce(new Error('the disk is full')),
    ]) {
      const spy = fails();
      await untouched(doc, async () => {
        expect((await post(giver, doc)).status).toBe(500);
      });
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    }
    expect((await posted(doc)).status).toBe('posted');
  });

  it('is run again whole when the database undoes an attempt: one number, one movement, one instant', async () => {
    const { giver } = here;
    const of = await inStock([2], [3]);
    const doc = await begun(of, [some(of, 0, 2)]);
    const [given, from] = [await numbersGiven(), heard.length];
    const move = issues.moveStatus.bind(issues);
    let met = 0;
    const spy = vi.spyOn(issues, 'moveStatus').mockImplementationOnce(async (...asked) => {
      // More of it comes in after this attempt began, so its own write of the balance conflicts.
      await heldFor(of, 0, 1);
      met = Date.now();
      return move(...asked);
    });
    const done = answered<Issue>(await post(giver, doc));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await numbersGiven()).toBe(given + 1);
    // The instant is of the attempt that stood, and its request closed at it.
    expect(Date.parse(done.postedAt ?? '')).toBeGreaterThanOrEqual(met);
    expect((await movementsOf(doc)).map(({ at }) => at.toISOString())).toEqual([done.postedAt]);
    expect((await requestStored(of)).closedAt?.toISOString()).toBe(done.postedAt);
    expect(await onHandFor(of, 0)).toBe(3 + 1 - 2);
    expect(heard.slice(from)).toHaveLength(2);
  });
});

it('nobody without the issues’ own keys posts one: whoever asked, whoever cancels requests, or reads the issues', async () => {
  const { asker, giver, keeper } = here;
  const of = await inStock([5]);
  const doc = await begun(of, [some(of, 0, 1)]);
  const reader: Person = await person('issue-reader-of-a', [VIEW], 'branch', {
    branchId: here.world.branchAId,
  });
  await untouched(doc, async () => {
    for (const who of [asker, keeper, reader]) refused(await post(who, doc), 403, 'FORBIDDEN');
  });
  expect(CREATE).toBe('administrationStockIssue.create');
  expect((await posted(doc)).postedByUserId).toBe(giver.id);
});
