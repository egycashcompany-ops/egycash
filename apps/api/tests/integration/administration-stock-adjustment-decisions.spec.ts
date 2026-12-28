// A stock adjustment once it is submitted, over real HTTP, real grants and a real database (P5 plan
// §4.2, §4.3, §7.3, §7.6, §12.2; P5.3b): numbered and sent to its store's approval chain, decided rung by
// rung, posted by the last approval, returned for amendment, rejected or cancelled; its signed copy; and
// what awaits a decision. The draft is `administration-stock-adjustments.spec.ts`'s.
//
// What a mocked spec cannot see: the chain that the platform picks for a store with a department and for
// one with none; a decision and the stock it moves written together or not at all; an approval that meets
// another act, or another posting of the same row; two postings, two submissions and two decisions at once.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type EventEnvelope,
} from '@ecms/contracts';
import { FileModel } from '../../src/platform/files/file.model';
import { approvalService } from '../../src/platform/approvals';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../src/modules/administration/shared/approvals';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { documentNumberAt } from '../../src/modules/administration/shared/document-number';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../src/modules/administration/warehouses/stock/stock-movement.model';
import { administrationStockMovementRepository } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import {
  data,
  stopAdministration,
  type AdministrationWorld,
  type Placement,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  APPROVE,
  CREATE,
  OVERRIDE,
  VIEW,
  actsOf,
  answered,
  as,
  atLastRung,
  attach,
  bootAdjustments,
  branchChain,
  cancel,
  change,
  decide,
  draft,
  heldAfterEach,
  holding,
  into,
  item,
  line,
  out,
  pdf,
  person,
  plant,
  plantNumbered,
  posted,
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
  type Lines,
  type Person,
  type Read,
} from './helpers/stock-adjustment-world';

const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
const NO_CHAIN = 'ADMINISTRATION_APPROVAL_CHAIN_MISSING';
const NOT_IN_STATUS = 'ADMINISTRATION_INVALID_TRANSITION';
const NOT_PENDING = 'ADMINISTRATION_APPROVAL_NOT_PENDING';
const NOT_YOUR_STEP = 'ADMINISTRATION_APPROVAL_NOT_YOUR_STEP';
const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
const REASON = 'ADMINISTRATION_REASON_REQUIRED';
const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';

let world: AdministrationWorld;
let wh: WarehouseWorld;
let box: { id: string; name: { ar: string; en: string } };
let keeper: Person;
let colleague: Person;
let elsewhere: Person;
let reader: Person;
let branchHead: Person;
let unitHead: Person;
let companyHead: Person;
/** The two roles as they are seeded: what each holds is what its holder has (P5 plan §9.1). */
let storekeeper: Person;
let affairs: Person;
/** The platform's override over the company: one also reads the adjustments, one reads nothing. */
let overrider: Person;
let blind: Person;
let inA: Placement;
const heard: EventEnvelope[] = [];

/** One line to take `qty` out of a store that holds `had` of it, drafted and ready to be sent. */
const taking = async (had: number, qty: number) => {
  const [cairo, pen] = [await store(), await item()];
  if (had > 0) await holding(cairo, pen, had);
  return { cairo, pen, doc: await draft(cairo, [out(pen, qty)]) };
};
const edit = (who: Person, { id, version }: Read, body: Record<string, unknown>): Promise<Answer> =>
  as(who).patch(`/stock-adjustments/${id}`, { version, ...body });

/** What was told of an adjustment, in order; `item.belowMin` names it as its document. */
const eventsOf = ({ id }: { id: string }) =>
  heard
    .filter(({ payload }) => {
      const { stockAdjustmentId, docId } = payload as Record<string, unknown>;
      return stockAdjustmentId === id || docId === id;
    })
    .map(({ name, payload }) => ({ name, payload }));
const namesOf = (doc: { id: string }): string[] => eventsOf(doc).map(({ name }) => name);
const movementsOf = ({ id }: { id: string }) =>
  AdministrationStockMovementModel.find({ 'source.docId': new Types.ObjectId(id) })
    .sort({ _id: 1 })
    .lean()
    .exec();
const onHand = async (warehouse: { id: string }, { id }: { id: string }): Promise<number | null> =>
  (
    await AdministrationStockBalanceModel.findOne({ warehouseId: warehouse.id, itemId: id })
      .lean()
      .exec()
  )?.onHandQty ?? null;
/** Read at each use, as the service does: a run may begin in one year and end in the next. */
const series = (): string => documentNumberAt('stockAdjustment', new Date()).series.key;
const lastNumber = async (): Promise<number> =>
  (await AdministrationCounterModel.findOne({ key: series() }).lean().exec())?.seq ?? -1;
const numbered = (seq: number): string =>
  `ADJ-${series().slice(-4)}-${String(seq).padStart(6, '0')}`;
const statuses = (answers: readonly Answer[]): number[] =>
  answers.map(({ status }) => status).sort((a, b) => a - b);

/** A person of one branch, given one key more over the whole company. */
const alsoEverywhere = async (
  who: string,
  key: string,
  branchId: string,
  more: string,
): Promise<Person> => {
  const signed = await person(who, [key], 'branch', { branchId });
  const role = await rbacService.createRole(
    { name: { ar: `دور ${who}`, en: `Role ${who}` }, permissionKeys: [more] },
    world.adminId,
  );
  await rbacService.ensureAssignment(signed.id, String(role._id), 'organization');
  return { ...signed, token: await world.login(signed.email) };
};

/** That an act left the adjustment as it was: its row, its trail, its events and what it moved. */
const leaves = async (doc: { id: string }, act: () => Promise<void>): Promise<void> => {
  const read = async () => [
    await stored(doc),
    await trail(doc),
    eventsOf(doc),
    await movementsOf(doc),
  ];
  const before = await read();
  await act();
  expect(await read()).toEqual(before);
};

beforeAll(async () => {
  ({ world, wh, box, keeper, colleague, elsewhere, reader, branchHead, unitHead, companyHead } =
    await bootAdjustments('adjustment-decisions'));
  inA = { branchId: world.branchAId };
  const bundled = async (
    who: string,
    key: string,
    scope: 'organization' | 'branch',
  ): Promise<Person> => {
    const signed = await person(who, [], 'own', inA);
    const bundle = await RoleModel.findOne({ key }).lean().exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), scope);
    return { ...signed, token: await world.login(signed.email) };
  };
  storekeeper = await bundled('storekeeper', 'administration-storekeeper', 'branch');
  affairs = await bundled('affairs', 'administration-affairs-manager', 'organization');
  overrider = await person('overrider', [OVERRIDE, VIEW], 'organization');
  blind = await person('blind-overrider', [OVERRIDE], 'organization');
  for (const name of [
    AdministrationEvents.StockAdjustmentSubmitted,
    AdministrationEvents.StockAdjustmentPosted,
    AdministrationEvents.StockAdjustmentRejected,
    AdministrationEvents.StockAdjustmentCancelled,
    AdministrationEvents.ItemBelowMin,
  ]) {
    subscribe(name, `stock-adjustments-integration-${name}`, (envelope) => {
      heard.push(envelope);
    });
  }
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Whatever a case was about: what a store holds is what moved in it, and only what was posted moved. */
afterEach(async () => {
  vi.restoreAllMocks();
  await heldAfterEach();
});

