// Administrative Affairs — warehouses (docs/12-planning/administration-module-design.md §2.3.5,
// §19.3, §19.4): the stores of each branch, «المخازن» (P1a.3), and the words of the stock ledger they
// keep (P5.1).
//
// A warehouse is a branch record: it belongs to one branch, set when it is created and never
// moved, because the stock ledger copies the branch onto every row and never re-files one —
// a store that moves branch is a new warehouse (OD-10 A). So the update schema has no `branchId` at
// all. It is never deleted either: `isActive: false` retires it and keeps its code and name. It
// holds no quantity; stock lives in the ledger's projection (ADR-050). No schema takes `nameKey`:
// the service folds it from `name.ar` (§2.1).
//
// The web cannot work out what a key reaches in a given branch — the session carries one scope per
// key and the union of every grant's branches — so the server answers it: each warehouse says
// whether the reader may edit it (`canEdit`), and the branch options say, per branch, whether the
// reader may read its warehouses and create one there.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { type LocalizedString } from '../common/localized.js';
import { PaginationQuerySchema, booleanQuery, objectId } from '../common/index.js';
import { AdministrationNameSchema } from './administration-catalog.js';
import { type AdministrationPersonDto } from './administration.js';

/**
 * The kinds of store (OD-10 A): a branch's main store, a branch store, a sub-store. A quarantine
 * store joins only if goods rejected at receipt are held apart (OD-34 B).
 */
export const ADMINISTRATION_WAREHOUSE_TYPES = ['main', 'branch', 'sub'] as const;
export const AdministrationWarehouseTypeSchema = z.enum(ADMINISTRATION_WAREHOUSE_TYPES);
export type AdministrationWarehouseType = z.infer<typeof AdministrationWarehouseTypeSchema>;

/**
 * Why a warehouse may not retire (`ADMINISTRATION_DEACTIVATION_BLOCKED`'s detail `code`, OD-70 B):
 * stock on hand or in transit, or a document not yet ended that names it. Purchase orders answer
 * from P4.4, and the stock from P5.
 */
export const ADMINISTRATION_DEACTIVATION_PROBLEMS = ['holdsStock', 'openDocument'] as const;
export type AdministrationDeactivationProblem =
  (typeof ADMINISTRATION_DEACTIVATION_PROBLEMS)[number];

/**
 * A warehouse's code (OD-05 A): typed, in the org units' pattern — upper-case letters and digits,
 * a dash inside, up to 20 — and one per live warehouse across the company.
 */
export const AdministrationWarehouseCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'uppercase letters/digits, e.g. MAIN or CAI-01');

/** Where the store sits within its branch — free text, as the owner's request lists it. */
const location = z.string().trim().check(utf16Max(200));
const notes = z.string().trim().check(utf16Max(2000));

/** The keeper as the directory answers today: who, and whether they still work here. */
export type AdministrationWarehouseKeeperDto = Pick<
  AdministrationPersonDto,
  'employeeId' | 'code' | 'fullNameAr' | 'status'
>;

