// Administrative Affairs — warehouses (docs/12-planning/administration-module-design.md §2.3.5,
// §19.3, §19.4): the stores of each branch, «المخازن» (P1a.3), the words of the stock ledger they keep
// and of the documents that move it (P5), and of the requests that a store is asked by (P6).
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
import {
  PaginationQuerySchema,
  booleanQuery,
  daysBetweenYmd,
  isYmd,
  listQuery,
  objectId,
  type PageMeta,
} from '../common/index.js';
import { DecideApprovalSchema, type ApprovalTrailDto } from '../platform/approvals.js';
import { AdministrationNameSchema } from './administration-catalog.js';
import {
  AddAdministrationPurchaseRequestAttachmentSchema,
  AdministrationPurchaseRequestAttachmentVersionQuerySchema,
  type AdministrationApprovalRoundDto,
  type AdministrationPurchaseOrderPaperApprovalDto,
  type AdministrationPurchaseOrderStatus,
  type AdministrationPurchaseRequestAttachmentDto,
  type AdministrationPurchaseRequestRequesterDto,
  type AdministrationQuotationFileDto,
  type AdministrationRfqSupplierDto,
} from './administration-procurement.js';
import {
  ADMINISTRATION_REQUEST_CUT_PROBLEMS,
  ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS,
  AdministrationRequestLineSchema,
  DecideAdministrationRequestSchema,
  administrationRequestReason,
  type AdministrationRequestCutProblem,
  type DecideAdministrationRequest,
} from './administration-requests.js';
import {
  ADMINISTRATION_APPROVAL_UNIT_PROBLEMS,
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  AdministrationDaySchema,
  administrationSearch,
  type AdministrationAvailableActionDto,
  type AdministrationPersonDto,
} from './administration.js';
import { MoneyAmountSchema } from './hr-payroll-money.js';

/**
 * The kinds of store (OD-10 A): a branch's main store, a branch store, a sub-store. A quarantine
 * store joins only if goods rejected at receipt are held apart (OD-34 B).
 */
export const ADMINISTRATION_WAREHOUSE_TYPES = ['main', 'branch', 'sub'] as const;
export const AdministrationWarehouseTypeSchema = z.enum(ADMINISTRATION_WAREHOUSE_TYPES);
export type AdministrationWarehouseType = z.infer<typeof AdministrationWarehouseTypeSchema>;

/**
 * Why a warehouse may not retire (`ADMINISTRATION_DEACTIVATION_BLOCKED`'s detail `code`, OD-70 B):
 * stock on hand, or a document not yet ended that names it. Purchase orders answer from P4.4, and
 * the stock from P5.2; the documents that move stock join with their slices.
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
  search: administrationSearch(200),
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
 * What can move stock (design §2.4.2). Closed: transfers and counts join with their phase. «رصيد افتتاحي»,
 * «توريد», «مرتجع مشتريات», «صرف», «مرتجع صرف», «تسوية بالزيادة», «تسوية بالنقص», «هالك».
 */
export const ADMINISTRATION_STOCK_MOVEMENT_KINDS = [
  'openingBalance',
  'goodsReceipt',
  'supplierReturn',
  'issue',
  'issueReturn',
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

/** What each kind writes, one leg each so far. A kind without a row does not compile. */
export const ADMINISTRATION_MOVEMENT_LEGS: Readonly<
  Record<AdministrationStockMovementKind, readonly AdministrationMovementLeg[]>
> = {
  openingBalance: [{ bucket: 'onHand', direction: 'in' }],
  goodsReceipt: [{ bucket: 'onHand', direction: 'in' }],
  supplierReturn: [{ bucket: 'onHand', direction: 'out' }],
  issue: [{ bucket: 'onHand', direction: 'out' }],
  issueReturn: [{ bucket: 'onHand', direction: 'in' }],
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
 * استلام», «مرتجع مشتريات», «رصيد افتتاحي», «تسوية مخزنية», «إذن صرف», «مرتجع صرف». Each joins with its
 * posting.
 */
export const ADMINISTRATION_STOCK_DOCUMENT_KINDS = [
  'goodsReceipt',
  'supplierReturn',
  'openingBalance',
  'stockAdjustment',
  'stockIssue',
  'stockReturn',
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

// ── What the stock lists read (phase-5 §4.1, §6.12, §7.14) ──

/**
 * What the balances are filtered to, among the items and the stores still in use: «بلغ الحد الأدنى», on
 * hand at or under the item's own minimum, so an item with none is never in it; «نفد الرصيد», nothing on
 * hand, with a minimum or without.
 */
export const ADMINISTRATION_STOCK_BALANCE_LEVELS = ['low', 'out'] as const;
export type AdministrationStockBalanceLevel = (typeof ADMINISTRATION_STOCK_BALANCE_LEVELS)[number];

/**
 * Whether a store holds an item at or under its minimum: what a row marks, and what 'low' lists of the
 * items and the stores still in use.
 */
export const isBelowMin = (onHandQty: number, minQty: number | null): boolean =>
  minQty !== null && onHandQty <= minQty;

/** The most days a list or a card of the stock reads at once, both ends included. */
export const ADMINISTRATION_STOCK_RANGE_MAX_DAYS = 366;

const cairoDay = AdministrationDaySchema;

/** `from` to `to`, both included: in order, and no longer than the stock's pages read. */
const checkStockRange = (
  { from, to }: { from: string; to: string },
  issues: z.RefinementCtx,
  maxDays: number = ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
): void => {
  // Zod runs this beside a day's own refusal, which says enough.
  if (!isYmd(from) || !isYmd(to)) return;
  const days = daysBetweenYmd(from, to) + 1;
  if (days < 1) {
    issues.addIssue({ code: 'custom', path: ['to'], message: 'must not be before `from`' });
  } else if (days > maxDays) {
    issues.addIssue({
      code: 'custom',
      path: ['to'],
      message: `at most ${String(maxDays)} days are read at once`,
    });
  }
};

/**
 * The balances' query: `warehouseId` is a comma list, `categoryId` takes its subcategories in, and
 * `search` is any part of the item's code or name. A store outside the reader's reach finds nothing.
 */
export const ListAdministrationStockBalancesQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    warehouseId: listQuery(objectId()),
    itemId: objectId().optional(),
    categoryId: objectId().optional(),
    level: z.enum(ADMINISTRATION_STOCK_BALANCE_LEVELS).optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationStockBalancesQuery = z.infer<
  typeof ListAdministrationStockBalancesQuerySchema
>;

/** The balances' file (phase-5 §8.3): the list's filters, and every row they find rather than a page. */
export const ExportAdministrationStockBalancesQuerySchema =
  ListAdministrationStockBalancesQuerySchema.omit({ page: true, pageSize: true }).strict();
export type ExportAdministrationStockBalancesQuery = z.infer<
  typeof ExportAdministrationStockBalancesQuerySchema
>;

/** What one store holds of one item that has ever moved in it. */
export interface AdministrationStockBalanceDto {
  warehouseId: string;
  warehouseCode: string;
  warehouseName: LocalizedString;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  onHandQty: number;
  /** The item's own, the same for every store (OD-09); null when none is set. */
  minQty: number | null;
  belowMin: boolean;
  lastMovementAt: string;
  /**
   * «قيد التوريد»: what issued orders are still to bring to this store, of the orders the reader may
   * see. Null without a `level`, and for a reader who sees no order.
   */
  onOrderQty: number | null;
}

/**
 * What the movements' list and its file both ask by, before its range is judged: zod leaves no field out
 * of a schema that is judged already.
 */
const StockMovementsQuery = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    warehouseId: objectId().optional(),
    itemId: objectId().optional(),
    kinds: listQuery(z.enum(ADMINISTRATION_STOCK_MOVEMENT_KINDS)),
    search: administrationSearch(200),
    from: cairoDay,
    to: cairoDay,
  })
  .strict();

/**
 * The movements' query, newest first: `kinds` is a comma list, `search` the start of a document's
 * number, `from` and `to` Cairo days, both included.
 */
export const ListAdministrationStockMovementsQuerySchema =
  StockMovementsQuery.superRefine(checkStockRange);
export type ListAdministrationStockMovementsQuery = z.infer<
  typeof ListAdministrationStockMovementsQuerySchema
>;

/** The movements' file (phase-5 §8.3): the list's filters, its range among them, and no page. */
export const ExportAdministrationStockMovementsQuerySchema = StockMovementsQuery.omit({
  page: true,
  pageSize: true,
})
  .strict()
  .superRefine(checkStockRange);
export type ExportAdministrationStockMovementsQuery = z.infer<
  typeof ExportAdministrationStockMovementsQuerySchema
>;

/** One movement, its store and its item as they are called now: null for one that is no longer there. */
export interface AdministrationStockMovementDto {
  id: string;
  at: string;
  warehouseId: string;
  warehouseCode: string | null;
  warehouseName: LocalizedString | null;
  itemId: string;
  itemCode: string | null;
  itemName: LocalizedString | null;
  unitName: LocalizedString | null;
  kind: AdministrationStockMovementKind;
  direction: AdministrationStockDirection;
  qty: number;
  document: {
    kind: AdministrationStockDocumentKind;
    id: string;
    number: string;
    /** Whether the reader may open it: their key of that document reaches the store. */
    opens: boolean;
  };
  byUserId: string;
  /** Of a return, an adjustment or a write-off: the reason's code, and what was written beside it. */
  reasonCode: string | null;
  reason: string | null;
  /**
   * In pounds, before tax; null together where the movement carries none, and for a reader who does
   * not see the whole company's orders (OD-73 A).
   */
  unitCost: number | null;
  currency: string | null;
}

/** The movements' `meta`: the page, and what the filters find of each kind. */
export interface AdministrationStockMovementsMeta extends PageMeta {
  /** Null unless `itemId` names one item: the quantities of two units do not add up. */
  totals: Partial<Record<AdministrationStockMovementKind, number>> | null;
}

// ── The two cards of the stock (phase-5 §4.1, §6.12, §7.13) ──

/** The days of an item's card: optional in one store, whose whole history may be read; else both. */
const checkItemCardRange = (
  {
    warehouseId,
    from,
    to,
  }: { warehouseId?: string | undefined; from?: string | undefined; to?: string | undefined },
  issues: z.RefinementCtx,
): void => {
  if (warehouseId === undefined) {
    for (const [end, day] of Object.entries({ from, to })) {
      if (day !== undefined) continue;
      issues.addIssue({
        code: 'custom',
        path: [end],
        message: 'is required when no warehouse is named',
      });
    }
  }
  if (from === undefined || to === undefined) return;
  checkStockRange({ from, to }, issues, warehouseId === undefined ? undefined : Infinity);
};

const ItemCardQuery = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    itemId: objectId(),
    warehouseId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
  })
  .strict();

/**
 * «كارت صنف»: one item, in one store or over all those within the reader's reach; `from` and `to` Cairo
 * days, both included. A store outside that reach is not found.
 */
export const AdministrationItemCardQuerySchema = ItemCardQuery.superRefine(checkItemCardRange);
export type AdministrationItemCardQuery = z.infer<typeof AdministrationItemCardQuerySchema>;

/** The item card's file (phase-5 §8.3): the card's own query, and no page. */
export const ExportAdministrationItemCardQuerySchema = ItemCardQuery.omit({
  page: true,
  pageSize: true,
})
  .strict()
  .superRefine(checkItemCardRange);
export type ExportAdministrationItemCardQuery = z.infer<
  typeof ExportAdministrationItemCardQuerySchema
>;

const WarehouseCardQuery = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    warehouseId: objectId(),
    from: cairoDay,
    to: cairoDay,
    categoryId: objectId().optional(),
  })
  .strict();

/** «كارت مخزن»: every item that moved in one store by `to`; `categoryId` takes its subcategories in. */
export const AdministrationWarehouseCardQuerySchema =
  WarehouseCardQuery.superRefine(checkStockRange);
export type AdministrationWarehouseCardQuery = z.infer<
  typeof AdministrationWarehouseCardQuerySchema
>;

/** The warehouse card's file (phase-5 §8.3): the card's own query, and no page. */
export const ExportAdministrationWarehouseCardQuerySchema = WarehouseCardQuery.omit({
  page: true,
  pageSize: true,
})
  .strict()
  .superRefine(checkStockRange);
export type ExportAdministrationWarehouseCardQuery = z.infer<
  typeof ExportAdministrationWarehouseCardQuerySchema
