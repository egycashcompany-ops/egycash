// What a stock adjustment tells, over real HTTP, real grants and a real database (P5 plan §11, §12.2;
// P5.11a): whoever it waits on, rung by rung; whoever wrote it, of what became of it; whoever may step in,
// once nobody on its chain can decide it; its approvers again each morning; and senior management's page,
// its decision, its note and its figure. What an act does is `administration-stock-adjustment-decisions`'s.
//
// What a mocked spec cannot see: who holds a rung of the chain the platform picked, less those the pairs
// keep off it; a notice that is sent only for an act that landed, and once; a template that is not there to
// send; and that the page, the record and the notice are of the same adjustment.
//
// A case reads EVERY notice about its adjustment, so that one sent to somebody else fails it too.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ExecutiveTemplates,
  notificationTargetPath,
  type ExecutiveDecisionDto,
  type ExecutiveFiguresDto,
} from '@ecms/contracts';
import { approvalService } from '../../src/platform/approvals';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { rbacService } from '../../src/platform/rbac';
import { ExecutiveDecisionNoteModel } from '../../src/modules/executive/decisions/decision-note.model';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { stockAdjustmentSweeps } from '../../src/modules/administration/warehouses/stock-adjustments';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import {
  data,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  APPROVE,
  CREATE,
  OVERRIDE,
  VIEW,
  answered,
  as,
  atLastRung,
  bootAdjustments,
  cancel,
  change,
  decide,
  draft,
  heldAfterEach,
  holding,
  into,
  item,
  out,
  person,
  plant,
  record,
  refused,
  returned,
  store,
  stored,
  submit,
  submitted,
  trail,
  writeChain,
  type Answer,
  type Detail,
  type Person,
  type Read,
} from './helpers/stock-adjustment-world';

const PAGE = 'executiveDecision.view';
const OF = 'administration.stockAdjustment';
const DAY = 24 * 60 * 60 * 1000;

let world: AdministrationWorld;
let wh: WarehouseWorld;
let box: { id: string };
let keeper: Person;
let colleague: Person;
let company: Person;
let branchHead: Person;
let unitHead: Person;
let companyHead: Person;
/** Writes adjustments in branch A and stands on its rung, so may approve another's and never their own. */
let author: Person;
/** On the company's rung, and reads senior management's page. */
let director: Person;
/** Reads that page, its notes and its figures, and holds no key of an adjustment. */
let secretary: Person;
/** The override over the company, and the key that reads the adjustments. */
let overrider: Person;

const ids = (...people: { id: string }[]): string[] => people.map(({ id }) => id).sort();
/** Each rung of branch A's chain, whole. The system's administrator holds every key for the company. */
const onBranchRung = (): string[] => ids(branchHead, author);
const onCompanyRung = (): string[] => ids({ id: world.adminId }, companyHead, director);

/** One line to take `qty` out of a store of branch A that holds `had` of it, drafted by its keeper. */
const taking = async (had = 9, qty = 1, over: Record<string, unknown> = {}, who = keeper) => {
  const [warehouse, pen] = [await store(over), await item()];
  if (had > 0) await holding(warehouse, pen, had);
  return { warehouse, pen, doc: await draft(warehouse, [out(pen, qty)], who) };
};
const sent = async (): Promise<Detail> => submitted((await taking()).doc);

const rowsOf = ({ id }: { id: string }) =>
  NotificationModel.find({ 'entityRef.entityId': id }).sort({ _id: 1 }).lean().exec();
/** Every notice about one adjustment, by its template: whom it was sent to, as often as it was. */
const told = async (doc: { id: string }): Promise<Record<string, string[]>> => {
  const by: Record<string, string[]> = {};
  for (const { templateKey, recipientUserId } of await rowsOf(doc)) {
    (by[templateKey.replace(`${OF}.`, '')] ??= []).push(String(recipientUserId));
  }
  for (const people of Object.values(by)) people.sort();
  return by;
};
const keysOf = async (template: string, doc: { id: string }): Promise<(string | null)[]> => [
  ...new Set(
    (await rowsOf(doc))
      .filter(({ templateKey }) => templateKey === `${OF}.${template}`)
      .map(({ idempotencyKey }) => idempotencyKey),
  ),
];
const onHand = async (warehouse: { id: string }, { id }: { id: string }): Promise<number | null> =>
  (
    await AdministrationStockBalanceModel.findOne({ warehouseId: warehouse.id, itemId: id })
      .lean()
      .exec()
  )?.onHandQty ?? null;

