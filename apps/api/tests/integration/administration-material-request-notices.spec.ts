// What a material request tells, over real HTTP, real grants and a real database (P6 plan §11, §12.2;
// P6.2): whoever it waits on, rung by rung; whoever asked for it, of what became of it; whoever may step in,
// once nobody on its chain can decide it; its approvers again each morning; and senior management's page,
// its decision, its note and its figure. What an act does is `administration-material-request-decisions`'s.
//
// What a mocked spec cannot see: who holds a rung of the chain the platform picked, less those the pairs
// keep off it; a notice that is sent only for an act that landed, and once; a template that is not there to
// send; and that the page, the record and the notice are of the same request.
//
// A case reads EVERY notice about its request, so that one sent to somebody else fails it too.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ExecutiveTemplates,
  notificationTargetPath,
  type AdministrationWarehouseDto,
  type ExecutiveDecisionDto,
  type ExecutiveFiguresDto,
} from '@ecms/contracts';
import { approvalService } from '../../src/platform/approvals';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { ExecutiveDecisionNoteModel } from '../../src/modules/executive/decisions/decision-note.model';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { materialRequestSweeps } from '../../src/modules/administration/warehouses/material-requests';
import {
  data,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  OVERRIDE,
  answered,
  heldAfterEach,
  item,
  person,
  refused,
  store,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  APPROVE,
  ASKER_KEYS,
  VIEW,
  approved,
  atLastRung,
  bootDecisions,
  cancel,
  decide,
  draft,
  line,
  plant,
  record,
  requester,
  returned,
  stored,
  submitted,
  trail,
  withRole,
  writeRequestChain,
  type Detail,
  type Read,
  type Requester,
} from './helpers/material-request-world';

const PAGE = 'executiveDecision.view';
const ISSUE = 'administrationStockIssue.create';
const OF = 'administration.materialRequest';
const DAY = 24 * 60 * 60 * 1000;

let world: AdministrationWorld;
let wh: WarehouseWorld;
let asker: Requester;
let neighbour: Requester;
let keeper: Person;
let unitHead: Person;
let branchHead: Person;
let companyHead: Person;
/** Asks for the same department as the asker and stands on its rung, so decides another's and never their own. */
let author: Requester;
/** On the company's rung, and reads senior management's page. */
let director: Person;
/** Reads that page, its notes and its figures, and holds no key of a request. */
let secretary: Person;
/** The override over the company, and the key that reads the requests. */
let overrider: Person;
/** Gives goods out of A's stores, and may open no request. */
let giver: Person;
let cairo: AdministrationWarehouseDto;

const ids = (...people: { id: string }[]): string[] => people.map(({ id }) => id).sort();
/** A grant that stands on the rung of the stores' own department, in its holder's branch. */
const ofTheStores = () => ({ departmentCatalogId: wh.departmentCatalogId, branchIds: [] });
/** Each rung of the asker's department, whole. The system's administrator holds every key for the company. */
const onUnitRung = (): string[] => ids(unitHead, author);
const onCompanyRung = (): string[] => ids({ id: world.adminId }, companyHead, director);
/** Whoever holds the key that gives goods out of A's stores. */
const onIssuing = (): string[] => ids({ id: world.adminId }, giver);

const asking = async (who: Person = asker, warehouse = cairo): Promise<Detail> =>
  draft(warehouse, [line(await item(), 4)], who);
const sent = async (): Promise<Detail> => submitted(await asking());

const rowsOf = ({ id }: { id: string }) =>
  NotificationModel.find({ 'entityRef.entityId': id }).sort({ _id: 1 }).lean().exec();
/** Every notice about one request, by its template: whom it was sent to, as often as it was. */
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

