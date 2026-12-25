// Administrative Affairs' stock adjustments over real HTTP, real grants and a real database (P5 plan
// §4.1, §7.3, §12.2; P5.3a): a draft written on one store, changed, given its evidence and cancelled,
// its register and its record. Nothing is submitted and nothing is posted before P5.3b, so a status or a
// number that only a submission gives is planted, in a past year's series.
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
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationWarehouseDto,
  type AdministrationWritableWarehouseDto,
  type DataScope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import {
  ensureStockRows,
  postStockLegs,
  stockReady,
} from '../../src/modules/administration/warehouses/stock';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockAdjustmentModel } from '../../src/modules/administration/warehouses/stock-adjustments/stock-adjustment.model';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import {
  administrationApi,
  bootAdministration,
  bootWarehouseWorld,
  data,
  refusal,
  stockBooks,
  stopAdministration,
  type AdministrationWorld,
  type Placement,
  type WarehouseWorld,
} from './helpers/administration-fixtures';

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const CATEGORY = 'administration-evidence';

type Detail = AdministrationStockAdjustmentDetailDto;
type Answer = request.Response;
interface Person {
  id: string;
  token: string;
}

let world: AdministrationWorld;
let wh: WarehouseWorld;
let piece: AdministrationCatalogItemDto;
let box: AdministrationCatalogItemDto;
let category: AdministrationItemCategoryDto;
/** Two keepers of branch A, one of B, whoever reads and writes for the company, and a reader of it. */
let keeper: Person;
let colleague: Person;
let elsewhere: Person;
let company: Person;
let reader: Person;

const as = (who: Person, activeBranchId?: string) =>
  administrationApi(world.app, who.token, activeBranchId);
const answered = <T>(res: Answer, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
/** The status, the code and each `field:code` of a refusal. */
const refused = (res: Answer, status: number, code: string, details: string[] = []): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const { code: told, details: named = [] } = refusal(res);
  expect(told).toBe(code);
  expect(named.map((one) => `${one.field ?? ''}:${one.code}`)).toEqual(details);
};
const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
  answered(await administrationApi(world.app, world.adminToken).post(path, body), 201);
const person = async (
  who: string,
  keys: string[],
  scope: DataScope,
  placement?: Placement,
): Promise<Person> => world.person(`adjustment-${who}`, keys, scope, placement);

// Every case its own items and stores: two cases never share a row of stock.
let serial = 0;
const item = (over: Record<string, unknown> = {}): Promise<AdministrationItemDto> => {
  serial += 1;
  return made('/items', {
    name: { ar: `صنف ${String(serial)}`, en: `Item ${String(serial)}` },
    categoryId: category.id,
    unitId: piece.id,
    ...over,
  });
};
const store = (over: Record<string, unknown> = {}): Promise<AdministrationWarehouseDto> => {
  serial += 1;
  return made('/warehouses', {
    code: `AJ-${String(serial).padStart(4, '0')}`,
    name: { ar: `مخزن ${String(serial)}`, en: `Store ${String(serial)}` },
    branchId: world.branchAId,
    type: 'main',
    ...over,
  });
};
const change = async <T extends { id: string; version: number }>(
  path: string,
  { id, version }: T,
  body: Record<string, unknown>,
): Promise<T> =>
  answered(
    await administrationApi(world.app, world.adminToken).patch(`${path}/${id}`, {
      version,
      ...body,
    }),
  );

const line = (
  { id }: { id: string },
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  itemId: id,
  kind: 'writeOff',
  qty: 3,
  reasonCode: 'damaged',
  ...over,
});
const draft = async (
  warehouse: { id: string },
  lines: Record<string, unknown>[],
  who = keeper,
  over: Record<string, unknown> = {},
): Promise<Detail> =>
  answered(
    await as(who).post('/stock-adjustments', { warehouseId: warehouse.id, lines, ...over }),
    201,
  );
const record = async (id: string, who = keeper): Promise<Detail> =>
  answered(await as(who).get(`/stock-adjustments/${id}`));
const cancel = (
  { id, version }: { id: string; version: number },
  reason?: string,
  who = keeper,
): Promise<Answer> =>
  as(who).post(`/stock-adjustments/${id}/cancel`, {
    version,
    ...(reason === undefined ? {} : { reason }),
  });

