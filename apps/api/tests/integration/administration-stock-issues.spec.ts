// A store's stock issues over real HTTP, real grants and a real database (P6 plan §4.1 to §4.4, §7.1 to §7.3,
// §7.5, §12.2; P6.3): the draft of what goes out of an approved material request, who writes one, what it
// copies and what refuses it, its edit and its cancel; and what it does to its request, whose cancel waits for
// it, and to its store. The register, what is left to issue, the issues of one request and the recipient's box
// are `administration-stock-issue-reads.spec.ts`'s, and the posting is
// `administration-stock-issue-postings.spec.ts`'s, over the same world.
//
// What a mocked spec cannot see: a request found by the issues' own key, whatever department asked; a
// recipient held to the writer's reach as HR has them; the order in which an act is refused, over rows that
// are really there; a request's cancel taken back by a draft that was written meanwhile; and that a draft
// moves nothing of its request and of its store.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { AdministrationStockIssueModel } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { administrationStockIssueRepository as issues } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.repository';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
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
  holding,
  refused,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  cancel as cancelRequest,
  plant as plantRequest,
  plantNumbered as plantNumberedRequest,
  record as requestRecord,
  stored as requestStored,
  trail as requestTrail,
} from './helpers/material-request-world';
import {
  BASE,
  CREATE,
  askIssuable,
  askedFor,
  askedInB,
  at,
  begun,
  bootIssues,
  edit,
  heldFor,
  issuesOf,
  itemOf,
  letGo,
  posted,
  record,
  some,
  stored,
  trail,
  write,
  type Issue,
  type IssueWorld,
} from './helpers/stock-issue-world';

const STALE = 'STALE_DOCUMENT';
const LEFT = 'ADMINISTRATION_EMPLOYEE_EXITED';
/** A request that gives nothing out now. */
const NOT_ISSUABLE = ['materialRequestId:notIssuable'];

let here: IssueWorld;
const nowhere = () => ({ id: String(new Types.ObjectId()) });
/** All that an answer says of its refusal, but which request it was. */
const told = (res: Answer) => ({ ...refusal(res), requestId: null });

/** That an act left the issue as it was: its row and its trail. */
const leaves = async (doc: { id: string }, act: () => Promise<void>): Promise<void> => {
  const read = async () => [await stored(doc), await trail(doc)];
  const before = await read();
  await act();
  expect(await read()).toEqual(before);
};
/** `other` lands once between what an act has read and the write that the act ends in. */
const overtaken = (
  method: 'create' | 'updateById' | 'moveStatus',
  other: () => Promise<unknown>,
): void => {
  const writes = issues[method].bind(issues) as (...asked: unknown[]) => Promise<never>;
  vi.spyOn(issues, method).mockImplementationOnce(async (...asked: unknown[]) => {
    await other();
    return writes(...asked);
  });
};

beforeAll(async () => {
  here = await bootIssues('stock-issues');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** A draft moves no stock, whatever a case was about. */
afterEach(async () => {
  vi.restoreAllMocks();
  await heldAfterEach();
});

it('the seed leaves its series in place, and its indexes are built', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^stockIssue:/ })).toBe(1);
  const built = await AdministrationStockIssueModel.collection.indexes();
  expect(built.map(({ name }) => String(name)).sort()).toEqual([
    '_id_',
    'ix_branch_status_created',
    'ix_department',
    'ix_mr',
    'ix_recipient',
    'ix_warehouse_posted',
    'ux_number',
  ]);
});

