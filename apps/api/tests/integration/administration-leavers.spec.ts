// What becomes of a leaver's drafts, and what a store's history says when its keeper leaves, over real HTTP,
// HR's own employees and a real database (P6 plan §7.9, §7.10; P6.7). The daily task is run by the scheduler's
// route, as an administrator runs it by hand. `shared/leaver-drafts.spec.ts` has its pages and its failures,
// and `warehouse-keeper-exit.spec.ts` the row of a keeper.
//
// What a mocked spec cannot see: that the two collections give their drafts and no other request; that HR's
// answer, and not its absence, is what cancels; that a draft saved in between is not written over; that the
// record, its history and the store all say what happened; and that nobody is told.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { runWithContext } from '../../src/infrastructure/http/request-context';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { registerEmployeeBatchLookup } from '../../src/platform/directory';
import { emit } from '../../src/platform/kernel/event-bus';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { registerHrDirectorySeams } from '../../src/modules/hr/directory-seams';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { type LeaverDrafts } from '../../src/modules/administration/shared/leaver-drafts';
import { purchaseRequestLeaverDrafts } from '../../src/modules/administration/procurement/purchase-requests';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { materialRequestLeaverDrafts } from '../../src/modules/administration/warehouses/material-requests';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { administrationWarehouseRepository } from '../../src/modules/administration/warehouses/warehouses/warehouse.repository';
import {
  administrationApi,
  plantEmployee,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import { commandsOn, explainFind } from './helpers/explain-plan';
import { answered, as, heldAfterEach, item, store } from './helpers/stock-adjustment-world';
import {
  ASKER_KEYS,
  bootDecisions,
  draft,
  edit,
  line,
  record,
  requester,
  returned,
  stored,
  submitted,
  trail,
  type DecisionWorld,
  type Detail,
  type Requester,
} from './helpers/material-request-world';

const TASK = 'administration.leaverDrafts';
const WHY = 'انتهاء خدمة مقدم الطلب';
const NOBODY = { userId: null, ip: null, userAgent: null };
const ASKS = ['view', 'create', 'edit'].map((act) => `administrationPurchaseRequest.${act}`);

let here: DecisionWorld;
let world: AdministrationWorld;
let wh: WarehouseWorld;

beforeAll(async () => {
  here = await bootDecisions('leavers');
  ({ world, wh } = here);
}, 180_000);
afterAll(stopAdministration);
// HR answers again after a case that had it absent.
afterEach(() => {
  registerHrDirectorySeams();
  vi.restoreAllMocks();
});
afterEach(heldAfterEach);

/** Whoever keeps the company's list of stores. */
const stores = () => administrationApi(world.app, wh.orgToken);

let hired = 0;
/** Somebody at work who asks both the stores and the buyers. */
const asker = (): Promise<Requester> => {
  hired += 1;
  return requester(
    `leaver-${String(hired)}`,
    { branchId: world.branchAId, departmentId: wh.departmentAId },
    { keys: [...ASKER_KEYS, ...ASKS] },
  );
};
/** As HR leaves somebody whose service has ended. */
const gone = async ({ employeeId }: Requester): Promise<void> => {
  const _id = new Types.ObjectId(employeeId);
  const left = await EmployeeModel.collection.updateOne({ _id }, { $set: { status: 'exited' } });
  expect(left.modifiedCount).toBe(1);
};

type Purchase = AdministrationPurchaseRequestDetailDto;
const purchase = async (who: Requester): Promise<Purchase> =>
  answered<Purchase>(await as(who).post('/purchase-requests', { lines: [] }), 201);
const storedPurchase = ({ id }: { id: string }) =>
  AdministrationPurchaseRequestModel.findById(id).lean().exec();
const rowsOf = (entityType: string, { id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': entityType, 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** The task, as an administrator runs it by hand and the worker each morning; its answer. */
const ran = async (): Promise<number> => {
  const res = await request(world.app)
    .post(`/api/v1/platform/scheduled-tasks/${TASK}/run`)
    .set('Authorization', `Bearer ${world.adminToken}`);
  return res.status;
};

describe('the drafts of somebody who has left (§7.10; P6.7)', () => {
  it('are cancelled, of both kinds, by nobody and with the reason of it; their history says so, and nobody is told', async () => {
    const who = await asker();
    const [shop, piece] = [await store(), await item()];
    const wanted = await draft(shop, [line(piece)], who);
    const bought = await purchase(who);
    // While the draft stands, its store does not retire: why a leaver's is not left where it is.
    const retire = () =>
      stores().patch(`/warehouses/${shop.id}`, {
        ...{ version: shop.version, isActive: false },
      });
    expect((await retire()).status).toBe(422);

    // At work, whoever they are: nothing of theirs is touched.
    expect(await ran()).toBe(204);
    expect([(await stored(wanted)).status, (await storedPurchase(bought))?.status]).toEqual([
      'draft',
      'draft',
    ]);

    await gone(who);
    const notices = await NotificationModel.countDocuments({});
    expect(await ran()).toBe(204);

    const ended = {
      status: 'cancelled',
      cancelledByUserId: null,
      cancelReason: WHY,
      cancelledAt: expect.any(Date) as Date,
      number: null,
    };
    expect(await stored(wanted)).toMatchObject({ ...ended, __v: wanted.version + 1 });
    expect(await storedPurchase(bought)).toMatchObject({ ...ended, __v: bought.version + 1 });
    const row = {
      action: 'cancel',
      actor: NOBODY,
      changes: [
        { field: 'status', old: 'draft', new: 'cancelled' },
        { field: 'reason', old: null, new: WHY },
        { field: 'source', old: null, new: TASK },
      ],
    };
    expect((await rowsOf('materialRequest', wanted)).at(-1)).toMatchObject(row);
    expect((await rowsOf('purchaseRequest', bought)).at(-1)).toMatchObject(row);
    expect(await NotificationModel.countDocuments({}), 'nobody is told').toBe(notices);

    // As their colleagues read it: ended, for that reason, and by no person.
    const read = await record(wanted, here.reader);
    expect([read.status, read.cancelReason, read.cancelledByUserId]).toEqual([
      ...['cancelled', WHY],
      null,
    ]);
    expect((await retire()).status).toBe(200);

    // Once is all: the next morning finds no draft of theirs.
    expect(await ran()).toBe(204);
    expect(await trail(wanted)).toHaveLength(2);
  });

  it('only the drafts: what they had sent to its approvers waits for them still, and is not read', async () => {
    const who = await asker();
    const sent = await submitted(await draft(await store(), [line(await item())], who), who);
    const bought = await purchase(who);
    await AdministrationPurchaseRequestModel.updateOne(
      { _id: bought.id },
      { $set: { status: 'pendingApproval' } },
    );
    await gone(who);
    const read = async (drafts: LeaverDrafts): Promise<string[]> =>
      (await drafts.pageAfter(null)).map(({ _id }) => String(_id));
    expect(await read(materialRequestLeaverDrafts)).not.toContain(sent.id);
    expect(await read(purchaseRequestLeaverDrafts)).not.toContain(bought.id);
    expect(await ran()).toBe(204);
    expect(await stored(sent)).toMatchObject({ status: 'pendingApproval', __v: sent.version });
    expect((await storedPurchase(bought))?.status).toBe('pendingApproval');
  });

  it('one that was returned for amendment is a draft again: it is cancelled, and keeps its number', async () => {
    const who = await asker();
    const sent = await submitted(await draft(await store(), [line(await item())], who), who);
    const back = answered<Detail>(await returned(here.unitHead, sent));
    expect([back.status, back.number]).toEqual(['draft', sent.number]);
    expect(sent.number).toEqual(expect.stringMatching(/^MR-/));
    await gone(who);
    expect(await ran()).toBe(204);
    expect(await stored(sent)).toMatchObject({
      ...{ status: 'cancelled', number: sent.number, cancelReason: WHY, cancelledByUserId: null },
    });
  });

  it('asks HR, and does not guess: an answer that names nobody, and no answer at all, cancel nothing', async () => {
    const who = await asker();
    const wanted = await draft(await store(), [], who);
    await gone(who);
    const stands = async () => {
      expect(await stored(wanted)).toMatchObject({ status: 'draft', __v: wanted.version });
    };

    registerEmployeeBatchLookup(() => Promise.resolve(new Map()));
    expect(await ran()).toBe(204);
    await stands();

    // Told that it failed, the scheduler runs it again.
    registerEmployeeBatchLookup(() => Promise.reject(new Error('HR is away')));
    expect(await ran()).not.toBe(204);
    await stands();

    registerHrDirectorySeams();
    expect(await ran()).toBe(204);
    expect((await stored(wanted)).status).toBe('cancelled');
  });

  it('is not written over by a save in between: that one is left to the next morning', async () => {
    const who = await asker();
    const [raced, other] = [
      await draft(await store(), [], who),
      await draft(await store(), [], who),
    ];
    await gone(who);
    const pageAfter = materialRequestLeaverDrafts.pageAfter;
    let saved: Detail | undefined;
    vi.spyOn(materialRequestLeaverDrafts, 'pageAfter').mockImplementationOnce(async (lastId) => {
      const page = await pageAfter(lastId);
      saved = answered<Detail>(await edit(who, raced, { notes: 'تعديل أخير' }));
      return page;
    });

    expect(await ran()).toBe(204);
    expect(await stored(raced)).toMatchObject({
      ...{ status: 'draft', notes: 'تعديل أخير', __v: saved?.version },
    });
    expect((await stored(other)).status).toBe('cancelled');
    expect((await trail(raced)).map(({ action }) => action)).toEqual(['create', 'update']);

    expect(await ran()).toBe(204);
    expect((await stored(raced)).status).toBe('cancelled');
  });
});

describe('the exit of a store’s keeper (§7.9; P6.7)', () => {
  const named = (keeper: string, over: Record<string, unknown> = {}) =>
    store({ responsibleEmployeeId: keeper, ...over });
  /** HR's event, sent as HR sends it: within the request of whoever ends the service. */
  const exits = (employeeId: string): Promise<void> =>
    runWithContext({ requestId: 'req_leaver', actor: { ...NOBODY, userId: world.adminId } }, () =>
      emit('hr.employee.exited', {
        ...{ employeeId, code: 'ADM-K-90', exitType: 'resignation', effectiveDate: '2027-01-02' },
      }),
    );
  const hire = (code: string): Promise<string> =>
    plantEmployee(code, 'أمين مخزن', world.branchAId, wh.departmentAId, 'active');

  it('is a row in the history of every store that names them, a retired one too, and changes none of them', async () => {
    const [keeper, another] = [await hire('ADM-K-90'), await hire('ADM-K-91')];
    const theirs = [await named(keeper), await named(keeper)];
    const [kept, unkept] = [await named(another), await store()];
    const closed = theirs[1] as AdministrationWarehouseDto;
    answered(
      await stores().patch(`/warehouses/${closed.id}`, {
        ...{ version: closed.version, isActive: false },
      }),
    );
    const all = () =>
      AdministrationWarehouseModel.find({
        _id: { $in: [...theirs, kept, unkept].map(({ id }) => id) },
      })
        .sort({ _id: 1 })
        .lean()
        .exec();
    const [before, notices] = [await all(), await NotificationModel.countDocuments({})];

    await exits(keeper);
    // The bus hands it over after the act that sent it has gone on.
    const told = async () =>
      (await rowsOf('warehouse', closed)).some(({ action }) => action === 'alertRaised');
    await vi.waitFor(async () => expect(await told()).toBe(true), { timeout: 10_000 });

    for (const one of theirs) {
      expect((await rowsOf('warehouse', one)).at(-1)).toMatchObject({
        action: 'alertRaised',
        actor: NOBODY,
        changes: [
          { field: 'exitedEmployeeId', old: null, new: keeper },
          { field: 'source', old: null, new: 'hr.employee.exited' },
        ],
      });
    }
    for (const one of [kept, unkept]) {
      expect((await rowsOf('warehouse', one)).map(({ action }) => action)).toEqual(['create']);
    }
    expect(await all()).toEqual(before);
    expect(await NotificationModel.countDocuments({})).toBe(notices);
  });

  it('is asked of the index of the keepers, and reads no other store', async () => {
    const keeper = await hire('ADM-K-92');
    await named(keeper);
    const collection = AdministrationWarehouseModel.collection;
    const sent = await commandsOn(collection.name, () =>
      administrationWarehouseRepository.keptBy(keeper),
    );
    expect(sent.map(({ commandName }) => commandName)).toEqual(['find']);
    const [find] = sent;
    if (find === undefined) throw new Error('the stores were asked');
    const plan = await explainFind(collection, find);
    expect(plan.indexes, plan.text).toEqual(['ix_responsible']);
    expect([plan.returned, plan.docsExamined], plan.text).toEqual([1, 1]);
  });
});