/** The scheduled task as an administrator runs it by hand, which the worker runs each morning. */
const sweep = async (): Promise<void> => {
  const res = await request(world.app)
    .post(`/api/v1/platform/scheduled-tasks/administration.materialRequestApprovals/run`)
    .set('Authorization', `Bearer ${world.adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(204);
};
/** As an administrator leaves the catalog who switched the requests' notices off. */
const withTemplatesOff = async (act: () => Promise<void>): Promise<void> => {
  const turn = (status: 'active' | 'inactive') =>
    NotificationTemplateModel.updateMany(
      { key: { $regex: `^${OF.replaceAll('.', '\\.')}\\.` } },
      { $set: { status } },
    ).exec();
  expect((await turn('inactive')).modifiedCount).toBe(10);
  try {
    await act();
  } finally {
    await turn('active');
  }
};

beforeAll(async () => {
  ({ world, wh, asker, neighbour, keeper, unitHead, branchHead, companyHead } =
    await bootDecisions('request-notices'));
  cairo = await store();
  const inA = { branchId: world.branchAId };
  author = await requester(
    'author',
    { ...inA, departmentId: wh.departmentAId },
    { keys: [...ASKER_KEYS, APPROVE], reach: ofTheStores() },
  );
  director = await person('request-director', [PAGE, APPROVE], 'organization', inA);
  secretary = await person(
    'request-secretary',
    [PAGE, 'executiveDecision.note', 'executiveOverview.view'],
    'organization',
    inA,
  );
  giver = await person('request-giver', [ISSUE], 'branch', inA, { branchIds: [] });
  // Of B's stores, so told of none of A's: no case names them in what it expects.
  await person(
    'request-far-giver',
    [ISSUE],
    'branch',
    { branchId: world.branchBId },
    { branchIds: [] },
  );
  overrider = await person('request-overrider', [OVERRIDE, VIEW], 'organization');
  // Who may step in and opens no request, so is told of none: no case names them in what it expects.
  await person('request-blind-overrider', [OVERRIDE], 'organization');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

afterEach(async () => {
  vi.restoreAllMocks();
  await heldAfterEach();
});

describe('whom its acts tell (P6 plan §11.1)', () => {
  it('whom it waits on, rung by rung, and once the last approval settles it whoever asked for it and whoever gives it out', async () => {
    const pen = await item();
    const doc = await draft(cairo, [line(pen, 4)], asker, { notes: 'للمكتب الأمامي' });
    expect(await told(doc), 'a draft tells nobody').toEqual({});
    const waits = await submitted(doc);
    expect(await told(doc)).toEqual({ awaitingDecision: onUnitRung() });

    const passed = answered<Detail>(await decide(unitHead, waits, 'approved'));
    const asked = [...onUnitRung(), ...onCompanyRung()].sort();
    // The next rung's, and the first's not a second time.
    expect(await told(doc)).toEqual({ awaitingDecision: asked });
    answered(await decide(companyHead, passed, 'approved'));
    expect(await told(doc)).toEqual({
      awaitingDecision: asked,
      approved: [asker.id],
      readyToIssue: onIssuing(),
    });

    const rows = await rowsOf(doc);
    expect(rows[0]?.category).toBe('approval');
    const last = rows.at(-1);
    expect(last).toMatchObject({
      category: 'workflow',
      data: { number: waits.number },
      idempotencyKey: null,
    });
    // Each opens the request.
    for (const { entityRef } of rows) {
      expect(notificationTargetPath(entityRef ?? null, 'n1')).toBe(
        `/administration/material-requests/${doc.id}`,
      );
    }
    expect((await record(doc)).status).toBe('approved');
    // Its number, and nothing of who asked, of the store, the item or the note.
    for (const { title, body, data: said } of rows) {
      expect(said).toEqual({ number: waits.number });
      const text = JSON.stringify([title, body]);
      expect(text).toContain(waits.number);
      for (const fact of [cairo.code, cairo.name.ar, pen.code, pen.name.ar, 'موظف', 'الأمامي']) {
        expect(text).not.toContain(fact);
      }
    }
  });

  it('the branch’s own rung, of a department that has no chain of its own', async () => {
    const waits = await submitted(await asking(neighbour), neighbour);
    expect(await told(waits)).toEqual({ awaitingDecision: [branchHead.id] });
  });

  it('whoever asked for it, when it is returned and when it is rejected', async () => {
    const waits = await sent();
    const back = answered<Detail>(await returned(unitHead, waits));
    expect(await told(waits)).toEqual({ awaitingDecision: onUnitRung(), returned: [asker.id] });
    const again = await submitted(back);
    const twice = [...onUnitRung(), ...onUnitRung()].sort();
    expect(await told(waits), 'a new round asks its first rung again').toEqual({
      awaitingDecision: twice,
      returned: [asker.id],
    });
    answered(await decide(unitHead, again, 'rejected', 'لا حاجة إليه'));
    expect(await told(waits)).toEqual({
      awaitingDecision: twice,
      returned: [asker.id],
      rejected: [asker.id],
    });
    expect(JSON.stringify(await rowsOf(waits))).not.toContain('حاجة');
  });

  it('those it waited on when it is ended meanwhile, and its requester when somebody else ended it', async () => {
    const withdrawn = await sent();
    answered(await cancel(asker, withdrawn, 'وُجد'));
    expect(await told(withdrawn)).toEqual({
      awaitingDecision: onUnitRung(),
      cancelled: onUnitRung(),
    });
    // Past its first rung it waits on the company's, and whoever settled the first hears no more of it.
    const passed = await atLastRung(await asking());
    answered(await cancel(keeper, passed, 'نفد'));
    expect(await told(passed)).toMatchObject({
      cancelled: onCompanyRung(),
      unissuedCancelled: [asker.id],
    });
    // Once approved it waits on no approver: its requester alone waits for goods that will not come.
    const done = await approved(await asking());
    answered(await cancel(keeper, done, 'نفد'));
    const { cancelled, unissuedCancelled } = await told(done);
    expect([cancelled, unissuedCancelled]).toEqual([undefined, [asker.id]]);
    expect(JSON.stringify(await rowsOf(done))).not.toContain('نفد');

    const unsent = await asking();
    answered(await cancel(keeper, unsent));
    expect(await told(unsent), 'a draft tells nobody').toEqual({});
    const back = answered<Detail>(await returned(unitHead, await sent()));
    answered(await cancel(keeper, back, 'نفد'));
    expect(Object.keys(await told(back))).toEqual(['awaitingDecision', 'returned']);
  });

  it('never whoever asked for it, though they stand on its rung', async () => {
    const theirs = await submitted(await asking(author), author);
    expect(await told(theirs)).toEqual({ awaitingDecision: [unitHead.id] });
  });

  it('its requester once, of two last approvals at once; and nobody of one that is refused', async () => {
    const waits = await atLastRung(await asking());
    const held = await told(waits);
    const unknown = [{ lineId: String(new Types.ObjectId()), qty: 1 }];
    refused(
      await decide(companyHead, waits, 'approved', undefined, unknown),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['cuts.0.lineId:unknownLine'],
    );
    expect(await told(waits)).toEqual(held);
    const answers = await Promise.all(
      [companyHead, director].map((who) => decide(who, waits, 'approved')),
    );
    expect(answers.filter(({ status }) => status < 300)).toHaveLength(1);
    expect((await told(waits)).approved).toEqual([asker.id]);
  });

  it('nobody, and every act stands, when its notices cannot be sent', async () => {
    const [toApprove, toReject, toCancel] = [await asking(), await asking(), await asking()];
    await withTemplatesOff(async () => {
      const back = answered<Detail>(await returned(unitHead, await submitted(toApprove)));
      expect((await approved(back)).status).toBe('approved');
      const no = await decide(unitHead, await submitted(toReject), 'rejected', 'خطأ');
      expect(answered<Detail>(no).status).toBe('rejected');
      const gone = await cancel(keeper, await submitted(toCancel), 'خطأ');
      expect(answered<Detail>(gone).status).toBe('cancelled');
    });
    for (const one of [toApprove, toReject, toCancel]) expect(await told(one)).toEqual({});
  });

  it('nobody, and the act stands, when it cannot be read whom it waits on now', async () => {
    const [toDecide, toCancel] = [await sent(), await sent()];
    vi.spyOn(approvalService, 'currentApprovers').mockRejectedValue(
      new Error('the engine could not be read'),
    );
    expect(answered<Detail>(await decide(unitHead, toDecide, 'approved'))).toMatchObject({
      status: 'pendingApproval',
      approvalTrail: { currentStep: 1 },
    });
    expect(answered<Detail>(await cancel(asker, toCancel, 'خطأ')).status).toBe('cancelled');
    // Not even as one that nobody can decide: nothing says so.
    for (const one of [toDecide, toCancel]) {
      expect(await told(one)).toEqual({ awaitingDecision: onUnitRung() });
    }
  });
});

describe('once nobody on its chain can decide it (P6 plan §11.1)', () => {
  it('tells whoever may step in, right after the decision that left it there and once that day, and again the next morning', async () => {
    // The stores' department of B, whose chain ends at its own head, who asked for this one. They may step in
    // on any request but their own.
    const inB = { branchId: world.branchBId, departmentId: wh.departmentBId };
    const sole = await requester('sole', inB, {
      keys: [...ASKER_KEYS, APPROVE],
      reach: ofTheStores(),
    });
    await withRole(sole, [OVERRIDE, VIEW], 'organization');
    const headB = await person('request-head-b', [APPROVE], 'branch', inB, { branchIds: [] });
    await writeRequestChain(
      { departmentCatalogId: wh.departmentCatalogId, branchId: world.branchBId },
      ['branch', 'unit'],
    );
    const waits = await submitted(
      await asking(sole, await store({ branchId: world.branchBId })),
      sole,
    );
    expect(await told(waits)).toEqual({ awaitingDecision: [headB.id] });

    // Decided by an override: who settled a rung decides no second, and may still return it.
    const passed = answered<Detail>(await decide(overrider, waits, 'approved'));
    expect(passed.status).toBe('pendingApproval');
    const stepIn = ids({ id: world.adminId }, overrider);
    const once = { awaitingDecision: [headB.id], stuck: stepIn };
    expect(await told(waits)).toEqual(once);
    await sweep();
    expect(await told(waits), 'the day’s own sweep says it no second time').toEqual(once);
    const tomorrow = new Date(Date.now() + DAY);
    await materialRequestSweeps.run(tomorrow);
    expect(await told(waits)).toEqual({ ...once, stuck: [...stepIn, ...stepIn].sort() });
    expect(await keysOf('stuck', waits)).toEqual(
      [new Date(), tomorrow].map((when) => `${OF}.stuck:${waits.id}:1:${cairoYmd(when)}`),
    );

    answered(await returned(overrider, passed));
    expect((await told(waits)).returned).toEqual([sole.id]);
  });
});

describe('each morning of a wait (P6 plan §11.2)', () => {
  /** As if it had been sent, or its first rung settled, two days ago. */
  const earlier = (): Date => new Date(Date.now() - 2 * DAY);

  it('reminds its approvers from the day after, once a day, and writes nothing', async () => {
    const waiting = await sent();
    const theirs = await submitted(await asking(author), author);
    const passed = await atLastRung(await asking());
    const passedToday = await atLastRung(await asking());
    const today = await sent();
    const ended = await sent();
    for (const doc of [waiting, theirs, passed, passedToday, ended]) {
      await plant(doc, { submittedAt: earlier() });
    }
    await plant(passed, { 'approvalSteps.0.decidedAt': earlier() });
    answered(await cancel(asker, ended, 'وُجد'));
    const rows = await trail(waiting);

    await sweep();
    await sweep();

    const reminded = async (doc: Read) => (await told(doc)).reminder;
    expect(await reminded(waiting)).toEqual(onUnitRung());
    expect(await reminded(theirs), 'never whoever asked for it').toEqual([unitHead.id]);
    expect(await reminded(passed)).toEqual(onCompanyRung());
    for (const doc of [passedToday, today, ended]) expect(await reminded(doc)).toBeUndefined();
    const day = cairoYmd(new Date());
    expect(await keysOf('reminder', waiting)).toEqual([`${OF}.reminder:${waiting.id}:0:${day}`]);
    expect(await keysOf('reminder', passed)).toEqual([`${OF}.reminder:${passed.id}:1:${day}`]);
    expect((await stored(waiting)).__v).toBe(waiting.version);
    expect(await trail(waiting)).toEqual(rows);
  });

  it('tells nobody of one whose department left its branch, and of the rest all the same', async () => {
    const [moved, other] = [await sent(), await sent()];
    await plant(moved, {
      departmentId: new Types.ObjectId(wh.departmentBId),
      submittedAt: earlier(),
    });
    await plant(other, { submittedAt: earlier() });
    await sweep();
    expect(await told(moved)).toEqual({ awaitingDecision: onUnitRung() });
    expect((await told(other)).reminder).toEqual(onUnitRung());
  });

  it('fails when it could not send, and the run after it makes that good', async () => {
    const waiting = await sent();
    await plant(waiting, { submittedAt: earlier() });
    await withTemplatesOff(async () => {
      await expect(materialRequestSweeps.run()).rejects.toThrow(/could not sweep \d+ request/);
    });
    expect((await told(waiting)).reminder).toBeUndefined();
    await sweep();
    expect((await told(waiting)).reminder).toEqual(onUnitRung());
  });
});

describe('on senior management’s page (P6 plan §11.3)', () => {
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
    const waits = await sent();
    await longAgo(waits, '2025-01-02');
    expect(await rowOf(secretary, waits), 'still with its own department').toBeUndefined();
    const passed = answered<Detail>(await decide(unitHead, waits, 'approved'));
    const row = {
      id: waits.id,
      requestType: OF,
      number: waits.number,
      requesterName: 'موظف asker',
      departmentName: { ar: 'المخازن والمشتريات', en: 'Stores and purchasing' },
      branchId: world.branchAId,
      detail: { kind: 'materialRequest', lineCount: 1, warehouseName: cairo.name },
      waitingSince: '2025-01-02T08:00:00.000Z',
      path: `/administration/material-requests/${waits.id}`,
      version: passed.version,
      notes: [],
    };
    expect(await rowOf(secretary, waits)).toEqual({ ...row, mayDecide: false });
    expect(await rowOf(director, waits)).toEqual({ ...row, mayDecide: true });

    // The page's own key, then the request's; then its version, and what its record would refuse.
    refused(await decideThere(companyHead, passed), 403, 'FORBIDDEN');
    refused(await decideThere(secretary, passed), 404, 'NOT_FOUND');
    refused(await decideThere(director, waits), 409, 'STALE_DOCUMENT');
    expect((await stored(waits)).status).toBe('pendingApproval');

    const done = await decideThere(director, passed);
    expect([done.status, done.text]).toEqual([204, '']);
    expect(await stored(waits)).toMatchObject({
      status: 'approved',
      approvedByUserId: new Types.ObjectId(director.id),
      lines: [{ qty: 4, cancelledQty: 0 }],
    });
    expect((await told(waits)).approved).toEqual([asker.id]);
    expect(await rowOf(director, waits)).toBeUndefined();
    refused(await decideThere(director, passed), 422, 'ADMINISTRATION_APPROVAL_NOT_PENDING', [
      'status:approved',
    ]);
  });

  it('is rejected there with its reason', async () => {
    const waits = await atLastRung(await asking());
    expect((await decideThere(director, waits, 'لا ميزانية')).status).toBe(204);
    expect(await stored(waits)).toMatchObject({
      status: 'rejected',
      approvalSteps: [{}, { comment: 'لا ميزانية' }],
    });
    expect((await told(waits)).rejected).toEqual([asker.id]);
  });

  it('a note beside one reaches whoever it waits on now, and opens it; one that waits no longer takes none', async () => {
    const waits = await atLastRung(await asking());
    const write = (note: string) =>
      executive(secretary).post(`/decisions/${OF}/${waits.id}/notes`, { note });
    const written = await write('يُنتهى منه اليوم');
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
      `/administration/material-requests/${waits.id}`,
    );
    answered(await decide(companyHead, waits, 'approved'));
    refused(await write('وصلت متأخرة'), 422, 'BUSINESS_RULE_VIOLATION');
    expect(await sentOf()).toHaveLength(notes.length);
    expect(await ExecutiveDecisionNoteModel.countDocuments({ subjectId: waits.id })).toBe(1);
  });

  it('counts those that wait, a draft and an ended one aside, by branch', async () => {
    const figure = async () => {
      const res = await executive(secretary).get('/figures?department=administration');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const found = data<ExecutiveFiguresDto>(res).figures.find(
        ({ key }) => key === 'materialRequestsAwaiting',
      );
      expect(found).toMatchObject({ state: 'ready', money: [] });
      const at = (branchId: string) =>
        found?.byBranch?.find((row) => row.branchId === branchId)?.value ?? 0;
      return [found?.total.value ?? 0, at(world.branchAId), at(world.branchBId)] as const;
    };
    const [all, ofA, ofB] = await figure();
    const [first, second] = [await sent(), await atLastRung(await asking())];
    await asking();
    expect(await figure()).toEqual([all + 2, ofA + 2, ofB]);
    answered(await decide(companyHead, second, 'approved'));
    answered(await cancel(asker, first, 'وُجد'));
    expect(await figure()).toEqual([all, ofA, ofB]);
  });
});