>;

/** The store that a card is of, as it is called now. */
export interface AdministrationCardWarehouseDto {
  id: string;
  code: string;
  name: LocalizedString;
  branchName: LocalizedString | null;
}

/** One movement on an item's card. It says no cost, to nobody (phase-5 §9.3). */
export interface AdministrationItemCardRowDto {
  id: string;
  at: string;
  warehouseId: string;
  warehouseCode: string | null;
  warehouseName: LocalizedString | null;
  kind: AdministrationStockMovementKind;
  direction: AdministrationStockDirection;
  qty: number;
  document: AdministrationStockMovementDto['document'];
  /** Of a receipt, whom the goods came from; of a supplier's return, whom they went back to. Else null. */
  supplier: AdministrationRfqSupplierDto | null;
  /** Of a stock issue and of a return of one, the department that asked for the goods. Else null. */
  department: LocalizedString | null;
  /** Of a return, an adjustment or a write-off: the reason's code, and what was written beside it. */
  reasonCode: string | null;
  reason: string | null;
  /** What was on hand just after it: in the store asked for, or in all those within reach together. */
  balanceAfter: number;
}

/**
 * One item's movements over a range, the oldest first. The opening is the balance before the range,
 * «رصيد أول المدة», and never the document of that name; it and the closing, «رصيد آخر المدة», are the
 * whole range's on every page.
 */
export interface AdministrationItemCardDto {
  item: { id: string; code: string; name: LocalizedString; unitName: LocalizedString | null };
  /** Null on the card of every store within the reader's reach. */
  warehouse: AdministrationCardWarehouseDto | null;
  from: string | null;
  to: string | null;
  openingQty: number;
  closingQty: number;
  rows: AdministrationItemCardRowDto[];
}

/** What one item did in the store over the range. */
export interface AdministrationWarehouseCardRowDto {
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  categoryName: LocalizedString | null;
  unitName: LocalizedString | null;
  openingQty: number;
  inQty: number;
  outQty: number;
  /** How much moved by each kind over the range; a kind with none is left out. */
  byKind: Partial<Record<AdministrationStockMovementKind, number>>;
  closingQty: number;
}

/** One store over a range, a row an item, by the item's code. */
export interface AdministrationWarehouseCardDto {
  warehouse: AdministrationCardWarehouseDto;
  from: string;
  to: string;
  rows: AdministrationWarehouseCardRowDto[];
}

// ── The integrity report, «مطابقة الأرصدة» (phase-5 §4.1, §7.15; design §2.4.8) ──
//
// What the ledger, the documents and the counters say of one another, set side by side. It changes
// nothing: a difference is a fault of the system or a hand on its database, and people look into it.

/**
 * The checks 1, 4, 5 and 6 of design §2.4.8, in its order: each balance and its movements, each posted
 * document and its movements, the lines' counters and the documents that moved them, and the approved
 * requests that should have closed. Its 2 and 3, of goods in transit and of counts, join in P7.
 */
export const ADMINISTRATION_STOCK_INTEGRITY_CHECKS = [
  'balances',
  'documents',
  'counters',
  'requests',
] as const;
export type AdministrationStockIntegrityCheck =
  (typeof ADMINISTRATION_STOCK_INTEGRITY_CHECKS)[number];

/** How many of a check's differences are listed. All of them are counted. */
export const ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX = 100;

/** What differs: of a balance, of a document's movements, of a line's counter, or of a request. */
export const ADMINISTRATION_STOCK_INTEGRITY_FIGURES = [
  'onHandQty',
  'moveSeq',
  'movedQty',
  'receivedQty',
  'orderedQty',
  'issuedQty',
  'returnedQty',
  'status',
] as const;
export type AdministrationStockIntegrityFigure =
  (typeof ADMINISTRATION_STOCK_INTEGRITY_FIGURES)[number];

/** Which store the report is of; without one, every store. */
export const AdministrationStockIntegrityQuerySchema = z
  .object({ warehouseId: objectId().optional() })
  .strict();
export type AdministrationStockIntegrityQuery = z.infer<
  typeof AdministrationStockIntegrityQuerySchema
>;

export interface AdministrationStockDifferenceDto {
  figure: AdministrationStockIntegrityFigure;
  /** Of a balance and of a movement. A code or a name is null where the store or the item is gone. */
  warehouse: { id: string; code: string | null; name: LocalizedString | null } | null;
  item: { id: string; code: string | null; name: LocalizedString | null } | null;
  /**
   * The document whose line or status it is; of `movedQty`, also one that moved stock and is not posted,
   * or is not there. Null of a balance, and of a movement that cites no document.
   */
  document: {
    kind: AdministrationStockDocumentKind | 'purchaseOrder' | 'purchaseRequest' | 'materialRequest';
    id: string;
    number: string | null;
  } | null;
  /** What the movements or the documents add up to, then what the row says. */
  expected: number | 'closed';
  actual: number | 'approved';
}

export interface AdministrationStockIntegrityCheckDto {
  check: AdministrationStockIntegrityCheck;
  /** False of `counters` and `requests` in the report of one store, which are not of one. */
  ran: boolean;
  /**
   * How many it compared: pairs of a store and an item; lines and movements without one; lines;
   * approved requests.
   */
  compared: number;
  found: number;
  /** The first `ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX`, by store and item or by document. */
  differences: AdministrationStockDifferenceDto[];
}

export interface AdministrationStockIntegrityDto {
  checkedAt: string;
  /** Null: every store. */
  warehouse: { id: string; code: string; name: LocalizedString } | null;
  /** All four, in their order, whether they ran or not. */
  checks: AdministrationStockIntegrityCheckDto[];
}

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

/** What counts for an order and for its supplier: a cancelled one never came to be. */
export const POSTING_STANDS: AdministrationPostingGuardSet = {
  draft: true,
  posted: true,
  cancelled: false,
};

// ── What the documents that move stock share (phase-5 §4.3, §4.4, §5) ──

/** The store a document moves stock in, as it was called when the document was last saved. */
export interface AdministrationStockDocumentWarehouseDto {
  warehouseId: string;
  code: string;
  name: LocalizedString;
  /** Null where the branch could not be named at that time. */
  branchName: LocalizedString | null;
}

/** Beside a file: what it is, and the version of the document it is linked to, as a request's. */
export const AddAdministrationStockDocumentFileSchema =
  AddAdministrationPurchaseRequestAttachmentSchema;
export type AddAdministrationStockDocumentFile = z.infer<
  typeof AddAdministrationStockDocumentFileSchema
>;

/** The document's version, a string either way: on a file's removal, and beside a signed copy. */
export const AdministrationStockDocumentFileVersionSchema =
  AdministrationPurchaseRequestAttachmentVersionQuerySchema;
export type AdministrationStockDocumentFileVersion = z.infer<
  typeof AdministrationStockDocumentFileVersionSchema
>;

/** One file on a document's list, its scan state read with the record: a request's file's shape. */
export type AdministrationStockDocumentFileDto = AdministrationPurchaseRequestAttachmentDto;

/** A document's signed copy, its scan state read with the record: a quotation's file's shape. */
export type AdministrationStockDocumentSignedCopyDto = AdministrationQuotationFileDto;

/**
 * Why an act that the record lists is not enabled: the act's key does not reach the store's branch, or, on
 * an opening balance, is held for less than the whole company (OD-69 A), whichever branch that is; a
 * separation-of-duties pair keeps the reader off it (OD-21 B); they stand on no rung the document waits
 * on, and no override of theirs reaches it; on a draft goods receipt's edit and its posting, its order
 * takes no more goods; or, on a draft stock issue's edit, its request is not to be issued now. One list for
 * the documents of the stores; each reason joins with the act it holds back.
 */
export const ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS = [
  'outOfReach',
  'separationOfDuties',
  'notYourStep',
  'notReceivable',
  'notIssuable',
] as const;
export type AdministrationStockDocumentActionReason =
  (typeof ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS)[number];

/**
 * A goods receipt, a supplier return, a stock return or an opening balance posted, and a draft of one, or of
 * a stock issue, cancelled: the version it was read at, and nothing else (phase-5 §7.2). The number, its date
 * and the instant are the server's, and a draft has told nobody, so its cancel gives no reason.
 */
export const PostAdministrationStockDocumentSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type PostAdministrationStockDocument = z.infer<typeof PostAdministrationStockDocumentSchema>;
export const CancelAdministrationStockDocumentSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type CancelAdministrationStockDocument = z.infer<
  typeof CancelAdministrationStockDocumentSchema
>;

/**
 * The print of a goods receipt, a supplier return, a stock adjustment, a stock issue or a stock return
 * (phase-5 §8.1; phase-6 §8): each has one paper, and its version does not move, so nothing is sent.
 */
export const PrintAdministrationStockDocumentSchema = z.object({}).strict();

/**
 * Why one of the five does not print (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on it, phase-5
 * §4.4): 'status' with 'notAvailable', on a cancelled receipt or issue, on a return of either kind that is
 * not posted, and on an adjustment that neither awaits its decision nor is posted.
 */
export const ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS = ['notAvailable'] as const;
export type AdministrationStockDocumentPrintProblem =
  (typeof ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS)[number];

/** The store as a paper names it (phase-5 §8.1): no paper of the stores says a price or an amount. */
export interface AdministrationStockPaperStoreDto {
  code: string;
  name: LocalizedString;
  branchName: LocalizedString;
}

/** The supplier as a paper names them. */
export interface AdministrationStockPaperSupplierDto {
  code: string;
  name: LocalizedString;
}

/** A rung of the chain that somebody approved, as an order's paper names it. */
export type AdministrationStockPaperApprovalDto = AdministrationPurchaseOrderPaperApprovalDto;

/** The documents whose writer picks a store of their own reach (phase-5 §4.1). */
export const ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS = [
  'stockAdjustment',
  'openingBalance',
] as const;
export type AdministrationWritableWarehouseDocument =
  (typeof ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS)[number];

/** Which document the store is picked for: its key decides who asks, and which stores answer. */
export const ListAdministrationWritableWarehousesQuerySchema = z
  .object({ for: z.enum(ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS) })
  .strict();
export type ListAdministrationWritableWarehousesQuery = z.infer<
  typeof ListAdministrationWritableWarehousesQuerySchema
>;

/** A store in use where the reader may write that document, by its code; every one of them. */
export interface AdministrationWritableWarehouseDto {
  warehouseId: string;
  code: string;
  name: LocalizedString;
  branchId: string;
  branchName: LocalizedString | null;
}

// ── The stock adjustment, «تسوية مخزنية» (phase-5 §6.7, §7.3) ──
//
// What puts a store's figures right: goods found or lost, a wrong entry, a write-off. It is written as
// a draft, approved, and moves its stock with the last approval. There is no `approved` status between
// the two.

export const ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES = [
  'draft',
  'pendingApproval',
  'posted',
  'rejected',
  'cancelled',
] as const;
export type AdministrationStockAdjustmentStatus =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES)[number];

/** Which statuses answer yes, for every status: one added later does not compile until it does. */
export type AdministrationStockAdjustmentGuardSet = Readonly<
  Record<AdministrationStockAdjustmentStatus, boolean>
>;

/** Whose lines, notes and evidence may change, and what may be submitted. */
export const ADJ_CONTENT_EDITABLE: AdministrationStockAdjustmentGuardSet = {
  draft: true,
  pendingApproval: false,
  posted: false,
  rejected: false,
  cancelled: false,
};

/** What waits for a decision: decided, returned, and listed as awaiting one. */
export const ADJ_APPROVAL_PENDING: AdministrationStockAdjustmentGuardSet = {
  draft: false,
  pendingApproval: true,
  posted: false,
  rejected: false,
  cancelled: false,
};

/** What may be cancelled: one not ended yet, which also keeps its store from retiring (OD-70 B). */
export const ADJ_CANCELLABLE: AdministrationStockAdjustmentGuardSet = {
  draft: true,
  pendingApproval: true,
  posted: false,
  rejected: false,
  cancelled: false,
};

/** What moved its stock. */
export const ADJ_IS_POSTED: AdministrationStockAdjustmentGuardSet = {
  draft: false,
  pendingApproval: false,
  posted: true,
  rejected: false,
  cancelled: false,
};

