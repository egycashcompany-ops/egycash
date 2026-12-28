// Administrative Affairs' stock adjustments over real HTTP, real grants and a real database (P5 plan
// §4.1, §7.3, §8.1, §12.2; P5.3a, P5.9a): a draft written on one store, changed, given its evidence and
// cancelled, its register, its record and its form. What is submitted, decided and posted is
// `administration-stock-adjustment-decisions.spec.ts`'s; a status that a case is not about is planted
// here, in a past year's series.
//
// What a mocked spec cannot see: the branch each key really reaches; a writer who may not read, answered
// with no body; a write that meets an edit or a cancel already landed; the platform's own file routes
// asking this document's rule; a store kept from retiring; and the stores and the items its form offers.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockAdjustmentPaperDto,
  type AdministrationWritableWarehouseDto,
} from '@ecms/contracts';
import { getCache } from '../../src/infrastructure/redis/cache';
import { userSnapshotKey } from '../../src/platform/auth';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { UserModel } from '../../src/platform/users/user.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockAdjustmentModel } from '../../src/modules/administration/warehouses/stock-adjustments/stock-adjustment.model';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import {
  administrationApi,
  refusal,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  APPROVE,
  CREATE,
  EVIDENCE,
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
  made,
  out,
  person,
  plantNumbered,
  posted,
  record,
  refused,
  returned,
  store,
  stored,
  submitted,
  trail,
  writeChain,
  type Answer,
  type Person,
  type Read,
} from './helpers/stock-adjustment-world';

let world: AdministrationWorld;
let wh: WarehouseWorld;
let piece: AdministrationCatalogItemDto;
let box: AdministrationCatalogItemDto;
let keeper: Person;
let colleague: Person;
let elsewhere: Person;
let company: Person;
let reader: Person;
let branchHead: Person;
let companyHead: Person;

beforeAll(async () => {
  ({
    world,
    wh,
    piece,
    box,
    keeper,
    colleague,
    elsewhere,
    company,
    reader,
    branchHead,
    companyHead,
  } = await bootAdjustments('stock-adjustments'));
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Whatever a case was about, what a store holds is what moved in it: a draft moves nothing. */
afterEach(heldAfterEach);

it('the seed leaves its series, its category and its files’ rule in place', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^stockAdjustment:/ })).toBe(1);
  expect(await FileCategoryModel.findOne({ key: EVIDENCE }).lean().exec()).toMatchObject({
    name: { ar: 'المستندات المؤيدة', en: 'Supporting evidence' },
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    maxSizeMb: 10,
    retentionDays: null,
    status: 'active',
  });
  expect(hasFileEntityAuthorizer('administration', 'stockAdjustment')).toBe(true);
  const built = (await AdministrationStockAdjustmentModel.collection.indexes()).map(({ name }) =>
    String(name),
  );
  expect(built).toEqual(
    expect.arrayContaining(['ux_number', 'ix_branch_status_created', 'ix_warehouse_posted']),
  );
});