describe('a submission (P5 plan §4.2, §7.3 row 2)', () => {
  it('takes the next number and waits on its store’s chain: the record, its trail and its event', async () => {
    const [cairo, pen] = [await store({ responsibleEmployeeId: wh.keeperAId }), await item()];
    const doc = await draft(cairo, [out(pen, 2), into(pen, 1, { reason: 'وُجدت خلف الرف' })]);
    const number = numbered((await lastNumber()) + 1);
    const sent = answered(await submit(doc));
    expect(sent).toMatchObject({
      status: 'pendingApproval',
      number,
      businessDate: cairoYmd(new Date(sent.submittedAt ?? 0)),
      submittedBy: keeper.id,
      postedAt: null,
      approvalTrail: {
        requestType: STOCK_ADJUSTMENT_APPROVAL_TYPE,
        currentStep: 0,
        viewerMayDecide: false,
      },
      approvalRounds: [],
      version: doc.version + 1,
    });
    expect(actsOf(sent)).toEqual(['print:on', 'signedCopy:on', 'cancel:on']);
    const row = await stored(doc);
    // A store that names no department goes to its branch's chain.
    expect(row).toMatchObject({
      departmentId: null,
      approvalChainShape: [{ level: 'branch' }, { level: 'organization' }],
      approvalSteps: [],
      keeperName: 'أمين مخزن الفرع',
      submittedByName: 'م م',
    });
    expect(String(row.keeperEmployeeId)).toBe(wh.keeperAId);
    expect((await trail(doc)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'draft', new: 'pendingApproval' },
        { field: 'number', old: null, new: number },
        { field: 'requestType', old: null, new: STOCK_ADJUSTMENT_APPROVAL_TYPE },
        {
          field: 'lines',
          old: null,
          new: [
            { itemCode: pen.code, kind: 'adjustmentOut', qty: 2, reason: null },
            { itemCode: pen.code, kind: 'adjustmentIn', qty: 1, reason: 'وُجدت خلف الرف' },
          ],
        },
      ],
    });
    expect(eventsOf(doc)).toEqual([
      {
        name: AdministrationEvents.StockAdjustmentSubmitted,
        payload: {
          stockAdjustmentId: doc.id,
          number,
          branchId: world.branchAId,
          lineCount: 2,
          warehouseId: cairo.id,
        },
      },
    ]);
    // Too little in the store refuses no submission: the record says it beside the line.
    expect(sent.lines.map(({ onHandQty }) => onHandQty)).toEqual([0, null]);
    expect(await movementsOf(doc)).toEqual([]);
    refused(await submit(sent), 422, NOT_IN_STATUS, ['status:pendingApproval']);
  });

  it('is filed as its store stands that day, and goes to the chain of its department', async () => {
    const [cairo, pen] = [await store(), await item()];
    const doc = await draft(cairo, [out(pen, 1)]);
    await change('/warehouses', cairo, {
      name: { ar: 'مخزن السلم', en: 'Stairs' },
      departmentId: wh.departmentAId,
      responsibleEmployeeId: wh.keeperAId,
    });
    await change('/items', pen, { name: { ar: 'قلم رصاص', en: 'Pencil' }, isActive: false });
    // As if its branch had been renamed since the draft was saved.
    await plant(doc, { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } });
    // A retired item among them: what is left of it must still be put right (OD-70 A).
    const sent = answered(await submit(doc));
    expect(sent.warehouse.name.ar).toBe('مخزن السلم');
    expect(sent.branchName.ar).toBe('فرع أ');
    // Its lines stay as the draft's last save copied them: that is what is put before the approvers.
    expect(sent.lines[0]?.itemName).toEqual(pen.name);
    const row = await stored(doc);
    expect(String(row.departmentId)).toBe(wh.departmentAId);
    expect(row.approvalChainShape.map(({ level }) => level)).toEqual(['unit', 'organization']);
    expect(actsOf(await record(doc, unitHead))).toEqual(['decide:on', 'return:on']);
    expect(actsOf(await record(doc, branchHead))).toEqual([
      'decide:notYourStep',
      'return:notYourStep',
    ]);
  });

  it('says at once all that the draft lacks, and leaves it as it was', async () => {
    const [cairo, pen, gone] = [await store(), await item(), await item()];
    const empty = await draft(cairo, []);
    const short = await draft(cairo, [out(gone, 1), line(pen, { reasonCode: 'other' })]);
    await change('/items', gone, { stockTracked: false });
    const inBoxes = await change('/items', pen, { unitId: box.id });
    const last = await lastNumber();
    await leaves(empty, async () => {
      refused(await submit(empty), 422, BLOCKED, ['lines:noLines']);
    });
    await leaves(short, async () => {
      refused(await submit(short), 422, BLOCKED, [
        'lines.0.itemId:notStocked',
        'lines.1.itemId:unitChanged',
        'lines.1.reason:required',
        'attachments:evidenceMissing',
      ]);
    });
    expect(await lastNumber()).toBe(last);
    const complete = answered(
      await edit(keeper, short, {
        lines: [line(inBoxes, { reasonCode: 'other', reason: 'حريق' })],
      }),
    );
    expect((await submitted(complete)).status).toBe('pendingApproval');
  });

  it('asks what is written off for a file that can be opened, or may yet be (OD-76 A)', async () => {
    const [cairo, pen] = [await store(), await item()];
    const filed = async (set: Record<string, unknown>): Promise<Detail> => {
      const doc = answered(await attach(await draft(cairo, [line(pen)])), 201);
      await FileModel.updateOne({ 'entityRef.entityId': doc.id }, { $set: set }).exec();
      return doc;
    };
    // An approver sees beside it that it waits for its scan.
    expect((await submit(await filed({ scanStatus: 'pending' }))).status).toBe(200);
    // One that was archived, which no route does to a file on this list, is one that nobody can open.
    for (const set of [{ scanStatus: 'blocked' }, { status: 'archived' }]) {
      const doc = await filed(set);
      refused(await submit(doc), 422, BLOCKED, ['attachments:evidenceMissing']);
      const another = answered(await attach(doc, 'صورة أخرى'), 201);
      expect((await submit(another)).status).toBe(200);
    }
  });

  it('is refused of a store retired since, or whose department lies in another branch', async () => {
    const [cairo, giza, pen] = [await store(), await store(), await item()];
    const [one, two] = [await draft(cairo, [out(pen, 1)]), await draft(giza, [out(pen, 1)])];
    // Neither is a screen's to leave: a store does not retire under a draft, nor name such a department.
    const written = (id: string, set: Record<string, unknown>) =>
      AdministrationWarehouseModel.updateOne({ _id: id }, { $set: set }).exec();
    await written(cairo.id, { isActive: false });
    await leaves(one, async () => {
      refused(await submit(one), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await written(giza.id, { departmentId: new Types.ObjectId(wh.departmentBId) });
    await leaves(two, async () => {
      refused(await submit(two), 422, BLOCKED, ['departmentId:copyMoved']);
    });
  });

  it('is refused where nobody could decide it: no chain, nobody on it, or its submitter alone (OD-19 A)', async () => {
    const [giza, pen] = [await store({ branchId: world.branchBId }), await item()];
    const inB = { branchId: world.branchBId };
    const sole = await person('sole', [VIEW, CREATE, APPROVE], 'branch', inB, { branchIds: [] });
    const doc = await draft(giza, [out(pen, 1)], sole);
    const chain = { departmentCatalogId: null, branchId: world.branchBId };
    const refusedAs = async (code: string) => {
      await leaves(doc, async () => {
        refused(await submit(doc, sole), 422, NO_CHAIN, [`approval:${code}`]);
      });
    };
    // Branch A's chain and the department's are written, and neither is this store's.
    await refusedAs('noChain');
    await writeChain(chain, ['department']);
    await refusedAs('unstaffed');
    await writeChain(chain, ['branch', 'organization']);
    await refusedAs('noEligibleApprover');
    const second = await person('second', [APPROVE], 'branch', inB, { branchIds: [] });
    const sent = answered(await submit(doc, sole));
    expect(actsOf(await record(sent, second))).toEqual(['decide:on', 'return:on']);
    expect(actsOf(await record(sent, sole))).toEqual([
      'decide:separationOfDuties',
      'return:separationOfDuties',
      'print:on',
      'signedCopy:on',
      'cancel:on',
    ]);
  });

  it('against an edit, a cancel or itself: one lands, and one number is taken', async () => {
    const { cairo, pen, doc } = await taking(0, 1);
    const ends = await draft(cairo, [out(pen, 1)]);
    const last = await lastNumber();
    setAdministrationHookForTests('stockAdjustment.submit.beforeWrite', async () => {
      answered(await edit(colleague, doc, { notes: 'أسبق' }));
    });
    refused(await submit(doc), 409, 'STALE_DOCUMENT');
    setAdministrationHookForTests('stockAdjustment.submit.beforeWrite', async () => {
      answered(await cancel(ends, undefined, colleague));
    });
    refused(await submit(ends), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(await lastNumber(), 'a submission that lost took none').toBe(last);
    const now = await record(doc);
    expect(statuses(await Promise.all([submit(now), submit(now, colleague)]))).toEqual([200, 422]);
    expect((await stored(doc)).number).toBe(numbered(last + 1));
    expect(await lastNumber()).toBe(last + 1);
    expect(namesOf(doc)).toEqual([AdministrationEvents.StockAdjustmentSubmitted]);
  });

  it('twenty at once take twenty numbers in a row', async () => {
    const [cairo, pen] = [await store(), await item()];
    const drafts = await Promise.all(Array.from({ length: 20 }, () => draft(cairo, [out(pen, 1)])));
    const last = await lastNumber();
    const answers = await Promise.all(drafts.map((doc) => submit(doc)));
    expect(answers.map(({ status }) => status)).toEqual(drafts.map(() => 200));
    expect(answers.map((res) => data<Detail>(res).number).sort()).toEqual(
      drafts.map((_, i) => numbered(last + 1 + i)),
    );
  }, 60_000);
});

describe('a decision, and the posting that the last one is (P5 plan §7.3 rows 3 and 4)', () => {
  it('passes from rung to rung and moves nothing, and the last approval posts every line of it', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    await holding(cairo, pen, 10);
    const doc = await submitted(
      await draft(
        cairo,
        [
          // Used against a paper form before this system held the store's stock (P5Q-2).
          out(pen, 4, { reasonCode: 'issuedOnPaper', reason: 'إذن صرف ورقي' }),
          into(paper, 5),
          line(pen, { qty: 2 }),
        ],
        storekeeper,
      ),
      storekeeper,
    );
    expect(actsOf(await record(doc, branchHead))).toEqual(['decide:on', 'return:on']);
    const passed = answered(await decide(branchHead, doc, 'approved', 'مطابق للجرد'));
    expect(passed).toMatchObject({
      status: 'pendingApproval',
      postedAt: null,
      version: doc.version + 1,
      approvalTrail: { currentStep: 1, viewerMayDecide: false },
    });
    expect(passed.approvalTrail?.steps[0]?.comment).toBe('مطابق للجرد');
    expect(actsOf(passed)).toEqual(['decide:separationOfDuties', 'return:notYourStep']);
    expect(await movementsOf(doc)).toEqual([]);
    expect(await onHand(cairo, pen)).toBe(10);
    expect(namesOf(doc)).toEqual([AdministrationEvents.StockAdjustmentSubmitted]);

    const done = answered(await decide(affairs, passed, 'approved'));
    expect(done).toMatchObject({
      status: 'posted',
      number: doc.number,
      postedByUserId: affairs.id,
      approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
      availableActions: [{ key: 'print', permission: VIEW, enabled: true, reason: null }],
    });
    const at = new Date(done.postedAt ?? 0);
    const source = {
      docType: 'stockAdjustment',
      docId: new Types.ObjectId(doc.id),
      docNumber: doc.number,
    };
    const told = { warehouseId: new Types.ObjectId(cairo.id), at, unitCostMinor: null };
    const byUserId = new Types.ObjectId(affairs.id);
    const moved = await movementsOf(doc);
    expect(moved).toHaveLength(3);
    expect(
      [...moved].sort((a, b) => b.qty - a.qty).map(({ source: { lineId } }) => String(lineId)),
    ).toEqual([doc.lines[1]?.lineId, doc.lines[0]?.lineId, doc.lines[2]?.lineId]);
    expect(moved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...told,
          byUserId,
          itemId: new Types.ObjectId(pen.id),
          kind: 'adjustmentOut',
          direction: 'out',
          qty: 4,
          reasonCode: 'issuedOnPaper',
          reason: 'إذن صرف ورقي',
          source: expect.objectContaining(source) as unknown,
          moveSeq: 2,
        }),
        expect.objectContaining({ ...told, kind: 'adjustmentIn', direction: 'in', qty: 5 }),
        expect.objectContaining({
          ...told,
          kind: 'writeOff',
          direction: 'out',
          qty: 2,
          moveSeq: 3,
        }),
      ]),
    );
    expect([await onHand(cairo, pen), await onHand(cairo, paper)]).toEqual([4, 5]);
    // An item that never moved there before has its unit fixed by it, by its version (P5 plan §1.3).
    const versionOf = async ({ id }: { id: string }) =>
      (await AdministrationItemModel.findById(id).lean().exec())?.__v;
    expect([await versionOf(pen), await versionOf(paper)]).toEqual([1, 1]);
    const rows = (await trail(doc)).slice(-2);
    expect(rows.map(({ action, actor }) => [action, String(actor.userId)])).toEqual([
      ['approvalDecision', branchHead.id],
      ['approvalDecision', affairs.id],
    ]);
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'requestType', old: null, new: STOCK_ADJUSTMENT_APPROVAL_TYPE },
        { field: 'comment', old: null, new: 'مطابق للجرد' },
      ]),
    );
    expect(
      rows.map(({ changes }) => {
        const fields = changes.map(({ field }) => field);
        return [fields.includes('status'), fields.includes('lines')];
      }),
    ).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(eventsOf(doc).slice(1)).toEqual([
      {
        name: AdministrationEvents.StockAdjustmentPosted,
        payload: {
          stockAdjustmentId: doc.id,
          number: doc.number,
          branchId: world.branchAId,
          lineCount: 3,
          warehouseId: cairo.id,
        },
      },
    ]);
    refused(await decide(affairs, done, 'approved'), 422, NOT_PENDING, ['status:posted']);
    refused(await returned(affairs, done), 422, NOT_PENDING, ['status:posted']);
  });

  it('tells once, after it is posted, of the items that it took down to their minimum', async () => {
    const cairo = await store();
    const [pen, paper, ink] = [
      await item({ minQty: 6 }),
      await item({ minQty: 1 }),
      await item({ minQty: 2 }),
    ];
    for (const one of [pen, paper, ink]) await holding(cairo, one, 10);
    const doc = await posted(
      await draft(cairo, [out(pen, 2), out(paper, 10), out(ink, 7), out(pen, 3)]),
    );
    const [, , low, ...more] = eventsOf(doc);
    expect(namesOf(doc).slice(1)).toEqual([
      AdministrationEvents.StockAdjustmentPosted,
      AdministrationEvents.ItemBelowMin,
    ]);
    expect(more).toEqual([]);
    const { items, ...rest } = low?.payload as { items: unknown[] };
    expect(rest).toEqual({
      warehouseId: cairo.id,
      warehouseCode: cairo.code,
      branchId: world.branchAId,
      docType: 'stockAdjustment',
      docId: doc.id,
      number: doc.number,
    });
    expect(items).toHaveLength(2);
    expect(items).toEqual(
      expect.arrayContaining([
        { itemId: pen.id, itemCode: pen.code, onHandQty: 5, minQty: 6 },
        { itemId: paper.id, itemCode: paper.code, onHandQty: 0, minQty: 1 },
      ]),
    );
  });

  it('asks nothing of the store for a first rung, nor for a rejection, which is final and moves nothing', async () => {
    const { cairo, pen, doc } = await taking(0, 5);
    const passed = await atLastRung(doc);
    refused(await decide(companyHead, passed, 'rejected'), 422, REASON, ['comment:required']);
    const rejected = answered(await decide(companyHead, passed, 'rejected', 'لا يوجد محضر'));
    expect(rejected).toMatchObject({
      status: 'rejected',
      rejectedByUserId: companyHead.id,
      rejectedAt: expect.any(String) as string,
      number: passed.number,
      postedAt: null,
      availableActions: [],
    });
    expect(await onHand(cairo, pen)).toBeNull();
    // The reason is kept by its step, which is where the record shows it.
    expect(rejected.approvalTrail?.steps.at(-1)?.comment).toBe('لا يوجد محضر');
    expect((await stored(doc)).approvalSteps.at(-1)?.comment).toBe('لا يوجد محضر');
    expect((await trail(doc)).at(-1)?.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', old: 'pendingApproval', new: 'rejected' },
        { field: 'comment', old: null, new: 'لا يوجد محضر' },
      ]),
    );
    const [event, ...more] = eventsOf(doc).slice(1);
    expect([event?.name, more]).toEqual([AdministrationEvents.StockAdjustmentRejected, []]);
    expect(JSON.stringify(event)).not.toContain('محضر');
    refused(await decide(overrider, rejected, 'approved'), 422, NOT_PENDING, ['status:rejected']);
    refused(await cancel(rejected, 'x'), 422, NOT_IN_STATUS, ['status:rejected']);
  });

  it('names every line it is short of and decides nothing, then posts at the same version once the stock is there', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    await holding(cairo, pen, 1);
    await holding(cairo, paper, 2);
    const passed = await atLastRung(
      await draft(cairo, [out(pen, 3), out(paper, 1), into(pen, 9), out(paper, 2)]),
    );
    await leaves(passed, async () => {
      refused(await decide(companyHead, passed, 'approved'), 422, SHORT, [
        'lines.0.qty:insufficientStock:1',
        'lines.3.qty:insufficientStock:1',
      ]);
    });
    expect([await onHand(cairo, pen), await onHand(cairo, paper)]).toEqual([1, 2]);
    await holding(cairo, pen, 2);
    await holding(cairo, paper, 1);
    expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
    expect([await onHand(cairo, pen), await onHand(cairo, paper)]).toEqual([9, 0]);
  });

  it('judges an item that stands on two lines in their order: what one brings, the next may take', async () => {
    const [cairo, pen] = [await store(), await item()];
    const first = await atLastRung(await draft(cairo, [out(pen, 3), into(pen, 3)]));
    refused(await decide(companyHead, first, 'approved'), 422, SHORT, [
      'lines.0.qty:insufficientStock:0',
    ]);
    await posted(await draft(cairo, [into(pen, 3), out(pen, 3)]));
    expect(await onHand(cairo, pen)).toBe(0);
  });

  it('is refused to whoever wrote or sent it and to whoever decided the rung below, by any key they hold (OD-21 B)', async () => {
    const [cairo, pen] = [await store({ departmentId: wh.departmentAId }), await item()];
    await holding(cairo, pen, 50);
    const of = (who = keeper) => draft(cairo, [out(pen, 1)], who);
    // Whoever sent what another wrote, holding the override.
    const sender = await person('sender', [VIEW, CREATE, OVERRIDE], 'organization');
    const sent = answered(await submit(await of(), sender));
    for (const act of [
      decide(sender, sent, 'approved'),
      // The pair before the comment that a rejection lacks.
      decide(sender, sent, 'rejected'),
      returned(sender, sent),
    ]) {
      refused(await act, 403, PAIR, ['actor:A1']);
    }
    // Whoever wrote what another sent, standing on the first rung by a delegation of its key.
    const deputy = await person('deputy', [VIEW, CREATE], 'branch', inA);
    const granted = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ ...inA, departmentId: wh.departmentAId, permissionKeys: [APPROVE] });
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    deputy.token = await world.login(deputy.email);
    const theirs = answered(await submit(await of(deputy)));
    for (const act of [decide(deputy, theirs, 'approved'), returned(deputy, theirs)]) {
      refused(await act, 403, PAIR, ['actor:A1']);
    }
    // Whoever only changed it is neither, and decides it by that same key; then no rung above.
    const another = answered(await edit(deputy, await of(), { notes: 'راجعتها' }));
    const once = answered(await decide(deputy, answered(await submit(another)), 'approved'));
    refused(await decide(deputy, once, 'approved'), 403, PAIR, ['actor:B1']);
    // An override settles one rung and no second; and it bars nobody from a return, which decides none.
    const below = answered(await decide(overrider, sent, 'approved'));
    refused(await decide(overrider, below, 'approved'), 403, PAIR, ['actor:B1']);
    expect(actsOf(await record(below, overrider))).toEqual([
      'decide:separationOfDuties',
      'return:on',
      'print:on',
    ]);
    expect(answered(await returned(overrider, below)).status).toBe('draft');
  });

  it('answers whether it may be read, then its status, its version, the pairs, the comment, the rung, and the stock last', async () => {
    const [cairo, pen] = [await store({ departmentId: wh.departmentAId }), await item()];
    const sent = await submitted(await draft(cairo, [out(pen, 9)]));
    const inB = await person('approver-b', [APPROVE], 'branch', { branchId: world.branchBId });
    for (const act of [decide(inB, sent, 'approved'), returned(inB, sent)]) {
      refused(await act, 404, 'NOT_FOUND');
    }
    for (const act of [decide(keeper, sent, 'approved'), returned(keeper, sent)]) {
      refused(await act, 403, 'FORBIDDEN');
    }
    // Each clash below is of two refusals, and the first of them answers.
    const stale = ({ id, version }: Read) => ({ id, version: version + 5 });
    refused(
      await decide(companyHead, stale(await draft(cairo, [])), 'approved'),
      422,
      NOT_PENDING,
      ['status:draft'],
    );
    await plant(sent, { createdBy: new Types.ObjectId(companyHead.id) });
    refused(await decide(companyHead, stale(sent), 'approved'), 409, 'STALE_DOCUMENT');
    await plant(sent, { createdBy: new Types.ObjectId(keeper.id) });
    // The branch's approver reads its adjustments, and stands on neither rung of this one's chain.
    refused(await decide(branchHead, sent, 'rejected'), 422, REASON, ['comment:required']);
    refused(await decide(branchHead, sent, 'approved'), 422, NOT_YOUR_STEP);
    refused(await returned(branchHead, sent), 422, NOT_YOUR_STEP);
    refused(await decide(companyHead, sent, 'approved'), 422, SHORT, [
      'lines.0.qty:insufficientStock:0',
    ]);
    for (const body of [
      { decision: 'approved' },
      { version: sent.version, decision: 'returned' },
    ]) {
      const path = `/stock-adjustments/${sent.id}/decide`;
      expect((await as(companyHead).post(path, body)).status).toBe(400);
    }
    // The company's approver, at work in another branch by the top bar, finds none of this one's.
    refused(
      await as(companyHead, world.branchBId).post(`/stock-adjustments/${sent.id}/decide`, {
        version: sent.version,
        decision: 'approved',
      }),
      404,
      'NOT_FOUND',
    );
    expect(await stored(sent)).toMatchObject({ approvalSteps: [], __v: sent.version });
  });

  it('is asked under `.approve`, then under the override: a branch’s approver who may override anywhere', async () => {
    const who = await alsoEverywhere('approve-b', APPROVE, world.branchBId, OVERRIDE);
    const [back, on] = [
      await submitted((await taking(0, 1)).doc),
      await submitted((await taking(0, 1)).doc),
    ];
    // Neither key of theirs that opens one reaches this branch: they are answered no body.
    expect((await returned(who, back)).status).toBe(204);
    expect((await stored(back)).status).toBe('draft');
    expect((await decide(who, on, 'approved')).status).toBe(204);
    expect((await stored(on)).approvalSteps).toHaveLength(1);
  });

  it('opens by either key, each under its own scope, and offers what the routes would do', async () => {
    const sent = await submitted((await taking(5, 1)).doc);
    const near = await alsoEverywhere('view-a', VIEW, world.branchAId, APPROVE);
    expect(actsOf(await record(sent, near))).toEqual(['decide:on', 'return:on', 'print:on']);
    // At work in the other branch by the top bar, they read it by `.view` and decide nothing here.
    expect(actsOf(await record(sent, near, world.branchBId))).toEqual([
      'decide:outOfReach',
      'return:outOfReach',
      'print:on',
    ]);
    // `.view` misses it and `.approve` finds it; so does the answer to what they decide.
    const far = await alsoEverywhere('view-b', VIEW, world.branchBId, APPROVE);
    expect(actsOf(await record(sent, far))).toEqual(['decide:on', 'return:on', 'print:outOfReach']);
    // Its form is printed by whoever `.view` finds it for, and by nobody else.
    const form = `/stock-adjustments/${sent.id}/print`;
    refused(await as(far).post(form, {}), 404, 'NOT_FOUND');
    expect((await as(near, world.branchBId).post(form, {})).status).toBe(200);
    expect(answered(await decide(far, sent, 'approved')).status).toBe('posted');
  });

  it('stays with the department and the chain it was submitted on, whatever either became since', async () => {
    const { cairo, doc } = await taking(5, 1);
    const sent = await submitted(doc);
    await change('/warehouses', cairo, { departmentId: wh.departmentAId });
    await writeChain(branchChain(), ['organization']);
    try {
      const passed = answered(await decide(branchHead, sent, 'approved'));
      expect(passed).toMatchObject({
        status: 'pendingApproval',
        approvalTrail: { currentStep: 1 },
      });
      expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
    } finally {
      await writeChain(branchChain(), ['branch', 'organization']);
    }
  });

  it('is nobody’s once its department left the branch: it opens, and is cancelled', async () => {
    const cairo = await store({ departmentId: wh.departmentAId });
    const sent = await submitted(await draft(cairo, [out(await item(), 1)]));
    await plant(sent, { departmentId: new Types.ObjectId(wh.departmentBId) });
    const now = await record(sent, companyHead);
    expect(now.approvalTrail).toBeNull();
    expect(actsOf(now)).toEqual(['decide:notYourStep', 'return:notYourStep', 'print:on']);
    for (const act of [decide(companyHead, sent, 'approved'), returned(companyHead, sent)]) {
      refused(await act, 422, BLOCKED, ['departmentId:copyMoved']);
    }
    answered(await cancel(sent, 'أُغلقت الإدارة'));
  });

  it('by an override whose holder may not open adjustments posts it all the same, and answers 204', async () => {
    const { cairo, pen, doc } = await taking(5, 2);
    const res = await decide(blind, await atLastRung(doc), 'approved');
    expect([res.status, res.text]).toEqual([204, '']);
    expect(await stored(doc)).toMatchObject({
      status: 'posted',
      postedByUserId: new Types.ObjectId(blind.id),
    });
    expect(await onHand(cairo, pen)).toBe(3);
    const other = await submitted((await taking(5, 2)).doc);
    expect((await returned(blind, other)).status).toBe(204);
    expect((await stored(other)).status).toBe('draft');
  });

  it('is refused whole by the ledger: an item counted otherwise since, or a store retired', async () => {
    const [cairo, giza, pen, paper] = [await store(), await store(), await item(), await item()];
    const counted = await atLastRung(await draft(cairo, [into(pen, 5), into(paper, 5)]));
    await change('/items', paper, { unitId: box.id });
    // Its approvers read it beside the line, while the adjustment waits.
    expect((await record(counted, companyHead)).lines.map(({ unitNow }) => unitNow)).toEqual([
      null,
      { unitId: box.id, unitName: box.name },
    ]);
    await leaves(counted, async () => {
      refused(
        await decide(companyHead, counted, 'approved'),
        409,
        'ADMINISTRATION_ITEM_UNIT_CHANGED',
        ['lines.1.itemId:unitChanged'],
      );
    });
    expect(await onHand(cairo, pen), 'the line before it is undone').toBe(0);
    const placed = await atLastRung(await draft(giza, [into(pen, 5)]));
    // Written as no screen can: a store does not retire under an adjustment that waits.
    await AdministrationWarehouseModel.updateOne({ _id: giza.id }, { isActive: false }).exec();
    await leaves(placed, async () => {
      refused(
        await decide(companyHead, placed, 'approved'),
        422,
        'ADMINISTRATION_WAREHOUSE_INACTIVE',
        ['warehouseId:inactive'],
      );
    });
  });

  it('is undone with the stock when what it moves cannot be written', async () => {
    const { cairo, pen, doc } = await taking(5, 2);
    const passed = await atLastRung(doc);
    vi.spyOn(administrationStockMovementRepository, 'insertLegs').mockRejectedValueOnce(
      new Error('the ledger could not be written'),
    );
    await leaves(passed, async () => {
      expect((await decide(companyHead, passed, 'approved')).status).toBe(500);
    });
    expect(await onHand(cairo, pen)).toBe(5);
    expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
  });
});