/** What has a paper, and takes the copy of it that was signed. */
export const ADJ_TAKES_SIGNED_COPY: AdministrationStockAdjustmentGuardSet = {
  draft: false,
  pendingApproval: true,
  posted: true,
  rejected: false,
  cancelled: false,
};

/** What a line does to the stock: «تسوية بالزيادة», «تسوية بالنقص», «هالك», each a movement's kind. */
export const ADMINISTRATION_STOCK_ADJUSTMENT_KINDS = [
  'adjustmentIn',
  'adjustmentOut',
  'writeOff',
] as const satisfies readonly AdministrationStockMovementKind[];
export type AdministrationStockAdjustmentKind =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_KINDS)[number];

/**
 * Why a line puts stock right, by what it does to it (P5Q-3); each list is closed. In: samples or gifts
 * «عينات أو تبرعات», an opening balance that came late «رصيد افتتاحي متأخر», what a supplier sent in
 * place of returned goods «بدل مرتجع», a wrong entry «تصحيح إدخال». Out: a wrong entry, or goods given
 * out on paper «صُرف على الورق». Written off: «تلف», «انتهاء صلاحية», «فقد». `other`, «أخرى», fits all
 * three, and needs its words before the document is submitted.
 */
export const ADMINISTRATION_STOCK_ADJUSTMENT_REASONS = {
  adjustmentIn: ['samples', 'lateOpening', 'replacement', 'entryCorrection', 'other'],
  adjustmentOut: ['entryCorrection', 'issuedOnPaper', 'other'],
  writeOff: ['damaged', 'expired', 'lost', 'other'],
} as const satisfies Record<AdministrationStockAdjustmentKind, readonly string[]>;
export type AdministrationStockAdjustmentReason =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_REASONS)[AdministrationStockAdjustmentKind][number];

/** Every reason once, whatever line it fits. */
export const ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES = [
  ...new Set<AdministrationStockAdjustmentReason>(
    ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.flatMap((kind) => [
      ...ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind],
    ]),
  ),
];

/** Whether `reasonCode` is among the reasons a line of `kind` may give. */
export const adjustmentReasonFits = (
  kind: AdministrationStockAdjustmentKind,
  reasonCode: AdministrationStockAdjustmentReason,
): boolean =>
  (
    ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind] as readonly AdministrationStockAdjustmentReason[]
  ).includes(reasonCode);

/** The acts an adjustment's record may offer (phase-5 §4.4): each joins with the slice that ships it. */
export const ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS = [
  'edit',
  'submit',
  'decide',
  'return',
  'print',
  'signedCopy',
  'cancel',
] as const;
export type AdministrationStockAdjustmentAction =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_ACTIONS)[number];

/**
 * Why a draft is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a create or an edit):
 * 'lines.<i>.itemId' with 'notStocked', an item that no store keeps; 'lines.<i>.lineId' with
 * 'unknownLine' or 'duplicateLine' (an edit's). `<i>` is the line's place in the body.
 */
export const ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS = [
  'notStocked',
  'unknownLine',
  'duplicateLine',
] as const;
export type AdministrationStockAdjustmentDraftProblem =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_DRAFT_PROBLEMS)[number];

/**
 * What a draft still lacks when it is submitted (the same code's detail `code`), beside 'notStocked'
 * above, which is asked again: 'lines' with 'noLines'; 'lines.<i>.reason' with 'required', the reason
 * `other` without its words; 'attachments' with 'evidenceMissing', a line written off and no file, or
 * none but files found infected or that Files no longer gives (OD-76 A); 'lines.<i>.itemId' with
 * 'unitChanged', a quantity that stands in a unit its item no longer has.
 */
export const ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS = [
  'noLines',
  'required',
  'evidenceMissing',
  'unitChanged',
] as const;
export type AdministrationStockAdjustmentSubmitProblem =
  (typeof ADMINISTRATION_STOCK_ADJUSTMENT_SUBMIT_PROBLEMS)[number];

const lineNotes = z.string().trim().check(utf16Max(500));
/** A reason in words, of a line or of an act: 1 to 1,000 characters, trimmed. */
const reasonWords = z.string().trim().min(1).check(utf16Max(1000));

const adjustmentLine = z
  .object({
    itemId: objectId(),
    unitId: objectId(),
    kind: z.enum(ADMINISTRATION_STOCK_ADJUSTMENT_KINDS),
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    reasonCode: z.enum(ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES),
    reason: reasonWords.optional(),
    notes: lineNotes.optional(),
  })
  .strict();

/** The reason is one of the line's own kind: what the body alone shows is a 400 (phase-5 §4.4). */
const checkReasonFits = (
  { kind, reasonCode }: Pick<z.infer<typeof adjustmentLine>, 'kind' | 'reasonCode'>,
  issues: z.RefinementCtx,
): void => {
  if (adjustmentReasonFits(kind, reasonCode)) return;
  issues.addIssue({
    code: 'custom',
    path: ['reasonCode'],
    message: `a ${kind} does not give the reason ${reasonCode}`,
  });
};

/**
 * One item put right one way, for one reason. An item may stand on several lines, since one document can
 * put right what had several causes. `unitId` chooses no unit: it says which one the quantity was written
 * in, the item's own or the one the line is stored in, and any other is refused
 * (`ADMINISTRATION_ITEM_UNIT_CHANGED`). It is never left out, for a figure with no unit is what turns 40
 * pieces into 40 boxes.
 */
export const AdministrationStockAdjustmentLineSchema = adjustmentLine.superRefine(checkReasonFits);
export type AdministrationStockAdjustmentLine = z.infer<
  typeof AdministrationStockAdjustmentLineSchema
>;

/** A line as an edit sends it: with the `lineId` of a line it keeps, without one for a new line. */
export const AdministrationStockAdjustmentLineEditSchema = adjustmentLine
  .extend({ lineId: objectId().optional() })
  .strict()
  .superRefine(checkReasonFits);
export type AdministrationStockAdjustmentLineEdit = z.infer<
  typeof AdministrationStockAdjustmentLineEditSchema
>;

/**
 * A draft, for good on the store it names. No branch, department, number or status: each is the
 * server's. It may hold no line yet.
 */
export const CreateAdministrationStockAdjustmentSchema = z
  .object({
    warehouseId: objectId(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationStockAdjustmentLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationStockAdjustment = z.infer<
  typeof CreateAdministrationStockAdjustmentSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole
 * list, a line sent with its `lineId` keeping it. The store never changes: a body that names one is
 * refused rather than dropped.
 */
export const UpdateAdministrationStockAdjustmentSchema = z
  .object({
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationStockAdjustmentLineEditSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationStockAdjustment = z.infer<
  typeof UpdateAdministrationStockAdjustmentSchema
>;

/**
 * A draft sent to its approval chain (phase-5 §4.2): the version it was read at, and nothing else. The
 * number, its date, the chain and the names of whoever keeps the store are the server's.
 */
export const SubmitAdministrationStockAdjustmentSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type SubmitAdministrationStockAdjustment = z.infer<
  typeof SubmitAdministrationStockAdjustmentSchema
>;

/**
 * A decision on the rung the caller decides: the platform's own, whose comment the service requires on
 * a rejection, and the version the approver read. The approval that settles the chain moves the stock.
 */
export const DecideAdministrationStockAdjustmentSchema = DecideApprovalSchema.extend({
  version: zod3Number().check(integer()).min(0),
}).strict();
export type DecideAdministrationStockAdjustment = z.infer<
  typeof DecideAdministrationStockAdjustmentSchema
>;

/** A return for amendment (OD-72 B): a draft again under its number, with why. */
export const ReturnAdministrationStockAdjustmentSchema = z
  .object({ version: zod3Number().check(integer()).min(0), reason: reasonWords })
  .strict();
export type ReturnAdministrationStockAdjustment = z.infer<
  typeof ReturnAdministrationStockAdjustmentSchema
>;

/** A cancel: the version it was read at and, once the adjustment carries a number, its reason. */
export const CancelAdministrationStockAdjustmentSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    reason: reasonWords.optional(),
  })
  .strict();
export type CancelAdministrationStockAdjustment = z.infer<
  typeof CancelAdministrationStockAdjustmentSchema
>;

/**
 * The register's query, newest first: `status` is a comma list, `from` and `to` are Cairo days of the
 * adjustment's creation, both included, and `search` is the start of a number, without regard to case.
 */
export const ListAdministrationStockAdjustmentsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES)),
    warehouseId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationStockAdjustmentsQuery = z.infer<
  typeof ListAdministrationStockAdjustmentsQuerySchema
>;

/** What awaits a decision within the reader's `.approve` reach, the oldest submission first. */
export const ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema =
  PaginationQuerySchema.pick({ page: true, pageSize: true }).strict();
export type ListAdministrationStockAdjustmentsAwaitingDecisionQuery = z.infer<
  typeof ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema
>;

/** A row of the register. */
export interface AdministrationStockAdjustmentDto {
  id: string;
  /** Null until it is first submitted. */
  number: string | null;
  status: AdministrationStockAdjustmentStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  lineCount: number;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A row of what awaits a decision: the register's, with since when it waits. */
export interface AdministrationStockAdjustmentAwaitingDecisionDto extends AdministrationStockAdjustmentDto {
  /** Since its current rung began to wait: the round's latest decision, else the submission. */
  waitingSince: string | null;
}

/** A unit of measure as a line names it. */
export interface AdministrationLineUnitDto {
  unitId: string;
  unitName: LocalizedString | null;
}

/** A line, its item as the last save copied it, and the unit its quantity was written in. */
export interface AdministrationStockAdjustmentLineDto {
  lineId: string;
  kind: AdministrationStockAdjustmentKind;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  reasonCode: AdministrationStockAdjustmentReason;
  reason: string | null;
  notes: string | null;
  /**
   * The unit its item is counted in now, where that is no longer the line's own: the quantity is written
   * again before the document is submitted, and until then nothing posts it. Null where they agree, and
   * once the document has ended.
   */
  unitNow: AdministrationLineUnitDto | null;
  /**
   * What the store holds of the item now, which the document's lines take from together. Null on a line
   * that takes nothing out, and once the document has ended.
   */
  onHandQty: number | null;
}

/** The record (phase-5 §6.12). */
export interface AdministrationStockAdjustmentDetailDto extends AdministrationStockAdjustmentDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is first submitted. */
  businessDate: string | null;
  notes: string | null;
  lines: AdministrationStockAdjustmentLineDto[];
  attachments: AdministrationStockDocumentFileDto[];
  /**
   * The current round on the chain the adjustment was submitted on, as the engine reads it for this
   * reader. Null while it holds no pin, as every draft, and once its department left its branch; off
   * `pendingApproval` it marks no rung and offers nobody a decision. A rejection's reason is its
   * entry's `comment`.
   */
  approvalTrail: ApprovalTrailDto | null;
  approvalRounds: AdministrationApprovalRoundDto[];
  submittedAt: string | null;
  submittedBy: string | null;
  /** When its last approval moved the stock, and whose it was. */
  postedAt: string | null;
  postedByUserId: string | null;
  rejectedAt: string | null;
  rejectedByUserId: string | null;
  /** The latest return; the audit trail holds each one. */
  returnedAt: string | null;
  returnedByUserId: string | null;
  returnReason: string | null;
  /** Its form as it was signed; null until it is filed. */
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  /** The copy was filed before the latest submission: what was signed is not what is decided on. */
  signedCopyStale: boolean;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it. */
export interface AdministrationStockAdjustmentPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  kind: AdministrationStockAdjustmentKind;
  qty: number;
  reasonCode: AdministrationStockAdjustmentReason;
  reason: string | null;
}

/**
 * «تسوية مخزنية», a form that nothing counts (phase-5 §8.1): signed while it awaits its decision, when it
 * is marked as not approved, or printed once its last approval moved the stock.
 */
export interface AdministrationStockAdjustmentPaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  /** 'pendingApproval' or 'posted': its mark. */
  status: AdministrationStockAdjustmentStatus;
  warehouse: AdministrationStockPaperStoreDto;
  lines: AdministrationStockAdjustmentPaperLineDto[];
  notes: string | null;
  /** The current round's approvals so far, in the chain's order. */
  approvals: AdministrationStockPaperApprovalDto[];
  /** Who signs it, as they were called when it was submitted; null prints a blank line. */
  keeperName: string | null;
  submittedByName: string | null;
}