/** The scheduled task as an administrator runs it by hand, which the worker runs each morning. */
const sweep = async (): Promise<void> => {
  const res = await request(world.app)
    .post(`/api/v1/platform/scheduled-tasks/administration.stockAdjustmentApprovals/run`)
    .set('Authorization', `Bearer ${world.adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(204);
};
/** As an administrator leaves the catalog who switched the adjustments' notices off. */
const withTemplatesOff = async (act: () => Promise<void>): Promise<void> => {
  const turn = (status: 'active' | 'inactive') =>
    NotificationTemplateModel.updateMany(
      { key: { $regex: `^${OF.replaceAll('.', '\\.')}\\.` } },
      { $set: { status } },
    ).exec();
  expect((await turn('inactive')).modifiedCount).toBe(7);
  try {
    await act();
  } finally {
    await turn('active');
  }
};

beforeAll(async () => {
  ({ world, wh, box, keeper, colleague, company, branchHead, unitHead, companyHead } =
    await bootAdjustments('adjustment-notices'));
  const inA = { branchId: world.branchAId };
  author = await person('author', [VIEW, CREATE, APPROVE], 'branch', inA, { branchIds: [] });
  director = await person('director', [PAGE, APPROVE], 'organization', inA);
  secretary = await person(
    'secretary',
    [PAGE, 'executiveDecision.note', 'executiveOverview.view'],
    'organization',
    inA,
  );
  overrider = await person('overrider', [OVERRIDE, VIEW], 'organization');
  // Who may step in and opens no adjustment, so is told of none: no case names them in what it expects.
  await person('blind-overrider', [OVERRIDE], 'organization');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

afterEach(async () => {
  vi.restoreAllMocks();
  await heldAfterEach();
});

describe('whom its acts tell (P5 plan §11.1)', () => {
  it('whom it waits on, rung by rung, and whoever wrote it once the last approval posts it', async () => {
    const { warehouse, pen, doc } = await taking(9, 4);
    expect(await told(doc), 'a draft tells nobody').toEqual({});
    const waits = answered(await submit(doc, colleague));
    expect(await told(doc)).toEqual({ awaitingDecision: onBranchRung() });

    const passed = answered(await decide(branchHead, waits, 'approved'));
    const asked = [...onBranchRung(), ...onCompanyRung()].sort();
    // The next rung's, and the first's not a second time.
    expect(await told(doc)).toEqual({ awaitingDecision: asked });

    expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
    expect(await onHand(warehouse, pen)).toBe(5);
    expect(await told(doc)).toEqual({ awaitingDecision: asked, approved: [keeper.id] });

    const rows = await rowsOf(doc);
    const last = rows.at(-1);
    expect(last).toMatchObject({
      category: 'workflow',
      title: { ar: 'تم اعتماد تسوية مخزنية', en: 'Stock adjustment approved' },
      body: {
        ar: `تم اعتماد التسوية المخزنية ${waits.number ?? ''} وتحديث أرصدة المخزن.`,
        en: `Stock adjustment ${waits.number ?? ''} was approved, and the warehouse's balances were updated.`,
      },
      data: { number: waits.number },
      idempotencyKey: null,
    });
    // It opens the adjustment, which whoever is told may read.
    expect(notificationTargetPath(last?.entityRef ?? null, 'n1')).toBe(
      `/administration/stock-adjustments/${doc.id}`,
    );
    expect((await record(doc, keeper)).status).toBe('posted');
    // Its number, and nothing of the warehouse, the item or the line.
    for (const { title, body, data: said } of rows) {
      expect(said).toEqual({ number: waits.number });
      const text = JSON.stringify([title, body]);
      for (const fact of [warehouse.code, warehouse.name.ar, pen.code, pen.name.ar, 'فرع أ']) {
        expect(text).not.toContain(fact);
      }
    }
  });

  it('the department’s own head for a store that names one, and nobody on the branch’s rung', async () => {
    const { doc } = await taking(9, 1, { departmentId: wh.departmentAId });
    await submitted(doc);
    expect(await told(doc)).toEqual({ awaitingDecision: [unitHead.id] });
  });

  it('whoever wrote it, and not who sent it for them, when it is returned and when it is rejected', async () => {
    const { doc } = await taking();
    const waits = answered(await submit(doc, colleague));
    const back = answered(await returned(branchHead, waits));
    expect(await told(doc)).toEqual({ awaitingDecision: onBranchRung(), returned: [keeper.id] });

    const again = answered(await submit(back, colleague));
    const twice = [...onBranchRung(), ...onBranchRung()].sort();
    expect(await told(doc), 'a new round asks its first rung again').toEqual({
      awaitingDecision: twice,
      returned: [keeper.id],
    });
    answered(await decide(branchHead, again, 'rejected', 'لا يوجد محضر'));
    expect(await told(doc)).toEqual({
      awaitingDecision: twice,
      returned: [keeper.id],
      rejected: [keeper.id],
    });
    expect(JSON.stringify(await rowsOf(doc))).not.toContain('محضر');
  });

  it('those it waited on, when it is cancelled meanwhile; nobody for a draft, one that was returned among them', async () => {
    const waits = await sent();
    answered(await cancel(waits, 'سُجلت خطأ'));
    expect(await told(waits)).toEqual({
      awaitingDecision: onBranchRung(),
      cancelled: onBranchRung(),
    });
    // Past its first rung it waits on the company's, and whoever settled the first hears no more of it.
    const passed = await atLastRung((await taking()).doc);
    answered(await cancel(passed, 'سُجلت خطأ'));
    expect((await told(passed)).cancelled).toEqual(onCompanyRung());

    const { doc } = await taking();
    answered(await cancel(doc));
    expect(await told(doc)).toEqual({});
    const back = answered(await returned(branchHead, await sent()));
    answered(await cancel(back, 'سُجلت خطأ'));
    expect(Object.keys(await told(back))).toEqual(['awaitingDecision', 'returned']);
  });

  it('never whoever wrote it or sent it, though they stand on its rung; and whoever only changed it, all the same', async () => {
    const theirs = answered(await submit((await taking(9, 1, {}, author)).doc, author));
    expect(await told(theirs)).toEqual({ awaitingDecision: [branchHead.id] });
    const forAnother = answered(await submit((await taking()).doc, author));
    expect(await told(forAnother)).toEqual({ awaitingDecision: [branchHead.id] });
    const { doc } = await taking();
    const changed = answered<Detail>(
      await as(author).patch(`/stock-adjustments/${doc.id}`, {
        version: doc.version,
        notes: 'راجعتها',
      }),
    );
    await submitted(changed);
    expect(await told(doc)).toEqual({ awaitingDecision: onBranchRung() });
  });

  it('nobody of an approval that is refused, for the stock it lacks or for an item counted otherwise since', async () => {
    const { warehouse, pen, doc } = await taking(2, 3);
    const short = await atLastRung(doc);
    const paper = await item();
    const recounted = await atLastRung(await draft(warehouse, [into(paper, 5)]));
    await change('/items', paper, { unitId: box.id });
    for (const [waits, status, code, detail] of [
      [short, 422, 'ADMINISTRATION_INSUFFICIENT_STOCK', 'lines.0.qty:insufficientStock:2'],
      [recounted, 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', 'lines.0.itemId:unitChanged'],
    ] as const) {
      const before = await told(waits);
      refused(await decide(companyHead, waits, 'approved'), status, code, [detail]);
      expect(await told(waits)).toEqual(before);
      expect(before.approved).toBeUndefined();
      expect(await stored(waits)).toMatchObject({ status: 'pendingApproval', __v: waits.version });
    }
    expect([await onHand(warehouse, pen), await onHand(warehouse, paper)]).toEqual([2, 0]);
  });

  it('its writer once, of two last approvals at once', async () => {
    const waits = await atLastRung((await taking()).doc);
    const answers = await Promise.all(
      [companyHead, director].map((who) => decide(who, waits, 'approved')),
    );
    expect(answers.filter(({ status }) => status < 300)).toHaveLength(1);
    expect((await told(waits)).approved).toEqual([keeper.id]);
  });

  it('nobody, and every act stands, when its notices cannot be sent', async () => {
    const { warehouse, pen, doc } = await taking(9, 4);
    const [toReject, toCancel] = [(await taking()).doc, (await taking()).doc];
    await withTemplatesOff(async () => {
      const back = answered(await returned(branchHead, await submitted(doc)));
      const passed = answered(await decide(branchHead, answered(await submit(back)), 'approved'));
      expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
      const refusedOne = await decide(branchHead, await submitted(toReject), 'rejected', 'خطأ');
      expect(answered(refusedOne).status).toBe('rejected');
      expect(answered(await cancel(await submitted(toCancel), 'خطأ')).status).toBe('cancelled');
    });
    expect(await onHand(warehouse, pen)).toBe(5);
    for (const one of [doc, toReject, toCancel]) expect(await told(one)).toEqual({});
  });

  it('nobody, and the act stands, when it cannot be read whom it waits on now', async () => {
    const [toDecide, toCancel] = [await sent(), await sent()];
    vi.spyOn(approvalService, 'currentApprovers').mockRejectedValue(
      new Error('the engine could not be read'),
    );
    expect(answered(await decide(branchHead, toDecide, 'approved'))).toMatchObject({
      status: 'pendingApproval',
      approvalTrail: { currentStep: 1 },
    });
    expect(answered(await cancel(toCancel, 'خطأ')).status).toBe('cancelled');
    // Not even as one that nobody can decide: nothing says so.
    for (const one of [toDecide, toCancel]) {
      expect(await told(one)).toEqual({ awaitingDecision: onBranchRung() });
    }
  });
});