describe('a return for amendment (P5 plan §7.3 row 5; OD-72 B)', () => {
  it('leaves a draft under its number, its round kept and its chain gone; sent again, everybody may decide again', async () => {
    const { pen, doc } = await taking(9, 4);
    const passed = await atLastRung(doc);
    const path = `/stock-adjustments/${doc.id}/return`;
    expect((await as(companyHead).post(path, { version: passed.version })).status).toBe(400);
    const back = answered(await returned(companyHead, passed, 'أرفق محضر الجرد'));
    expect(back).toMatchObject({
      status: 'draft',
      number: passed.number,
      returnReason: 'أرفق محضر الجرد',
      returnedByUserId: companyHead.id,
      approvalTrail: null,
      approvalRounds: [
        {
          round: 1,
          endedBy: 'returned',
          at: back.returnedAt,
          steps: [{ deciderUserId: branchHead.id, deciderName: 'م م' }],
        },
      ],
    });
    expect(await stored(doc)).toMatchObject({
      approvalSteps: [],
      approvalChainShape: [],
      approvalWorkflowId: null,
      approvalRequestType: null,
    });
    expect((await trail(doc)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'pendingApproval', new: 'draft' },
        { field: 'reason', old: null, new: 'أرفق محضر الجرد' },
        { field: 'round', old: null, new: 1 },
      ],
    });
    expect(namesOf(doc), 'a return is no event').toEqual([
      AdministrationEvents.StockAdjustmentSubmitted,
    ]);

    // As if it had been numbered in another year: its number and its date are its first submission's.
    await plant(doc, { businessDate: new Date('2025-12-31T00:00:00.000Z') });
    const amended = answered(
      await attach(answered(await edit(keeper, back, { lines: [out(pen, 3)] })), 'محضر الجرد'),
      201,
    );
    const last = await lastNumber();
    const sentTwice = answered(await submit(amended));
    const twice = answered(await returned(companyHead, sentTwice));
    expect(twice.approvalRounds.map(({ round, steps }) => [round, steps.length])).toEqual([
      [1, 1],
      [2, 0],
    ]);
    expect((await trail(doc)).at(-1)?.changes).toContainEqual({
      field: 'round',
      old: null,
      new: 2,
    });
    const again = answered(await submit(twice));
    expect(again).toMatchObject({ number: passed.number, businessDate: '2025-12-31' });
    expect(await lastNumber(), 'and no other number is taken').toBe(last);
    const next = answered(await decide(branchHead, again, 'approved'));
    const done = answered(await decide(companyHead, next, 'approved'));
    expect(done).toMatchObject({ status: 'posted', approvalRounds: [{ round: 1 }, { round: 2 }] });
    expect((await movementsOf(doc)).map(({ qty }) => qty)).toEqual([3]);
  });
});