describe('a draft', () => {
  it('is written on a store: its branch and department, each item’s name and unit, and no stock moved', async () => {
    const cairo = await store({ departmentId: wh.departmentAId });
    const [pen, paper] = [await item(), await item()];
    const created = await draft(
      cairo,
      [
        line(pen, { reason: ' سقطت من الرف ' }),
        line(paper, { kind: 'adjustmentIn', reasonCode: 'samples', qty: 1, notes: 'عينة' }),
        // An item may stand on two lines: two causes, one entry.
        line(pen, { kind: 'adjustmentOut', reasonCode: 'issuedOnPaper', qty: 2 }),
      ],
      keeper,
      { notes: 'جرد الرف الثاني' },
    );
    expect(created).toMatchObject({
      number: null,
      businessDate: null,
      status: 'draft',
      warehouse: {
        warehouseId: cairo.id,
        code: cairo.code,
        name: cairo.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      lineCount: 3,
      createdByUserId: keeper.id,
      notes: 'جرد الرف الثاني',
      attachments: [],
      cancelReason: null,
      version: 0,
    });
    const [first, second, third] = created.lines;
    expect(first).toMatchObject({
      kind: 'writeOff',
      itemId: pen.id,
      itemCode: pen.code,
      itemName: pen.name,
      unitId: piece.id,
      unitName: piece.name,
      qty: 3,
      reasonCode: 'damaged',
      reason: 'سقطت من الرف',
      notes: null,
      // Nothing of it was ever there; and what a line brings in takes from nothing.
      onHandQty: 0,
    });
    expect(second).toMatchObject({ itemId: paper.id, notes: 'عينة', onHandQty: null });
    expect(new Set([first?.lineId, second?.lineId, third?.lineId]).size).toBe(3);
    expect(String((await stored(created)).departmentId)).toBe(wh.departmentAId);
    expect(await AdministrationStockBalanceModel.countDocuments({ warehouseId: cairo.id })).toBe(0);
    expect(await trail(created)).toMatchObject([{ action: 'create' }]);
  });

  it('answers in the plan’s order: no such store, a branch out of reach, the top bar, then a retired store', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const write = (who: Person, warehouseId: string, activeBranchId?: string) =>
      as(who, activeBranchId).post('/stock-adjustments', { warehouseId, lines: [] });
    refused(await write(keeper, String(new Types.ObjectId())), 404, 'NOT_FOUND');
    refused(await write(keeper, giza.id), 403, 'FORBIDDEN');
    refused(await write(reader, cairo.id), 403, 'FORBIDDEN');
    // The company's writer, whose top bar stands on A, files nothing in B (ADR-028).
    refused(await write(company, giza.id, world.branchAId), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
    answered(await write(company, giza.id), 201);
    await change('/warehouses', cairo, { isActive: false });
    refused(await write(keeper, cairo.id), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
      'warehouseId:inactive',
    ]);
  });

  it('names stock items: one that a store does not keep is refused at its line, a retired one is not', async () => {
    const [cairo, service, pen] = [
      await store(),
      await item({ stockTracked: false }),
      await item(),
    ];
    const write = (lines: Record<string, unknown>[]) =>
      as(keeper).post('/stock-adjustments', { warehouseId: cairo.id, lines });
    refused(await write([line({ ...pen, id: String(new Types.ObjectId()) })]), 404, 'NOT_FOUND');
    refused(
      await write([line(pen), line(service), line(service)]),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.1.itemId:notStocked', 'lines.2.itemId:notStocked'],
    );
    // A reason that does not fit what its line does is the schema's to refuse, before any of this.
    const unfit = await write([line(pen, { kind: 'adjustmentIn' })]);
    expect(unfit.status).toBe(400);
    expect(refusal(unfit).details?.map(({ field }) => field)).toEqual([
      expect.stringMatching(/lines\.0\.reasonCode$/),
    ]);
    // What is left of a retired item must still be put right (OD-70 A).
    await change('/items', pen, { isActive: false });
    expect((await draft(cairo, [line(pen)])).lines).toHaveLength(1);
  });

  it('is changed under its version by whoever writes in the branch, and copies its names afresh', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const created = await draft(cairo, [line(pen), line(paper)], keeper, { notes: 'أولى' });
    const [first] = created.lines;
    const renamed = { ar: 'قلم جاف أحمر', en: 'Red pen' };
    // Nothing of it moved, so its unit may still change (OD-28 A).
    const inBoxes = await change('/items', pen, { name: renamed, unitId: box.id });
    await change('/warehouses', cairo, { name: { ar: 'مخزن الدور الأول', en: 'First floor' } });
    await AdministrationStockAdjustmentModel.updateOne(
      { _id: created.id },
      { $set: { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } } },
    ).exec();

    // A colleague of the same branch (OD-10 A): lines left out are kept, their names alone refreshed, and
    // three pieces do not become three boxes.
    const noted = answered(
      await as(colleague).patch(`/stock-adjustments/${created.id}`, { version: 0, notes: 'ثانية' }),
    );
    expect(noted).toMatchObject({ version: 1, notes: 'ثانية', createdByUserId: keeper.id });
    expect(noted.warehouse.name.ar).toBe('مخزن الدور الأول');
    expect(noted.branchName.ar).toBe('فرع أ');
    expect(
      noted.lines.map(({ lineId, itemName, unitId, unitName, unitNow }) => [
        lineId,
        itemName.ar,
        unitId,
        unitName?.ar,
        unitNow,
      ]),
    ).toEqual([
      [first?.lineId, renamed.ar, piece.id, piece.name.ar, { unitId: box.id, unitName: box.name }],
      [created.lines[1]?.lineId, paper.name.ar, piece.id, piece.name.ar, null],
    ]);

    // Lines sent are the whole list: one kept by its id, one gone, one new. The note is not sent.
    const edited = answered(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: 1,
        lines: [
          line(pen, { lineId: first?.lineId, qty: 5 }),
          line(inBoxes, { reasonCode: 'lost' }),
        ],
      }),
    );
    expect(edited.notes).toBe('ثانية');
    expect(edited.lines.map(({ qty, reasonCode }) => [qty, reasonCode])).toEqual([
      [5, 'damaged'],
      [3, 'lost'],
    ]);
    expect(edited.lines[0]?.lineId).toBe(first?.lineId);
    expect(edited.lines[1]?.lineId).not.toBe(created.lines[1]?.lineId);

    // The version comes before the lines: what a stale form names may be what somebody took off.
    refused(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: 1,
        lines: [line({ ...pen, id: String(new Types.ObjectId()) })],
      }),
      409,
      'STALE_DOCUMENT',
    );
    refused(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: 2,
        lines: [
          line(pen, { lineId: first?.lineId }),
          line(pen, { lineId: first?.lineId }),
          line(pen, { lineId: created.lines[1]?.lineId }),
        ],
      }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.1.lineId:duplicateLine', 'lines.2.lineId:unknownLine'],
    );
    // The save that changed no fact said nothing; the three that did said what.
    const same = answered(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, { version: 2 }),
    );
    const cleared = answered(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: same.version,
        notes: null,
      }),
    );
    expect(cleared.notes).toBeNull();
    expect(
      (await trail(created)).map(({ action, changes }) => [
        action,
        ...changes.map(({ field }) => field),
      ]),
    ).toEqual([
      ['create', ...((await trail(created))[0]?.changes ?? []).map(({ field }) => field)],
      ['update', 'notes'],
      ['update', 'lines'],
      ['update', 'notes'],
    ]);
  });

  it('a quantity stands in the unit its writer was shown: the item’s own, or the one it was written in', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const [five, two] = [line(pen, { qty: 5 }), line(paper, { qty: 2 })];
    const created = await draft(cairo, [five, two]);
    const [first, second] = created.lines;
    await change('/items', pen, { unitId: box.id });
    // A new one, first saved by a form that was open before the change.
    refused(
      await as(keeper).post('/stock-adjustments', { warehouseId: cairo.id, lines: [two, five] }),
      409,
      'ADMINISTRATION_ITEM_UNIT_CHANGED',
      ['lines.1.itemId:unitChanged'],
    );
    const send = (version: number, lines: Record<string, unknown>[]) =>
      as(keeper).patch(`/stock-adjustments/${created.id}`, { version, lines });
    const units = (doc: { lines: { qty: number; unitId: string; unitNow: unknown }[] }) =>
      doc.lines.map(({ qty, unitId, unitNow }) => [qty, unitId, unitNow]);
    const boxes = { unitId: box.id, unitName: box.name };

    // The notes alone, or the lines as the form still shows them: five pieces, and the record says what
    // became of them.
    const kept = [
      { ...five, lineId: first?.lineId },
      { ...two, lineId: second?.lineId },
    ];
    const noted = answered(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, { version: 0, notes: 'جرد' }),
    );
    const again = answered(await send(noted.version, kept));
    const stale = answered(await send(again.version, kept.slice(0, 1)));
    for (const doc of [noted, again]) {
      expect(units(doc)).toEqual([
        [5, piece.id, boxes],
        [2, piece.id, null],
      ]);
    }
    expect(units(stale)).toEqual([[5, piece.id, boxes]]);
    // A line written since the change, by a form that was open before it, and one of no unit of either.
    refused(
      await send(stale.version, [{ ...kept[0] }, five, { ...two, unitId: box.id }]),
      409,
      'ADMINISTRATION_ITEM_UNIT_CHANGED',
      ['lines.1.itemId:unitChanged', 'lines.2.itemId:unitChanged'],
    );
    // Counted again in the new one, though the figure is the same: the trail says it.
    const inBoxes = { ...five, unitId: box.id };
    const counted = answered(
      await send(stale.version, [{ ...inBoxes, lineId: first?.lineId }, inBoxes]),
    );
    expect(units(counted)).toEqual([
      [5, box.id, null],
      [5, box.id, null],
    ]);
    const last = (await trail(created)).at(-1);
    expect(last?.changes).toMatchObject([
      {
        field: 'lines',
        old: [{ qty: 5, unitId: piece.id }],
        new: [
          { qty: 5, unitId: box.id },
          { qty: 5, unitId: box.id },
        ],
      },
    ]);
  });

  it('is changed by nobody out of its branch, nor once it is no draft, nor in a store since retired', async () => {
    const [cairo, pen] = [await store(), await item()];
    const created = await draft(cairo, [line(pen)]);
    const edit = (who: Person, version: number) =>
      as(who).patch(`/stock-adjustments/${created.id}`, { version, notes: 'x' });
    refused(await edit(elsewhere, 0), 404, 'NOT_FOUND');
    refused(await edit(reader, 0), 403, 'FORBIDDEN');
    // A store does not retire while it stands (below), so this is what a race of the two would leave.
    const inUse = (isActive: boolean) =>
      AdministrationWarehouseModel.updateOne({ _id: cairo.id }, { $set: { isActive } }).exec();
    await inUse(false);
    refused(await edit(keeper, 0), 422, 'ADMINISTRATION_REFERENCE_INACTIVE', [
      'warehouseId:inactive',
    ]);
    await inUse(true);
    // The status comes before the version: a retry with a fresh one cannot help.
    await submitted(created);
    refused(await edit(keeper, 7), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:pendingApproval',
    ]);
  });
});