// ── The opening balance, «رصيد افتتاحي» (phase-5 §6.6, §7.2) ──
//
// What a store held before its ledger began, counted on one day: each item of it once, and only as the
// item's first movement there. It is written as a draft and posted by somebody who neither wrote nor
// edited it. A store may take several, each of other items (OD-63 A).

/** The acts an opening's record may offer (phase-5 §4.4). */
export const ADMINISTRATION_OPENING_BALANCE_ACTIONS = ['edit', 'post', 'cancel'] as const;
export type AdministrationOpeningBalanceAction =
  (typeof ADMINISTRATION_OPENING_BALANCE_ACTIONS)[number];

/**
 * Why a draft is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a create or an edit):
 * 'asOfDate' with 'future', a count dated after today; 'lines.<i>.itemId' with 'notStocked', an item
 * that no store keeps, or 'duplicateItem', one that an earlier line names. `<i>` is the line's place in
 * the body.
 */
export const ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS = [
  'future',
  'notStocked',
  'duplicateItem',
] as const;
export type AdministrationOpeningBalanceDraftProblem =
  (typeof ADMINISTRATION_OPENING_BALANCE_DRAFT_PROBLEMS)[number];

/**
 * What a draft still lacks when it is posted (the same code's detail `code`): 'lines' with 'noLines'.
 * What its items and its store refuse is the ledger's, `ADMINISTRATION_STOCK_LEG_PROBLEMS`.
 */
export const ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS = ['noLines'] as const;
export type AdministrationOpeningBalancePostProblem =
  (typeof ADMINISTRATION_OPENING_BALANCE_POST_PROBLEMS)[number];

const unitCost = MoneyAmountSchema.refine((value) => value >= 0, {
  message: 'a cost is zero or more',
});

/**
 * One item as it was counted. No `lineId`: an item stands once, so an edit keeps its line by `itemId`.
 * `unitId` chooses no unit: it says which one the item was counted in, as an adjustment's line does.
 * `unitCost` is in pounds and before tax, as a receipt's price is (OD-29 B); null, or left out, when
 * nobody knows it.
 */
export const AdministrationOpeningBalanceLineSchema = z
  .object({
    itemId: objectId(),
    unitId: objectId(),
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    unitCost: unitCost.nullable().optional(),
    notes: lineNotes.optional(),
  })
  .strict();
export type AdministrationOpeningBalanceLine = z.infer<
  typeof AdministrationOpeningBalanceLineSchema
>;

/**
 * A draft, for good on the store it names. `asOfDate` is the Cairo day the stock was counted, and dates
 * no movement (OD-74 A). No branch, currency, number or status: each is the server's. It may hold no line
 * yet.
 */
