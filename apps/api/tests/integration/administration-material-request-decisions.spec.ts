// A material request once it is submitted, over real HTTP, real grants and a real database (P6 plan §4.2,
// §4.4, §7.2, §12.2; P6.2): numbered and sent to its department's approval chain; decided rung by rung, its
// lines cut by whoever approves it; returned for amendment, rejected, cancelled, or withdrawn by whoever
// asked for it; and what awaits a decision. The draft is `administration-material-requests.spec.ts`'s, and
// whom each act tells `administration-material-request-notices.spec.ts`'s.
//
// What a mocked spec cannot see: the chain that the platform picks for a department; a number given back by
// the submission that lost it; a cut counted on its line in the decision's own write; an approval, a return
// or a cancel that meets another act; and that nothing here moves any stock.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  AdministrationEvents,
  type AdministrationMaterialRequestAwaitingDecisionDto,
  type AdministrationWarehouseDto,
  type EventEnvelope,
} from '@ecms/contracts';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { MATERIAL_REQUEST_APPROVAL_TYPE } from '../../src/modules/administration/shared/approvals';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../src/modules/administration/shared/test-hooks';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import {
  data,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  OVERRIDE,
  actsOf,
  answered,
  as,
  change,
  departmentChain,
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
  BASE,
  BLOCKED,
  CANCEL,
  CREATE,
  NOT_IN_STATUS,
  RETIRED,
  VIEW,
  approved,
  at,
  atLastRung,
  attach,
  bootDecisions,
  cancel,
  decide,
  draft,
  edit,
  line,
  plant,
  plantNumbered,
  record,
  requester,
  returned,
  stored,
  submit,
  submitted,
  trail,
  withRole,
  writeRequestChain,
  type Detail,
  type Requester,
} from './helpers/material-request-world';

const NO_CHAIN = 'ADMINISTRATION_APPROVAL_CHAIN_MISSING';
const NOT_PENDING = 'ADMINISTRATION_APPROVAL_NOT_PENDING';
const NOT_YOUR_STEP = 'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP';
const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
const REASON = 'ADMINISTRATION_REASON_REQUIRED';
const STALE = 'STALE_DOCUMENT';
const ENDED = {
  cancelled: AdministrationEvents.MaterialRequestCancelled,
  submitted: AdministrationEvents.MaterialRequestSubmitted,
  approved: AdministrationEvents.MaterialRequestApproved,
  rejected: AdministrationEvents.MaterialRequestRejected,
};

let world: AdministrationWorld;
let wh: WarehouseWorld;
let box: { id: string };
let asker: Requester;
let colleague: Requester;
let neighbour: Requester;
let keeper: Person;
let reader: Person;
let unitHead: Person;
let branchHead: Person;
let companyHead: Person;
/** The platform's override over the company: one also reads the requests, one reads nothing. */
let overrider: Person;
let blind: Person;
let cairo: AdministrationWarehouseDto;
const heard: EventEnvelope[] = [];

const eventsOf = ({ id }: { id: string }) =>
  heard
    .filter(({ payload }) => (payload as { materialRequestId?: string }).materialRequestId === id)
    .map(({ name, payload }) => ({ name, payload }));
const namesOf = (doc: { id: string }): string[] => eventsOf(doc).map(({ name }) => name);
/** Read at each use, as the service does: a run may begin in one year and end in the next. */
const series = (): string => documentNumberAt('materialRequest', new Date()).series.key;
const lastNumber = async (): Promise<number> =>
  (await AdministrationCounterModel.findOne({ key: series() }).lean().exec())?.seq ?? -1;
const numbered = (seq: number): string =>
  `MR-${series().slice(-4)}-${String(seq).padStart(6, '0')}`;
const statuses = (answers: readonly Answer[]): number[] =>
  answers.map(({ status }) => status).sort((a, b) => a - b);
/** What each line asks, what was cut of it, and what was given out of it. */
const counted = ({ lines }: Detail): number[][] =>
  lines.map(({ qty, cancelledQty, issuedQty }) => [qty, cancelledQty, issuedQty]);

/** One that its asker wrote for some of one item, on A's store. */
const asking = async (qty = 5, who: Person = asker): Promise<Detail> =>
  draft(cairo, [line(await item(), qty)], who);

/** That an act left the request as it was: its row, its trail and its events. */
const leaves = async (doc: { id: string }, act: () => Promise<void>): Promise<void> => {
  const read = async () => [await stored(doc), await trail(doc), eventsOf(doc)];
  const before = await read();
  await act();
  expect(await read()).toEqual(before);
};
const before = (point: 'submit' | 'decide' | 'return' | 'cancel', run: () => Promise<void>) => {
  const hook: AdministrationHookPoint = `materialRequest.${point}.beforeWrite`;
  setAdministrationHookForTests(hook, run);
};