describe('once nobody on its chain can decide it (P5 plan §11.1; P2 plan §8.6)', () => {
  it('tells whoever may step in, right after the decision that left it there and once that day, and again the next morning', async () => {
    // A store of B whose chain ends at its department's head, who wrote this one.
    const inB = { branchId: world.branchBId, departmentId: wh.departmentBId };
    const sole = await person('sole', [VIEW, CREATE, OVERRIDE], 'branch', inB, { branchIds: [] });
    const role = await rbacService.createRole(
      { name: { ar: 'رئيس قسم ب', en: 'Head of B' }, permissionKeys: [APPROVE] },
      world.adminId,
    );
    await rbacService.assignRole(
      {
        userId: sole.id,
        roleId: String(role._id),
        scope: 'department',
        departmentCatalogId: wh.departmentCatalogId,
        branchIds: [],
      },
      world.adminId,
    );
    sole.token = await world.login(sole.email);
    const headB = await person('head-b', [APPROVE], 'branch', inB, { branchIds: [] });
    await writeChain({ departmentCatalogId: wh.departmentCatalogId, branchId: world.branchBId }, [
      'branch',
      'unit',
    ]);
    const { doc } = await taking(9, 1, inB, sole);
    const waits = answered(await submit(doc, sole));
    expect(await told(doc)).toEqual({ awaitingDecision: [headB.id] });

    // Decided by an override: who settled a rung decides no second, and may still return it.
    const passed = answered(await decide(overrider, waits, 'approved'));
    expect(passed.status).toBe('pendingApproval');
    // Its writer holds the override in B and may open it, and may never decide it.
    const stepIn = ids({ id: world.adminId }, overrider);
    const once = { awaitingDecision: [headB.id], stuck: stepIn };
    expect(await told(doc)).toEqual(once);
    await sweep();
    expect(await told(doc), 'the day’s own sweep says it no second time').toEqual(once);
    const tomorrow = new Date(Date.now() + DAY);
    await stockAdjustmentSweeps.run(tomorrow);
    expect(await told(doc)).toEqual({ ...once, stuck: [...stepIn, ...stepIn].sort() });
    expect(await keysOf('stuck', doc)).toEqual(
      [new Date(), tomorrow].map((at) => `${OF}.stuck:${doc.id}:1:${cairoYmd(at)}`),
    );

    answered(await returned(overrider, passed));
    expect((await told(doc)).returned).toEqual([sole.id]);
  });

  it('of a store that names no department, and not whoever may step in over its branch alone: no act on its department’s rung is theirs', async () => {
    const inB = { branchId: world.branchBId };
    await writeChain({ departmentCatalogId: null, ...inB }, ['branch', 'unit']);
    const approver = await person('approver-b', [APPROVE], 'branch', inB, { branchIds: [] });
    const overB = await person('over-b', [OVERRIDE, VIEW], 'branch', inB, { branchIds: [] });
    const { doc } = await taking(9, 1, inB, company);
    const waits = answered(await submit(doc, company));
    const passed = answered(await decide(approver, waits, 'approved'));
    expect((await told(doc)).stuck).toEqual(ids({ id: world.adminId }, overrider));
    const notTheirs = 'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP';
    refused(await decide(overB, passed, 'approved'), 422, notTheirs);
    refused(await returned(overB, passed), 422, notTheirs);
  });
});

