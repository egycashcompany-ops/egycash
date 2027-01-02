// What the three stock-adjustment suites share (P5 plan §12.2): the world they boot, with a store's writers
// and approvers; its two approval chains, one for branch A and one for the department «المخازن
// والمشتريات»; an adjustment brought by the module's own routes to wherever a case begins; and what is
// held after every case. `administration-stock-adjustments.spec.ts` has the draft and its record,
// `administration-stock-adjustment-decisions.spec.ts` what is submitted, decided and posted, and
// `administration-stock-adjustment-notices.spec.ts` whom it tells, its daily task and senior management's
// page (P5.11a). `opening-balance-world.ts` builds the openings' own over it (P5.4), and
// `material-request-world.ts` the requests that the stores are asked by (P6.1).
import { Types } from 'mongoose';
import request from 'supertest';
import { expect } from 'vitest';
import {
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockMovementKind,
  type AdministrationWarehouseDto,
  type ApprovalLevel,
  type ApprovalWorkflowDto,
  type DataScope,
  type LocalizedString,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { unitOfWork } from '../../../src/platform/kernel/unit-of-work';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../../src/modules/administration/shared/approvals';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../../src/modules/administration/shared/test-hooks';
import {
  ensureStockRows,
  postStockLegs,
  stockReady,
} from '../../../src/modules/administration/warehouses/stock';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationStockAdjustmentModel } from '../../../src/modules/administration/warehouses/stock-adjustments/stock-adjustment.model';
import {
  administrationApi,
  bootAdministration,
  bootWarehouseWorld,
  data,
  plantedStock,
  refusal,
  stockBooks,
  stockIntegrityHeld,
  type AdministrationWorld,
  type Placement,
  type Reach,
  type WarehouseWorld,
} from './administration-fixtures';

export const VIEW = 'administrationStockAdjustment.view';
export const CREATE = 'administrationStockAdjustment.create';
export const APPROVE = 'administrationStockAdjustment.approve';
export const OVERRIDE = 'approval.override';
export const EVIDENCE = 'administration-evidence';

export type Detail = AdministrationStockAdjustmentDetailDto;
/** What an act needs of the adjustment as its caller last read it. */
export type Read = Pick<Detail, 'id' | 'version'>;
export type Answer = request.Response;
export type Lines = Record<string, unknown>[];
export interface Person {
  id: string;
  email: string;
  token: string;
}

export interface AdjustmentWorld {
  world: AdministrationWorld;
  wh: WarehouseWorld;
  piece: AdministrationCatalogItemDto;
  box: AdministrationCatalogItemDto;
  /** Two keepers of branch A. The first also holds the platform's file keys, to try its routes. */
  keeper: Person;
  colleague: Person;
  /** One of B, one over the company, and whoever reads for the company and writes nothing. */
  elsewhere: Person;
  company: Person;
  reader: Person;
  /** The first rung of each chain, and the last of both. */
  branchHead: Person;
  unitHead: Person;
  companyHead: Person;
}

let here: AdjustmentWorld;
let category: AdministrationItemCategoryDto;

export const as = (who: Person, activeBranchId?: string) =>
  administrationApi(here.world.app, who.token, activeBranchId);
const admin = () => administrationApi(here.world.app, here.world.adminToken);
export const answered = <T = Detail>(res: Answer, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
/** The status, the code and each `field:code` of a refusal; a detail that says how many, with it. */
export const refused = (
  res: Answer,
  status: number,
  code: string,
  details: string[] = [],
): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const { code: told, details: named = [] } = refusal(res) as {
    code: string;
    details?: { field?: string; code: string; message?: string }[];
  };
  expect(told).toBe(code);
  expect(
    named.map(({ field = '', code: why, message = '' }) =>
      /^\d+$/.test(message) ? `${field}:${why}:${message}` : `${field}:${why}`,
    ),
  ).toEqual(details);
};
export const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
  answered(await admin().post(path, body), 201);
export const person = (
  who: string,
  keys: string[],
  scope: DataScope,
  placement?: Placement,
  reach?: Reach,
): Promise<Person> => here.world.person(`adjustment-${who}`, keys, scope, placement, reach);