beforeAll(async () => {
  ({
    world,
    wh,
    box,
    asker,
    colleague,
    neighbour,
    keeper,
    reader,
    unitHead,
    branchHead,
    companyHead,
  } = await bootDecisions('request-decisions'));
  cairo = await store();
  overrider = await person('request-overrider', [OVERRIDE, VIEW], 'organization');
  blind = await person('request-blind-overrider', [OVERRIDE], 'organization');
  for (const name of Object.values(ENDED)) {
    subscribe(name, `material-requests-integration-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** A request moves no stock, whatever was decided on it. */
afterEach(heldAfterEach);

describe('a submission (P6 plan §4.2, §7.2 row 2)', () => {
  it('takes the next number and waits on its department’s chain: the record, its trail and its event', async () => {
    const shelf = await store();
    const [pen, paper] = [await item(), await item()];
    const doc = await draft(shelf, [line(pen, 5), line(paper, 2)]);
    // What it is sent with is what its store and its items are called today.
    const renamed = { ar: 'قلم رصاص', en: 'Pencil' };
    await change('/items', pen, { name: renamed });
    await change('/warehouses', shelf, { name: { ar: 'مخزن السلم', en: 'Stairs' } });
    const number = numbered((await lastNumber()) + 1);

    const sent = await submitted(doc);
    expect(sent).toMatchObject({
      status: 'pendingApproval',
      issueStatus: 'notIssued',
      number,
      businessDate: cairoYmd(new Date(sent.submittedAt ?? 0)),
      submittedBy: asker.id,
      warehouse: { name: { ar: 'مخزن السلم', en: 'Stairs' } },
      lines: [{ itemName: renamed, qty: 5 }, { qty: 2 }],
      approvalTrail: {
        requestType: MATERIAL_REQUEST_APPROVAL_TYPE,
        currentStep: 0,
        viewerMayDecide: false,
      },
      approvalRounds: [],
      version: doc.version + 1,
    });
    expect(actsOf(sent)).toEqual(['withdraw:on']);
    expect(await stored(doc)).toMatchObject({
      approvalChainShape: [{ level: 'unit' }, { level: 'organization' }],
      approvalSteps: [],
    });
    expect((await trail(doc)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'draft', new: 'pendingApproval' },
        { field: 'number', old: null, new: number },
      ],
    });
    expect(eventsOf(doc)).toEqual([
      {
        name: ENDED.submitted,
        payload: {
          materialRequestId: doc.id,
          number,
          branchId: world.branchAId,
          lineCount: 2,
          departmentId: wh.departmentAId,
          requesterUserId: asker.id,
          requesterEmployeeId: asker.employeeId,
          warehouseId: shelf.id,
          issueStatus: 'notIssued',
          status: 'pendingApproval',
        },
      },
    ]);
    refused(await submit(sent), 422, NOT_IN_STATUS, ['status:pendingApproval']);
    refused(await edit(asker, sent, { notes: 'x' }), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
  });

  it('goes to its branch’s chain from a department that has none of its own', async () => {
    const sent = await submitted(await asking(1, neighbour), neighbour);
    expect((await stored(sent)).approvalChainShape.map(({ level }) => level)).toEqual([
      'branch',
      'organization',
    ]);
    expect(actsOf(await record(sent, branchHead))).toEqual(['decide:on', 'return:on']);
    // A's other department is none of this head's.
    refused(await as(unitHead).get(at(sent)), 404, 'NOT_FOUND');
  });

  it('is its requester’s alone, at the version they read', async () => {
    const doc = await asking();
    await leaves(doc, async () => {
      refused(await submit(doc, colleague), 403, 'FORBIDDEN');
      refused(await submit(doc, keeper), 403, 'FORBIDDEN');
      refused(await submit(doc, neighbour), 404, 'NOT_FOUND');
      refused(await submit({ ...doc, version: doc.version + 1 }), 409, STALE);
      expect((await as(asker).post(`${at(doc)}/submit`, {})).status).toBe(400);
    });
  });

  it('says at once all that its lines lack; its store before them, and the unit they are in after', async () => {
    const shelf = await store();
    const [pen, gone, loose] = [await item(), await item(), await item()];
    const empty = await draft(shelf);
    const doc = await draft(shelf, [line(pen), line(gone), line(loose)]);
    await change('/items', gone, { isActive: false });
    await change('/items', loose, { stockTracked: false });
    // Written as no screen can: a request holds its items' unit, and its store from retiring.
    const unitOf = (unitId: string) =>
      AdministrationItemModel.updateOne(
        { _id: pen.id },
        { $set: { unitId: new Types.ObjectId(unitId) } },
      ).exec();
    await unitOf(box.id);
    const last = await lastNumber();
    await leaves(empty, async () => {
      refused(await submit(empty), 422, BLOCKED, ['lines:noLines']);
    });
    await leaves(doc, async () => {
      refused(await submit(doc), 422, BLOCKED, [
        'lines.1.itemId:itemInactive',
        'lines.2.itemId:notStocked',
      ]);
    });
    const left = answered<Detail>(
      await edit(asker, doc, { lines: [{ ...line(pen), lineId: doc.lines[0]?.lineId }] }),
    );
    await leaves(left, async () => {
      refused(await submit(left), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.0.itemId:unitChanged',
      ]);
      const retired = (isActive: boolean) =>
        AdministrationWarehouseModel.updateOne({ _id: shelf.id }, { $set: { isActive } }).exec();
      await retired(false);
      for (const one of [left, empty]) {
        refused(await submit(one), 422, RETIRED, ['warehouseId:inactive']);
      }
      await retired(true);
    });
    await unitOf(pen.unitId);
    expect(await lastNumber(), 'a refusal takes no number').toBe(last);
    expect((await submitted(left)).number).toBe(numbered(last + 1));
  });

  it('is refused where nobody could decide it: no chain, nobody on it, or its requester alone (OD-19 A)', async () => {
    const made = await request(world.app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({
        code: 'ADM-MR-B2',
        branchId: world.branchBId,
        name: { ar: 'الخزينة', en: 'Treasury' },
      });
    const inB = { branchId: world.branchBId };
    const sole = await requester(
      'sole',
      { ...inB, departmentId: answered<{ id: string }>(made, 201).id },
      { keys: [...ASKER_KEYS, APPROVE], scope: 'branch', reach: { branchIds: [] } },
    );
    const doc = await draft(await store(inB), [line(await item())], sole);
    const chain = { departmentCatalogId: null, ...inB };
    const refusedAs = async (code: string) => {
      await leaves(doc, async () => {
        refused(await submit(doc, sole), 422, NO_CHAIN, [`approval:${code}`]);
      });
    };
    // Branch A's chain and the stores' department's are written, and neither is this department's.
    await refusedAs('noChain');
    await writeRequestChain(chain, ['department']);
    await refusedAs('unstaffed');
    await writeRequestChain(chain, ['branch']);
    await refusedAs('noEligibleApprover');
    const second = await person('request-second', [APPROVE], 'branch', inB, { branchIds: [] });
    const sent = await submitted(doc, sole);
    expect(actsOf(await record(sent, second))).toEqual(['decide:on', 'return:on']);
    expect(actsOf(await record(sent, sole))).toEqual([
      'decide:separationOfDuties',
      'return:separationOfDuties',
      'withdraw:on',
    ]);
  });

  it('against an edit, a withdrawal or itself: one lands, and one number is taken', async () => {
    const [doc, ends] = [await asking(), await asking()];
    const last = await lastNumber();
    before('submit', async () => {
      answered(await edit(asker, doc, { notes: 'أسبق' }));
    });
    refused(await submit(doc), 409, STALE);
    before('submit', async () => {
      answered(await cancel(asker, ends));
    });
    refused(await submit(ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(await lastNumber(), 'a submission that lost took none').toBe(last);
    const now = await record(doc);
    expect(statuses(await Promise.all([submit(now), submit(now)]))).toEqual([200, 422]);
    expect((await stored(doc)).number).toBe(numbered(last + 1));
    expect(await lastNumber()).toBe(last + 1);
    expect(namesOf(doc)).toEqual([ENDED.submitted]);
  });

  it('twelve at once take twelve numbers in a row', async () => {
    const pen = await item();
    const drafts = await Promise.all(Array.from({ length: 12 }, () => draft(cairo, [line(pen)])));
    const last = await lastNumber();
    const answers = await Promise.all(drafts.map((doc) => submit(doc)));
    expect(answers.map(({ status }) => status)).toEqual(drafts.map(() => 200));
    expect(answers.map((res) => data<Detail>(res).number).sort()).toEqual(
      drafts.map((_, i) => numbered(last + 1 + i)),
    );
  }, 60_000);
});

describe('a decision (P6 plan §7.2 rows 3 and 4)', () => {
  it('passes from rung to rung, each cutting what it will, and the last approval settles it', async () => {
    const [pen, paper] = [await item(), await item()];
    const sent = await submitted(await draft(cairo, [line(pen, 5), line(paper, 2)]));
    const [first, second] = sent.lines;
    expect(actsOf(await record(sent, unitHead))).toEqual(['decide:on', 'return:on']);
    const passed = answered<Detail>(
      await decide(unitHead, sent, 'approved', 'يكفي هذا', [
        // A client may write an id in capitals.
        { lineId: first?.lineId.toUpperCase(), qty: 2 },
      ]),
    );
    expect(passed).toMatchObject({
      status: 'pendingApproval',
      approvedAt: null,
      version: sent.version + 1,
      approvalTrail: { currentStep: 1, steps: [{ comment: 'يكفي هذا' }, {}] },
    });
    expect(counted(passed)).toEqual([
      [5, 2, 0],
      [2, 0, 0],
    ]);
    expect(actsOf(passed)).toEqual(['decide:separationOfDuties', 'return:notYourStep']);
    expect(actsOf(await record(sent))).toEqual(['withdraw:decided']);
    expect(namesOf(sent), 'a rung that settles nothing is no event').toEqual([ENDED.submitted]);

    // A later rung cuts of what the one before it left, and may leave one line nothing.
    const done = answered<Detail>(
      await decide(companyHead, passed, 'approved', undefined, [
        { lineId: first?.lineId, qty: 1 },
        { lineId: second?.lineId, qty: 2 },
      ]),
    );
    expect(done).toMatchObject({
      status: 'approved',
      issueStatus: 'notIssued',
      number: sent.number,
      approvedByUserId: companyHead.id,
      approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
      availableActions: [],
    });
    expect(counted(done)).toEqual([
      [5, 3, 0],
      [2, 2, 0],
    ]);
    const rows = (await trail(sent)).slice(-2);
    expect(rows.map(({ action, actor }) => [action, String(actor.userId)])).toEqual([
      ['approvalDecision', unitHead.id],
      ['approvalDecision', companyHead.id],
    ]);
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'requestType', old: null, new: MATERIAL_REQUEST_APPROVAL_TYPE },
        { field: 'comment', old: null, new: 'يكفي هذا' },
        { field: 'cuts', old: null, new: [{ itemCode: pen.code, qty: 2 }] },
      ]),
    );
    expect(rows[0]?.changes.map(({ field }) => field)).not.toContain('status');
    expect(rows[1]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', old: 'pendingApproval', new: 'approved' },
        {
          field: 'cuts',
          old: null,
          new: [
            { itemCode: pen.code, qty: 1 },
            { itemCode: paper.code, qty: 2 },
          ],
        },
      ]),
    );
    expect(eventsOf(sent).slice(1)).toEqual([
      {
        name: ENDED.approved,
        payload: {
          materialRequestId: sent.id,
          number: sent.number,
          branchId: world.branchAId,
          lineCount: 2,
          departmentId: wh.departmentAId,
          requesterUserId: asker.id,
          requesterEmployeeId: asker.employeeId,
          warehouseId: cairo.id,
          issueStatus: 'notIssued',
          status: 'approved',
        },
      },
    ]);
    refused(await decide(companyHead, done, 'approved'), 422, NOT_PENDING, ['status:approved']);
    refused(await returned(companyHead, done), 422, NOT_PENDING, ['status:approved']);
  });

  it('cuts no line it has not, none below nothing, and never all of every line', async () => {
    const sent = await submitted(
      await draft(cairo, [line(await item(), 3), line(await item(), 2)]),
    );
    const [first, second] = sent.lines;
    const cutting = (cuts: { lineId: string | undefined; qty: number }[], decision = 'approved') =>
      decide(unitHead, sent, decision, decision === 'approved' ? undefined : 'x', cuts);
    await leaves(sent, async () => {
      refused(
        await cutting([
          { lineId: String(new Types.ObjectId()), qty: 1 },
          { lineId: first?.lineId, qty: 4 },
        ]),
        422,
        BLOCKED,
        ['cuts.0.lineId:unknownLine', 'cuts.1.qty:cutTooLarge'],
      );
      refused(
        await cutting([
          { lineId: first?.lineId, qty: 3 },
          { lineId: second?.lineId, qty: 2 },
        ]),
        422,
        BLOCKED,
        ['cuts:nothingLeft'],
      );
      // A rejection cuts nothing, and a cut is of one or more.
      for (const act of [
        cutting([{ lineId: first?.lineId, qty: 1 }], 'rejected'),
        cutting([{ lineId: first?.lineId, qty: 0 }]),
      ]) {
        expect((await act).status).toBe(400);
      }
    });
  });

  it('that rejects it is final, with its reason', async () => {
    const passed = await atLastRung(await asking());
    refused(await decide(companyHead, passed, 'rejected'), 422, REASON, ['comment:required']);
    const rejected = answered<Detail>(
      await decide(companyHead, passed, 'rejected', 'لا حاجة إليه الآن'),
    );
    expect(rejected).toMatchObject({
      status: 'rejected',
      rejectedByUserId: companyHead.id,
      rejectedAt: expect.any(String) as string,
      number: passed.number,
      approvedAt: null,
      availableActions: [],
    });
    expect(rejected.approvalTrail?.steps.at(-1)?.comment).toBe('لا حاجة إليه الآن');
    expect((await trail(passed)).at(-1)?.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', old: 'pendingApproval', new: 'rejected' },
        { field: 'comment', old: null, new: 'لا حاجة إليه الآن' },
      ]),
    );
    const [event, ...more] = eventsOf(passed).slice(1);
    expect([event?.name, more]).toEqual([ENDED.rejected, []]);
    expect(JSON.stringify(event)).not.toContain('حاجة');
    refused(await decide(overrider, rejected, 'approved'), 422, NOT_PENDING, ['status:rejected']);
    refused(await cancel(asker, rejected, 'x'), 422, NOT_IN_STATUS, ['status:rejected']);
    refused(await cancel(keeper, rejected, 'x'), 422, NOT_IN_STATUS, ['status:rejected']);
  });

  it('is refused to whoever asked for it and to whoever decided the rung below, by any key they hold (OD-21 B)', async () => {
    const head = await requester(
      'head',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { keys: [...ASKER_KEYS, APPROVE, OVERRIDE], scope: 'organization' },
    );
    const own = await submitted(await asking(1, head), head);
    for (const act of [
      decide(head, own, 'approved'),
      // The pair before the comment that a rejection lacks.
      decide(head, own, 'rejected'),
      returned(head, own),
    ]) {
      refused(await act, 403, PAIR, ['actor:A1']);
    }
    // An override settles one rung and no second; and it bars nobody from a return, which decides none.
    const below = answered<Detail>(
      await decide(overrider, await submitted(await asking()), 'approved'),
    );
    refused(await decide(overrider, below, 'approved'), 403, PAIR, ['actor:B1']);
    expect(actsOf(await record(below, overrider))).toEqual([
      'decide:separationOfDuties',
      'return:on',
    ]);
    expect(answered<Detail>(await returned(overrider, below)).status).toBe('draft');
  });

  it('answers whether it may be read, then its status, its version, the pairs, the comment, its cuts, and the rung last', async () => {
    const sent = await submitted(await asking(3));
    const inB = await person('request-approver-b', [APPROVE], 'branch', {
      branchId: world.branchBId,
    });
    for (const act of [decide(inB, sent, 'approved'), returned(inB, sent)]) {
      refused(await act, 404, 'NOT_FOUND');
    }
    for (const act of [decide(keeper, sent, 'approved'), returned(keeper, sent)]) {
      refused(await act, 403, 'FORBIDDEN');
    }
    // Each clash below is of two refusals, and the first of them answers.
    const stale = ({ id, version }: Detail) => ({ id, version: version + 5 });
    refused(await decide(companyHead, stale(await asking()), 'approved'), 422, NOT_PENDING, [
      'status:draft',
    ]);
    const asked = (by: string) => plant(sent, { requesterUserId: new Types.ObjectId(by) });
    await asked(companyHead.id);
    refused(await decide(companyHead, stale(sent), 'approved'), 409, STALE);
    await asked(asker.id);
    // The branch's approver reads its requests, and stands on neither rung of this department's chain.
    const unknown = [{ lineId: String(new Types.ObjectId()), qty: 1 }];
    refused(await decide(branchHead, sent, 'rejected'), 422, REASON, ['comment:required']);
    refused(await decide(branchHead, sent, 'approved', undefined, unknown), 422, BLOCKED, [
      'cuts.0.lineId:unknownLine',
    ]);
    refused(await decide(branchHead, sent, 'approved'), 422, NOT_YOUR_STEP);
    refused(await returned(branchHead, sent), 422, NOT_YOUR_STEP);
    for (const body of [
      { decision: 'approved' },
      { version: sent.version, decision: 'returned' },
    ]) {
      expect((await as(companyHead).post(`${at(sent)}/decide`, body)).status).toBe(400);
    }
    expect((await as(companyHead).post(`${at(sent)}/return`, { version: 1 })).status).toBe(400);
    // The company's approver, at work in another branch by the top bar, finds none of this one's.
    refused(
      await as(companyHead, world.branchBId).post(`${at(sent)}/decide`, {
        version: sent.version,
        decision: 'approved',
      }),
      404,
      'NOT_FOUND',
    );
    expect(await stored(sent)).toMatchObject({ approvalSteps: [], __v: sent.version });
  });

  it('opens by either key, each under its own scope, and offers what the routes would do', async () => {
    const sent = await submitted(await asking());
    const near = await withRole(
      await person('request-view-a', [VIEW], 'branch', { branchId: world.branchAId }),
      [APPROVE],
      'organization',
    );
    expect(actsOf(await record(sent, near))).toEqual(['decide:on', 'return:on']);
    // At work in the other branch by the top bar, they read it by `.view` and decide nothing here.
    expect(actsOf(await record(sent, near, world.branchBId))).toEqual([
      'decide:outOfReach',
      'return:outOfReach',
    ]);
    // `.view` misses it and `.approve` finds it; so does the answer to what they decide. A cancel reads it
    // by `.view` alone, so the record offers none, whatever the reach of its key.
    const far = await withRole(
      await person('request-view-b', [VIEW], 'branch', { branchId: world.branchBId }),
      [APPROVE, CANCEL],
      'organization',
    );
    expect(actsOf(await record(sent, far))).toEqual([
      'decide:on',
      'return:on',
      'cancel:outOfReach',
    ]);
    refused(await cancel(far, sent, 'x'), 404, 'NOT_FOUND');
    expect(answered<Detail>(await decide(far, sent, 'approved')).status).toBe('approved');
  });

  it('by an override whose holder may not open requests is made all the same, and answers 204', async () => {
    const res = await decide(blind, await atLastRung(await asking()), 'approved');
    expect([res.status, res.text]).toEqual([204, '']);
    const other = await submitted(await asking());
    expect((await returned(blind, other)).status).toBe(204);
    expect((await stored(other)).status).toBe('draft');
  });

  it('stays on the chain it was submitted on, whatever that chain became since', async () => {
    const sent = await submitted(await asking());
    await writeRequestChain(departmentChain(), ['organization']);
    try {
      const passed = answered<Detail>(await decide(unitHead, sent, 'approved'));
      expect(passed).toMatchObject({
        status: 'pendingApproval',
        approvalTrail: { currentStep: 1 },
      });
      expect(answered<Detail>(await decide(companyHead, passed, 'approved')).status).toBe(
        'approved',
      );
    } finally {
      await writeRequestChain(departmentChain(), ['unit', 'organization']);
    }
  });

  it('is nobody’s once its department left the branch: it opens, and is cancelled', async () => {
    const sent = await submitted(await asking());
    await plant(sent, { departmentId: new Types.ObjectId(wh.departmentBId) });
    const now = await record(sent, companyHead);
    expect(now.approvalTrail).toBeNull();
    expect(actsOf(now)).toEqual(['decide:notYourStep', 'return:notYourStep']);
    for (const act of [decide(companyHead, sent, 'approved'), returned(companyHead, sent)]) {
      refused(await act, 422, BLOCKED, ['departmentId:copyMoved']);
    }
    answered(await cancel(keeper, sent, 'أُغلقت الإدارة'));
  });
});

describe('a return for amendment (P6 plan §7.2 row 5; PRQ-1)', () => {
  it('leaves a draft under its number, of what its approvers left; sent again, everybody may decide again', async () => {
    const [pen, paper, ink] = [await item(), await item(), await item()];
    const sent = await submitted(await draft(cairo, [line(pen, 5), line(paper, 2), line(ink, 7)]));
    const [first, second, third] = sent.lines;
    const passed = answered<Detail>(
      await decide(unitHead, sent, 'approved', undefined, [
        { lineId: first?.lineId, qty: 2 },
        { lineId: second?.lineId, qty: 2 },
      ]),
    );
    const back = answered<Detail>(await returned(companyHead, passed, 'أضف سبب الاحتياج'));
    expect(back).toMatchObject({
      status: 'draft',
      number: sent.number,
      returnReason: 'أضف سبب الاحتياج',
      returnedByUserId: companyHead.id,
      approvalTrail: null,
      approvalRounds: [
        {
          ...{ round: 1, endedBy: 'returned', at: back.returnedAt },
          steps: [{ deciderUserId: unitHead.id }],
        },
      ],
      lines: [
        { lineId: first?.lineId, qty: 3, cancelledQty: 0 },
        { lineId: third?.lineId, qty: 7, cancelledQty: 0 },
      ],
    });
    expect(await stored(sent)).toMatchObject({
      ...{ approvalSteps: [], approvalChainShape: [], approvalWorkflowId: null },
    });
    expect((await trail(sent)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'pendingApproval', new: 'draft' },
        { field: 'reason', old: null, new: 'أضف سبب الاحتياج' },
        { field: 'round', old: null, new: 1 },
        {
          field: 'folded',
          old: null,
          new: [
            { itemCode: pen.code, from: 5, to: 3 },
            { itemCode: paper.code, from: 2, to: 0 },
          ],
        },
      ],
    });
    expect(namesOf(sent), 'a return is no event').toEqual([ENDED.submitted]);
    expect(actsOf(await record(back))).toEqual(['edit:on', 'submit:on', 'withdraw:on']);

    // As if it had been numbered in another year: its number and its date are its first submission's.
    await plant(sent, { businessDate: new Date('2025-12-31T00:00:00.000Z') });
    const amended = answered<Detail>(
      await attach(asker, answered<Detail>(await edit(asker, back, { notes: 'للجرد' }))),
      201,
    );
    const last = await lastNumber();
    const again = await submitted(amended);
    expect(again).toMatchObject({ number: sent.number, businessDate: '2025-12-31' });
    expect(await lastNumber(), 'and no other number is taken').toBe(last);
    const next = answered<Detail>(await decide(unitHead, again, 'approved'));
    const done = answered<Detail>(await decide(companyHead, next, 'approved'));
    expect(done).toMatchObject({ status: 'approved', approvalRounds: [{ round: 1 }] });
    expect(counted(done)).toEqual([
      [3, 0, 0],
      [7, 0, 0],
    ]);
    expect(namesOf(sent), 'and each submission is said').toEqual([
      ENDED.submitted,
      ENDED.submitted,
      ENDED.approved,
    ]);
  });
});

describe('a cancel once submitted, and its requester’s own withdrawal (P6 plan §7.2 rows 6 to 8)', () => {
  it('is its requester’s, with a reason, until the first decision of its round; then the key’s', async () => {
    const sent = await submitted(await asking());
    refused(await cancel(colleague, sent, 'x'), 403, 'FORBIDDEN');
    refused(await cancel(asker, sent), 422, REASON, ['reason:required']);
    const gone = answered<Detail>(await cancel(asker, sent, 'وُجد في الإدارة'));
    expect(gone).toMatchObject({
      status: 'cancelled',
      number: sent.number,
      cancelReason: 'وُجد في الإدارة',
      cancelledByUserId: asker.id,
      approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
      availableActions: [],
    });
    const [event, ...more] = eventsOf(sent).slice(1);
    expect([event?.name, more]).toEqual([ENDED.cancelled, []]);
    expect(event?.payload).toMatchObject({ number: sent.number, status: 'cancelled' });
    expect(JSON.stringify(event)).not.toContain('الإدارة');
    expect((await trail(sent)).at(-1)).toMatchObject({
      action: 'cancel',
      changes: [
        { field: 'status', old: 'pendingApproval', new: 'cancelled' },
        { field: 'reason', old: null, new: 'وُجد في الإدارة' },
      ],
    });

    const passed = await atLastRung(await asking());
    refused(await cancel(asker, passed, 'x'), 422, BLOCKED, ['approvalSteps:decided']);
    expect(answered<Detail>(await cancel(keeper, passed, 'x')).status).toBe('cancelled');
    expect((await stored(passed)).approvalSteps, 'the round it ends in is still read').toHaveLength(
      1,
    );
    // A new round is before its first decision again.
    const back = answered<Detail>(await returned(companyHead, await atLastRung(await asking())));
    refused(await cancel(asker, back), 422, REASON, ['reason:required']);
    const again = await submitted(back);
    expect(answered<Detail>(await cancel(asker, again, 'x')).status).toBe('cancelled');
  });

  it('of an approved one is the key’s alone, and of none that something was given out of', async () => {
    const done = await approved(await asking());
    expect(actsOf(await record(done))).toEqual([]);
    expect(actsOf(await record(done, keeper))).toEqual(['cancel:on']);
    refused(await cancel(asker, done, 'x'), 403, 'FORBIDDEN');
    refused(await cancel(keeper, done), 422, REASON, ['reason:required']);
    // Planted, as a posted issue of its store leaves it: what gives goods out is another suite's.
    await plant(done, { 'lines.0.issuedQty': 1, issueStatus: 'partiallyIssued' });
    // What is left of it is ended by another act.
    expect(actsOf(await record(done, keeper))).toEqual(['cancelRemainder:on']);
    await leaves(done, async () => {
      refused(await cancel(keeper, done, 'x'), 422, BLOCKED, ['lines.0.issuedQty:issued']);
    });
    await plant(done, { 'lines.0.issuedQty': 0, issueStatus: 'notIssued' });
    expect(answered<Detail>(await cancel(keeper, done, 'x'))).toMatchObject({
      status: 'cancelled',
      cancelledByUserId: keeper.id,
    });
    expect(namesOf(done)).toEqual([ENDED.submitted, ENDED.approved, ENDED.cancelled]);
  });

  it('tells nobody of a draft, one that was returned among them', async () => {
    const back = answered<Detail>(await returned(unitHead, await submitted(await asking())));
    answered(await cancel(asker, back, 'لا حاجة إليه'));
    expect(namesOf(back)).toEqual([ENDED.submitted]);
  });
});

describe('what awaits a decision, and who opens it (P6 plan §4.1)', () => {
  const queue = `${BASE}/awaiting-decision`;
  const waiting = async (who: Person, activeBranchId?: string) =>
    answered<AdministrationMaterialRequestAwaitingDecisionDto[]>(
      await as(who, activeBranchId).get(`${queue}?pageSize=100`),
    );

  it('is what the reader’s `.approve` reaches, the oldest submission first, with since when each waits', async () => {
    const shelf = await store();
    const pen = await item();
    const of = async (lines = [line(pen)]) => submitted(await draft(shelf, lines));
    const [late, early, passed] = [await of(), await of([line(pen), line(pen, 1)]), await of()];
    const theirs = await submitted(await draft(shelf, [line(pen)], neighbour), neighbour);
    await draft(shelf, [line(pen)]);
    await approved(await draft(shelf, [line(pen)]));
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    await plant(late, { submittedAt: day(3) });
    await plant(early, { submittedAt: day(1) });
    await plant(passed, { submittedAt: day(2) });
    await plant(theirs, { submittedAt: day(4) });
    answered(await decide(unitHead, passed, 'approved'));
    const ours = async (who: Person, activeBranchId?: string) =>
      (await waiting(who, activeBranchId)).filter(
        ({ warehouse }) => warehouse.warehouseId === shelf.id,
      );
    const rows = await ours(companyHead);
    expect(rows.map(({ id }) => id)).toEqual([early.id, passed.id, late.id, theirs.id]);
    expect(rows[0]).toMatchObject({
      ...{ number: early.number, status: 'pendingApproval', lineCount: 2 },
      waitingSince: day(1).toISOString(),
    });
    // The second rung began to wait when the first was decided.
    expect(rows[1]?.waitingSince).toBe(
      (await stored(passed)).approvalSteps[0]?.decidedAt.toISOString(),
    );
    // A department's head has their department's, and a branch's the branch's.
    expect((await ours(unitHead)).map(({ id }) => id)).toEqual([early.id, passed.id, late.id]);
    expect(await ours(branchHead)).toHaveLength(4);
    expect(await ours(companyHead, world.branchBId)).toEqual([]);
    for (const who of [asker, keeper, reader, overrider]) {
      refused(await as(who).get(queue), 403, 'FORBIDDEN');
    }
    expect((await as(companyHead).get(`${queue}?status=draft`)).status).toBe(400);
  });

  it('is opened whole by `.approve` alone, which has no register; and a writer with no reading key is answered no body', async () => {
    const filed = answered<Detail>(await attach(asker, await asking()), 201);
    const sent = await submitted(filed);
    const opened = await record(sent, unitHead);
    const file = `${at(sent)}/attachments/${opened.attachments[0]?.attachmentId ?? ''}`;
    expect((await as(unitHead).get(file)).status).toBe(200);
    refused(await as(branchHead).get(BASE), 403, 'FORBIDDEN');
    // Not one that somebody else is still writing, which waits on nobody: it opens, and offers nothing.
    expect(actsOf(await record(await asking(), unitHead))).toEqual([]);

    const writer = await requester(
      'blind-writer',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { keys: [CREATE] },
    );
    const doc = await asking();
    await plant(doc, { requesterUserId: new Types.ObjectId(writer.id) });
    const res = await submit(doc, writer);
    expect([res.status, res.text]).toEqual([204, '']);
    expect((await stored(doc)).status).toBe('pendingApproval');
  });
});

describe('two acts at once (P6 plan §12.2)', () => {
  it('a decision against a cancel: whichever lands first, the other says what the request became', async () => {
    const first = await atLastRung(await asking());
    before('decide', async () => {
      answered(await cancel(keeper, first, 'x'));
    });
    refused(await decide(companyHead, first, 'approved'), 422, NOT_PENDING, ['status:cancelled']);
    expect(namesOf(first)).toEqual([ENDED.submitted, ENDED.cancelled]);

    // One that is approved meanwhile may still be cancelled by the key's holder, once it is read again.
    const second = await atLastRung(await asking());
    before('cancel', async () => {
      answered(await decide(companyHead, second, 'approved'));
    });
    refused(await cancel(keeper, second, 'x'), 409, STALE);
    expect((await stored(second)).status).toBe('approved');

    const third = await submitted(await asking());
    before('cancel', async () => {
      answered(await decide(companyHead, third, 'rejected', 'x'));
    });
    refused(await cancel(asker, third, 'x'), 422, NOT_IN_STATUS, ['status:rejected']);
  });

  it('a withdrawal against the first decision: the requester is told once, and reads what was decided', async () => {
    const sent = await submitted(await asking());
    before('cancel', async () => {
      answered(await decide(unitHead, sent, 'approved'));
    });
    refused(await cancel(asker, sent, 'x'), 409, STALE);
    refused(await cancel(asker, await record(sent), 'x'), 422, BLOCKED, ['approvalSteps:decided']);
  });

  it('a decision against a return, and two decisions of one rung: one lands, and one cut is counted', async () => {
    const first = await atLastRung(await asking());
    before('decide', async () => {
      answered(await returned(companyHead, first));
    });
    refused(await decide(overrider, first, 'approved'), 422, NOT_PENDING, ['status:draft']);

    const second = await submitted(await asking());
    before('return', async () => {
      answered(await decide(unitHead, second, 'approved'));
    });
    refused(await returned(companyHead, second), 409, STALE);
    expect(await stored(second)).toMatchObject({ status: 'pendingApproval', approvalRounds: [] });

    const third = await atLastRung(await asking(5));
    const cut = [{ lineId: third.lines[0]?.lineId, qty: 2 }];
    const both = await Promise.all([
      decide(companyHead, third, 'approved', undefined, cut),
      decide(overrider, third, 'approved', undefined, cut),
      decide(companyHead, third, 'approved', undefined, cut),
    ]);
    expect(statuses(both)).toEqual([200, 422, 422]);
    expect(counted(await record(third))).toEqual([[5, 2, 0]]);
    expect(namesOf(third).filter((name) => name === ENDED.approved)).toHaveLength(1);
  });

  it('a cancel against what the store gives out of it: the write itself holds that nothing was', async () => {
    const done = await approved(await asking());
    // As a store's issue will leave it, but for the version that one raises: the guard is not that alone.
    before('cancel', () => plant(done, { 'lines.0.issuedQty': 2 }));
    refused(await cancel(keeper, done, 'x'), 422, BLOCKED, ['lines.0.issuedQty:issued']);
    expect((await stored(done)).status).toBe('approved');
    // No issue gave it out, which the integrity report would find.
    await plant(done, { 'lines.0.issuedQty': 0 });
  });
});

it('a status that no act leaves is written by none: each act holds the row to its status, not its version alone', async () => {
  const passed = await atLastRung(await asking());
  // As a write that counted no version: the decision, the return and the cancel each meet it.
  for (const [point, act, code] of [
    ['decide', () => decide(companyHead, passed, 'approved'), NOT_PENDING],
    ['return', () => returned(companyHead, passed), NOT_PENDING],
    ['cancel', () => cancel(keeper, passed, 'x'), NOT_IN_STATUS],
  ] as const) {
    before(point, () => plant(passed, { status: 'rejected' }));
    refused(await act(), 422, code, ['status:rejected']);
    await plant(passed, { status: 'pendingApproval' });
  }
  const other = await asking();
  before('submit', async () => {
    await plantNumbered(other, { status: 'rejected' });
  });
  refused(await submit(other), 422, NOT_IN_STATUS, ['status:rejected']);
});