const stored = async (id: string) => {
  const row = await AdministrationStockAdjustmentModel.findById(id).lean().exec();
  if (row === null) throw new Error('the adjustment is stored');
  return row;
};
let planted = 0;
/** What only a later slice writes, as it would leave it: a number of a past year with its status. */
const plant = async (id: string, set: Record<string, unknown>): Promise<string> => {
  planted += 1;
  const number = `ADJ-2024-${String(planted).padStart(6, '0')}`;
  await AdministrationStockAdjustmentModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: { number, businessDate: new Date('2024-05-01T00:00:00.000Z'), ...set } },
  );
  return number;
};
const trail = async (id: string) =>
  AuditLogModel.find({ 'entityRef.entityType': 'stockAdjustment', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** What a store holds of an item, put there as a posting will: by the ledger's own door. */
const holding = async (
  warehouse: { id: string },
  { id, code, unitId }: AdministrationItemDto,
  qty: number,
): Promise<void> => {
  await stockReady();
  await ensureStockRows([{ warehouseId: warehouse.id, itemId: id }]);
  await unitOfWork((session) =>
    postStockLegs(
      [
        {
          index: 0,
          lineId: new Types.ObjectId(),
          warehouseId: new Types.ObjectId(warehouse.id),
          itemId: new Types.ObjectId(id),
          itemCode: code,
          unitId: new Types.ObjectId(unitId),
          kind: 'adjustmentIn',
          qty,
          reasonCode: null,
          reason: null,
          unitCostMinor: null,
          currency: null,
        },
      ],
      { docType: 'stockAdjustment', docId: new Types.ObjectId(), docNumber: 'ADJ-TEST' },
      { at: new Date(), byUserId: new Types.ObjectId(world.adminId) },
      session,
    ),
  );
};

beforeAll(async () => {
  world = await bootAdministration('stock-adjustments');
  wh = await bootWarehouseWorld(world);
  piece = await made('/catalog-items', { kind: 'unit', name: { ar: 'قطعة', en: 'Piece' } });
  box = await made('/catalog-items', { kind: 'unit', name: { ar: 'علبة', en: 'Box' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  const inA = { branchId: world.branchAId };
  // The first also holds the platform's file keys, to try its routes on the evidence.
  const files = ['file.view', 'file.edit', 'file.delete'];
  keeper = await person('keeper', [VIEW, CREATE, ...files], 'branch', inA);
  colleague = await person('colleague', [VIEW, CREATE], 'branch', inA);
  elsewhere = await person('elsewhere', [VIEW, CREATE], 'branch', { branchId: world.branchBId });
  company = await person('company', [VIEW, CREATE], 'organization');
  reader = await person('reader', [VIEW], 'organization');
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** Whatever a case was about, what a store holds is what moved in it: a draft moves nothing. */
afterEach(async () => {
  setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', null);
  const { moved, stands } = await stockBooks();
  expect(stands).toEqual(moved);
});

it('the seed leaves its series, its category and its files’ rule in place', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^stockAdjustment:/ })).toBe(1);
  expect(await FileCategoryModel.findOne({ key: CATEGORY }).lean().exec()).toMatchObject({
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
    expect(String((await stored(created.id)).departmentId)).toBe(wh.departmentAId);
    expect(await AdministrationStockBalanceModel.countDocuments({ warehouseId: cairo.id })).toBe(0);
    expect(await trail(created.id)).toMatchObject([{ action: 'create' }]);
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
    refused(await write([line({ id: String(new Types.ObjectId()) })]), 404, 'NOT_FOUND');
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
    // Nothing of it moved, so its unit may still change (OD-28 A), and a draft must follow it.
    await change('/items', pen, { name: renamed, unitId: box.id });
    await change('/warehouses', cairo, { name: { ar: 'مخزن الدور الأول', en: 'First floor' } });
    await AdministrationStockAdjustmentModel.updateOne(
      { _id: created.id },
      { $set: { 'branch.name': { ar: 'اسم قديم', en: 'Old name' } } },
    ).exec();

    // A colleague of the same branch (OD-10 A): lines left out are kept, their names alone refreshed.
    const noted = answered<Detail>(
      await as(colleague).patch(`/stock-adjustments/${created.id}`, { version: 0, notes: 'ثانية' }),
    );
    expect(noted).toMatchObject({ version: 1, notes: 'ثانية', createdByUserId: keeper.id });
    expect(noted.warehouse.name.ar).toBe('مخزن الدور الأول');
    expect(noted.branchName.ar).toBe('فرع أ');
    expect(
      noted.lines.map(({ lineId, itemName, unitId, unitName }) => [
        lineId,
        itemName.ar,
        unitId,
        unitName?.ar,
      ]),
    ).toEqual([
      [first?.lineId, renamed.ar, box.id, box.name.ar],
      [created.lines[1]?.lineId, paper.name.ar, piece.id, piece.name.ar],
    ]);

    // Lines sent are the whole list: one kept by its id, one gone, one new. The note is not sent.
    const edited = answered<Detail>(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: 1,
        lines: [line(pen, { lineId: first?.lineId, qty: 5 }), line(pen, { reasonCode: 'lost' })],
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
        lines: [line({ id: String(new Types.ObjectId()) })],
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
    const same = answered<Detail>(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, { version: 2 }),
    );
    const cleared = answered<Detail>(
      await as(keeper).patch(`/stock-adjustments/${created.id}`, {
        version: same.version,
        notes: null,
      }),
    );
    expect(cleared.notes).toBeNull();
    expect(
      (await trail(created.id)).map(({ action, changes }) => [
        action,
        ...changes.map(({ field }) => field),
      ]),
    ).toEqual([
      ['create', ...((await trail(created.id))[0]?.changes ?? []).map(({ field }) => field)],
      ['update', 'notes'],
      ['update', 'lines'],
      ['update', 'notes'],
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
    await plant(created.id, { status: 'pendingApproval' });
    refused(await edit(keeper, 7), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:pendingApproval',
    ]);
  });
});

describe('a cancel', () => {
  it('ends a draft that never took a number without a reason, for good', async () => {
    const [cairo, pen] = [await store(), await item()];
    const created = await draft(cairo, [line(pen)]);
    const ended = answered<Detail>(await cancel(created, undefined, colleague));
    expect(ended).toMatchObject({
      status: 'cancelled',
      number: null,
      cancelledByUserId: colleague.id,
      cancelReason: null,
      version: 1,
      availableActions: [],
    });
    expect(ended.cancelledAt).not.toBeNull();
    // What it would have taken is asked of no store any more.
    expect(ended.lines[0]?.onHandQty).toBeNull();
    expect((await trail(created.id)).at(-1)).toMatchObject({
      action: 'cancel',
      changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
    });
    refused(await cancel(ended), 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:cancelled']);
  });

  it('asks its reason once it took a number, a draft returned for amendment among them', async () => {
    const cairo = await store();
    for (const status of ['draft', 'pendingApproval'] as const) {
      const created = await draft(cairo, []);
      const number = await plant(created.id, { status });
      refused(await cancel(created), 422, 'ADMINISTRATION_REASON_REQUIRED', ['reason:required']);
      expect(answered<Detail>(await cancel(created, ' أُدخلت مرتين ')), status).toMatchObject({
        status: 'cancelled',
        number,
        businessDate: '2024-05-01',
        cancelReason: 'أُدخلت مرتين',
      });
    }
  });

  it('is refused of what is posted or rejected, and out of the branch it is a 404', async () => {
    const created = await draft(await store(), []);
    refused(await cancel(created, 'x', elsewhere), 404, 'NOT_FOUND');
    for (const status of ['posted', 'rejected'] as const) {
      await plant(created.id, { status });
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
    expect((await stored(first.id)).cancelledByUserId?.toString()).toBe(colleague.id);

    const second = await draft(cairo, []);
    setAdministrationHookForTests('stockAdjustment.cancel.beforeWrite', async () => {
      answered(
        await as(colleague).patch(`/stock-adjustments/${second.id}`, { version: 0, notes: 'x' }),
      );
    });
    refused(await cancel(second), 409, 'STALE_DOCUMENT');
    expect(await stored(second.id)).toMatchObject({ status: 'draft', notes: 'x' });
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
    const number = await plant(old.id, { status: 'posted' });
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
    const [act] = (await record(here.id, department)).availableActions;
    expect(act).toEqual({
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
      (await record(created.id, who)).lines.map(({ onHandQty }) => onHandQty);
    expect(await onHand()).toEqual([7, 7, null, 0]);
    await holding(cairo, pen, 1);
    expect(await onHand(reader), 'read as it is now, to every reader').toEqual([8, 8, null, 0]);
    await plant(created.id, { status: 'pendingApproval' });
    expect(await onHand()).toEqual([8, 8, null, 0]);
    await plant(created.id, { status: 'posted' });
    expect(await onHand()).toEqual([null, null, null, null]);
  });

  it('offers each reader what they may do: a writer the draft’s acts, a reader none', async () => {
    const created = await draft(await store(), []);
    const acts = async (who: Person) =>
      (await record(created.id, who)).availableActions.map(
        ({ key, enabled }) => `${key}:${String(enabled)}`,
      );
    expect(await acts(keeper)).toEqual(['edit:true', 'cancel:true']);
    expect(await acts(company)).toEqual(['edit:true', 'cancel:true']);
    expect(await acts(reader)).toEqual([]);
    await plant(created.id, { status: 'pendingApproval' });
    expect(await acts(keeper)).toEqual(['cancel:true']);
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
    expect(await stored(id)).toMatchObject({ status: 'cancelled', notes: 'x' });
  });
});

describe('its evidence (P5 plan §4.3; OD-76 A)', () => {
  const pdf = (text = 'x') => ({
    buffer: Buffer.from(`%PDF-1.4 evidence ${text}`),
    filename: `${text}.pdf`,
    contentType: 'application/pdf',
  });
  const attach = (
    doc: { id: string; version: number },
    label = 'محضر التلف',
    who = keeper,
    file = pdf(label),
  ) =>
    as(who).upload(
      `/stock-adjustments/${doc.id}/attachments`,
      { label, version: String(doc.version) },
      file,
    );
  const path = (doc: { id: string }, attachmentId: string) =>
    `/stock-adjustments/${doc.id}/attachments/${attachmentId}`;
  const fileOf = async (id: string): Promise<string> =>
    String((await stored(id)).attachments[0]?.fileId);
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
    const linked = answered<Detail>(await attach(created), 201);
    expect(linked.version).toBe(1);
    expect(linked.attachments).toMatchObject([
      {
        categoryKey: CATEGORY,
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
        await FileModel.findById(await fileOf(created.id))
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
    const without = answered<Detail>(
      await as(colleague).delete(`${path(created, attachmentId)}?version=1`),
    );
    expect(without).toMatchObject({ version: 2, attachments: [] });
    refused(await as(keeper).get(path(created, attachmentId)), 404, 'NOT_FOUND');
    const said = `${CATEGORY}:محضر التلف`;
    expect((await trail(created.id)).slice(1).map(({ changes }) => changes)).toEqual([
      [{ field: 'attachment', old: null, new: said }],
      [{ field: 'attachment', old: said, new: null }],
    ]);
  });

  it('stands as its approvers read it: once it has left draft, no route changes a file on its list', async () => {
    const created = await draft(await store(), []);
    const linked = answered<Detail>(await attach(created), 201);
    const attachmentId = linked.attachments[0]?.attachmentId ?? '';
    const fileId = await fileOf(created.id);
    for (const status of ['pendingApproval', 'posted', 'rejected', 'cancelled'] as const) {
      await plant(created.id, { status });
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
      expect((await record(created.id)).attachments, status).toHaveLength(1);
    }
    expect(await FileModel.findById(fileId).lean().exec()).toMatchObject({
      isDeleted: false,
      status: 'active',
    });
    // The draft's own it may still replace: returned for amendment, it is a draft again.
    await plant(created.id, { status: 'draft' });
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
  const created = await draft(cairo, []);
  for (const status of ['draft', 'pendingApproval'] as const) {
    await plant(created.id, { status });
    refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', ['isActive:openDocument']);
  }
  answered(await cancel(created, 'لا حاجة إليها'));
  answered(await retire());
});