// Every case its own items and stores: two cases never share a row of stock.
let serial = 0;
export const item = (over: Record<string, unknown> = {}): Promise<AdministrationItemDto> => {
  serial += 1;
  return made('/items', {
    name: { ar: `صنف ${String(serial)}`, en: `Item ${String(serial)}` },
    categoryId: category.id,
    unitId: here.piece.id,
    ...over,
  });
};
/** A store of branch A. It names no department unless the case says so. */
export const store = (over: Record<string, unknown> = {}): Promise<AdministrationWarehouseDto> => {
  serial += 1;
  return made('/warehouses', {
    code: `AJ-${String(serial).padStart(4, '0')}`,
    name: { ar: `مخزن ${String(serial)}`, en: `Store ${String(serial)}` },
    branchId: here.world.branchAId,
    type: 'main',
    ...over,
  });
};
export const change = async <T extends { id: string; version: number }>(
  path: string,
  { id, version }: T,
  body: Record<string, unknown>,
): Promise<T> => answered(await admin().patch(`${path}/${id}`, { version, ...body }));

/** An item as a case last read it: its line is written in the unit that it had then. */
type Named = Pick<AdministrationItemDto, 'id' | 'unitId'>;
/** A line that writes off, which asks its evidence when it is submitted. */
export const line = (
  { id, unitId }: Named,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  itemId: id,
  unitId,
  kind: 'writeOff',
  qty: 3,
  reasonCode: 'damaged',
  ...over,
});
/** A line that takes out, or puts in, and asks for no evidence. */
export const out = (of: Named, qty: number, over: Record<string, unknown> = {}) =>
  line(of, { kind: 'adjustmentOut', reasonCode: 'entryCorrection', qty, ...over });
export const into = (of: Named, qty: number, over: Record<string, unknown> = {}) =>
  line(of, { kind: 'adjustmentIn', reasonCode: 'entryCorrection', qty, ...over });

export const draft = async (
  warehouse: { id: string },
  lines: Lines,
  who = here.keeper,
  over: Record<string, unknown> = {},
): Promise<Detail> =>
  answered(
    await as(who).post('/stock-adjustments', { warehouseId: warehouse.id, lines, ...over }),
    201,
  );
export const record = async (
  { id }: { id: string },
  who = here.keeper,
  activeBranchId?: string,
): Promise<Detail> => answered(await as(who, activeBranchId).get(`/stock-adjustments/${id}`));
const act = (who: Person, { id, version }: Read, name: string, body: Record<string, unknown>) =>
  as(who).post(`/stock-adjustments/${id}/${name}`, { version, ...body });
export const submit = (doc: Read, who = here.keeper) => act(who, doc, 'submit', {});
export const decide = (who: Person, doc: Read, decision: string, comment?: string) =>
  act(who, doc, 'decide', { decision, ...(comment === undefined ? {} : { comment }) });
export const returned = (who: Person, doc: Read, reason = 'راجع الكميات') =>
  act(who, doc, 'return', { reason });
export const cancel = (doc: Read, reason?: string, who = here.keeper) =>
  act(who, doc, 'cancel', reason === undefined ? {} : { reason });
/** What the record offers its reader: each act, on or why not. */
export const actsOf = ({ availableActions }: Pick<Detail, 'availableActions'>): string[] =>
  availableActions.map(({ key, enabled, reason }) => `${key}:${enabled ? 'on' : (reason ?? '')}`);

export const pdf = (text = 'x') => ({
  buffer: Buffer.from(`%PDF-1.4 ${text}`),
  filename: `${text}.pdf`,
  contentType: 'application/pdf',
});
export const attach = (doc: Read, label = 'محضر التلف', who = here.keeper, file = pdf(label)) =>
  as(who).upload(
    `/stock-adjustments/${doc.id}/attachments`,
    { label, version: String(doc.version) },
    file,
  );
/** The routes of a document's paper, by the record's own: its print, and the copy of it that was signed. */
export const paperRoutes = (at: (doc: { id: string }) => string) => {
  const copyAt = (doc: { id: string }): string => `${at(doc)}/signed-copy`;
  return {
    copyAt,
    /** The body is empty, unless a case sends one. */
    print: (
      who: Person,
      doc: { id: string },
      body: Record<string, unknown> = {},
      activeBranchId?: string,
    ): Promise<Answer> => as(who, activeBranchId).post(`${at(doc)}/print`, body),
    /** Filed over the one it has, if any. */
    fileCopy: (
      who: Person,
      doc: Read,
      {
        file = pdf('موقع'),
        activeBranchId,
      }: { file?: ReturnType<typeof pdf>; activeBranchId?: string } = {},
    ): Promise<Answer> =>
      as(who, activeBranchId).upload(copyAt(doc), { version: String(doc.version) }, file),
    withdrawCopy: (who: Person, doc: Read, activeBranchId?: string): Promise<Answer> =>
      as(who, activeBranchId).delete(`${copyAt(doc)}?version=${String(doc.version)}`),
  };
};