export interface AdministrationWarehouseDto {
  id: string;
  code: string;
  name: LocalizedString;
  /** The branch it belongs to, for good. */
  branchId: string;
  /** The branch's name, resolved at read time (a retired branch still names itself). */
  branchName: LocalizedString | null;
  type: AdministrationWarehouseType;
  /** The owning department copy, reference-only (OD-10 department (i)): it grants nothing. */
  departmentId: string | null;
  /** «أمين المخزن» (OD-10 keeper (i)): accountability, not authority. */
  responsibleEmployeeId: string | null;
  /**
   * The keeper as HR answers today, read fresh and never stored. Null when there is no keeper —
   * and when the id resolves to nobody (after a workforce reset, OD-64 keeper (i)), which a screen
   * tells apart by `responsibleEmployeeId` and flags until a keeper is named again.
   */
  keeper: AdministrationWarehouseKeeperDto | null;
  location: string | null;
  notes: string | null;
  isActive: boolean;
  /** Whether the reader's `administrationWarehouse.edit` reaches this warehouse's branch. */
  canEdit: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The branch is the body's, checked against the create key's reach (OD-10 A); the code is typed.
 * A keeper must still work here; the department is the branch's own copy.
 */
export const CreateAdministrationWarehouseSchema = z
  .object({
    code: AdministrationWarehouseCodeSchema,
    name: AdministrationNameSchema,
    branchId: objectId(),
    type: AdministrationWarehouseTypeSchema,
    departmentId: objectId().nullable().optional(),
    responsibleEmployeeId: objectId().nullable().optional(),
    location: location.optional(),
    notes: notes.optional(),
  })
  .strict();
export type CreateAdministrationWarehouse = z.infer<typeof CreateAdministrationWarehouseSchema>;

/**
 * No `branchId`: a warehouse never changes branch, so a body that sends one is refused rather than
 * dropped. `null` clears the department, the keeper, the location or the notes; `isActive: false`
 * retires the warehouse (§5.3, OD-70 B).
 */
export const UpdateAdministrationWarehouseSchema = z
  .object({
    code: AdministrationWarehouseCodeSchema.optional(),
    name: AdministrationNameSchema.optional(),
    type: AdministrationWarehouseTypeSchema.optional(),
    departmentId: objectId().nullable().optional(),
    responsibleEmployeeId: objectId().nullable().optional(),
    location: location.nullable().optional(),
    notes: notes.nullable().optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationWarehouse = z.infer<typeof UpdateAdministrationWarehouseSchema>;

/**
 * `search` reads the code, both names and the folded Arabic name. `branchId` only narrows: a branch
 * outside the reader's reach is a 400 `OUT_OF_REACH`, never a widening and never an empty page.
 */
export const ListAdministrationWarehousesQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  branchId: objectId().optional(),
  type: AdministrationWarehouseTypeSchema.optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListAdministrationWarehousesQuery = z.infer<
  typeof ListAdministrationWarehousesQuerySchema
>;

/**
 * One active branch, named and ordered as the top bar's branch switcher names and orders them.
 * `canView`: the reader's `administrationWarehouse.view` reaches it under the top bar's choice —
 * what the register's branch filter offers. `canCreate`: their `administrationWarehouse.create`
 * reaches it — what the create dialog's branch offers. A branch outside both carries both false.
 */
export interface AdministrationWarehouseBranchOptionDto {
  branchId: string;
  name: LocalizedString;
  canView: boolean;
  canCreate: boolean;
}

// ── The stock ledger (docs/12-planning/administration-module-phase-5.md §5, §6.1, §7.6; ADR-050) ──
//
// What a store holds is what its movements say. A movement is never edited or deleted, its quantity is
// always positive, and which way it went follows from its kind and its bucket, never from a caller.

/**
 * What can move stock (design §2.4.2). Closed: issues, transfers and counts join with their phases.
 * «رصيد افتتاحي», «توريد», «مرتجع مشتريات», «تسوية بالزيادة», «تسوية بالنقص», «هالك».
 */
export const ADMINISTRATION_STOCK_MOVEMENT_KINDS = [
  'openingBalance',
  'goodsReceipt',
  'supplierReturn',
  'adjustmentIn',
  'adjustmentOut',
  'writeOff',
] as const;
export type AdministrationStockMovementKind = (typeof ADMINISTRATION_STOCK_MOVEMENT_KINDS)[number];

/** Which figure of a store's a movement moves: what is on hand. Goods in transit join in P7. */
export const ADMINISTRATION_STOCK_BUCKETS = ['onHand'] as const;
export type AdministrationStockBucket = (typeof ADMINISTRATION_STOCK_BUCKETS)[number];

export const ADMINISTRATION_STOCK_DIRECTIONS = ['in', 'out'] as const;
export type AdministrationStockDirection = (typeof ADMINISTRATION_STOCK_DIRECTIONS)[number];

/** One movement that a kind writes: the figure it moves, and which way. */
export interface AdministrationMovementLeg {
  bucket: AdministrationStockBucket;
  direction: AdministrationStockDirection;
}

/** What each kind writes, one leg each in P5. A kind without a row does not compile. */
export const ADMINISTRATION_MOVEMENT_LEGS: Readonly<
  Record<AdministrationStockMovementKind, readonly AdministrationMovementLeg[]>
> = {
  openingBalance: [{ bucket: 'onHand', direction: 'in' }],
  goodsReceipt: [{ bucket: 'onHand', direction: 'in' }],
  supplierReturn: [{ bucket: 'onHand', direction: 'out' }],
  adjustmentIn: [{ bucket: 'onHand', direction: 'in' }],
  adjustmentOut: [{ bucket: 'onHand', direction: 'out' }],
  writeOff: [{ bucket: 'onHand', direction: 'out' }],
};

/**
 * Which way `kind` moves `bucket`: the one source of a movement's direction, for the server that
 * writes it and the screen that labels it. Throws on a pair the table lacks, which is a bug in the
 * caller and would be stored for ever.
 */
export const directionOf = (
  kind: AdministrationStockMovementKind,
  bucket: AdministrationStockBucket,
): AdministrationStockDirection => {
  const leg = ADMINISTRATION_MOVEMENT_LEGS[kind].find((one) => one.bucket === bucket);
  if (leg === undefined) throw new RangeError(`a ${kind} moves nothing of ${bucket}`);
  return leg.direction;
};

/**
 * The documents whose posting moves stock, by the entity type that a movement's source names: «إذن
 * استلام», «مرتجع مشتريات», «رصيد افتتاحي», «تسوية مخزنية». All at once, as the kinds are; each
 * document ships with its slice.
 */
export const ADMINISTRATION_STOCK_DOCUMENT_KINDS = [
  'goodsReceipt',
  'supplierReturn',
  'openingBalance',
  'stockAdjustment',
] as const;
export type AdministrationStockDocumentKind = (typeof ADMINISTRATION_STOCK_DOCUMENT_KINDS)[number];

/**
 * Why a line may not move stock now, or its store: the detail `code` of a posting's refusals
 * (`ADMINISTRATION_INSUFFICIENT_STOCK` and those beside it, but for
 * `ADMINISTRATION_STOCK_ROW_NOT_READY`, which has no details), and 'notStocked', which
 * `ADMINISTRATION_TRANSITION_BLOCKED` carries for a line of an item that no store keeps.
 */
export const ADMINISTRATION_STOCK_LEG_PROBLEMS = [
  'insufficientStock',
  'alreadyMoved',
  'inactive',
  'unitChanged',
  'notStocked',
] as const;
export type AdministrationStockLegProblem = (typeof ADMINISTRATION_STOCK_LEG_PROBLEMS)[number];

/**
 * Where a goods receipt, a supplier return or an opening balance stands (phase-5 §7.2). Nothing
 * leaves `posted`: a mistake is corrected by a later document (ADR-050 decision 5). An adjustment
 * waits for an approval, so it has statuses of its own.
 */
export const ADMINISTRATION_POSTING_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type AdministrationPostingStatus = (typeof ADMINISTRATION_POSTING_STATUSES)[number];

/** Which statuses answer yes, for every status: one added later does not compile until it does. */
export type AdministrationPostingGuardSet = Readonly<Record<AdministrationPostingStatus, boolean>>;

/** Whose lines, notes and files may change, and what may be posted or cancelled. */
export const POSTING_CONTENT_EDITABLE: AdministrationPostingGuardSet = {
  draft: true,
  posted: false,
  cancelled: false,
};

/** What moved its goods: what a return may cite, and whose paper is of record. */
export const POSTING_IS_POSTED: AdministrationPostingGuardSet = {
  draft: false,
  posted: true,
  cancelled: false,
};

/** What keeps its store from retiring (`openDocument`, OD-70 B): a posted one moved what it had to. */
export const POSTING_HOLDS_WAREHOUSE: AdministrationPostingGuardSet = {
  draft: true,
  posted: false,
  cancelled: false,
};