describe('a cancel', () => {
  it('ends a draft that never took a number without a reason, for good', async () => {
    const [cairo, pen] = [await store(), await item()];
    const created = await draft(cairo, [line(pen)]);
    await change('/items', pen, { unitId: box.id });
    expect((await record(created)).lines[0]?.unitNow?.unitId).toBe(box.id);
    const ended = answered(await cancel(created, undefined, colleague));
    expect(ended).toMatchObject({
      status: 'cancelled',
      number: null,
      cancelledByUserId: colleague.id,
      cancelReason: null,
      version: 1,
      availableActions: [],
    });
    expect(ended.cancelledAt).not.toBeNull();
    // What it would have taken is asked of no store any more, nor its item's unit of anybody.
    expect(ended.lines[0]).toMatchObject({ onHandQty: null, unitId: piece.id, unitNow: null });
    expect((await trail(created)).at(-1)).toMatchObject({
      action: 'cancel',
      changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
    });
    refused(await cancel(ended), 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:cancelled']);
  });

  it('asks its reason once it took a number, a draft returned for amendment among them', async () => {
    const [cairo, pen] = [await store(), await item()];
    const waiting = await submitted(await draft(cairo, [line(pen)]));
    const back = answered(
      await returned(branchHead, await submitted(await draft(cairo, [line(pen)]))),
    );
    for (const doc of [waiting, back]) {
      refused(await cancel(doc), 422, 'ADMINISTRATION_REASON_REQUIRED', ['reason:required']);
      expect(answered(await cancel(doc, ' أُدخلت مرتين ')), doc.status).toMatchObject({
        status: 'cancelled',
        number: doc.number,
        businessDate: doc.businessDate,
        cancelReason: 'أُدخلت مرتين',
      });
    }
  });

  it('is refused of what is posted or rejected, and out of the branch it is a 404', async () => {
    const created = await draft(await store(), []);
    refused(await cancel(created, 'x', elsewhere), 404, 'NOT_FOUND');
    for (const status of ['posted', 'rejected'] as const) {
      await plantNumbered(created, { status });
      refused(await cancel(created, 'x'), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        `status:${status}`,
      ]);
    }
  });

  it('that meets another cancel says what the adjustment is now; one that meets an edit is stale', async () => {
    const cairo = await store();
    const first = await draft(cairo, []);
    setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', async () => {
      answered(await cancel(first, undefined, colleague));
    });
    refused(await cancel(first), 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:cancelled']);
    expect((await stored(first)).cancelledByUserId?.toString()).toBe(colleague.id);

    const second = await draft(cairo, []);
    setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', async () => {
      answered(
        await as(colleague).patch(`/stock-adjustments/${second.id}`, { version: 0, notes: 'x' }),
      );
    });
    refused(await cancel(second), 409, 'STALE_DOCUMENT');
    expect(await stored(second)).toMatchObject({ status: 'draft', notes: 'x' });
  });
});