export const CreateAdministrationOpeningBalanceSchema = z
  .object({
    warehouseId: objectId(),
    asOfDate: cairoDay,
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationOpeningBalanceLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationOpeningBalance = z.infer<
  typeof CreateAdministrationOpeningBalanceSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole
 * list. The store never changes: a body that names one is refused rather than dropped.
 */
export const UpdateAdministrationOpeningBalanceSchema = z
  .object({
    asOfDate: cairoDay.optional(),
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationOpeningBalanceLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationOpeningBalance = z.infer<
  typeof UpdateAdministrationOpeningBalanceSchema
>;

/**
 * The register's query, newest first: `status` is a comma list, `from` and `to` are Cairo days of the
 * posting, both included, so a draft is in no list filtered by them, and `search` is the start of a
 * number, without regard to case.
 */
export const ListAdministrationOpeningBalancesQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_POSTING_STATUSES)),
    warehouseId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationOpeningBalancesQuery = z.infer<
  typeof ListAdministrationOpeningBalancesQuerySchema
>;

/** A row of the register. It says no cost. */
export interface AdministrationOpeningBalanceDto {
  id: string;
  /** Null until it is posted. */
  number: string | null;
  status: AdministrationPostingStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  /** The Cairo day the stock was counted, YYYY-MM-DD. */
  asOfDate: string;
  lineCount: number;
  postedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A line, its item as the last save copied it, and the unit it was counted in. */
export interface AdministrationOpeningBalanceLineDto {
  lineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  /** What one unit cost, in pounds. Null when nobody typed one, and wherever `showsCosts` is false. */
  unitCost: number | null;
  notes: string | null;
  /**
   * The unit its item is counted in now, where that is no longer the line's own: the quantity, and what
   * one of it cost, are written again before the opening is posted. Null where they agree, and once it
   * has ended.
   */
  unitNow: AdministrationLineUnitDto | null;
}

/** One of those who wrote or edited an opening. */
export interface AdministrationOpeningBalancePreparerDto {
  userId: string;
  /** Null once the account is gone. */
  name: LocalizedString | null;
}

/** The record (phase-5 §6.12). */
export interface AdministrationOpeningBalanceDetailDto extends AdministrationOpeningBalanceDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is posted. */
  businessDate: string | null;
  currency: string;
  notes: string | null;
  lines: AdministrationOpeningBalanceLineDto[];
  /** Whether this reader sees costs, which tells one that nobody typed from one held back (OD-73 A). */
  showsCosts: boolean;
  /** Whoever wrote or edited it, its writer first: none of them posts it (`OB1`). */
  preparedBy: AdministrationOpeningBalancePreparerDto[];
  attachments: AdministrationStockDocumentFileDto[];
  postedByUserId: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

// ── The goods receipt, «إذن استلام» (phase-5 §6.4, §7.2) ──
//
// What a store took in of one purchase order, in one delivery. Delivered is accepted and refused
// together: what is accepted enters the stock when the receipt is posted, and what is refused goes back
// with the supplier. Its items, their units and their prices are the order's own, so the client names
// lines of the order and quantities alone.

/** Why goods were refused at the door (phase-5 §5, P5Q-3): `other` needs the reason in words. */
export const ADMINISTRATION_REJECTION_REASONS = [
  'damaged',
  'offSpec',
  'expired',
  'surplus',
  'other',
] as const;
export type AdministrationRejectionReason = (typeof ADMINISTRATION_REJECTION_REASONS)[number];

/** The acts a receipt's record may offer (phase-5 §4.4): 'return' begins a supplier return of it. */
export const ADMINISTRATION_GOODS_RECEIPT_ACTIONS = [
  'edit',
  'post',
  'cancel',
  'print',
  'signedCopy',
  'return',
] as const;
export type AdministrationGoodsReceiptAction =
  (typeof ADMINISTRATION_GOODS_RECEIPT_ACTIONS)[number];

/**
 * Why a receipt is not begun (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its create):
 * 'warehouseId' with 'otherWarehouse', no line of the order goes to that store. What the order says of
 * itself and of the lines is `ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS`, on an edit too.
 */
export const ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS = ['otherWarehouse'] as const;
export type AdministrationGoodsReceiptDraftProblem =
  (typeof ADMINISTRATION_GOODS_RECEIPT_DRAFT_PROBLEMS)[number];

/**
 * What a draft still lacks when it is posted (the same code's detail `code`): 'lines' with 'noLines';
 * 'lines.<i>.reasonCode' with 'missing', goods refused and not said why; or 'lines.<i>.reason' with
 * 'required', the reason `other` without its words. What its order says is told beside them, in
 * `ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS`; what its items and its store refuse is the ledger's,
 * `ADMINISTRATION_STOCK_LEG_PROBLEMS`.
 */
export const ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS = [
  'noLines',
  'missing',
  'required',
] as const;
export type AdministrationGoodsReceiptPostProblem =
  (typeof ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS)[number];

/** The supplier's own number of the paper the goods came with. */
const deliveryNoteNo = z.string().trim().min(1).check(utf16Max(100));

const goodsReceiptLine = z
  .object({
    poLineId: objectId(),
    deliveredQty: zod3Number().check(integer()).min(1).max(1_000_000),
    acceptedQty: zod3Number().check(integer()).min(0).max(1_000_000),
    reasonCode: z.enum(ADMINISTRATION_REJECTION_REASONS).optional(),
    reason: reasonWords.optional(),
    notes: lineNotes.optional(),
  })
  .strict();

/**
 * No more is accepted than was delivered, and a reason belongs to goods that were refused: what the body
 * alone shows is a 400 (phase-5 §4.4). Goods refused with no reason yet are a draft's right.
 */
const checkRefusedPart = (
  {
    deliveredQty,
    acceptedQty,
    reasonCode,
    reason,
  }: Pick<
    z.infer<typeof goodsReceiptLine>,
    'deliveredQty' | 'acceptedQty' | 'reasonCode' | 'reason'
  >,
  issues: z.RefinementCtx,
): void => {
  if (acceptedQty > deliveredQty) {
    issues.addIssue({
      code: 'custom',
      path: ['acceptedQty'],
      message: 'no more is accepted than was delivered',
    });
    return;
  }
  if (acceptedQty < deliveredQty) return;
  for (const [field, sent] of Object.entries({ reasonCode, reason })) {
    if (sent === undefined) continue;
    issues.addIssue({
      code: 'custom',
      path: [field],
      message: 'nothing of this line was refused',
    });
  }
};

/**
 * One line of the order as it came: what was delivered, and what of it was accepted. What was refused is
 * the server's difference, so nobody sends it; `reasonCode` and `reason` say why. A line of the order
 * stands once on a receipt, so an edit keeps its line by `poLineId`.
 */
export const AdministrationGoodsReceiptLineSchema = goodsReceiptLine.superRefine(checkRefusedPart);
export type AdministrationGoodsReceiptLine = z.infer<typeof AdministrationGoodsReceiptLineSchema>;

/**
 * A draft, for good on the order and the store it names. No branch, supplier, item, unit, price, number
 * or status: each is the server's. It may hold no line yet.
 */
export const CreateAdministrationGoodsReceiptSchema = z
  .object({
    purchaseOrderId: objectId(),
    warehouseId: objectId(),
    deliveryNoteNo: deliveryNoteNo.nullable().optional(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationGoodsReceiptLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationGoodsReceipt = z.infer<
  typeof CreateAdministrationGoodsReceiptSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears the note's number and the notes, and `lines`
 * replaces the whole list. The order and the store never change: a body that names one is refused rather
 * than dropped.
 */
export const UpdateAdministrationGoodsReceiptSchema = z
  .object({
    deliveryNoteNo: deliveryNoteNo.nullable().optional(),
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationGoodsReceiptLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationGoodsReceipt = z.infer<
  typeof UpdateAdministrationGoodsReceiptSchema
>;

/**
 * The register's query, newest first: `status` is a comma list, `from` and `to` are Cairo days of the
 * posting, both included, so a draft is in no list filtered by them, and `search` is the start of the
 * receipt's number, of the order's or of the supplier's note, without regard to case.
 */
export const ListAdministrationGoodsReceiptsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_POSTING_STATUSES)),
    warehouseId: objectId().optional(),
    supplierId: objectId().optional(),
    purchaseOrderId: objectId().optional(),
    itemId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationGoodsReceiptsQuery = z.infer<
  typeof ListAdministrationGoodsReceiptsQuerySchema
>;

/** The register's file (phase-5 §8.3): its filters, and every receipt they find rather than a page. */
export const ExportAdministrationGoodsReceiptsQuerySchema =
  ListAdministrationGoodsReceiptsQuerySchema.omit({ page: true, pageSize: true }).strict();
export type ExportAdministrationGoodsReceiptsQuery = z.infer<
  typeof ExportAdministrationGoodsReceiptsQuerySchema
>;

/** A row of the register. It says no price. */
export interface AdministrationGoodsReceiptDto {
  id: string;
  /** Null until it is posted. */
  number: string | null;
  status: AdministrationPostingStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  supplier: AdministrationRfqSupplierDto;
  /** The supplier's own number of the paper the goods came with. */
  deliveryNoteNo: string | null;
  lineCount: number;
  /** Whether anything of it was refused. */
  hasRejected: boolean;
  postedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A line, its item as the order's line names it, and the unit the order counts it in. */
export interface AdministrationGoodsReceiptLineDto {
  lineId: string;
  poLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  deliveredQty: number;
  acceptedQty: number;
  rejectedQty: number;
  /** Why the rest was refused; null where nothing was, and on a draft that does not say yet. */
  reasonCode: AdministrationRejectionReason | null;
  reason: string | null;
  notes: string | null;
  /** What is to come of the order's line now, all its receipts told. Null once the receipt has ended. */
  toComeQty: number | null;
  /**
   * The unit its item is counted in now, where that is no longer the order's: the receipt waits for the
   * unit to be put back. Null where they agree, and once it has ended.
   */
  unitNow: AdministrationLineUnitDto | null;
  /**
   * Whether a store keeps its item now: posting the draft adds what it accepted to the balance, and of an
   * item that no store keeps it moves none. Null where the item is no longer on file, and once the receipt
   * has ended: of a posted one `movedStock` says what the posting did.
   */
  stockTracked: boolean | null;
  /** Whether its posting moved the stock: of an item that no store keeps, it moved none. Null until then. */
  movedStock: boolean | null;
  /** What posted returns took back of what was accepted. Null until the receipt is posted. */
  returnedQty: number | null;
  /** What may still be returned of it. Null until the receipt is posted. */
  returnableQty: number | null;
  /** The order's price of one unit, in pounds. Null until it is posted, and for a reader who may see none. */
  unitPrice: number | null;
  /** That price times what was accepted, null with it. */
  lineValue: number | null;
}

/** Another draft of the same order and store. It has no number: whoever wrote it and the day say which. */
export interface AdministrationGoodsReceiptDraftRefDto {
  id: string;
  /** Null once the account is gone. */
  writtenBy: LocalizedString | null;
  /** The Cairo day it was begun, YYYY-MM-DD. */
  day: string;
}

/**
 * Another receipt of the same supplier with the same note number, in any branch: the same paper may have
 * been entered twice (OD-58). A reader who may not open it learns its number and its status alone.
 */
export interface AdministrationGoodsReceiptNoteDto {
  /** Whether the reader may open it: their key reaches its store. */
  opens: boolean;
  /** Null while it is a draft. */
  number: string | null;
  status: AdministrationPostingStatus;
  /** These three are null where `opens` is false. */
  id: string | null;
  writtenBy: LocalizedString | null;
  day: string | null;
}

/**
 * A posted return of the receipt (phase-5 §6.12). One that the reader may not open is told all the same,
 * without its `id`: what it took back is in the receipt's own lines.
 */
export interface AdministrationGoodsReceiptReturnDto {
  /** Whether the reader may open it: their key of returns reaches its store. */
  opens: boolean;
  /** Null where `opens` is false. */
  id: string | null;
  number: string;
  /** The Cairo day it was posted, YYYY-MM-DD. */
  day: string;
  /** Whether the order got the quantity back: one that has ended is not given back real goods. */
  gaveBack: boolean;
  /** Whether it corrects the receipt, and no goods left the store for the supplier. */
  entryError: boolean;
  /** Why, each reason once. */
  reasons: AdministrationSupplierReturnReason[];
}

/** The record (phase-5 §6.12). */
export interface AdministrationGoodsReceiptDetailDto extends AdministrationGoodsReceiptDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is posted. */
  businessDate: string | null;
  notes: string | null;
  /** The currency of its prices, null with them. */
  currency: string | null;
  lines: AdministrationGoodsReceiptLineDto[];
  /** What the order says while this is a draft; null once it has ended. */
  purchaseOrderStatus: AdministrationPurchaseOrderStatus | null;
  /** The day the order was to come, YYYY-MM-DD. Null when it names none, and once the receipt has ended. */
  expectedDeliveryAt: string | null;
  /** Whether this reader may post it: whoever approved the order may not. Null once it has ended. */
  mayPost: boolean | null;
  /** The other drafts of the order at this store, oldest first; empty once the receipt has ended. */
  otherDrafts: AdministrationGoodsReceiptDraftRefDto[];
  /** Whatever else stands under the same note number; empty with none, and once the receipt has ended. */
  sameNoteReceipts: AdministrationGoodsReceiptNoteDto[];
  /** Its posted returns, oldest first; empty with none, and until the receipt is posted. */
  returns: AdministrationGoodsReceiptReturnDto[];
  attachments: AdministrationStockDocumentFileDto[];
  /** Its paper as it was signed, once it is posted; null until it is filed. */
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  /** How many papers of record were printed, and when the last one was; a preview is not counted. */
  printCount: number;
  lastPrintedAt: string | null;
  postedByUserId: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it: what was refused of it says why, by its code and in its own words. */
export interface AdministrationGoodsReceiptPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  deliveredQty: number;
  acceptedQty: number;
  rejectedQty: number;
  /** Null where nothing was refused, and on the preview of a draft that does not say yet. */
  reasonCode: AdministrationRejectionReason | null;
  reason: string | null;
}

/**
 * «إذن استلام», a paper of record (phase-5 §8.1). `status` and `printNumber` give its mark: a draft's is a
 * preview, with no number, day or name; once the receipt is posted the first print is the original, and
 * each later one a numbered copy.
 */
export interface AdministrationGoodsReceiptPaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  /** 'draft' or 'posted'. */
  status: AdministrationPostingStatus;
  /** Which print of record this is, from 1; null on a preview. */
  printNumber: number | null;
  purchaseOrderNumber: string;
  /** The supplier's own number of the paper the goods came with. */
  deliveryNoteNo: string | null;
  supplier: AdministrationStockPaperSupplierDto;
  warehouse: AdministrationStockPaperStoreDto;
  lines: AdministrationGoodsReceiptPaperLineDto[];
  notes: string | null;
  /** Who signs it, as they were called when it was posted; null prints a blank line. */
  keeperName: string | null;
  postedByName: string | null;
}

/**
 * A receipt of an order, a draft or a posted one, as whoever reads or approves orders is told of it,
 * whatever branch its store is in (phase-5 §4.1). One that the reader may not open says its store, its
 * writer and its day all the same: they are owed what became of the order. It says no price to anybody.
 */
export interface AdministrationOrderGoodsReceiptDto {
  /** Whether the reader may open it: their key of receipts reaches its store. */
  opens: boolean;
  /** Null where `opens` is false. */
  id: string | null;
  /** Null while it is a draft. */
  number: string | null;
  status: AdministrationPostingStatus;
  /** The store, as the receipt last named it. */
  warehouse: AdministrationStockDocumentWarehouseDto;
  /** Whoever began it. Null once the account is gone. */
  writtenBy: LocalizedString | null;
  /** The Cairo day it was posted, or, while it is a draft, the day it was begun, YYYY-MM-DD. */
  day: string;
  /** Its posted returns, oldest first, as its own record names them. */
  returns: AdministrationGoodsReceiptReturnDto[];
}

/**
 * What is due at the stores the reader receives in (phase-5 §4.1): one group for each issued order and
 * store with something to come, whoever bought the goods, the earliest delivery day first and an order
 * without one last. `search` is the start of the order's number, or any part of the code or the name that
 * an item has now; it finds a group, and the group is shown whole. A store out of reach finds nothing.
 */
export const ListAdministrationReceivableQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    warehouseId: objectId().optional(),
    supplierId: objectId().optional(),
    purchaseOrderId: objectId().optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationReceivableQuery = z.infer<
  typeof ListAdministrationReceivableQuerySchema
>;

/** A line of the order with something to come, its item and its unit as the order names them. */
export interface AdministrationReceivableLineDto {
  poLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  orderedQty: number;
  receivedQty: number;
  cancelledQty: number;
  /** What is still to come. A draft receipt holds none of it back. */
  toComeQty: number;
}

/** What one issued order still brings to one store. It says no price to anybody (phase-5 §9.3). */
export interface AdministrationReceivableOrderDto {
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  supplier: AdministrationRfqSupplierDto;
  /** The day the order is to come, YYYY-MM-DD; null when it names none. */
  expectedDeliveryAt: string | null;
  /** Whether that Cairo day has passed. */
  isLate: boolean;
  /** The store, as the order names it. */
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  lines: AdministrationReceivableLineDto[];
  /** The draft receipts of the order at this store, oldest first. */
  drafts: AdministrationGoodsReceiptDraftRefDto[];
  /** Whether this reader may post a receipt of it: whoever approved the order may not. */
  mayPost: boolean;
}

// ── The supplier return, «مرتجع مشتريات» (phase-5 §6.5, §7.9) ──
//
// Goods of one posted receipt given back to their supplier, or a line of it that was entered wrongly
// corrected: one return is wholly the one or the other. Its store, its order, its supplier, its items,
// their units and their prices are the receipt's own, so the client names lines of the receipt, quantities
// and reasons alone.

/**
 * Why a line goes back (phase-5 §5, P5Q-3). `entryError` corrects the receipt, and stands on every line of
 * a return or on none (OD-84 B); `other` needs the reason in words before the return is posted.
 */
export const ADMINISTRATION_SUPPLIER_RETURN_REASONS = [
  'damaged',
  'offSpec',
  'expired',
  'entryError',
  'other',
] as const;
export type AdministrationSupplierReturnReason =
  (typeof ADMINISTRATION_SUPPLIER_RETURN_REASONS)[number];

/** The acts a return's record may offer (phase-5 §4.4). */
export const ADMINISTRATION_SUPPLIER_RETURN_ACTIONS = [
  'edit',
  'post',
  'cancel',
  'print',
  'signedCopy',
] as const;
export type AdministrationSupplierReturnAction =
  (typeof ADMINISTRATION_SUPPLIER_RETURN_ACTIONS)[number];

/**
 * Why a draft return is not saved (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its create and
 * its edit): 'goodsReceiptId' with 'notPosted', of the create alone; 'lines.<i>.grnLineId' with
 * 'unknownLine', a line the receipt does not have, or 'duplicateLine', one sent twice; 'lines.<i>.qty' with
 * 'qtyTooLarge', `message` what is left to return; 'lines.<i>.reasonCode' with 'mixed', on each line with
 * `entryError` beside a line with another reason.
 */
export const ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS = [
  'notPosted',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
  'mixed',
] as const;
export type AdministrationSupplierReturnDraftProblem =
  (typeof ADMINISTRATION_SUPPLIER_RETURN_DRAFT_PROBLEMS)[number];

/**
 * Why a draft return is not posted (the same code's detail `code`): 'lines' with 'noLines';
 * 'lines.<i>.reason' with 'required', the reason `other` without its words; and, the receipt asked again as
 * it stands, 'lines.<i>.qty' with 'qtyTooLarge', `message` what is left to return, and 'lines.<i>.grnLineId'
 * with 'unknownLine' or 'duplicateLine'. `<i>` is the line's place in the return. What its items and its
 * store refuse is the ledger's, `ADMINISTRATION_STOCK_LEG_PROBLEMS`.
 */
export const ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS = [
  'noLines',
  'required',
  'qtyTooLarge',
  'unknownLine',
  'duplicateLine',
] as const;
export type AdministrationSupplierReturnPostProblem =
  (typeof ADMINISTRATION_SUPPLIER_RETURN_POST_PROBLEMS)[number];

/**
 * What becomes of a returned quantity on its order (phase-5 §7.9): it is to come again; it is to come again
 * on an order that a receipt had closed, issued anew; it goes back to the requests of an order that was
 * ended short; or the order stays as it is.
 */
export const ADMINISTRATION_RETURN_OUTCOMES = [
  'comesAgain',
  'reopensOrder',
  'backToRequests',
  'orderUnchanged',
] as const;
export type AdministrationReturnOutcome = (typeof ADMINISTRATION_RETURN_OUTCOMES)[number];

/**
 * What goes back of one line of the receipt, and why. A line of the receipt stands once on a return, so an
 * edit keeps its line by `grnLineId`. `other` without its words is a draft's right.
 */
export const AdministrationSupplierReturnLineSchema = z
  .object({
    grnLineId: objectId(),
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    reasonCode: z.enum(ADMINISTRATION_SUPPLIER_RETURN_REASONS),
    reason: reasonWords.optional(),
    notes: lineNotes.optional(),
  })
  .strict();
export type AdministrationSupplierReturnLine = z.infer<
  typeof AdministrationSupplierReturnLineSchema
>;

/**
 * A draft, for good on the receipt it names. No store, branch, order, supplier, item, unit, price, number
 * or status: each is the server's. It may hold no line yet.
 */
export const CreateAdministrationSupplierReturnSchema = z
  .object({
    goodsReceiptId: objectId(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationSupplierReturnLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationSupplierReturn = z.infer<
  typeof CreateAdministrationSupplierReturnSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole list.
 * The receipt never changes: a body that names one is refused rather than dropped.
 */
export const UpdateAdministrationSupplierReturnSchema = z
  .object({
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationSupplierReturnLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationSupplierReturn = z.infer<
  typeof UpdateAdministrationSupplierReturnSchema
>;

/**
 * The register's query, newest first: `status` is a comma list, `from` and `to` are Cairo days of the
 * posting, both included, so a draft is in no list filtered by them, and `search` is the start of the
 * return's number or of its receipt's, without regard to case.
 */
export const ListAdministrationSupplierReturnsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_POSTING_STATUSES)),
    warehouseId: objectId().optional(),
    supplierId: objectId().optional(),
    goodsReceiptId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationSupplierReturnsQuery = z.infer<
  typeof ListAdministrationSupplierReturnsQuerySchema
>;

/** A row of the register. It says no price. */
export interface AdministrationSupplierReturnDto {
  id: string;
  /** Null until it is posted. */
  number: string | null;
  status: AdministrationPostingStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  goodsReceiptId: string;
  goodsReceiptNumber: string;
  supplier: AdministrationRfqSupplierDto;
  /** Why its lines go back, each reason once. */
  reasons: AdministrationSupplierReturnReason[];
  lineCount: number;
  postedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A line, its item as the receipt's line names it, and the unit the receipt counted it in. */
export interface AdministrationSupplierReturnLineDto {
  lineId: string;
  grnLineId: string;
  poLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  reasonCode: AdministrationSupplierReturnReason;
  reason: string | null;
  notes: string | null;
  /** Whether the receipt's posting moved the stock of it: what moved none in moves none out. */
  movedStock: boolean;
  /**
   * What is left to return of the receipt's line now: no draft holds any of it back, this one among them.
   * Null once the return has ended.
   */
  returnableQty: number | null;
  /** The order's price of one unit, in pounds. Null until it is posted, and for a reader who may see none. */
  unitPrice: number | null;
  /** That price times the quantity, null with it. */
  lineValue: number | null;
}

/** The record (phase-5 §6.12). */
export interface AdministrationSupplierReturnDetailDto extends AdministrationSupplierReturnDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is posted. */
  businessDate: string | null;
  notes: string | null;
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  /** Whether the order got the quantity back. Null until it is posted. */
  gaveBack: boolean | null;
  /** The currency of its prices, null with them. */
  currency: string | null;
  lines: AdministrationSupplierReturnLineDto[];
  attachments: AdministrationStockDocumentFileDto[];
  /** Its form as it was signed, once it is posted; null until it is filed. */
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  postedByUserId: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it. */
export interface AdministrationSupplierReturnPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  reasonCode: AdministrationSupplierReturnReason;
  reason: string | null;
}

/** «مرتجع مشتريات», a form that nothing counts (phase-5 §8.1): a posted return's alone. */
export interface AdministrationSupplierReturnPaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  goodsReceiptNumber: string;
  purchaseOrderNumber: string;
  supplier: AdministrationStockPaperSupplierDto;
  warehouse: AdministrationStockPaperStoreDto;
  lines: AdministrationSupplierReturnPaperLineDto[];
  notes: string | null;
  /** Who signs it, as they were called when it was posted; null prints a blank line. */
  keeperName: string | null;
  postedByName: string | null;
}

/** What a return of one posted receipt starts from (phase-5 §4.1). */
export const AdministrationReturnableLinesQuerySchema = z
  .object({ goodsReceiptId: objectId() })
  .strict();
export type AdministrationReturnableLinesQuery = z.infer<
  typeof AdministrationReturnableLinesQuerySchema
>;

/** A line of the receipt with something left to return. */
export interface AdministrationReturnableLineDto {
  grnLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  /** What was accepted, less what posted returns took back. A draft return holds none of it. */
  returnableQty: number;
}

/** What is left to return of a posted receipt; no line once all of it went back. It says no price. */
export interface AdministrationReturnableLinesDto {
  goodsReceiptId: string;
  goodsReceiptNumber: string;
  /** What would become of the quantity on the order as it stands: of goods sent back, and of a correction. */
  outcome: { goods: AdministrationReturnOutcome; correction: AdministrationReturnOutcome };
  lines: AdministrationReturnableLineDto[];
}

// ── The material request, «طلب صرف» (phase-6 §6.1, §7.2) ──
//
// What a department asks a store of its own branch for. It walks the purchase request's road, so what the
// two share is in `administration-requests.ts`; it asks for no date and no justification, and its line says
// the unit its quantity was written in, since a store gives it out in that unit. Its requester, its branch
// and its department are the server's.

export const ADMINISTRATION_MATERIAL_REQUEST_STATUSES = [
  'draft',
  'pendingApproval',
  'approved',
  'rejected',
  'cancelled',
  'closed',
] as const;
export type AdministrationMaterialRequestStatus =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_STATUSES)[number];

/**
 * How much of it the store has given out: nothing; something; or something, with nothing left to give,
 * what was cancelled counted as settled.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES = [
  'notIssued',
  'partiallyIssued',
  'fullyIssued',
] as const;
export type AdministrationMaterialRequestIssueStatus =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES)[number];

/** Which statuses answer yes, for every status: one added later does not compile until it does. */
export type AdministrationMaterialRequestGuardSet = Readonly<
  Record<AdministrationMaterialRequestStatus, boolean>
>;

/** What waits for a decision: decided, returned, and listed as awaiting one. */
export const MR_APPROVAL_PENDING: AdministrationMaterialRequestGuardSet = {
  draft: false,
  pendingApproval: true,
  approved: false,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** Whose store, lines, notes and files may change, and what may be submitted. */
export const MR_CONTENT_EDITABLE: AdministrationMaterialRequestGuardSet = {
  draft: true,
  pendingApproval: false,
  approved: false,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** What a cancel may end. */
export const MR_CANCELLABLE: AdministrationMaterialRequestGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** What the store may give out: approved, for with nothing left of it it would have closed. */
export const MR_ISSUABLE: AdministrationMaterialRequestGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: false,
};

/**
 * Whose issue state is said, and found by: approved, and closed. Before that nothing can be issued, and one
 * rejected or cancelled never will be, though each is kept as `notIssued`.
 */
export const MR_SAYS_ISSUE: AdministrationMaterialRequestGuardSet = {
  draft: false,
  pendingApproval: false,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: true,
};

/** What keeps its store from retiring (OD-70 B): one not ended yet. */
export const MR_HOLDS_WAREHOUSE: AdministrationMaterialRequestGuardSet = {
  draft: true,
  pendingApproval: true,
  approved: true,
  rejected: false,
  cancelled: false,
  closed: false,
};

/** The acts a request's record may offer (phase-6 §4.4): each joins with the slice that ships it. */
export const ADMINISTRATION_MATERIAL_REQUEST_ACTIONS = [
  'edit',
  'submit',
  'decide',
  'return',
  'cancel',
  'cancelRemainder',
  'withdraw',
  'issue',
] as const;
export type AdministrationMaterialRequestAction =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_ACTIONS)[number];

/**
 * Why a listed act is not enabled: its key does not reach the request; the reader did not ask for it; they
 * asked for it or submitted it, so they decide none of it; the rung it waits on is not theirs; the round
 * was decided on, so it is no longer theirs to withdraw; of a cancel alone, a stock issue of it is in draft;
 * or, of the cancel of what is left alone, nothing of it was issued yet, and the reader's key is the store's:
 * whoever may cancel the department's requests ends it then.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS = [
  'outOfReach',
  'notRequester',
  'separationOfDuties',
  'notYourStep',
  'decided',
  'draftIssue',
  'nothingIssued',
] as const;
export type AdministrationMaterialRequestActionReason =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_ACTION_REASONS)[number];

/**
 * Why a draft is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a create or an edit):
 * 'warehouseId' with 'otherBranch', a store of a branch that is not the request's; 'lines.<i>.itemId' with
 * 'notStocked', an item that no store keeps; 'lines.<i>.lineId' with 'unknownLine' or 'duplicateLine' (an
 * edit's). `<i>` is the line's place in the body. A create also answers for where its requester works, as a
 * purchase request's does: 'requester' with 'noEmployee', 'unplaced' or 'placementMismatch'.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS = [
  'otherBranch',
  'notStocked',
  'unknownLine',
  'duplicateLine',
] as const;
export type AdministrationMaterialRequestDraftProblem =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS)[number];

/**
 * What a draft still lacks when it is submitted (the same code's detail `code`), beside 'otherBranch' above,
 * which is asked again: 'lines' with 'noLines'; 'lines.<i>.itemId' with 'itemMissing', 'itemInactive' or
 * 'notStocked', whichever of its lines it is; or 'departmentId' with 'copyMoved', which a decision and a
 * return also meet.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS = [
  'noLines',
  'itemMissing',
  'itemInactive',
  'notStocked',
  ...ADMINISTRATION_APPROVAL_UNIT_PROBLEMS,
] as const;
export type AdministrationMaterialRequestSubmitProblem =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS)[number];

/** Why an approver's cuts are refused: every request's words (`ADMINISTRATION_REQUEST_CUT_PROBLEMS`). */
export const ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS =
  ADMINISTRATION_REQUEST_CUT_PROBLEMS;
export type AdministrationMaterialRequestDecisionProblem = AdministrationRequestCutProblem;

/**
 * Why a cancel is refused although its caller may cancel (the same code's detail `code`): 'approvalSteps'
 * with 'decided', the requester's own withdrawal once the round has its first entry;
 * 'lines.<i>.issuedQty' with 'issued', something of the line having been given out; or 'issues' with
 * 'draft', one detail for each stock issue of it that is in draft, `message` who wrote it and the day.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS = [
  'decided',
  'issued',
  'draft',
] as const;
export type AdministrationMaterialRequestCancelProblem =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS)[number];

/**
 * Who ended what was left of a request (phase-6 §7.5): whoever may cancel its department's requests, or
 * whoever keeps its store. The first key that reaches the request is the act's.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS = ['department', 'keeper'] as const;
export type AdministrationMaterialRequestRemainderDoor =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS)[number];

/**
 * Why the cancel of what is left of a request is refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code`
 * on it): 'lines' with 'nothingIssued' (the act is the cancel); what every request refuses of it,
 * `ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS`; or 'issues' with 'draft', as on a cancel, and only where nothing
 * would be left.
 */
export const ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS = [
  'nothingIssued',
  ...ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS,
  'draft',
] as const;
export type AdministrationMaterialRequestRemainderProblem =
  (typeof ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_PROBLEMS)[number];

/**
 * A line: every request's, with the unit its quantity was written in. `unitId` chooses no unit, as an
 * adjustment's line says: any but the item's own, or the one the line is stored in, is refused
 * (`ADMINISTRATION_ITEM_UNIT_CHANGED`). An item may stand on several lines.
 */
export const AdministrationMaterialRequestLineSchema = AdministrationRequestLineSchema.extend({
  unitId: objectId(),
}).strict();
export type AdministrationMaterialRequestLine = z.infer<
  typeof AdministrationMaterialRequestLineSchema
>;

/** A line as an edit sends it: with the `lineId` of a line it keeps, without one for a new line. */
export const AdministrationMaterialRequestLineEditSchema =
  AdministrationMaterialRequestLineSchema.extend({ lineId: objectId().optional() }).strict();
export type AdministrationMaterialRequestLineEdit = z.infer<
  typeof AdministrationMaterialRequestLineEditSchema
>;

/** A draft on a store of the requester's own branch. It may hold no line yet. */
export const CreateAdministrationMaterialRequestSchema = z
  .object({
    warehouseId: objectId(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationMaterialRequestLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationMaterialRequest = z.infer<
  typeof CreateAdministrationMaterialRequestSchema
>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole list, a
 * line sent with its `lineId` keeping it. The store may change too, for another of the same branch.
 */
export const UpdateAdministrationMaterialRequestSchema = z
  .object({
    warehouseId: objectId().optional(),
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationMaterialRequestLineEditSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationMaterialRequest = z.infer<
  typeof UpdateAdministrationMaterialRequestSchema
>;

/**
 * A draft sent to its approval chain: the version it was read at, and nothing else. The number, its date and
 * the chain are the server's.
 */
export const SubmitAdministrationMaterialRequestSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type SubmitAdministrationMaterialRequest = z.infer<
  typeof SubmitAdministrationMaterialRequestSchema
>;

/** A decision, with the cuts an approval may make: every request's (P6.0). */
export const DecideAdministrationMaterialRequestSchema = DecideAdministrationRequestSchema;
export type DecideAdministrationMaterialRequest = DecideAdministrationRequest;

/** A return for amendment (OD-72 B): a draft again under its number, with why. */
export const ReturnAdministrationMaterialRequestSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    reason: administrationRequestReason,
  })
  .strict();
export type ReturnAdministrationMaterialRequest = z.infer<
  typeof ReturnAdministrationMaterialRequestSchema
>;

/**
 * A cancel, or the requester's own withdrawal: the version it was read at and, where the act needs one, its
 * reason. A draft that never took a number ends without one.
 */
export const CancelAdministrationMaterialRequestSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    reason: administrationRequestReason.optional(),
  })
  .strict();
export type CancelAdministrationMaterialRequest = z.infer<
  typeof CancelAdministrationMaterialRequestSchema
>;

/**
 * The register's query, newest first: `status`, `issueStatus` and `departmentIds` are comma lists. An issue
 * state finds only the requests that say one (`MR_SAYS_ISSUE`), and a department is every copy of it over the
 * branches, as in the purchase requests' register. `mine` is what the reader asked for, `from` and `to` are
 * Cairo days of the request's creation, both included, and `search` is the start of a number, without regard
 * to case.
 */
export const ListAdministrationMaterialRequestsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_MATERIAL_REQUEST_STATUSES)),
    issueStatus: listQuery(z.enum(ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES)),
    warehouseId: objectId().optional(),
    departmentIds: listQuery(objectId(), 200),
    mine: booleanQuery().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationMaterialRequestsQuery = z.infer<
  typeof ListAdministrationMaterialRequestsQuerySchema
>;

/** What awaits a decision within the reader's `.approve` reach, the oldest submission first. */
export const ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema =
  PaginationQuerySchema.pick({ page: true, pageSize: true }).strict();
export type ListAdministrationMaterialRequestsAwaitingDecisionQuery = z.infer<
  typeof ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema
>;

/**
 * Which stores the box of a request offers (phase-6 §4.1): of the branch the caller works in, where a
 * request they begin would be filed; or, with a draft's id, of the branch that draft was filed in.
 */
export const ListAdministrationRequestableWarehousesQuerySchema = z
  .object({ materialRequestId: objectId().optional() })
  .strict();
export type ListAdministrationRequestableWarehousesQuery = z.infer<
  typeof ListAdministrationRequestableWarehousesQuerySchema
>;

/** A store in use that a request may be written on, by its code; every one of its branch. */
export interface AdministrationRequestableWarehouseDto {
  warehouseId: string;
  code: string;
  name: LocalizedString;
}

/** What a document keeps of a person beside their name, as HR had it then; null where it gave none. */
export type AdministrationPersonCopyDto = AdministrationPurchaseRequestRequesterDto;

/** A row of the register. */
export interface AdministrationMaterialRequestDto {
  id: string;
  /** Null until it is first submitted. */
  number: string | null;
  status: AdministrationMaterialRequestStatus;
  issueStatus: AdministrationMaterialRequestIssueStatus;
  /** The store asked; its branch is the request's. */
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  /** The requester's department in that branch, where they worked when they filed it. */
  departmentId: string;
  departmentName: LocalizedString | null;
  requesterUserId: string;
  requesterName: string;
  lineCount: number;
  submittedAt: string | null;
  createdAt: string;
  version: number;
}

/** A row of what awaits a decision: the register's, with since when it waits. */
export interface AdministrationMaterialRequestAwaitingDecisionDto extends AdministrationMaterialRequestDto {
  /** Since its current rung began to wait: the round's latest decision, else the submission. */
  waitingSince: string | null;
}

/**
 * A line: its item as the last save copied it, and its counters. What is left to give out is `qty` less the
 * other two.
 */
export interface AdministrationMaterialRequestLineDto {
  lineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  issuedQty: number;
  cancelledQty: number;
  notes: string | null;
  /**
   * The unit its item is counted in now, where that is no longer the line's own: the quantity is written
   * again before the request is submitted. Null where they agree, and once the request left draft.
   */
  unitNow: AdministrationLineUnitDto | null;
  /** On a draft, whether its item has retired since: a submission refuses it. False once it left draft. */
  itemInactive: boolean;
}

/** The record (phase-6 §6.6). */
export interface AdministrationMaterialRequestDetailDto extends AdministrationMaterialRequestDto {
  notes: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is first submitted. */
  businessDate: string | null;
  requester: AdministrationPersonCopyDto;
  lines: AdministrationMaterialRequestLineDto[];
  attachments: AdministrationStockDocumentFileDto[];
  /**
   * The current round on the chain it was submitted on, as the engine reads it for this reader. Null while
   * it holds no pin, as every draft, and once its department left its branch; off `pendingApproval` it marks
   * no rung and offers nobody a decision. A rejection's reason is its entry's `comment`.
   */
  approvalTrail: ApprovalTrailDto | null;
  approvalRounds: AdministrationApprovalRoundDto[];
  submittedBy: string | null;
  approvedAt: string | null;
  approvedByUserId: string | null;
  rejectedAt: string | null;
  rejectedByUserId: string | null;
  /** The latest return; the audit trail holds each one. */
  returnedAt: string | null;
  returnedByUserId: string | null;
  returnReason: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  /** The latest cancel of what was left of it; the audit trail holds each one. */
  remainderCancelledAt: string | null;
  remainderCancelledByUserId: string | null;
  remainderCancelReason: string | null;
  remainderCancelledAs: AdministrationMaterialRequestRemainderDoor | null;
  /** When nothing was left to issue of it, which closed it. */
  closedAt: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

// ── The stock issue, «إذن صرف» (phase-6 §6.2, §7.3) ──
//
// What a store gives out of one approved material request, into one person's hands. Its store, its
// department, its items and their units are the request's own, so the client names lines of the request,
// quantities and the recipient alone. Its posting takes the goods off the balance, all in one act, and counts
// them on the request; nothing takes it back, and goods that come back are a return's.

/**
 * The acts an issue's record may offer (phase-6 §4.4). `return` begins a return of a posted one, while
 * something of it may still come back.
 */
export const ADMINISTRATION_STOCK_ISSUE_ACTIONS = [
  'edit',
  'post',
  'cancel',
  'print',
  'signedCopy',
  'return',
] as const;
export type AdministrationStockIssueAction = (typeof ADMINISTRATION_STOCK_ISSUE_ACTIONS)[number];

/**
 * Why a draft issue is not saved (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its create and its
 * edit): 'materialRequestId' with 'notIssuable', a request that is not approved, or is no more;
 * 'lines.<i>.mrLineId' with 'unknownLine', a line the request does not have, or 'duplicateLine', one sent
 * twice; and 'lines.<i>.qty' with 'qtyTooLarge', `message` what is left to issue. `<i>` is the line's place
 * in the body.
 */
export const ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS = [
  'notIssuable',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
] as const;
export type AdministrationStockIssueDraftProblem =
  (typeof ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS)[number];

/**
 * Why a draft issue is not posted (the same code's detail `code`): 'lines' with 'noLines'; and, the request
 * asked again as it stands, what it refuses of a save, above. `<i>` is the line's place in the issue. A
 * recipient who has left is `ADMINISTRATION_EMPLOYEE_EXITED`, as at a save, and what its items and its store
 * refuse is the ledger's, `ADMINISTRATION_STOCK_LEG_PROBLEMS`.
 */
export const ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS = [
  'noLines',
  ...ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
] as const;
export type AdministrationStockIssuePostProblem =
  (typeof ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS)[number];

/**
 * How much of one line of the request goes out. A line of the request stands once on an issue, so an edit
 * keeps its line by `mrLineId`. What the store holds of the item is not asked before the posting.
 */
export const AdministrationStockIssueLineSchema = z
  .object({
    mrLineId: objectId(),
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    notes: lineNotes.optional(),
  })
  .strict();
export type AdministrationStockIssueLine = z.infer<typeof AdministrationStockIssueLineSchema>;

/**
 * A draft, for good on the request it names, for the person who will receive the goods: anybody the writer's
 * own key reaches, whatever their department. No store, branch, department, item, unit, number or status:
 * each is the server's. It may hold no line yet.
 */
export const CreateAdministrationStockIssueSchema = z
  .object({
    materialRequestId: objectId(),
    recipientEmployeeId: objectId(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationStockIssueLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationStockIssue = z.infer<typeof CreateAdministrationStockIssueSchema>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole list.
 * The request never changes: a body that names one is refused rather than dropped.
 */
export const UpdateAdministrationStockIssueSchema = z
  .object({
    recipientEmployeeId: objectId().optional(),
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationStockIssueLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationStockIssue = z.infer<typeof UpdateAdministrationStockIssueSchema>;

/**
 * The register's query, newest first: `status` and `departmentIds` are comma lists, a department being every
 * copy of it over the branches, as in the requests' register. `from` and `to` are Cairo days of the posting,
 * both included, so a draft is in no list filtered by them, and `search` is the start of the issue's number
 * or of its request's, without regard to case.
 */
export const ListAdministrationStockIssuesQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_POSTING_STATUSES)),
    warehouseId: objectId().optional(),
    materialRequestId: objectId().optional(),
    departmentIds: listQuery(objectId(), 200),
    recipientEmployeeId: objectId().optional(),
    itemId: objectId().optional(),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationStockIssuesQuery = z.infer<
  typeof ListAdministrationStockIssuesQuerySchema
>;

/** What an issue of one request starts from (phase-6 §4.1). */
export const AdministrationIssuableLinesQuerySchema = z
  .object({ materialRequestId: objectId() })
  .strict();
export type AdministrationIssuableLinesQuery = z.infer<
  typeof AdministrationIssuableLinesQuerySchema
>;

/** A row of the register. */
export interface AdministrationStockIssueDto {
  id: string;
  /** Null until it is posted. */
  number: string | null;
  status: AdministrationPostingStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  materialRequestId: string;
  materialRequestNumber: string;
  /** The department that asked, as its request names it. */
  departmentId: string;
  departmentName: LocalizedString | null;
  recipientEmployeeId: string;
  recipientName: string;
  lineCount: number;
  postedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A line, its item and the unit as the request's line names them. */
export interface AdministrationStockIssueLineDto {
  lineId: string;
  mrLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  notes: string | null;
  /** What its posted returns brought back, and what may still come back. Both null until it is posted. */
  returnedQty: number | null;
  returnableQty: number | null;
  /**
   * What is left to issue of the request's line now: no draft holds any of it back, this one among them.
   * Null once the issue has ended.
   */
  leftQty: number | null;
  /** What the store holds of the item now. Null once the issue has ended, and for whoever may not edit it. */
  onHandQty: number | null;
  /**
   * The unit its item is counted in now, where that is no longer the line's own: such a line cannot be
   * posted, and the request is made again. Null where they agree, and once the issue has ended.
   */
  unitNow: AdministrationLineUnitDto | null;
}

/** Another draft issue of the same request: whoever wrote it and the day say which, as of a receipt's. */
export type AdministrationStockIssueDraftRefDto = AdministrationGoodsReceiptDraftRefDto;

/**
 * A posted return of the issue (phase-6 §6.6). One that the reader may not open is told all the same,
 * without its `id`: what it brought back is in the issue's own lines.
 */
export interface AdministrationStockIssueReturnDto {
  /** Whether the reader may open it: their key of returns reaches its store. */
  opens: boolean;
  /** Null where `opens` is false. */
  id: string | null;
  number: string;
  /** The Cairo day it was posted, YYYY-MM-DD. */
  day: string;
  /** Whether some of what it brought back is damaged. */
  hasDamaged: boolean;
}

/** The record (phase-6 §6.6). */
export interface AdministrationStockIssueDetailDto extends AdministrationStockIssueDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is posted. */
  businessDate: string | null;
  notes: string | null;
  /** What is printed beside the recipient's name, as HR had it at the last save that named them, then as it was posted. */
  recipient: AdministrationPersonCopyDto;
  lines: AdministrationStockIssueLineDto[];
  /** Whether its request may be issued now. Null once the issue has ended. */
  issuable: boolean | null;
  /** The other drafts of the request, oldest first; empty once the issue has ended. */
  otherDrafts: AdministrationStockIssueDraftRefDto[];
  /** Its posted returns, oldest first; empty with none, and until the issue is posted. */
  returns: AdministrationStockIssueReturnDto[];
  /** Its paper as it was signed, once it is posted; null until it is filed. */
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  /** How many papers of record were printed, and when the last one was; a preview is not counted. */
  printCount: number;
  lastPrintedAt: string | null;
  postedByUserId: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it. */
export interface AdministrationStockIssuePaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  notes: string | null;
}

/**
 * «إذن صرف», a paper of record (phase-6 §8). `status` and `printNumber` give its mark, as a goods receipt's
 * do: a draft's is a preview, with no number and no day; once the issue is posted the first print is the
 * original, and each later one a numbered copy.
 */
export interface AdministrationStockIssuePaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  /** 'draft' or 'posted'. */
  status: AdministrationPostingStatus;
  /** Which print of record this is, from 1; null on a preview. */
  printNumber: number | null;
  materialRequestNumber: string;
  /** The department that asked, as its request names it. */
  departmentName: LocalizedString | null;
  warehouse: AdministrationStockPaperStoreDto;
  /** Who takes the goods, and signs for them. */
  recipientName: string;
  recipient: Omit<AdministrationPersonCopyDto, 'departmentId'>;
  lines: AdministrationStockIssuePaperLineDto[];
  notes: string | null;
  /** Who signs for the store, as they were called when it was posted; null prints a blank line. */
  keeperName: string | null;
  postedByName: string | null;
}

/** A line of the request with something left to issue. */
export interface AdministrationIssuableLineDto {
  mrLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  issuedQty: number;
  cancelledQty: number;
  /** `qty` less the other two. A draft issue holds none of it. */
  leftQty: number;
  /** What the store holds of the item now. */
  onHandQty: number;
  notes: string | null;
}

/** What an issue of one request starts from; no line when nothing is left, or when it may not be issued. */
export interface AdministrationIssuableLinesDto {
  materialRequestId: string;
  /** Null on a request that was never submitted, of which nothing is issued. */
  materialRequestNumber: string | null;
  departmentName: LocalizedString | null;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  /** Whom the recipient's box starts with. Null once they have left, or where the reader's key does not reach. */
  requester: { employeeId: string; name: string } | null;
  lines: AdministrationIssuableLineDto[];
  /** The request's drafts, oldest first. */
  drafts: AdministrationStockIssueDraftRefDto[];
}

/**
 * An issue as its request's own page lists it, a draft's or a posted one's: whoever reads the request is owed
 * what became of it. One that the reader may not open is told all the same, without its `id`.
 */
export interface AdministrationRequestStockIssueDto {
  /** Whether the reader may open it: their key of issues reaches its store. */
  opens: boolean;
  /** Null where `opens` is false. */
  id: string | null;
  /** Null while it is a draft. */
  number: string | null;
  status: AdministrationPostingStatus;
  /** Null once the account is gone. */
  writtenBy: LocalizedString | null;
  /** The Cairo day it was posted, or a draft's was begun, YYYY-MM-DD. */
  day: string;
  recipientName: string;
  /** `returnedQty` is what its posted returns brought back: 0 while nothing did, and of a draft. */
  lines: { mrLineId: string; qty: number; returnedQty: number }[];
}

// ── The stock return, «مرتجع صرف» (phase-6 §6.3, §7.7) ──
//
// Goods of one posted issue brought back to the store that gave them out. Its store, its department, its
// items and their units are the issue's own, so the client names lines of the issue, quantities, in what
// condition the goods came back and why, and who brought them. Its posting puts them on the balance, all in
// one act, and can be taken back by nothing.

/**
 * In what condition the goods came back (OD-43 A). Either goes back on the store's balance: what is damaged
 * leaves it again by an approved write-off.
 */
export const ADMINISTRATION_STOCK_RETURN_CONDITIONS = ['good', 'damaged'] as const;
export type AdministrationStockReturnCondition =
  (typeof ADMINISTRATION_STOCK_RETURN_CONDITIONS)[number];

/** Why they came back (phase-6 §2, P6Q-5). `other` needs the reason in words before the return is posted. */
export const ADMINISTRATION_STOCK_RETURN_REASONS = [
  'surplus',
  'issuedInError',
  'defective',
  'other',
] as const;
export type AdministrationStockReturnReason = (typeof ADMINISTRATION_STOCK_RETURN_REASONS)[number];

/** The acts a return's record may offer (phase-6 §4.4). */
export const ADMINISTRATION_STOCK_RETURN_ACTIONS = [
  'edit',
  'post',
  'cancel',
  'print',
  'signedCopy',
] as const;
export type AdministrationStockReturnAction = (typeof ADMINISTRATION_STOCK_RETURN_ACTIONS)[number];

/**
 * Why a draft return is not saved (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on its create and its
 * edit): 'stockIssueId' with 'notPosted'; 'lines.<i>.issueLineId' with 'unknownLine', a line the issue does
 * not have, or 'duplicateLine', one sent twice; and 'lines.<i>.qty' with 'qtyTooLarge', `message` what may
 * still come back. `<i>` is the line's place in the body.
 */
export const ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS = [
  'notPosted',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
] as const;
export type AdministrationStockReturnDraftProblem =
  (typeof ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS)[number];

/**
 * Why a draft return is not posted (the same code's detail `code`): 'lines' with 'noLines';
 * 'lines.<i>.reason' with 'required', the reason `other` without its words; and, the issue asked again as it
 * stands, what it refuses of a save, above. `<i>` is the line's place in the return. What its items and its
 * store refuse is the ledger's, `ADMINISTRATION_STOCK_LEG_PROBLEMS`.
 */
export const ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS = [
  'noLines',
  'required',
  ...ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
] as const;
export type AdministrationStockReturnPostProblem =
  (typeof ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS)[number];

/**
 * How much of one line of the issue came back, how and why. A line of the issue stands once on a return, so
 * an edit keeps its line by `issueLineId`, and goods of it that came back in two conditions are two returns.
 * `other` without its words is a draft's right.
 */
export const AdministrationStockReturnLineSchema = z
  .object({
    issueLineId: objectId(),
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    condition: z.enum(ADMINISTRATION_STOCK_RETURN_CONDITIONS),
    reasonCode: z.enum(ADMINISTRATION_STOCK_RETURN_REASONS),
    reason: reasonWords.optional(),
    notes: lineNotes.optional(),
  })
  .strict();
export type AdministrationStockReturnLine = z.infer<typeof AdministrationStockReturnLineSchema>;

/**
 * A draft, for good on the issue it names, brought by the person it names: anybody the writer's own key
 * reaches, or the issue's recipient wherever they are, and either of them after they have left. No store,
 * branch, department, item, unit, number or status: each is the server's. It may hold no line yet.
 */
export const CreateAdministrationStockReturnSchema = z
  .object({
    stockIssueId: objectId(),
    returnedByEmployeeId: objectId(),
    notes: notes.nullable().optional(),
    lines: z.array(AdministrationStockReturnLineSchema).max(ADMINISTRATION_MAX_DOCUMENT_LINES),
  })
  .strict();
export type CreateAdministrationStockReturn = z.infer<typeof CreateAdministrationStockReturnSchema>;

/**
 * A draft's edit: a field left out is kept, `null` clears the notes, and `lines` replaces the whole list.
 * The issue never changes: a body that names one is refused rather than dropped.
 */
export const UpdateAdministrationStockReturnSchema = z
  .object({
    returnedByEmployeeId: objectId().optional(),
    notes: notes.nullable().optional(),
    lines: z
      .array(AdministrationStockReturnLineSchema)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateAdministrationStockReturn = z.infer<typeof UpdateAdministrationStockReturnSchema>;

/**
 * The register's query, newest first, as the issues' register takes it: `status` and `departmentIds` are
 * comma lists, `from` and `to` are Cairo days of the posting, both included, so a draft is in no list
 * filtered by them, and `search` is the start of the return's number or of its issue's, without regard to
 * case.
 */
export const ListAdministrationStockReturnsQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
})
  .extend({
    status: listQuery(z.enum(ADMINISTRATION_POSTING_STATUSES)),
    warehouseId: objectId().optional(),
    stockIssueId: objectId().optional(),
    departmentIds: listQuery(objectId(), 200),
    from: cairoDay.optional(),
    to: cairoDay.optional(),
    search: administrationSearch(200),
  })
  .strict();
export type ListAdministrationStockReturnsQuery = z.infer<
  typeof ListAdministrationStockReturnsQuerySchema
>;

/** A row of the register. */
export interface AdministrationStockReturnDto {
  id: string;
  /** Null until it is posted. */
  number: string | null;
  status: AdministrationPostingStatus;
  warehouse: AdministrationStockDocumentWarehouseDto;
  branchId: string;
  branchName: LocalizedString;
  stockIssueId: string;
  stockIssueNumber: string;
  /** The department that had asked for the goods, as the issue names it. */
  departmentId: string;
  departmentName: LocalizedString | null;
  returnedByEmployeeId: string;
  returnedByName: string;
  /** Whether some of what came back is damaged. */
  hasDamaged: boolean;
  lineCount: number;
  postedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  version: number;
}

/** A line, its item and the unit as the issue's line names them. */
export interface AdministrationStockReturnLineDto {
  lineId: string;
  issueLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  qty: number;
  condition: AdministrationStockReturnCondition;
  reasonCode: AdministrationStockReturnReason;
  reason: string | null;
  notes: string | null;
  /**
   * What may still come back of the issue's line now: no draft holds any of it, this one among them. Null
   * once the return has ended.
   */
  returnableQty: number | null;
  /**
   * The unit its item is counted in now, where that is no longer the line's own: such a line cannot be
   * posted. Null where they agree, and once the return has ended.
   */
  unitNow: AdministrationLineUnitDto | null;
}

/** The record (phase-6 §6.6). */
export interface AdministrationStockReturnDetailDto extends AdministrationStockReturnDto {
  /** The Cairo date its number was taken on, YYYY-MM-DD; null until it is posted. */
  businessDate: string | null;
  notes: string | null;
  /** What is printed beside the returner's name, as HR had it at the last save that named them, then as it was posted. */
  returnedBy: AdministrationPersonCopyDto;
  lines: AdministrationStockReturnLineDto[];
  attachments: AdministrationStockDocumentFileDto[];
  /** Its form as it was signed, once it is posted; null until it is filed. */
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  postedByUserId: string | null;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  availableActions: AdministrationAvailableActionDto[];
}

/** A line as the paper prints it. */
export interface AdministrationStockReturnPaperLineDto {
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: number;
  condition: AdministrationStockReturnCondition;
  reasonCode: AdministrationStockReturnReason;
  reason: string | null;
}

/** «مرتجع صرف», a form that nothing counts (phase-6 §8): a posted return's alone. */
export interface AdministrationStockReturnPaperDto {
  number: string | null;
  /** The Cairo date its number was taken on, YYYY-MM-DD. */
  businessDate: string | null;
  stockIssueNumber: string;
  /** The department that had asked for the goods, as the issue names it. */
  departmentName: LocalizedString | null;
  warehouse: AdministrationStockPaperStoreDto;
  /** Who brought the goods back, and signs it. */
  returnedByName: string;
  lines: AdministrationStockReturnPaperLineDto[];
  notes: string | null;
  /** Who signs for the store, as they were called when it was posted; null prints a blank line. */
  keeperName: string | null;
  postedByName: string | null;
}

/** What a return of one posted issue starts from (phase-6 §4.1). */
export const AdministrationIssueReturnableLinesQuerySchema = z
  .object({ stockIssueId: objectId() })
  .strict();
export type AdministrationIssueReturnableLinesQuery = z.infer<
  typeof AdministrationIssueReturnableLinesQuerySchema
>;

/** A line of the issue of which something may still come back. */
export interface AdministrationIssueReturnableLineDto {
  issueLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitId: string;
  unitName: LocalizedString | null;
  issuedQty: number;
  returnedQty: number;
  /** The first less the second. A draft return holds none of it. */
  returnableQty: number;
}

/** What may still come back of a posted issue; no line once all of it did. */
export interface AdministrationIssueReturnableLinesDto {
  stockIssueId: string;
  stockIssueNumber: string;
  departmentName: LocalizedString | null;
  warehouse: AdministrationStockDocumentWarehouseDto;
  /** Whom the returner's box starts with: who received the goods, who may have left since. */
  recipient: { employeeId: string; name: string };
  lines: AdministrationIssueReturnableLineDto[];
}