describe('a cancel once submitted (P5 plan §7.3 rows 6 and 7)', () => {
  it('ends what waits, with its reason, and is told; the round it ends in is still read', async () => {
    const { doc } = await taking(5, 1);
    const passed = await atLastRung(doc);
    refused(await cancel(passed, 'x', companyHead), 403, 'FORBIDDEN');
    refused(await cancel(passed), 422, REASON, ['reason:required']);
    const gone = answered(await cancel(passed, 'وُجدت الأقلام', colleague));
    expect(gone).toMatchObject({
      status: 'cancelled',
      number: passed.number,
      cancelReason: 'وُجدت الأقلام',
      approvalTrail: { currentStep: null, viewerMayDecide: false, viewerMayOverride: false },
      availableActions: [],
    });
    expect((await stored(doc)).approvalSteps).toHaveLength(1);
    const [event, ...more] = eventsOf(doc).slice(1);
    expect([event?.name, more]).toEqual([AdministrationEvents.StockAdjustmentCancelled, []]);
    expect(JSON.stringify(event)).not.toContain('الأقلام');
  });

  it('tells nobody of a draft, one that was returned among them', async () => {
    const { doc } = await taking(5, 1);
    const back = answered(await returned(branchHead, await submitted(doc)));
    answered(await cancel(back, 'لا حاجة إليها'));
    expect(namesOf(doc)).toEqual([AdministrationEvents.StockAdjustmentSubmitted]);
  });
});