describe('the register and the record', () => {
  const listed = async (who: Person, query: Record<string, string> = {}, branch?: string) =>
    answered<AdministrationStockAdjustmentDto[]>(
      await as(who, branch).get(
        `/stock-adjustments?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
      ),
    );

  it('lists what a reader’s branches hold, newest first, by status, store, day and number', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const [old, late] = [await draft(cairo, []), await draft(cairo, [])];
    const other = await draft(giza, [], company);
    const number = await plantNumbered(old, { status: 'posted' });
    // Written a minute before a Cairo day began, and as it began.
    await AdministrationStockAdjustmentModel.collection.updateOne(
      { _id: new Types.ObjectId(old.id) },
      { $set: { createdAt: new Date(cairoDayStart('2024-05-02').getTime() - 60_000) } },
    );
    await AdministrationStockAdjustmentModel.collection.updateOne(
      { _id: new Types.ObjectId(late.id) },
      { $set: { createdAt: cairoDayStart('2024-05-02') } },
    );
    const ours = async (who: Person, query: Record<string, string> = {}, branch?: string) =>
      (await listed(who, query, branch))
        .map(({ id }) => id)
        .filter((id) => [old.id, late.id, other.id].includes(id));
    expect(await ours(company)).toEqual([other.id, late.id, old.id]);
    expect(await ours(company, {}, world.branchBId), 'the top bar narrows').toEqual([other.id]);
    expect(await ours(keeper)).toEqual([late.id, old.id]);
    expect(await ours(elsewhere)).toEqual([other.id]);
    expect(await ours(company, { warehouseId: cairo.id, status: 'posted,rejected' })).toEqual([
      old.id,
    ]);
    expect(await ours(company, { from: '2024-05-01', to: '2024-05-01' })).toEqual([old.id]);
    expect(await ours(company, { from: '2024-05-02', to: '2024-05-02' })).toEqual([late.id]);
    // The start of the number, in any case; a draft that never took one is found by none.
    expect(await ours(company, { search: number.toLowerCase().slice(0, -1) })).toEqual([old.id]);
    expect(await ours(company, { search: number.slice(4) })).toEqual([]);
    expect((await listed(company, { warehouseId: cairo.id }))[1]).toEqual({
      id: old.id,
      number,
      status: 'posted',
      warehouse: {
        warehouseId: cairo.id,
        code: cairo.code,
        name: cairo.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      lineCount: 0,
      createdByUserId: keeper.id,
      createdAt: new Date(cairoDayStart('2024-05-02').getTime() - 60_000).toISOString(),
      version: 0,
    });
  });

  it('fails closed: a department’s reader reads their branch, their own alone nothing', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const [here, there] = [await draft(cairo, []), await draft(giza, [], company)];
    const place = { branchId: world.branchAId, departmentId: wh.departmentAId };
    const department = await person('department', [VIEW, CREATE], 'department', place);
    const own = await person('own', [VIEW, CREATE], 'own', place);
    expect((await as(department).get(`/stock-adjustments/${here.id}`)).status).toBe(200);
    refused(await as(department).get(`/stock-adjustments/${there.id}`), 404, 'NOT_FOUND');
    expect(await listed(own)).toEqual([]);
    refused(await as(own).get(`/stock-adjustments/${here.id}`), 404, 'NOT_FOUND');
    // A department's grant reads its branch and writes on no store of it (OD-10 department (i)).
    refused(
      await as(department).post('/stock-adjustments', { warehouseId: cairo.id, lines: [] }),
      403,
      'FORBIDDEN',
    );
    const [first] = (await record(here, department)).availableActions;
    expect(first).toEqual({
      key: 'edit',
      permission: CREATE,
      enabled: false,
      reason: 'outOfReach',
    });
  });

  it('says beside each line that takes stock out what the store holds of it now', async () => {
    const [cairo, giza] = [await store(), await store({ branchId: world.branchBId })];
    const [pen, paper] = [await item(), await item()];
    await holding(cairo, pen, 7);
    await holding(giza, paper, 9);
    const created = await draft(cairo, [
      line(pen),
      line(pen, { kind: 'adjustmentOut', reasonCode: 'issuedOnPaper' }),
      line(pen, { kind: 'adjustmentIn', reasonCode: 'samples' }),
      line(paper),
    ]);
    const onHand = async (who = keeper) =>
      (await record(created, who)).lines.map(({ onHandQty }) => onHandQty);
    expect(await onHand()).toEqual([7, 7, null, 0]);
    await holding(cairo, pen, 1);
    expect(await onHand(reader), 'read as it is now, to every reader').toEqual([8, 8, null, 0]);
    await holding(cairo, paper, 3);
    const waiting = await submitted(created);
    expect(waiting.lines.map(({ onHandQty }) => onHandQty)).toEqual([8, 8, null, 3]);
    answered(await decide(companyHead, waiting, 'approved'));
    expect(await onHand(), 'and of no store once it has ended').toEqual([null, null, null, null]);
  });

  it('offers each reader what they may do: a writer the draft’s acts, a reader none, and to both its form once it waits', async () => {
    const created = await draft(await store(), [line(await item())]);
    const acts = async (who: Person) => actsOf(await record(created, who));
    expect(await acts(keeper)).toEqual(['edit:on', 'submit:on', 'cancel:on']);
    expect(await acts(company)).toEqual(['edit:on', 'submit:on', 'cancel:on']);
    expect(await acts(reader)).toEqual([]);
    await submitted(created);
    expect(await acts(keeper)).toEqual(['print:on', 'signedCopy:on', 'cancel:on']);
    expect(await acts(reader)).toEqual(['print:on']);
  });

  it('a writer who may not read is answered with no body, and reads nothing', async () => {
    const writer = await person('writer', [CREATE], 'branch', { branchId: world.branchAId });
    const [cairo, pen] = [await store(), await item()];
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(
      await as(writer).post('/stock-adjustments', { warehouseId: cairo.id, lines: [line(pen)] }),
    );
    const row = await AdministrationStockAdjustmentModel.findOne({ warehouseId: cairo.id })
      .lean()
      .exec();
    const id = String(row?._id);
    refused(await as(writer).get(`/stock-adjustments/${id}`), 403, 'FORBIDDEN');
    refused(await as(writer).get('/stock-adjustments'), 403, 'FORBIDDEN');
    written(await as(writer).patch(`/stock-adjustments/${id}`, { version: 0, notes: 'x' }));
    written(
      await as(writer).upload(
        `/stock-adjustments/${id}/attachments`,
        { label: 'صورة', version: '1' },
        { buffer: Buffer.from('%PDF-1.4'), filename: 'x.pdf', contentType: 'application/pdf' },
      ),
    );
    written(await cancel({ id, version: 2 }, undefined, writer));
    expect(await stored({ id })).toMatchObject({ status: 'cancelled', notes: 'x' });
  });
});

describe('its form (P5 plan §8.1; OD-59 A)', () => {
  type Form = AdministrationStockAdjustmentPaperDto;
  const noPaper = (res: Answer): void => {
    refused(res, 422, 'ADMINISTRATION_TRANSITION_BLOCKED', ['status:notAvailable']);
  };
  const print = (who: Person, { id }: { id: string }, body = {}, activeBranchId?: string) =>
    as(who, activeBranchId).post(`/stock-adjustments/${id}/print`, body);
  const formOf = async (who: Person, doc: { id: string }): Promise<Form> =>
    answered(await print(who, doc));
  /** Nobody counts a form (P5 plan §8.1): neither the adjustment nor its trail knows that it was printed. */
  const untouched = async (doc: { id: string }, act: () => Promise<unknown>): Promise<void> => {
    const read = async () => [await stored(doc), await trail(doc)];
    const before = await read();
    await act();
    expect(await read()).toEqual(before);
  };
  /** Someone given a name of their own, which whatever they do from here on is recorded by. */
  const called = async (who: Person, ar: string): Promise<string> => {
    const profile = { 'profile.firstName': { ar, en: ar }, 'profile.lastName.ar': 'سالم' };
    await UserModel.updateOne({ _id: who.id }, { $set: profile }).exec();
    // A request reads whose it is from here, for a minute.
    await getCache().del(userSnapshotKey(who.id));
    return `${ar} سالم`;
  };

  it('says what is asked of the store and who asks it, as they were called when it was sent, waiting or posted', async () => {
    const [sender, branchName] = [await called(keeper, 'سعاد'), { ar: 'فرع أ', en: 'Branch A' }];
    const [cairo, pen, paper] = [
      await store({ responsibleEmployeeId: wh.keeperAId }),
      await item(),
      await item(),
    ];
    await holding(cairo, pen, 9);
    const wet = line(pen, { qty: 2, reasonCode: 'other', reason: 'بلل', notes: 'رف 3' });
    const waiting = await submitted(
      await draft(cairo, [wet, into(paper, 5)], keeper, { notes: 'جرد الشهر' }),
    );
    const named = ({ code: itemCode, name: itemName }: AdministrationItemDto) =>
      ({ itemCode, itemName, unitName: piece.name }) as const;
    const found = { kind: 'adjustmentIn', reasonCode: 'entryCorrection', reason: null } as const;
    const form: Form = {
      ...{ number: waiting.number, businessDate: waiting.businessDate, status: 'pendingApproval' },
      warehouse: { code: cairo.code, name: cairo.name, branchName: waiting.branchName },
      lines: [
        { ...named(pen), kind: 'writeOff', qty: 2, reasonCode: 'other', reason: 'بلل' },
        { ...named(paper), qty: 5, ...found },
      ],
      ...{ notes: 'جرد الشهر', approvals: [] },
      ...{ keeperName: 'أمين مخزن الفرع', submittedByName: sender },
    };
    expect(form).toMatchObject({ number: expect.any(String) as string, warehouse: { branchName } });
    await untouched(waiting, async () => {
      for (const who of [keeper, keeper, colleague, reader, companyHead]) {
        expect(await formOf(who, waiting)).toEqual(form);
      }
    });

    const done = answered(await decide(companyHead, waiting, 'approved'));
    const cairoNow = answered<typeof cairo>(
      await administrationApi(world.app, world.adminToken).get(`/warehouses/${cairo.id}`),
    );
    const other = { ar: 'اسم جديد', en: 'Renamed' };
    await change('/warehouses', cairoNow, { name: other, responsibleEmployeeId: null });
    await AdministrationItemModel.updateOne({ _id: pen.id }, { $set: { name: other } }).exec();
    await called(keeper, 'هدى');
    const { approvals, ...last } = await formOf(reader, done);
    expect({ ...last, approvals: [] }).toEqual({ ...form, status: 'posted' });
    expect(approvals).toHaveLength(1);
    // And one that is sent today says who sends it today, and nobody who keeps the store.
    const today = await submitted(await draft(cairo, [into(paper, 1)]));
    expect(await formOf(keeper, today)).toMatchObject({
      ...{ warehouse: { name: other }, keeperName: null, submittedByName: 'هدى سالم' },
    });
  });

  it('names each rung that approved it and the day it did: none that a higher one answered for, nor any of a round sent back', async () => {
    const [cairo, pen] = [await store(), await item()];
    const [first, last] = [await called(branchHead, 'ماجد'), await called(companyHead, 'عماد')];
    const labels = [
      { ar: 'مدير الفرع', en: 'Branch manager' },
      { ar: 'المدير العام', en: 'General manager' },
    ];
    const approvals = async (doc: { id: string }) => (await formOf(reader, doc)).approvals;
    await writeChain(branchChain(), ['branch', 'organization'], labels);
    try {
      const once = await atLastRung(await draft(cairo, [into(pen, 5)]));
      const [below] = (await stored(once)).approvalSteps;
      const one = [
        { stepLabel: labels[0], deciderName: first, decidedAt: below?.decidedAt.toISOString() },
      ];
      expect(await approvals(once)).toEqual(one);
      // Back to its writer: what was approved of it was of another version of it.
      const again = await submitted(answered(await returned(companyHead, once)));
      expect((await stored(again)).approvalRounds).toMatchObject([{ steps: [{}] }]);
      expect(await approvals(again)).toEqual([]);

      const twice = answered(await decide(branchHead, again, 'approved'));
      const both = await approvals(answered(await decide(companyHead, twice, 'approved')));
      expect(both.map(({ stepLabel, deciderName }) => [stepLabel, deciderName])).toEqual([
        [labels[0], first],
        [labels[1], last],
      ]);
      expect((both[0]?.decidedAt ?? '') > (one[0]?.decidedAt ?? '')).toBe(true);

      const other = await submitted(await draft(cairo, [into(pen, 5)]));
      const over = answered(await decide(companyHead, other, 'approved'));
      const said = (await stored(over)).approvalSteps.map(({ outcome }) => outcome);
      expect(said).toEqual(['covered', 'approved']);
      expect(await approvals(over)).toMatchObject([{ stepLabel: labels[1], deciderName: last }]);
    } finally {
      await writeChain(branchChain(), ['branch', 'organization']);
    }
  });

  it('there is none of a draft, though it has a number, nor of one that ended; and it is its readers’ alone', async () => {
    const cairo = await store({ departmentId: null });
    const pen = await item();
    const bringing = () => draft(cairo, [into(pen, 5)]);
    const none = async (doc: Read): Promise<void> => {
      await untouched(doc, async () => {
        for (const who of [keeper, reader]) noPaper(await print(who, doc));
      });
      const offered = [...actsOf(await record(doc)), ...actsOf(await record(doc, reader))];
      expect(offered.filter((act) => act.startsWith('print'))).toEqual([]);
    };
    await none(await bringing());
    const back = answered(await returned(companyHead, await atLastRung(await bringing())));
    expect([back.status, typeof back.number]).toEqual(['draft', 'string']);
    await none(back);
    await none(answered(await decide(branchHead, await submitted(back), 'rejected', 'لا يلزم')));
    await none(answered(await cancel(await submitted(await bringing()), 'أُدخلت خطأ')));

    const inA = { branchId: world.branchAId, departmentId: wh.departmentAId };
    const unit = await person('form-unit', [VIEW], 'department', inA);
    const [approver, writer] = [
      await person('form-approver', [APPROVE], 'organization'),
      await person('form-writer', [CREATE], 'organization'),
    ];
    const [waiting, done] = [await submitted(await bringing()), await posted(await bringing())];
    expect(actsOf(await record(waiting, branchHead))).toEqual(['decide:on', 'return:on']);
    for (const doc of [waiting, done]) {
      await untouched(doc, async () => {
        // Whoever decides on it and does not read the adjustments, or writes them alone.
        for (const who of [branchHead, approver, writer]) {
          refused(await print(who, doc), 403, 'FORBIDDEN');
        }
        refused(await print(elsewhere, doc), 404, 'NOT_FOUND');
        refused(await print(reader, doc, {}, world.branchBId), 404, 'NOT_FOUND');
        refused(await print(keeper, doc, { version: doc.version }), 400, 'VALIDATION_FAILED', [
          'body:UNRECOGNIZED_KEYS',
        ]);
        // A department's reader reads their branch, and what is read is printed.
        expect((await formOf(unit, doc)).number).toBe(doc.number);
        expect(actsOf(await record(doc, unit))).toEqual(['print:on']);
      });
    }
    refused(await print(keeper, { id: String(new Types.ObjectId()) }), 404, 'NOT_FOUND');
  });
});

describe('its evidence (P5 plan §4.3; OD-76 A)', () => {
  const path = (doc: { id: string }, attachmentId: string) =>
    `/stock-adjustments/${doc.id}/attachments/${attachmentId}`;
  const fileOf = async (doc: { id: string }): Promise<string> =>
    String((await stored(doc)).attachments[0]?.fileId);
  /** The platform's own routes of one file, as the keeper, who holds its keys. */
  const platform = (fileId: string) => {
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${keeper.token}`);
    const at = `/api/v1/platform/files/${fileId}`;
    return {
      replace: () =>
        signed(request(world.app).post(`${at}/replace`)).attach(
          'file',
          Buffer.from('%PDF-1.4 another'),
          { filename: 'another.pdf', contentType: 'application/pdf' },
        ),
      archive: () => signed(request(world.app).post(`${at}/archive`)),
      delete: () => signed(request(world.app).delete(at)),
    };
  };

  it('is filed under a draft by its version, read by whoever reads the record, and taken off', async () => {
    const created = await draft(await store(), []);
    const linked = answered(await attach(created), 201);
    expect(linked.version).toBe(1);
    expect(linked.attachments).toMatchObject([
      {
        categoryKey: EVIDENCE,
        label: 'محضر التلف',
        fileName: 'محضر التلف.pdf',
        mime: 'application/pdf',
        addedByUserId: keeper.id,
        scanStatus: 'unscanned',
      },
    ]);
    expect(linked.attachments[0]).not.toHaveProperty('fileId');
    expect(
      (
        await FileModel.findById(await fileOf(created))
          .lean()
          .exec()
      )?.entityRef,
    ).toEqual({
      moduleId: 'administration',
      entityType: 'stockAdjustment',
      entityId: created.id,
    });
    const attachmentId = linked.attachments[0]?.attachmentId ?? '';
    const bytes = await as(reader).get(path(created, attachmentId)).buffer(true);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['cache-control']).toBe('private, no-store');
    refused(await as(elsewhere).get(path(created, attachmentId)), 404, 'NOT_FOUND');

    refused(await attach(created), 409, 'STALE_DOCUMENT');
    refused(await attach(linked, 'x', reader), 403, 'FORBIDDEN');
    refused(await attach(linked, 'x', elsewhere), 404, 'NOT_FOUND');
    refused(
      await attach(linked, 'ملف', keeper, {
        buffer: Buffer.from('PK'),
        filename: 'x.zip',
        contentType: 'application/zip',
      }),
      422,
      'FILE_TYPE_NOT_ALLOWED',
    );
    const without = answered(
      await as(colleague).delete(`${path(created, attachmentId)}?version=1`),
    );
    expect(without).toMatchObject({ version: 2, attachments: [] });
    refused(await as(keeper).get(path(created, attachmentId)), 404, 'NOT_FOUND');
    const said = `${EVIDENCE}:محضر التلف`;
    expect((await trail(created)).slice(1).map(({ changes }) => changes)).toEqual([
      [{ field: 'attachment', old: null, new: said }],
      [{ field: 'attachment', old: said, new: null }],
    ]);
  });

  it('stands as its approvers read it: once it has left draft, no route changes a file on its list', async () => {
    const created = await draft(await store(), []);
    const linked = answered(await attach(created), 201);
    const attachmentId = linked.attachments[0]?.attachmentId ?? '';
    const fileId = await fileOf(created);
    for (const status of ['pendingApproval', 'posted', 'rejected', 'cancelled'] as const) {
      await plantNumbered(created, { status });
      const ended = [`status:${status}`];
      refused(await attach(linked), 422, 'ADMINISTRATION_INVALID_TRANSITION', ended);
      refused(
        await as(keeper).delete(`${path(created, attachmentId)}?version=1`),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ended,
      );
      const { replace, archive, delete: remove } = platform(fileId);
      refused(await replace(), 403, 'FORBIDDEN');
      refused(await archive(), 403, 'FORBIDDEN');
      refused(await remove(), 403, 'FORBIDDEN');
      expect((await record(created)).attachments, status).toHaveLength(1);
    }
    expect(await FileModel.findById(fileId).lean().exec()).toMatchObject({
      isDeleted: false,
      status: 'active',
    });
    // The draft's own it may still replace: returned for amendment, it is a draft again.
    await plantNumbered(created, { status: 'draft' });
    expect((await platform(fileId).replace()).status).toBe(201);
  });
});