export const stored = async ({ id }: { id: string }) => {
  const row = await AdministrationStockAdjustmentModel.findById(id).lean().exec();
  if (row === null) throw new Error('the adjustment is stored');
  return row;
};
/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plant = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationStockAdjustmentModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
let planted = 0;
/** An adjustment as an act leaves it that the case is not about: a status, and a past year's number. */
export const plantNumbered = async (
  doc: { id: string },
  set: Record<string, unknown>,
): Promise<string> => {
  planted += 1;
  const number = `ADJ-2024-${String(planted).padStart(6, '0')}`;
  await plant(doc, { number, businessDate: new Date('2024-05-01T00:00:00.000Z'), ...set });
  return number;
};
export const trail = async ({ id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': 'stockAdjustment', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** What a store holds of an item, moved there by the ledger's own door, of no document on file. */
export const holding = async (
  warehouse: { id: string },
  { id, code, unitId }: Pick<AdministrationItemDto, 'id' | 'code' | 'unitId'>,
  qty: number,
  kind: AdministrationStockMovementKind = 'adjustmentIn',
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
          kind,
          qty,
          reasonCode: null,
          reason: null,
          unitCostMinor: null,
          currency: null,
        },
      ],
      { docType: 'stockAdjustment', docId: new Types.ObjectId(), docNumber: 'ADJ-TEST' },
      { at: new Date(), byUserId: new Types.ObjectId(here.world.adminId) },
      session,
    ),
  );
};

// ── The chains (`/system/approvals`) ────────────────────────────────────────

export interface ChainPlace {
  departmentCatalogId: string | null;
  branchId: string | null;
}

/**
 * Writes the chains of one type, whose every rung asks `permissionKey`: each place's as the chain screen
 * writes it, over the one it had; its rungs named or not.
 */
export const chainWriter =
  (requestType: string, permissionKey: string) =>
  async (
    place: ChainPlace,
    levels: readonly ApprovalLevel[],
    labels: readonly LocalizedString[] = [],
  ): Promise<void> => {
    const { app, adminToken } = here.world;
    const chains = await request(app)
      .get('/api/v1/platform/approvals')
      .set('Authorization', `Bearer ${adminToken}`);
    const now = answered<ApprovalWorkflowDto[]>(chains).find(
      ({ requestType: of, department, branch }) =>
        of === requestType &&
        (department?.id ?? null) === place.departmentCatalogId &&
        (branch?.id ?? null) === place.branchId,
    );
    answered(
      await request(app)
        .put('/api/v1/platform/approvals')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          requestType,
          ...place,
          steps: levels.map((level, i) => ({
            ...{ permissionKey, level, label: labels[i] ?? null },
          })),
          isActive: true,
          basedOn: now === undefined ? null : { id: now.id, version: now.version },
        }),
    );
  };
/** The adjustments' own. */
export const writeChain = chainWriter(STOCK_ADJUSTMENT_APPROVAL_TYPE, APPROVE);
/** Branch A's own chain, which its stores with no department go to. */
export const branchChain = (): ChainPlace => ({
  departmentCatalogId: null,
  branchId: here.world.branchAId,
});
/** The department's, in every branch, which wins over a branch's for a store that names it. */
export const departmentChain = (): ChainPlace => ({
  departmentCatalogId: here.wh.departmentCatalogId,
  branchId: null,
});

// ── An adjustment brought to where a case begins ────────────────────────────

/** The draft sent to its chain, with a file for what it writes off. */
export const submitted = async (doc: Detail, who = here.keeper): Promise<Detail> => {
  const writesOff = doc.lines.some(({ kind }) => kind === 'writeOff');
  const shown =
    writesOff && doc.attachments.length === 0
      ? answered(await attach(doc, 'محضر التلف', who), 201)
      : doc;
  return answered(await submit(shown, who));
};
/** Submitted on branch A's chain, and past its first rung: one approval is left, which posts it. */
export const atLastRung = async (doc: Detail): Promise<Detail> =>
  answered(await decide(here.branchHead, await submitted(doc), 'approved'));
export const posted = async (doc: Detail): Promise<Detail> =>
  answered(await decide(here.companyHead, await atLastRung(doc), 'approved'));

// ── What holds after every case ─────────────────────────────────────────────

/**
 * What the posted adjustments say they moved, line by line, and what the ledger says of them (P5 plan
 * §7.15, check 4): equal after every case, so that none is posted that moved nothing and nothing moved
 * for one that is not. A planted one, and stock that `holding` put there, are in neither.
 */