describe('its form, signed (P5 plan §4.3; OD-59)', () => {
  const at = ({ id }: { id: string }): string => `/stock-adjustments/${id}/signed-copy`;
  const file = (doc: Read, name = 'تسوية موقعة', who = keeper) =>
    as(who).upload(at(doc), { version: String(doc.version) }, pdf(name));
  const withdraw = (doc: Read, who = keeper) =>
    as(who).delete(`${at(doc)}?version=${String(doc.version)}`);
  const copyId = ({ signedCopy }: Detail): string => signedCopy?.fileId ?? '';
  const filesOf = ({ id }: { id: string }) =>
    FileModel.find({ 'entityRef.entityType': 'stockAdjustment', 'entityRef.entityId': id })
      .sort({ _id: 1 })
      .lean()
      .exec();

  it('is filed while it waits and once it is posted, read by whoever opens it, and withdrawn', async () => {
    const { doc } = await taking(5, 1);
    const sent = await submitted(doc);
    refused(await as(reader).get(at(doc)), 404, 'NOT_FOUND');
    refused(await file(sent, 'x', reader), 403, 'FORBIDDEN');
    refused(await file(sent, 'x', elsewhere), 404, 'NOT_FOUND');
    const first = answered(await file(sent));
    expect(first).toMatchObject({
      status: 'pendingApproval',
      version: sent.version + 1,
      signedCopy: { fileName: 'تسوية موقعة.pdf', mime: 'application/pdf' },
      signedCopyStale: false,
    });
    await FileModel.updateOne({ _id: copyId(first) }, { scanStatus: 'pending' }).exec();
    expect((await record(first)).signedCopy?.scanStatus).toBe('pending');
    await FileModel.updateOne({ _id: copyId(first) }, { scanStatus: 'unscanned' }).exec();
    // Who read it before the copy came reads it again before they decide.
    refused(await decide(companyHead, sent, 'approved'), 409, 'STALE_DOCUMENT');
    // One with `.approve` alone, too, whom the register refuses.
    for (const who of [reader, branchHead]) {
      const bytes = await as(who).get(at(doc));
      expect(bytes.status).toBe(200);
      expect(bytes.headers['cache-control']).toBe('private, no-store');
    }
    const done = answered(await decide(companyHead, first, 'approved'));
    const second = answered(await file(done, 'أوضح'));
    expect((await filesOf(doc)).map((row) => [String(row._id), row.fileVersion])).toEqual([
      [copyId(first), 1],
      [copyId(second), 2],
    ]);
    const none = answered(await withdraw(second));
    expect([none.status, none.signedCopy]).toEqual(['posted', null]);
    expect(await FileModel.findById(copyId(second)).lean()).toMatchObject({ isDeleted: true });
    expect(
      (await trail(doc)).filter(({ action }) => action === 'update').map(({ changes }) => changes),
    ).toEqual([
      [{ field: 'signedCopy', old: null, new: copyId(first) }],
      [{ field: 'signedCopy', old: copyId(first), new: copyId(second) }],
      [{ field: 'signedCopy', old: copyId(second), new: null }],
    ]);
  });

  it('is taken of none that is a draft or that ended without posting, and is told to be older than what is decided on', async () => {
    const { cairo, pen, doc } = await taking(5, 1);
    refused(await file(doc), 422, NOT_IN_STATUS, ['status:draft']);
    const copied = answered(await file(await submitted(doc)));
    const back = answered(await returned(branchHead, copied));
    expect(copyId(back)).toBe(copyId(copied));
    for (const act of [file(back), withdraw(back)]) {
      refused(await act, 422, NOT_IN_STATUS, ['status:draft']);
    }
    const again = answered(await submit(back));
    expect(again.signedCopyStale).toBe(true);
    const fresh = answered(await file(again));
    expect(fresh.signedCopyStale).toBe(false);
    const gone = answered(await cancel(fresh, 'x'));
    refused(await file(gone), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect((await as(reader).get(at(doc))).status, 'what it had is read still').toBe(200);
    const other = await submitted(await draft(cairo, [out(pen, 1)]));
    const no = answered(await decide(companyHead, other, 'rejected', 'x'));
    refused(await file(no), 422, NOT_IN_STATUS, ['status:rejected']);
    expect(await filesOf(other), 'no file is left of a copy that was refused').toEqual([]);
  });

  it('is not deleted by the platform’s own route, nor is the evidence beside it', async () => {
    const [cairo, pen] = [await store(), await item()];
    const copied = answered(await file(await submitted(await draft(cairo, [line(pen)]))));
    const [evidence, copy] = await filesOf(copied);
    const platform = (id: unknown, path = '') => `/api/v1/platform/files/${String(id)}${path}`;
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${keeper.token}`);
    for (const one of [evidence, copy]) {
      const res = await signed(request(world.app).delete(platform(one?._id)));
      refused(res, 403, 'FORBIDDEN');
    }
    refused(
      await signed(request(world.app).post(platform(evidence?._id, '/archive'))),
      403,
      'FORBIDDEN',
    );
    expect((await filesOf(copied)).map(({ isDeleted, status }) => [isDeleted, status])).toEqual([
      [false, 'active'],
      [false, 'active'],
    ]);
  });

  it('that another act overtook says what the adjustment is now, and its upload is taken back', async () => {
    const sent = await submitted((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.signedCopy.beforeWrite', async () => {
      answered(await file(sent, 'أسبق'));
    });
    refused(await file(sent), 409, 'STALE_DOCUMENT');
    const [lost, kept] = await filesOf(sent);
    expect([lost?.isDeleted, kept?.isDeleted]).toEqual([true, false]);
    const now = await record(sent);
    expect(copyId(now)).toBe(String(kept?._id));

    const other = await submitted((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.signedCopy.beforeWrite', async () => {
      answered(await decide(companyHead, other, 'rejected', 'x'));
    });
    refused(await file(other), 422, NOT_IN_STATUS, ['status:rejected']);
    expect((await filesOf(other)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
    expect((await stored(other)).signedCopy).toBeNull();
  });
});

describe('what awaits a decision, and who opens it (P5 plan §4.1)', () => {
  const queue = '/stock-adjustments/awaiting-decision';
  const waiting = async (who: Person, activeBranchId?: string) =>
    answered<AdministrationStockAdjustmentAwaitingDecisionDto[]>(
      await as(who, activeBranchId).get(`${queue}?pageSize=100`),
    );

  it('is what the reader’s `.approve` reaches, the oldest submission first, with since when each waits', async () => {
    const cairo = await store();
    const pen = await item();
    await holding(cairo, pen, 9);
    const of = async (lines: Lines = [out(pen, 1)]) => submitted(await draft(cairo, lines));
    const [late, early, passed] = [await of(), await of([out(pen, 1), into(pen, 1)]), await of()];
    await draft(cairo, [out(pen, 1)]);
    await posted(await draft(cairo, [out(pen, 1)]));
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    await plant(late, { submittedAt: day(3) });
    await plant(early, { submittedAt: day(1) });
    await plant(passed, { submittedAt: day(2) });
    answered(await decide(branchHead, passed, 'approved'));
    const ours = async (who: Person, activeBranchId?: string) =>
      (await waiting(who, activeBranchId)).filter(
        ({ warehouse }) => warehouse.warehouseId === cairo.id,
      );
    const rows = await ours(companyHead);
    expect(rows.map(({ id }) => id)).toEqual([early.id, passed.id, late.id]);
    expect(rows[0]).toMatchObject({
      number: early.number,
      status: 'pendingApproval',
      lineCount: 2,
      waitingSince: day(1).toISOString(),
    });
    // The second rung began to wait when the first was decided.
    expect(rows[1]?.waitingSince).toBe(
      (await stored(passed)).approvalSteps[0]?.decidedAt.toISOString(),
    );
    expect(await ours(branchHead)).toHaveLength(3);
    expect(await ours(companyHead, world.branchBId)).toEqual([]);
    for (const who of [keeper, reader, overrider]) {
      refused(await as(who).get(queue), 403, 'FORBIDDEN');
    }
    expect((await as(companyHead).get(`${queue}?status=draft`)).status).toBe(400);
  });

  it('is opened whole by `.approve` alone, which has no register; and acts with no reading key answer no body', async () => {
    const [cairo, pen] = [await store(), await item()];
    const sent = await submitted(await draft(cairo, [line(pen)]));
    const opened = await record(sent, branchHead);
    const path = `/stock-adjustments/${sent.id}/attachments/${opened.attachments[0]?.attachmentId ?? ''}`;
    expect((await as(branchHead).get(path)).status).toBe(200);
    refused(await as(branchHead).get('/stock-adjustments'), 403, 'FORBIDDEN');
    // Whoever only writes, and may open none.
    const writer = await person('blind-writer', [CREATE], 'branch', inA);
    const doc = await draft(cairo, [out(pen, 1)]);
    const res = await submit(doc, writer);
    expect([res.status, res.text]).toEqual([204, '']);
    expect((await stored(doc)).status).toBe('pendingApproval');
  });
});

describe('two acts at once (P5 plan §12.2)', () => {
  it('a decision against a cancel: whichever lands first, the other says what the adjustment became', async () => {
    const first = await atLastRung((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.decide.beforeWrite', async () => {
      answered(await cancel(first, 'وُجدت'));
    });
    refused(await decide(companyHead, first, 'approved'), 422, NOT_PENDING, ['status:cancelled']);
    expect(await movementsOf(first)).toEqual([]);

    const second = await atLastRung((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', async () => {
      answered(await decide(companyHead, second, 'approved'));
    });
    refused(await cancel(second, 'وُجدت'), 422, NOT_IN_STATUS, ['status:posted']);
    expect(await movementsOf(second)).toHaveLength(1);

    // One that a first rung overtook may still be cancelled, once it is read again.
    const third = await submitted((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', async () => {
      answered(await decide(branchHead, third, 'approved'));
    });
    refused(await cancel(third, 'وُجدت'), 409, 'STALE_DOCUMENT');
    expect((await stored(third)).status).toBe('pendingApproval');
  });

  it('a decision against a return, and a rejection against an approval: one lands', async () => {
    const first = await atLastRung((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.decide.beforeWrite', async () => {
      answered(await returned(companyHead, first));
    });
    refused(await decide(overrider, first, 'approved'), 422, NOT_PENDING, ['status:draft']);
    expect(await movementsOf(first)).toEqual([]);

    const second = await submitted((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.return.beforeWrite', async () => {
      answered(await decide(branchHead, second, 'approved'));
    });
    refused(await returned(companyHead, second), 409, 'STALE_DOCUMENT');
    expect(await stored(second)).toMatchObject({ status: 'pendingApproval', approvalRounds: [] });

    const third = await atLastRung((await taking(5, 1)).doc);
    setAdministrationHookForTests('stockAdjustment.decide.beforeWrite', async () => {
      answered(await decide(overrider, third, 'approved'));
    });
    refused(await decide(companyHead, third, 'rejected', 'x'), 422, NOT_PENDING, ['status:posted']);
    expect(namesOf(third)).not.toContain(AdministrationEvents.StockAdjustmentRejected);
  });

  it('the last approval pressed twice, or by two: posted once, and what it moves moves once', async () => {
    const { cairo, pen, doc } = await taking(5, 2);
    const passed = await atLastRung(doc);
    const both = await Promise.all([
      decide(companyHead, passed, 'approved'),
      decide(affairs, passed, 'approved'),
      decide(companyHead, passed, 'approved'),
    ]);
    expect(statuses(both)).toEqual([200, 422, 422]);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHand(cairo, pen)).toBe(3);
    expect(
      namesOf(doc).filter((name) => name === AdministrationEvents.StockAdjustmentPosted),
    ).toHaveLength(1);
  });

  it('an approval that another’s of the same adjustment overtook says that it is posted, not that the store is short', async () => {
    const { cairo, pen, doc } = await taking(5, 5);
    const passed = await atLastRung(doc);
    // Between the engine's answer to the one and what the store is asked for them, the other posts it.
    const engine = approvalService.decide.bind(approvalService);
    vi.spyOn(approvalService, 'decide').mockImplementationOnce(async (...asked) => {
      const answer = await engine(...asked);
      answered(await decide(affairs, passed, 'approved'));
      return answer;
    });
    refused(await decide(companyHead, passed, 'approved'), 422, NOT_PENDING, ['status:posted']);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHand(cairo, pen)).toBe(0);
  });

  it('an approval that another posting overtook in the store is refused in the write itself, and decides nothing', async () => {
    const { cairo, pen, doc } = await taking(5, 4);
    const passed = await atLastRung(doc);
    // After it was told that there is enough, and before it writes.
    setAdministrationHookForTests('stockAdjustment.decide.beforeWrite', () =>
      holding(cairo, pen, 3, 'adjustmentOut'),
    );
    await leaves(passed, async () => {
      refused(await decide(companyHead, passed, 'approved'), 422, SHORT, [
        'lines.0.qty:insufficientStock:2',
      ]);
    });
    await holding(cairo, pen, 2);
    expect(answered(await decide(companyHead, passed, 'approved')).status).toBe('posted');
    expect(await onHand(cairo, pen)).toBe(0);
  });

  it('two approvals that together take more than there is: one posts, and nothing goes below nought', async () => {
    const { cairo, pen, doc } = await taking(5, 3);
    const [one, two] = [await atLastRung(doc), await atLastRung(await draft(cairo, [out(pen, 4)]))];
    const both = await Promise.all([
      decide(companyHead, one, 'approved'),
      decide(affairs, two, 'approved'),
    ]);
    expect(statuses(both)).toEqual([200, 422]);
    refused(both.find(({ status }) => status === 422) as Answer, 422, SHORT, [
      `lines.0.qty:insufficientStock:${both[0]?.status === 200 ? '2' : '1'}`,
    ]);
    expect(await onHand(cairo, pen)).toBe(both[0]?.status === 200 ? 2 : 1);
    const lost = await stored(both[0]?.status === 200 ? two : one);
    expect(lost).toMatchObject({ status: 'pendingApproval', postedAt: null });
    expect(lost.approvalSteps).toHaveLength(1);
  });

  it('two that are the first to move an item in a store both post, each with its place', async () => {
    const [cairo, pen] = [await store(), await item()];
    const [one, two] = [
      await atLastRung(await draft(cairo, [into(pen, 2)])),
      await atLastRung(await draft(cairo, [into(pen, 5)])),
    ];
    const both = await Promise.all([
      decide(companyHead, one, 'approved'),
      decide(affairs, two, 'approved'),
    ]);
    expect(statuses(both)).toEqual([200, 200]);
    const places = [...(await movementsOf(one)), ...(await movementsOf(two))];
    expect(places.map(({ moveSeq }) => moveSeq).sort()).toEqual([1, 2]);
    expect(await onHand(cairo, pen)).toBe(7);
  });

  it('eight at once over the same two items, their lines in opposite orders: all post, and none waits for ever', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const lines = [into(pen, 1), into(paper, 2)];
    const all: Detail[] = [];
    for (let i = 0; i < 8; i += 1) {
      all.push(await atLastRung(await draft(cairo, i % 2 === 0 ? lines : [...lines].reverse())));
    }
    const answers = await Promise.all(all.map((doc) => decide(companyHead, doc, 'approved')));
    expect(answers.map(({ status }) => status)).toEqual(all.map(() => 200));
    expect([await onHand(cairo, pen), await onHand(cairo, paper)]).toEqual([8, 16]);
  }, 60_000);
});

it('a status that no act leaves is written by none: each act holds the row to its status, not its version alone', async () => {
  const { doc } = await taking(5, 1);
  const passed = await atLastRung(doc);
  // As a write that counted no version: the decision, the return and the cancel each meet it.
  const ended = async () => {
    await plant(passed, { status: 'rejected' });
  };
  for (const [point, act, code] of [
    ['decide', () => decide(companyHead, passed, 'approved'), NOT_PENDING],
    ['return', () => returned(companyHead, passed), NOT_PENDING],
    ['cancel', () => cancel(passed, 'x'), NOT_IN_STATUS],
  ] as const) {
    setAdministrationHookForTests(`stockAdjustment.${point}.beforeWrite`, ended);
    refused(await act(), 422, code, ['status:rejected']);
    await plant(passed, { status: 'pendingApproval' });
  }
  const other = await draft((await taking(0, 1)).cairo, [out(await item(), 1)]);
  setAdministrationHookForTests('stockAdjustment.submit.beforeWrite', async () => {
    await plantNumbered(other, { status: 'rejected' });
  });
  refused(await submit(other), 422, NOT_IN_STATUS, ['status:rejected']);
});