describe('each morning of a wait (P5 plan §11.2)', () => {
  /** As if it had been sent, or its first rung settled, two days ago. */
  const before = (): Date => new Date(Date.now() - 2 * DAY);

  it('reminds its approvers from the day after, once a day, and writes nothing', async () => {
    const waiting = await sent();
    const theirs = answered(await submit((await taking(9, 1, {}, author)).doc, author));
    const passed = await atLastRung((await taking()).doc);
    const passedToday = await atLastRung((await taking()).doc);
    const today = await sent();
    const cancelled = await sent();
    for (const doc of [waiting, theirs, passed, passedToday, cancelled]) {
      await plant(doc, { submittedAt: before() });
    }
    await plant(passed, { 'approvalSteps.0.decidedAt': before() });
    answered(await cancel(await record(cancelled), 'سُجلت خطأ'));
    const rows = await trail(waiting);

    await sweep();
    await sweep();

    const reminded = async (doc: Read) => (await told(doc)).reminder;
    expect(await reminded(waiting)).toEqual(onBranchRung());
    expect(await reminded(theirs), 'never whoever wrote it').toEqual([branchHead.id]);
    expect(await reminded(passed)).toEqual(onCompanyRung());
    for (const doc of [passedToday, today, cancelled]) expect(await reminded(doc)).toBeUndefined();
    const day = cairoYmd(new Date());
    expect(await keysOf('reminder', waiting)).toEqual([`${OF}.reminder:${waiting.id}:0:${day}`]);
    expect(await keysOf('reminder', passed)).toEqual([`${OF}.reminder:${passed.id}:1:${day}`]);
    expect((await stored(waiting)).__v).toBe(waiting.version);
    expect(await trail(waiting)).toEqual(rows);
  });

  it('tells nobody of one whose department left its branch, and of the rest all the same', async () => {
    const { doc } = await taking(9, 1, { departmentId: wh.departmentAId });
    await submitted(doc);
    const other = await sent();
    await plant(doc, {
      departmentId: new Types.ObjectId(wh.departmentBId),
      submittedAt: before(),
    });
    await plant(other, { submittedAt: before() });
    await sweep();
    expect(await told(doc)).toEqual({ awaitingDecision: [unitHead.id] });
    expect((await told(other)).reminder).toEqual(onBranchRung());
  });

  it('fails when it could not send, and the run after it makes that good', async () => {
    const waiting = await sent();
    await plant(waiting, { submittedAt: before() });
    await withTemplatesOff(async () => {
      await expect(stockAdjustmentSweeps.run()).rejects.toThrow(/could not sweep \d+ adjustment/);
    });
    expect((await told(waiting)).reminder).toBeUndefined();
    await sweep();
    expect((await told(waiting)).reminder).toEqual(onBranchRung());
  });
});