describe('what its form offers', () => {
  const writable = async (who: Person, branch?: string) =>
    answered<AdministrationWritableWarehouseDto[]>(
      await as(who, branch).get('/warehouses/writable?for=stockAdjustment'),
    );

  it('the stores in use where the writer’s key files a document, with no key to the stores', async () => {
    // Made second, and first by its code.
    const [cairo, giza] = [
      await store(),
      await store({ branchId: world.branchBId, code: 'AA-0001' }),
    ];
    const retired = await change('/warehouses', await store(), { isActive: false });
    const ids = async (who: Person, branch?: string) =>
      (await writable(who, branch))
        .map(({ warehouseId }) => warehouseId)
        .filter((id) => [cairo.id, giza.id, retired.id].includes(id));
    expect(await ids(keeper)).toEqual([cairo.id]);
    expect(await ids(elsewhere)).toEqual([giza.id]);
    expect(await ids(company)).toEqual([giza.id, cairo.id]);
    expect(await ids(company, world.branchBId)).toEqual([giza.id]);
    expect((await writable(keeper)).find(({ warehouseId }) => warehouseId === cairo.id)).toEqual({
      warehouseId: cairo.id,
      code: cairo.code,
      name: cairo.name,
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
    });
    const codes = (await writable(company)).map(({ code }) => code);
    expect(codes).toEqual([...codes].sort());
    refused(await as(reader).get('/warehouses/writable?for=stockAdjustment'), 403, 'FORBIDDEN');
    expect((await as(keeper).get('/warehouses/writable')).status).toBe(400);
    // It never offers what a create would refuse: a department's grant writes on no store.
    const department = await person('form-department', [CREATE], 'department', {
      branchId: world.branchAId,
      departmentId: wh.departmentAId,
    });
    expect(await ids(department)).toEqual([]);
  });

  it('the stock items alone, one written before an item said so among them, by the writer’s own key', async () => {
    const group = await made<AdministrationItemCategoryDto>('/item-categories', {
      name: { ar: 'أصناف الاختيار', en: 'Picked items' },
    });
    const own = { categoryId: group.id };
    const [pen, early, service] = [
      await item(own),
      await item(own),
      await item({ ...own, stockTracked: false }),
    ];
    await AdministrationItemModel.updateOne(
      { _id: early.id },
      { $unset: { stockTracked: '' } },
    ).exec();
    const offered = async (stockTracked?: string) =>
      answered<AdministrationItemDto[]>(
        await as(keeper).get(
          `/items?categoryId=${group.id}${stockTracked === undefined ? '' : `&stockTracked=${stockTracked}`}`,
        ),
      )
        .map(({ id }) => id)
        .sort();
    expect(await offered('true')).toEqual([pen.id, early.id].sort());
    expect(await offered('false')).toEqual([service.id]);
    expect(await offered()).toEqual([pen.id, early.id, service.id].sort());
  });
});

it('a store does not retire under an adjustment that has not ended (OD-70 B)', async () => {
  const cairo = await store();
  const retire = () =>
    administrationApi(world.app, world.adminToken).patch(`/warehouses/${cairo.id}`, {
      version: 0,
      isActive: false,
    });
  const blocked = async (...why: string[]) => {
    refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', why);
  };
  const pen = await item();
  const created = await draft(cairo, [into(pen, 2)]);
  await blocked('isActive:openDocument');
  const waiting = await submitted(created);
  await blocked('isActive:openDocument');
  // What it brought in keeps the store from then on, until it is taken out again.
  answered(await decide(companyHead, waiting, 'approved'));
  await blocked('isActive:holdsStock');
  await posted(await draft(cairo, [out(pen, 2)]));
  answered(await retire());
});