describe('who writes one, and who reads it (P6 plan §4.1, §4.2; OD-10 A)', () => {
  const routes = (of: { id: string }, doc: Issue) => ({
    reads: [(who: Person) => as(who).get(BASE), (who: Person) => as(who).get(at(doc))],
    creates: [(who: Person) => write(who, of), (who: Person) => askIssuable(who, of)],
    writes: [(who: Person) => edit(who, doc, { notes: 'x' }), (who: Person) => letGo(who, doc)],
  });

  it('every route asks its own key before it says whether there is such an issue: whoever asks for goods, approves or reads gives none out', async () => {
    const { asker, auditor, blind, companyHead, giver, keeper, unit } = here;
    const of = await askedFor();
    const doc = await begun(of);
    const { reads, creates, writes } = routes(of, doc);
    const unknown = routes(nowhere(), { ...doc, ...nowhere() });
    await leaves(doc, async () => {
      for (const one of [...creates, ...unknown.creates, ...writes, ...unknown.writes]) {
        for (const who of [auditor, asker, keeper, companyHead]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      for (const one of [...reads, ...unknown.reads]) {
        for (const who of [blind, asker, keeper, companyHead]) {
          refused(await one(who), 403, 'FORBIDDEN');
        }
      }
      expect((await as({ ...giver, token: 'none' }).get(BASE)).status).toBe(401);
      expect(actsOf(await record(doc))).toEqual(['edit:on', 'post:on', 'cancel:on']);
      expect(actsOf(await record(doc, auditor))).toEqual([]);
      // A department's holder finds what is in their branch, and their key writes in none.
      for (const one of writes) refused(await one(unit), 403, 'FORBIDDEN');
      for (const one of creates) refused(await one(unit), 404, 'NOT_FOUND');
      expect(actsOf(await record(doc, unit))).toEqual([
        ...['edit:outOfReach', 'post:outOfReach', 'cancel:outOfReach'],
      ]);
    });
    expect(await issuesOf(of)).toBe(1);
  });

  it('is the store’s, whatever department asked: its keeper opens no request, and one of another branch is none', async () => {
    const { company, elsewhere, giver, world } = here;
    const of = await askedFor();
    refused(await as(giver).get(`/material-requests/${of.id}`), 403, 'FORBIDDEN');
    const doc = await begun(of, [some(of, 0, 2)]);
    expect(doc.branchId).toBe(world.branchAId);

    const out = await write(elsewhere, of, [some(of, 0, 99)]);
    refused(out, 404, 'NOT_FOUND');
    expect(told(out)).toEqual(told(await write(elsewhere, nowhere())));
    await leaves(doc, async () => {
      for (const res of [
        await as(elsewhere).get(at(doc)),
        await edit(elsewhere, doc, { notes: 'x' }),
        await letGo(elsewhere, doc),
        // Nor under the top bar's other branch, to whoever writes for the company.
        await as(company, world.branchBId).get(at(doc)),
        await askIssuable(company, of, world.branchBId),
        await edit(company, doc, { notes: 'x' }, world.branchBId),
        await letGo(company, doc, world.branchBId),
      ]) {
        refused(res, 404, 'NOT_FOUND');
      }
      refused(await write(company, of, [], {}, world.branchBId), 400, 'VALIDATION_FAILED', [
        'branchId:OUT_OF_REACH',
      ]);
    });
    answered(await edit(company, doc, { notes: 'x' }, world.branchAId));
    const inB = await askedInB();
    expect((await begun(inB, [some(inB, 0, 1)], company)).branchId).toBe(world.branchBId);
  });

  it('a writer who may not open issues is answered with no body, and writes on what another began', async () => {
    const { blind, giver } = here;
    const of = await askedFor();
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(blind, of, [some(of, 0, 3)]));
    const row = await AdministrationStockIssueModel.findOne({
      materialRequestId: new Types.ObjectId(of.id),
    })
      .lean()
      .exec();
    const doc = { id: String(row?._id) };
    written(await edit(blind, { ...doc, version: 0 }, { notes: 'x' }));
    written(await letGo(blind, { ...doc, version: 1 }));
    expect(await stored(doc)).toMatchObject({ status: 'cancelled', notes: 'x' });

    const other = await begun(of);
    written(await edit(blind, other, { notes: 'y' }));
    expect(await record(other)).toMatchObject({ notes: 'y', createdByUserId: giver.id });
  });
});

describe('a draft of what goes out (P6 plan §4.2, §6.2, §6.6, §7.3)', () => {
  it('is its request’s store, department, items and units, in the order its lines were sent, and moves nothing of that request or of the store', async () => {
    const { asker, auditor, giver, wh, world } = here;
    const of = await askedFor([5, 4, 3]);
    const [first, last] = [await itemOf(of, 0), await itemOf(of, 2)];
    await holding({ id: of.warehouse.warehouseId }, first, 7);
    const from = [await requestStored(of), await requestTrail(of), await stockBooks()];

    const doc = await begun(
      of,
      // More than the store holds of the last, which its posting alone refuses.
      [some(of, 2, 3, { notes: ' الرف الثالث ' }), some(of, 0, 2)],
      giver,
      { notes: ' يستلم صباحًا ' },
    );
    expect([await requestStored(of), await requestTrail(of), await stockBooks()]).toEqual(from);

    const inA = { ar: 'فرع أ', en: 'Branch A' };
    const department = of.departmentName;
    expect(department).not.toBeNull();
    const unitName = of.lines[0]?.unitName;
    expect(doc).toEqual({
      ...{ id: doc.id, number: null, status: 'draft', version: 0 },
      warehouse: { ...of.warehouse, branchName: inA },
      ...{ branchId: world.branchAId, branchName: inA },
      ...{ materialRequestId: of.id, materialRequestNumber: of.number },
      ...{ departmentId: wh.departmentAId, departmentName: department },
      ...{ recipientEmployeeId: asker.employeeId, recipientName: 'موظف asker' },
      ...{ lineCount: 2, postedAt: null, businessDate: null, postedByUserId: null },
      ...{ createdByUserId: giver.id, createdAt: (await stored(doc)).createdAt.toISOString() },
      ...{ cancelledAt: null, cancelledByUserId: null },
      ...{ signedCopy: null, printCount: 0, lastPrintedAt: null },
      notes: 'يستلم صباحًا',
      recipient: {
        employeeCode: (await stored(doc)).recipient.employeeCode,
        jobTitle: null,
        departmentId: wh.departmentAId,
        departmentName: department,
      },
      lines: [
        {
          lineId: expect.any(String) as string,
          ...{ mrLineId: of.lines[2]?.lineId, qty: 3, notes: 'الرف الثالث' },
          ...{ itemId: last.id, itemCode: last.code, itemName: last.name },
          ...{ unitId: last.unitId, unitName, unitNow: null },
          ...{ returnedQty: null, returnableQty: null },
          ...{ leftQty: 3, onHandQty: 0 },
        },
        {
          lineId: expect.any(String) as string,
          ...{ mrLineId: of.lines[0]?.lineId, qty: 2, notes: null },
          ...{ itemId: first.id, itemCode: first.code, itemName: first.name },
          ...{ unitId: first.unitId, unitName, unitNow: null },
          ...{ returnedQty: null, returnableQty: null },
          ...{ leftQty: 5, onHandQty: 7 },
        },
      ],
      issuable: true,
      otherDrafts: [],
      returns: [],
      availableActions: [
        { key: 'edit', permission: CREATE, enabled: true, reason: null },
        { key: 'post', permission: CREATE, enabled: true, reason: null },
        { key: 'cancel', permission: CREATE, enabled: true, reason: null },
      ],
    });
    // What the store holds is told to whoever may write issues there, and not to a reader alone.
    const read = await record(doc, auditor);
    expect(read).toEqual({
      ...doc,
      lines: doc.lines.map((one) => ({ ...one, onHandQty: null })),
      availableActions: [],
    });
    const [row, ...more] = await trail(doc);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      action: 'create',
      actor: { userId: new Types.ObjectId(giver.id) },
    });
  });

  it('may hold no line, and is for anybody its writer’s key reaches, whatever their department', async () => {
    const { company, elsewhere, giver, neighbour, wh } = here;
    const of = await askedFor();
    const doc = await begun(of, [], giver, { recipientEmployeeId: neighbour.employeeId });
    expect(doc).toMatchObject({
      lines: [],
      lineCount: 0,
      notes: null,
      recipientName: 'موظف neighbour',
    });
    // B's worker: to A's keeper they are nobody, and the company's may hand them the goods.
    const ofB = { recipientEmployeeId: wh.keeperBId };
    refused(await write(giver, of, [], ofB), 404, 'NOT_FOUND');
    refused(await edit(giver, doc, ofB), 404, 'NOT_FOUND');
    const given = await begun(of, [], company, ofB);
    expect(given.recipientEmployeeId).toBe(wh.keeperBId);
    // Named again by A's keeper, they stand: another keeper chose them within their own reach.
    const kept = answered<Issue>(await edit(giver, given, { ...ofB, notes: 'x' }));
    expect(kept).toMatchObject({ ...ofB, recipientName: given.recipientName, notes: 'x' });
    // And A's request is none of B's keeper's, whoever works for them.
    refused(await write(elsewhere, of, [], ofB), 404, 'NOT_FOUND');
  });

  it('is for nobody who has left, at its create and at any save that names them', async () => {
    const { giver, wh, world } = here;
    const of = await askedFor();
    const leaver = { recipientEmployeeId: wh.leaverAId };
    refused(await write(giver, of, [], leaver), 422, LEFT, ['recipientEmployeeId:exited']);
    const { branchAId } = world;
    const id = await plantEmployee('ISS-L1', 'منى سمير', branchAId, wh.departmentAId, 'active');
    const doc = await begun(of, [some(of, 0, 1)], giver, { recipientEmployeeId: id });
    await EmployeeModel.updateOne({ _id: id }, { $set: { status: 'exited' } });
    refused(await edit(giver, doc, { recipientEmployeeId: id }), 422, LEFT, [
      'recipientEmployeeId:exited',
    ]);
    // A save that names nobody is not about them: its posting asks again.
    const saved = answered<Issue>(await edit(giver, doc, { notes: 'x' }));
    expect(saved).toMatchObject({ recipientName: 'منى سمير', notes: 'x' });
  });

  it('tells the unit its item is counted in now, once that is another', async () => {
    const { box } = here;
    const of = await askedFor();
    const doc = await begun(of, [some(of, 0, 1)]);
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

describe('what refuses a draft, and in what order (P6 plan §4.2)', () => {
  it('its body, its request, whether it gives out, its recipient, and then every line at once', async () => {
    const { asker, giver, wh } = here;
    const of = await askedFor([5, 4, 3]);
    const unknown = String(new Types.ObjectId());
    const wrong = [
      some(of, 0, 6),
      some(of, 1, 4),
      some(of, 1, 1),
      { mrLineId: unknown, qty: 1 },
      some(of, 2, 4),
    ];
    const why = [
      'lines.0.qty:qtyTooLarge:5',
      'lines.2.mrLineId:duplicateLine',
      'lines.3.mrLineId:unknownLine',
      'lines.4.qty:qtyTooLarge:3',
    ];
    const leaver = { recipientEmployeeId: wh.leaverAId };
    const doc = await begun(of);
    const attempts = [
      (to: { id: string }, lines: typeof wrong, over: Record<string, unknown> = {}) =>
        write(giver, to, lines, over),
      (_to: { id: string }, lines: typeof wrong, over: Record<string, unknown> = {}) =>
        edit(giver, doc, { lines, ...over }),
    ];
    await leaves(doc, async () => {
      expect((await write(giver, nowhere(), [{ ...some(of, 0, 1), itemId: 'x' }])).status).toBe(
        400,
      );
      refused(await write(giver, nowhere(), wrong, leaver), 404, 'NOT_FOUND');
      for (const attempt of attempts) {
        refused(await attempt(of, wrong), 422, BLOCKED, why);
        refused(await attempt(of, wrong, leaver), 422, LEFT, ['recipientEmployeeId:exited']);
        refused(await attempt(of, wrong, { recipientEmployeeId: unknown }), 404, 'NOT_FOUND');
      }
      // One that gives nothing out now refuses before its recipient and its lines are asked about.
      for (const status of [
        'pendingApproval',
        'rejected',
        'cancelled',
        'closed',
        'draft',
      ] as const) {
        await plantRequest(of, { status });
        for (const attempt of attempts) {
          refused(await attempt(of, wrong, leaver), 422, BLOCKED, NOT_ISSUABLE);
        }
      }
      await plantRequest(of, { status: 'approved' });
    });
    expect(await issuesOf(of)).toBe(1);
    expect(asker.employeeId).toBe(doc.recipientEmployeeId);
  });

  it('holds nothing of its request: two may name all of a line, and each is judged by what is left when it is saved', async () => {
    const { giver, second } = here;
    const of = await askedFor([5, 2]);
    const first = await begun(of, [some(of, 0, 5)]);
    const other = await begun(of, [some(of, 0, 5)], second);
    const draftOf = ({ id, createdAt }: Issue) => ({
      ...{ id, writtenBy: { ar: 'م م', en: 'T T' } },
      day: cairoYmd(new Date(createdAt)),
    });
    expect(other.otherDrafts).toEqual([draftOf(first)]);
    expect((await record(first)).otherDrafts).toEqual([draftOf(other)]);

    // One of them gives out three of it.
    await heldFor(of, 0, 3);
    await posted(answered<Issue>(await edit(second, other, { lines: [some(of, 0, 3)] })));
    const now = await record(first);
    expect(now).toMatchObject({ otherDrafts: [], issuable: true });
    expect(now.lines[0]).toMatchObject({ qty: 5, leftQty: 2 });
    // Its lines are judged when they are sent: a save about anything else is not.
    const noted = answered<Issue>(await edit(giver, first, { notes: 'x' }));
    refused(await edit(giver, noted, { lines: [some(of, 0, 3)] }), 422, BLOCKED, [
      'lines.0.qty:qtyTooLarge:2',
    ]);
    answered(await edit(giver, noted, { lines: [some(of, 0, 2)] }));

    // Nothing is left of its first line: a draft is written of the other, and names none of that one.
    await plantRequest(of, { 'lines.0.cancelledQty': 2 });
    refused(await write(giver, of, [some(of, 1, 1), some(of, 0, 1)]), 422, BLOCKED, [
      'lines.1.qty:qtyTooLarge:0',
    ]);
    expect((await begun(of, [some(of, 1, 1)])).lines).toMatchObject([{ qty: 1, leftQty: 2 }]);
  });
});

describe('a draft changed (P6 plan §4.2)', () => {
  it('under its version: a field left out is kept, null clears it, a line sent again keeps its id, and its store is copied afresh', async () => {
    const { giver, neighbour, second } = here;
    const of = await askedFor([5, 4, 3]);
    const created = await begun(of, [some(of, 0, 2), some(of, 1, 1)], giver, { notes: 'أولى' });
    const [one, two] = created.lines;
    const store = { ar: 'المخزن بعد نقله', en: 'The store, moved' };
    answered(
      await administrationApi(here.world.app, here.world.adminToken).patch(
        `/warehouses/${of.warehouse.warehouseId}`,
        { version: 0, name: store },
      ),
    );
    const noted = answered<Issue>(await edit(second, created, { notes: 'ثانية' }));
    expect(noted).toMatchObject({ version: 1, notes: 'ثانية', recipientName: 'موظف asker' });
    expect(noted.warehouse.name).toEqual(store);
    expect(noted.lines).toEqual(created.lines);

    const relined = answered<Issue>(
      await edit(giver, noted, {
        recipientEmployeeId: neighbour.employeeId,
        lines: [some(of, 2, 3), some(of, 0, 4, { notes: 'كلها' })],
      }),
    );
    expect(relined).toMatchObject({
      notes: 'ثانية',
      recipientName: 'موظف neighbour',
      lineCount: 2,
    });
    expect(relined.lines.map(({ mrLineId, qty, notes }) => [mrLineId, qty, notes])).toEqual([
      [of.lines[2]?.lineId, 3, null],
      [of.lines[0]?.lineId, 4, 'كلها'],
    ]);
    expect(relined.lines[1]?.lineId).toBe(one?.lineId);
    expect([one?.lineId, two?.lineId]).not.toContain(relined.lines[0]?.lineId);

    const emptied = answered<Issue>(await edit(giver, relined, { notes: null, lines: [] }));
    expect(emptied).toMatchObject({ notes: null, lines: [], version: 3 });
    // One row for each act, and none for a save that changed no fact.
    answered(await edit(giver, emptied, { notes: null }));
    expect((await trail(created)).map(({ action }) => action)).toEqual([
      ...['create', 'update', 'update', 'update'],
    ]);
  });

  it('is refused by whether it is found, the reach, the status, the version, and then by its request', async () => {
    const { elsewhere, giver, unit } = here;
    const of = await askedFor([5]);
    const doc = await begun(of);
    const stale = { ...doc, version: 7 };
    const wrong = { lines: [some(of, 0, 6)] };
    await leaves(doc, async () => {
      refused(await edit(giver, { ...stale, ...nowhere() }, wrong), 404, 'NOT_FOUND');
      refused(await edit(elsewhere, stale, wrong), 404, 'NOT_FOUND');
      refused(await edit(unit, stale, wrong), 403, 'FORBIDDEN');
      refused(await edit(giver, stale, wrong), 409, STALE);
      refused(await edit(giver, doc, wrong), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:5']);
    });
    answered(await edit(giver, doc, { notes: 'x' }));
    refused(await edit(giver, doc, { notes: 'y' }), 409, STALE);
    refused(await letGo(giver, doc), 409, STALE);
  });

  it('that another act overtook is refused by what the issue became', async () => {
    const { giver, second } = here;
    const of = await askedFor([5]);
    const doc = await begun(of);
    overtaken('updateById', async () => answered(await edit(second, doc, { notes: 'x' })));
    refused(await edit(giver, doc, { notes: 'y' }), 409, STALE);
    const noted = await record(doc);
    overtaken('moveStatus', async () => answered(await edit(second, noted, { notes: 'z' })));
    refused(await letGo(giver, noted), 409, STALE);
    const last = await record(doc);
    overtaken('updateById', async () => answered(await letGo(second, last)));
    refused(await edit(giver, last, { notes: 'y' }), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(await stored(doc)).toMatchObject({ status: 'cancelled', notes: 'z' });
  });
});

it('a cancel ends a draft for good, by anybody who writes in its store’s branch, and nothing is written on one that has ended', async () => {
  const { giver, second } = here;
  const of = await askedFor([5]);
  const doc = await begun(of, [some(of, 0, 2)]);
  // It asks no reason, and takes none.
  expect((await as(second).post(`${at(doc)}/cancel`, { version: 0, reason: 'x' })).status).toBe(
    400,
  );
  const ended = answered<Issue>(await letGo(second, doc));
  expect(ended).toMatchObject({
    ...{ status: 'cancelled', number: null, version: 1, cancelledByUserId: second.id },
    ...{ issuable: null, otherDrafts: [], availableActions: [] },
  });
  expect(ended.lines[0]).toMatchObject({ qty: 2, leftQty: null, onHandQty: null, unitNow: null });
  expect((await trail(doc)).map(({ action }) => action)).toEqual(['create', 'cancel']);

  // Its request is as it was all along.
  expect(await requestRecord(of)).toMatchObject({ version: of.version, issueStatus: 'notIssued' });

  await heldFor(of, 0, 2);
  const given = await posted(await begun(of, [some(of, 0, 2)]));
  for (const [one, status] of [
    [ended, 'cancelled'],
    [given, 'posted'],
  ] as const) {
    await leaves(one, async () => {
      for (const version of [0, 1, 9]) {
        for (const res of [
          await edit(giver, { ...one, version }, { notes: 'x' }),
          await letGo(giver, { ...one, version }),
        ]) {
          refused(res, 422, NOT_IN_STATUS, [`status:${status}`]);
        }
      }
    });
  }
  // Another draft of what is left may begin.
  await begun(of, [some(of, 0, 3)]);
});

describe('what a draft does to its request and its store (P6 plan §1.3 item 3, §7.5; OD-70 B)', () => {
  /** Refused for one draft, by whoever began it and the day: it has no number to be known by. */
  const heldBack = (res: Answer, by: Issue | undefined): void => {
    refused(res, 422, BLOCKED, ['issues:draft']);
    const day = cairoYmd(new Date(by?.createdAt ?? ''));
    expect(refusal(res).details).toMatchObject([{ message: `م م · ${day}` }]);
  };

  it('its request is not cancelled under it: the record says so, the answer says whose it is, and nothing of the cancel stays', async () => {
    const { giver, keeper } = here;
    const of = await askedFor([5]);
    expect(actsOf(await requestRecord(of, keeper))).toEqual(['cancel:on']);
    const doc = await begun(of, [some(of, 0, 2)]);
    expect(actsOf(await requestRecord(of, keeper))).toEqual(['cancel:draftIssue']);
    const before = [await requestStored(of), await requestTrail(of)];
    heldBack(await cancelRequest(keeper, of, 'لا حاجة إليه'), doc);
    expect([await requestStored(of), await requestTrail(of)]).toEqual(before);

    answered(await letGo(giver, doc));
    expect(actsOf(await requestRecord(of, keeper))).toEqual(['cancel:on']);
    answered(await cancelRequest(keeper, of, 'لا حاجة إليه'));
    refused(await write(giver, of), 422, BLOCKED, NOT_ISSUABLE);
  });

  it('a draft written while its request is being cancelled takes that cancel back', async () => {
    const { keeper } = here;
    const of = await askedFor([5]);
    let doc: Issue | undefined;
    setAdministrationHookForTests('materialRequest.cancel.beforeWrite', async () => {
      doc = await begun(of, [some(of, 0, 2)]);
    });
    heldBack(await cancelRequest(keeper, of, 'x'), doc);
    expect((await requestStored(of)).status).toBe('approved');
  });

  it('a request that was cancelled while its draft was being written leaves one that is let go of, and holds its store till then', async () => {
    const { giver, keeper } = here;
    const of = await askedFor([5]);
    overtaken('create', async () => answered(await cancelRequest(keeper, of, 'x')));
    const doc = await begun(of, [some(of, 0, 2)]);
    expect(doc.issuable).toBe(false);
    expect(actsOf(doc)).toEqual(['edit:notIssuable', 'post:notIssuable', 'cancel:on']);
    refused(await edit(giver, doc, { notes: 'x' }), 422, BLOCKED, NOT_ISSUABLE);

    const retire = () =>
      administrationApi(here.world.app, here.world.adminToken).patch(
        `/warehouses/${of.warehouse.warehouseId}`,
        { version: 0, isActive: false },
      );
    refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', ['isActive:openDocument']);
    answered(await letGo(giver, doc));
    answered(await retire());
  });

  it('a request past draft ends with no draft on it, whatever that draft is about', async () => {
    // Two requests, one draft: each is asked about its own alone.
    const { keeper } = here;
    const [of, other] = [await askedFor([5]), await askedFor([5])];
    await begun(other, [some(other, 0, 1)]);
    answered(await cancelRequest(keeper, of, 'x'));
    // And one that still waits on its chain, which can have none.
    const waiting = await askedFor([5]);
    await plantNumberedRequest(waiting, { status: 'pendingApproval' });
    answered(await cancelRequest(keeper, waiting, 'x'));
  });
});