describe('on senior management’s page (P5 plan §11.4)', () => {
  const executive = (who: Person) => ({
    get: (path: string): Promise<Answer> =>
      request(world.app)
        .get(`/api/v1/executive${path}`)
        .set('Authorization', `Bearer ${who.token}`)
        .then((res) => res),
    post: (path: string, body: object): Promise<Answer> =>
      request(world.app)
        .post(`/api/v1/executive${path}`)
        .set('Authorization', `Bearer ${who.token}`)
        .send(body)
        .then((res) => res),
  });
  const listed = async (who: Person): Promise<ExecutiveDecisionDto[]> => {
    const res = await executive(who).get('/decisions?pageSize=100');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body as { meta: { unavailable: string[] } }).meta.unavailable).toEqual([]);
    return data<ExecutiveDecisionDto[]>(res);
  };
  const rowOf = async (who: Person, { id }: { id: string }) =>
    (await listed(who)).find((row) => row.id === id);
  const decideThere = (who: Person, { id, version }: Read, comment: string | null = null) =>
    executive(who).post(`/decisions/${OF}/${id}/decide`, {
      decision: comment === null ? 'approved' : 'rejected',
      comment,
      version,
    });
  /** Older than any other that waits, so that the page's hundred hold it. */
  const longAgo = (doc: Read, day: string) =>
    plant(doc, { submittedAt: new Date(`${day}T08:00:00.000Z`) });

  it('one at the company’s rung is a row for whoever opens the page, decided there by whoever holds the rung', async () => {
    const { warehouse, pen, doc } = await taking(9, 4);
    const waits = await submitted(doc);
    await longAgo(waits, '2025-01-02');
    expect(await rowOf(secretary, doc), 'still with its own branch').toBeUndefined();
    const passed = answered(await decide(branchHead, waits, 'approved'));

    const row = {
      id: doc.id,
      requestType: OF,
      number: waits.number,
      requesterName: 'م م',
      departmentName: null,
      branchId: world.branchAId,
      detail: { kind: 'stockAdjustment', lineCount: 1, warehouseName: warehouse.name },
      waitingSince: '2025-01-02T08:00:00.000Z',
      path: `/administration/stock-adjustments/${doc.id}`,
      version: passed.version,
      notes: [],
    };
    expect(await rowOf(secretary, doc)).toEqual({ ...row, mayDecide: false });
    expect(await rowOf(director, doc)).toEqual({ ...row, mayDecide: true });

    // The page's own key, then the adjustment's; then its version, and what its record would refuse.
    refused(await decideThere(companyHead, passed), 403, 'FORBIDDEN');
    refused(await decideThere(secretary, passed), 404, 'NOT_FOUND');
    refused(await decideThere(director, waits), 409, 'STALE_DOCUMENT');
    expect((await stored(doc)).status).toBe('pendingApproval');

    const done = await decideThere(director, passed);
    expect([done.status, done.text]).toEqual([204, '']);
    expect(await stored(doc)).toMatchObject({
      status: 'posted',
      postedByUserId: new Types.ObjectId(director.id),
    });
    expect(await onHand(warehouse, pen)).toBe(5);
    expect((await told(doc)).approved).toEqual([keeper.id]);
    expect(await rowOf(director, doc)).toBeUndefined();
    refused(await decideThere(director, passed), 422, 'ADMINISTRATION_APPROVAL_NOT_PENDING', [
      'status:posted',
    ]);
  });

  it('is refused there in its own words, and rejected there with a reason', async () => {
    const waits = await atLastRung((await taking(1, 4)).doc);
    refused(await decideThere(director, waits), 422, 'ADMINISTRATION_INSUFFICIENT_STOCK', [
      'lines.0.qty:insufficientStock:1',
    ]);
    expect((await decideThere(director, waits, 'لا يوجد محضر')).status).toBe(204);
    expect(await stored(waits)).toMatchObject({
      status: 'rejected',
      approvalSteps: [{}, { comment: 'لا يوجد محضر' }],
    });
    expect((await told(waits)).rejected).toEqual([keeper.id]);
  });

  it('a note beside one reaches whoever it waits on now, and opens it; one that waits no longer takes none', async () => {
    const waits = await atLastRung((await taking()).doc);
    const write = (note: string) =>
      executive(secretary).post(`/decisions/${OF}/${waits.id}/notes`, { note });
    const written = await write('يُنتهى منها قبل الجرد');
    expect(written.status, JSON.stringify(written.body)).toBe(201);
    const sentOf = async () =>
      (await rowsOf(waits)).filter(
        ({ templateKey }) => templateKey === ExecutiveTemplates.DecisionNote,
      );
    const notes = await sentOf();
    expect(ids(...notes.map(({ recipientUserId }) => ({ id: String(recipientUserId) })))).toEqual(
      onCompanyRung(),
    );
    expect(notificationTargetPath(notes[0]?.entityRef ?? null, 'n1')).toBe(
      `/administration/stock-adjustments/${waits.id}`,
    );
    expect((await rowOf(secretary, waits))?.notes.map(({ note }) => note)).toEqual([
      'يُنتهى منها قبل الجرد',
    ]);

    answered(await decide(companyHead, waits, 'approved'));
    refused(await write('وصلت متأخرة'), 422, 'BUSINESS_RULE_VIOLATION');
    expect(await sentOf()).toHaveLength(notes.length);
    expect(await ExecutiveDecisionNoteModel.countDocuments({ subjectId: waits.id })).toBe(1);
  });

  it('a note beside one whose department left its branch is kept: it still waits, though nobody can be told', async () => {
    const { doc } = await taking(9, 1, { departmentId: wh.departmentAId });
    const waits = await submitted(doc);
    await plant(waits, { departmentId: new Types.ObjectId(wh.departmentBId) });
    const written = await executive(secretary).post(`/decisions/${OF}/${waits.id}/notes`, {
      note: 'تُراجع الإدارة',
    });
    expect(written.status, JSON.stringify(written.body)).toBe(201);
    expect(await ExecutiveDecisionNoteModel.countDocuments({ subjectId: waits.id })).toBe(1);
    expect(await told(waits)).toEqual({ awaitingDecision: [unitHead.id] });
    expect(await rowOf(director, waits), 'and it is on nobody’s page').toBeUndefined();
  });

  it('counts those that wait, a draft and an ended one aside, by the branch of each store; the longest wait stands first', async () => {
    const figure = async () => {
      const res = await executive(secretary).get('/figures?department=administration');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const found = data<ExecutiveFiguresDto>(res).figures.find(
        ({ key }) => key === 'stockAdjustmentsAwaiting',
      );
      expect(found).toMatchObject({ state: 'ready', money: [] });
      const at = (branchId: string) =>
        found?.byBranch?.find((row) => row.branchId === branchId)?.value ?? 0;
      return [found?.total.value ?? 0, at(world.branchAId), at(world.branchBId)] as const;
    };
    await writeChain({ departmentCatalogId: null, branchId: world.branchBId }, ['organization']);
    const inA = (await taking()).doc;
    const inB = (await taking(9, 1, { branchId: world.branchBId }, company)).doc;
    const [all, ofA, ofB] = await figure();
    const waitsInA = await atLastRung(inA);
    const waitsInB = answered(await submit(inB, company));
    expect(await figure()).toEqual([all + 2, ofA + 1, ofB + 1]);

    await longAgo(waitsInA, '2025-01-04');
    await longAgo(waitsInB, '2025-01-03');
    const rows = await listed(secretary);
    const mine = rows.filter(({ id }) => id === inA.id || id === inB.id);
    expect(mine.map(({ id, branchId }) => [id, branchId])).toEqual([
      [inB.id, world.branchBId],
      [inA.id, world.branchAId],
    ]);

    answered(await decide(companyHead, waitsInB, 'approved'));
    answered(await cancel(waitsInA, 'سُجلت خطأ'));
    expect(await figure()).toEqual([all, ofA, ofB]);
  });
});