const adjustmentBooks = async (): Promise<{ asked: string[]; moved: string[] }> => {
  const [documents, movements] = await Promise.all([
    AdministrationStockAdjustmentModel.find({ status: 'posted', number: { $not: /^ADJ-2024-/ } })
      .lean()
      .exec(),
    AdministrationStockMovementModel.find({
      'source.docType': 'stockAdjustment',
      'source.docNumber': { $ne: 'ADJ-TEST' },
    })
      .lean()
      .exec(),
  ]);
  const row = (...facts: unknown[]): string => facts.map(String).join(' ');
  return {
    asked: documents
      .flatMap(({ number, warehouseId, lines, postedAt, postedByUserId }) =>
        lines.map(({ _id, itemId, kind, qty }) =>
          row(number, _id, warehouseId, itemId, kind, qty, postedAt?.toISOString(), postedByUserId),
        ),
      )
      .sort(),
    moved: movements
      .map(({ source, warehouseId, itemId, kind, qty, at, byUserId }) =>
        row(
          source.docNumber,
          source.lineId,
          warehouseId,
          itemId,
          kind,
          qty,
          at.toISOString(),
          byUserId,
        ),
      )
      .sort(),
  };
};

const HOOKS: readonly AdministrationHookPoint[] = [
  'stockAdjustment.submit.beforeWrite',
  'stockAdjustment.decide.beforeWrite',
  'stockAdjustment.return.beforeWrite',
  'stockAdjustment.signedCopy.beforeWrite',
  'stockAdjustment.cancel.beforeWrite',
  'materialRequest.submit.beforeWrite',
  'materialRequest.decide.beforeWrite',
  'materialRequest.return.beforeWrite',
  'materialRequest.cancel.beforeWrite',
  'materialRequest.cancelRemainder.beforeWrite',
  'openingBalance.post.beforeWrite',
  'goodsReceipt.post.beforeWrite',
  'stockIssue.post.beforeWrite',
  'stockIssue.print.beforeWrite',
  'stockIssue.signedCopy.beforeWrite',
  'stockReturn.post.beforeWrite',
  'stockReturn.signedCopy.beforeWrite',
];
/**
 * Every suite's `afterEach`: what a store holds is what moved in it, and what moved was approved. The
 * integrity report says the same, but for what the worlds planted.
 */
export const heldAfterEach = async (): Promise<void> => {
  for (const point of HOOKS) setAdministrationHookForTests(point, null);
  const { moved, stands } = await stockBooks();
  expect(stands).toEqual(moved);
  expect(Object.values(stands).filter(({ onHandQty }) => onHandQty < 0)).toEqual([]);
  const books = await adjustmentBooks();
  expect(books.moved).toEqual(books.asked);
  await stockIntegrityHeld(await plantedStock());
};

export const bootAdjustments = async (label: string): Promise<AdjustmentWorld> => {
  const world = await bootAdministration(label);
  const wh = await bootWarehouseWorld(world);
  // What `made` and `person` need, before the rest of the world is there.
  here = { world, wh } as AdjustmentWorld;
  here.piece = await made('/catalog-items', { kind: 'unit', name: { ar: 'قطعة', en: 'Piece' } });
  here.box = await made('/catalog-items', { kind: 'unit', name: { ar: 'علبة', en: 'Box' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
  const inA = { branchId: world.branchAId };
  const files = ['file.view', 'file.edit', 'file.delete'];
  here.keeper = await person('keeper', [VIEW, CREATE, ...files], 'branch', inA);
  here.colleague = await person('colleague', [VIEW, CREATE], 'branch', inA);
  here.elsewhere = await person('elsewhere', [VIEW, CREATE], 'branch', {
    branchId: world.branchBId,
  });
  here.company = await person('company', [VIEW, CREATE], 'organization');
  here.reader = await person('reader', [VIEW], 'organization');
  here.branchHead = await person('branch-head', [APPROVE], 'branch', inA, { branchIds: [] });
  here.unitHead = await person(
    'unit-head',
    [APPROVE],
    'department',
    { ...inA, departmentId: wh.departmentAId },
    { departmentCatalogId: wh.departmentCatalogId, branchIds: [] },
  );
  here.companyHead = await person('company-head', [VIEW, APPROVE], 'organization');
  // None for the whole company: a store of B with no department has no chain, which a case needs.
  await writeChain(branchChain(), ['branch', 'organization']);
  await writeChain(departmentChain(), ['unit', 'organization']);
  return here;
};
