// IT module contracts (docs/12-planning/it-module-design.md, FROZEN v1.2) — slices IT-1…IT-3:
// catalog items, vendors, the asset register with server-allocated codes, QR labels, the custody
// lifecycle (assign / return / transfer / dispose) with its append-only history, and the help desk
// (priorities carrying their SLA targets, tickets, and one stream that is both history and
// conversation). Maintenance, software and dashboards arrive in IT-4…IT-6 by extending this file,
// never by adding a second one.
//
// Asset `status` is deliberately absent from every write schema: it is derived from operations
// (FR-2) and no endpoint sets it. In IT-1 the only operation is registration, so every asset is
// `inStock` — the full vocabulary is declared now so IT-2 extends behaviour, not shapes.
import { z } from 'zod';
import {
  integer,
  utf16Max,
  validBeforeTransform,
  zod3CoercedNumber,
  zod3Number,
  zod3Record,
} from '../common/zod-compat.js';
import { cairoYmd, isYmd } from '../common/cairo-date.js';
import { LocalizedStringSchema } from '../common/localized.js';
import {
  PaginationQuerySchema,
  PhoneNumberSchema,
  asciiDigits,
  booleanQuery,
  listQuery,
  nameListQuery,
  objectId,
} from '../common/index.js';

// ── Simple catalogs (design §2.4 — one collection, kind-discriminated) ──────

// `consumableType` — the consumables' types («حبارات», «كابلات», «محولات» …, FR-20): localized names
// the IT team edits, exactly what this collection already is for the asset categories.
export const IT_CATALOG_KINDS = ['assetCategory', 'ticketCategory', 'consumableType'] as const;
export const ItCatalogKindSchema = z.enum(IT_CATALOG_KINDS);
export type ItCatalogKind = z.infer<typeof ItCatalogKindSchema>;

export interface ItCatalogItemDto {
  id: string;
  kind: ItCatalogKind;
  code: string | null;
  name: { ar: string; en: string };
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  /**
   * `consumableType` only — «يتطلب عداد الطباعة»: an item of this type is issued onto a printer, one
   * cartridge a line, with that printer's counter reading (design §2.11 «عداد الطابعة»). Ticked on
   * «حبارات» (`ink`). False on every other row, and on a row written before the flag existed.
   */
  requiresCounterReading: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const CreateItCatalogItemSchema = z
  .object({
    kind: ItCatalogKindSchema,
    code: z.string().trim().min(1).check(utf16Max(30)).optional(),
    name: LocalizedStringSchema,
    description: z.string().trim().check(utf16Max(500)).optional(),
    sortOrder: zod3Number().check(integer()).min(0).default(0),
    requiresCounterReading: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.requiresCounterReading && value.kind !== 'consumableType') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requiresCounterReading'],
        message: 'only a consumableType takes the printer counter',
      });
    }
  });
export type CreateItCatalogItem = z.infer<typeof CreateItCatalogItemSchema>;

/**
 * The kind is not sent on an update, so ticking `requiresCounterReading` on a row that is not a
 * `consumableType` is the SERVER's refusal (422), not the schema's. Unticking is always allowed.
 */
export const UpdateItCatalogItemSchema = z
  .object({
    code: z.string().trim().min(1).check(utf16Max(30)).nullable().optional(),
    name: LocalizedStringSchema.optional(),
    description: z.string().trim().check(utf16Max(500)).nullable().optional(),
    sortOrder: zod3Number().check(integer()).min(0).optional(),
    isActive: z.boolean().optional(),
    requiresCounterReading: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItCatalogItem = z.infer<typeof UpdateItCatalogItemSchema>;

export const ListItCatalogQuerySchema = PaginationQuerySchema.extend({
  kind: ItCatalogKindSchema.optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListItCatalogQuery = z.infer<typeof ListItCatalogQuerySchema>;

// ── Places — «المواقع» (per branch, 2026-11-19) ─────────────────────────────
//
// Where a department keeps what it holds — «غرفة السيرفرات», «غرفة الكاميرات» — one list PER BRANCH
// on the catalogs page (`/it/locations`). Its own collection, not a catalog kind: the catalog is
// org-wide with one name per kind, and a place is a branch's (two branches may each have «غرفة
// السيرفرات»). Managed under `itCatalog.manage` within the caller's branch reach. A place never
// changes branch — a new one is made — and is retired (`isActive: false`), never deleted: retiring
// is refused (409) while assets are held there, and a retired place still names the rows written
// with it.

export interface ItLocationDto {
  id: string;
  /** The branch the place is in — the scope it is read and written under. Never changes. */
  branchId: string;
  /** Unique by its Arabic name within the branch. */
  name: { ar: string; en: string };
  code: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  /**
   * «في عهدته الآن» — the assets held at this place right now (OPEN department intervals), counted
   * within the reader's `itAsset.view`; null when the reader does not hold it.
   */
  heldAssets: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A picker's row — names only, readable on any IT read grant (as the department options). */
export interface ItLocationOptionDto {
  id: string;
  branchId: string;
  name: { ar: string; en: string };
  isActive: boolean;
}

const locationCore = {
  name: LocalizedStringSchema,
  code: z.string().trim().min(1).check(utf16Max(30)).optional(),
  description: z.string().trim().check(utf16Max(500)).optional(),
  sortOrder: zod3Number().check(integer()).min(0).default(0),
};

/** A new place, in a branch the caller's `itCatalog.manage` reaches (the server's 403). */
export const CreateItLocationSchema = z.object({ branchId: objectId(), ...locationCore }).strict();
export type CreateItLocation = z.infer<typeof CreateItLocationSchema>;

/** No `branchId`: a place does not move to another branch. `isActive: false` retires it. */
export const UpdateItLocationSchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    code: locationCore.code.nullable().optional(),
    description: locationCore.description.nullable().optional(),
    sortOrder: zod3Number().check(integer()).min(0).optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItLocation = z.infer<typeof UpdateItLocationSchema>;

/** The catalogs page's tab: by branch, by status, by name or code. */
export const ListItLocationsQuerySchema = PaginationQuerySchema.extend({
  branchId: objectId().optional(),
  isActive: booleanQuery().optional(),
  /** The Arabic or English name, or the code. */
  search: z.string().trim().check(utf16Max(200)).optional(),
}).strict();
export type ListItLocationsQuery = z.infer<typeof ListItLocationsQuerySchema>;

/**
 * `GET /it/locations/options` — every branch's places, or one branch's; the active ones unless
 * `includeInactive` (to name the place of an old row).
 */
export const ItLocationOptionsQuerySchema = z
  .object({
    branchId: objectId().optional(),
    includeInactive: booleanQuery().optional(),
  })
  .strict();
export type ItLocationOptionsQuery = z.infer<typeof ItLocationOptionsQuerySchema>;

// ── Vendors (design §2.9 — IT-owned until Procurement exists, §13-Q6) ───────

export const ItVendorContactSchema = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(120)),
    role: z.string().trim().check(utf16Max(120)).optional(),
    phone: z.string().trim().check(utf16Max(30)).optional(),
    email: z.string().trim().email().check(utf16Max(200)).optional(),
  })
  .strict();
export type ItVendorContact = z.infer<typeof ItVendorContactSchema>;

export interface ItVendorContactDto {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

export interface ItVendorDto {
  id: string;
  name: string;
  code: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  services: string | null;
  contacts: ItVendorContactDto[];
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Contacts are embedded — bounded by business reality (design §2.9), not a growth collection. */
const vendorCore = {
  name: z.string().trim().min(1).check(utf16Max(200)),
  code: z.string().trim().min(1).check(utf16Max(30)).optional(),
  phone: z.string().trim().check(utf16Max(30)).optional(),
  email: z.string().trim().email().check(utf16Max(200)).optional(),
  address: z.string().trim().check(utf16Max(500)).optional(),
  services: z.string().trim().check(utf16Max(500)).optional(),
  contacts: z.array(ItVendorContactSchema).max(20).default([]),
};

export const CreateItVendorSchema = z.object(vendorCore).strict();
export type CreateItVendor = z.infer<typeof CreateItVendorSchema>;

export const UpdateItVendorSchema = z
  .object({
    name: vendorCore.name.optional(),
    code: vendorCore.code.nullable().optional(),
    phone: vendorCore.phone.nullable().optional(),
    email: vendorCore.email.nullable().optional(),
    address: vendorCore.address.nullable().optional(),
    services: vendorCore.services.nullable().optional(),
    contacts: z.array(ItVendorContactSchema).max(20).optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItVendor = z.infer<typeof UpdateItVendorSchema>;

/** `search` from day one — vendors are a growth catalog and pickers search them (ADR-019 rule 5). */
export const ListItVendorsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListItVendorsQuery = z.infer<typeof ListItVendorsQuerySchema>;

// ── Assets (design §2.2) ────────────────────────────────────────────────────

export const IT_ASSET_STATUSES = ['inStock', 'assigned', 'underMaintenance', 'disposed'] as const;
export const ItAssetStatusSchema = z.enum(IT_ASSET_STATUSES);
export type ItAssetStatus = z.infer<typeof ItAssetStatusSchema>;

export interface ItAssetPurchaseDto {
  date: string | null;
  cost: number | null;
  vendorId: string | null;
  invoiceRef: string | null;
}

export interface ItAssetWarrantyDto {
  vendorId: string | null;
  start: string;
  end: string;
  terms: string | null;
}

/** Disposal is set once and terminal (design §2.2, FR-4). */
export const IT_DISPOSAL_METHODS = [
  'sold',
  'scrapped',
  'donated',
  'lost',
  'returnedToVendor',
] as const;
export const ItDisposalMethodSchema = z.enum(IT_DISPOSAL_METHODS);
export type ItDisposalMethod = z.infer<typeof ItDisposalMethodSchema>;

export interface ItAssetDisposalDto {
  at: string;
  method: ItDisposalMethod;
  reason: string;
  notes: string | null;
}

export interface ItAssetDto {
  id: string;
  assetCode: string;
  name: string;
  description: string | null;
  categoryId: string;
  status: ItAssetStatus;
  serialNumber: string | null;
  model: string | null;
  manufacturer: string | null;
  externalTag: string | null;
  branchId: string;
  location: string | null;
  purchase: ItAssetPurchaseDto | null;
  warranty: ItAssetWarrantyDto | null;
  /**
   * Denormalized head of the OPEN custody interval, `null` when the asset is not out (design
   * §2.2). A read convenience only — `it_asset_assignments` is the truth, and "at most one open
   * per asset" is a partial unique index rather than a convention (ADR-021).
   *
   * Added in IT-2. Additive to the IT-1 DTO: no existing field changed shape or meaning.
   */
  currentAssignmentId: string | null;
  /** Set once, terminal (FR-4). `null` until the asset is disposed. */
  disposal: ItAssetDisposalDto | null;
  notes: string | null;
  /** The device's specifications — the table its custody acknowledgment prints. */
  specs: ItAssetSpecsDto | null;
  /** What is handed over with it («مشتملاته» — a charger, a bag…), one item per entry. */
  accessories: string[];
  /**
   * Who holds it right now — «لو متسلم اسم الشخص اللى متسلمله الحاجة». The OPEN custody
   * interval's holder — an employee, or a department at a place — read at response time through
   * the platform directory like every holder label IT prints; null while nobody holds it (or the
   * interval cannot be read).
   */
  holder: ItAssetHolderDto | null;
  /**
   * A maintenance order on it is open or in progress — its status alone does not say so (an
   * `open` order, the preventive sweep's among them, leaves it `inStock`). Custody and the move
   * to another branch refuse such an asset, so the screen says so before it is asked.
   */
  hasActiveMaintenance: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ── Custody holders: an employee, or a department at a place (2026-11-19) ────
//
// «عند تسليم الأصول والمستهلكات يكون فى إمكانية إنى مأسلمش لموظف ولكن أعينها فى مكان بس تبقى على
// عهده الإدارة .. زى السيرفرات والكاميرات والسويتشات». A server, a camera or a switch is held by a
// DEPARTMENT (any active department, in any branch), kept at a PLACE of the branch's «المواقع» list
// (`/it/locations`), and signed for by the department's RESPONSIBLE PERSON — a current employee
// chosen at the hand-over. The holder is the department, never the signer: the signer's own
// custody, the leavers' panels and the «already held» checks all stay personal custody. An asset
// interval, a receipt or a movement written before this reads `employee`.

export const IT_ASSET_HOLDER_KINDS = ['employee', 'department'] as const;
export const ItAssetHolderKindSchema = z.enum(IT_ASSET_HOLDER_KINDS);
export type ItAssetHolderKind = z.infer<typeof ItAssetHolderKindSchema>;

/**
 * «في عهدة إدارة … — الموقع …»: the department that holds it, the place it is kept at, and who
 * signs for the department. The place must be in the asset's branch (the store's, for
 * consumables) and every id must name an ACTIVE row — the SERVER's refusals (422 on
 * `department.departmentId`, `department.locationId` or `department.responsibleEmployeeId`), since
 * the contract sees ids only.
 */
export const ItCustodianDepartmentInputSchema = z
  .object({
    departmentId: objectId(),
    locationId: objectId(),
    responsibleEmployeeId: objectId(),
  })
  .strict();
export type ItCustodianDepartmentInput = z.infer<typeof ItCustodianDepartmentInputSchema>;

/**
 * The department and the place a paper (a receipt, a memo) was written for — a snapshot, like the
 * rest of the paper. The signer is the paper's own `employeeId` and its name fields.
 */
export interface ItCustodianDepartmentDto {
  departmentId: string;
  /** Null when the department could not be read when the paper was written. */
  departmentName: { ar: string; en: string } | null;
  locationId: string;
  locationName: { ar: string; en: string } | null;
}

/**
 * Exactly one holder on a hand-over: an employee (`employeeId`) or a department (`department`).
 * Additive — a body naming only `employeeId` is what it always was.
 */
const refineOneHolder = (
  value: { employeeId?: string | undefined; department?: ItCustodianDepartmentInput | undefined },
  ctx: z.RefinementCtx,
  message: string,
): void => {
  if ((value.employeeId === undefined) === (value.department === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['employeeId'], message });
  }
};

const HAND_OVER_ONE_HOLDER = 'a hand-over names an employee or a department — exactly one';

/**
 * The holder an asset row names: the open interval's holder and when it was received. Flat, as a
 * mobile line's (`ItMobileLineHolderDto`): the fields of the other kind are null. Every label is
 * read at response time and is null when it cannot be read — the screen falls back to the id.
 */
export interface ItAssetHolderDto {
  /** `employee` on every interval written before department custody. */
  kind: ItAssetHolderKind;
  /** The employee who holds it; null for a department. */
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  /** The department that holds it, and the place it is kept at; null for an employee. */
  departmentId: string | null;
  departmentName: { ar: string; en: string } | null;
  locationId: string | null;
  locationName: { ar: string; en: string } | null;
  /** Who signed for the department; null for an employee. */
  responsibleEmployeeId: string | null;
  responsibleEmployeeCode: string | null;
  responsibleEmployeeName: string | null;
  assignedAt: string;
}

// ── The device's specifications (the custody acknowledgment's table, FR-18) ──
//
// «إقرار استلام»: «بأنني قد استلمت جهاز لاب توب برقم مسلسل … ومواصفاته كالتالي:» and a table of
// Component / Details grouped System · Storage · Graphics · Network — the IT department's own form.
// The fields are the form's rows, so what is typed on the asset is what the paper prints; the
// form's «Manufacturer / Model» row is the asset's own manufacturer and model fields.

/** One value per row of the form's table; a row left empty is left off the paper. */
const specValue = z.string().trim().min(1).check(utf16Max(200));

export const ItAssetSpecsSchema = z
  .object({
    processor: specValue.optional(),
    memory: specValue.optional(),
    systemType: specValue.optional(),
    storage: specValue.optional(),
    mediaDrive: specValue.optional(),
    displayAdapter: specValue.optional(),
    graphicsMemory: specValue.optional(),
    /** A device may have several network adapters — one row each. */
    networkAdapters: z.array(specValue).max(6).optional(),
  })
  .strict();
export type ItAssetSpecs = z.infer<typeof ItAssetSpecsSchema>;

export interface ItAssetSpecsDto {
  processor: string | null;
  memory: string | null;
  systemType: string | null;
  storage: string | null;
  mediaDrive: string | null;
  displayAdapter: string | null;
  graphicsMemory: string | null;
  networkAdapters: string[];
}

/** The keys of the table's single-value rows. */
export type ItAssetSpecKey = Exclude<keyof ItAssetSpecsDto, 'networkAdapters'>;

/**
 * The table as the form lays it out: its groups, in order, and each group's rows with the form's
 * own English labels. `manufacturerModel` is the asset's manufacturer and model; `networkAdapters`
 * prints one row per adapter. Shared by the asset form and the printed paper so the two cannot
 * drift apart.
 */
export const IT_ASSET_SPEC_TABLE: readonly {
  group: string | null;
  rows: readonly {
    key: ItAssetSpecKey | 'manufacturerModel' | 'networkAdapters';
    label: string;
  }[];
}[] = [
  { group: null, rows: [{ key: 'processor', label: 'Processor' }] },
  {
    group: 'System',
    rows: [
      { key: 'manufacturerModel', label: 'Manufacturer / Model' },
      { key: 'memory', label: 'Total amount of system memory' },
      { key: 'systemType', label: 'System type' },
    ],
  },
  {
    group: 'Storage',
    rows: [
      { key: 'storage', label: 'Total size of hard disk(s)' },
      { key: 'mediaDrive', label: 'Media drive' },
    ],
  },
  {
    group: 'Graphics',
    rows: [
      { key: 'displayAdapter', label: 'Display adapter type' },
      { key: 'graphicsMemory', label: 'Total available graphics memory' },
    ],
  },
  { group: 'Network', rows: [{ key: 'networkAdapters', label: 'Network Adapter' }] },
];

/** «مشتملاته» — what is handed over with the device, one item per entry. */
export const ItAssetAccessoriesSchema = z
  .array(z.string().trim().min(1).check(utf16Max(200)))
  .max(20);

export const ItAssetPurchaseSchema = z
  .object({
    date: z.coerce.date().optional(),
    cost: zod3Number().nonnegative().optional(),
    vendorId: objectId().optional(),
    invoiceRef: z.string().trim().check(utf16Max(100)).optional(),
  })
  .strict();
export type ItAssetPurchase = z.infer<typeof ItAssetPurchaseSchema>;

export const ItAssetWarrantySchema = z
  .object({
    vendorId: objectId().optional(),
    start: z.coerce.date(),
    end: z.coerce.date(),
    terms: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.end.getTime() < value.start.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: 'warranty end must not precede its start',
      });
    }
  });
export type ItAssetWarranty = z.infer<typeof ItAssetWarrantySchema>;

/** `assetCode` is server-allocated (design §2.1) — it is not accepted on any write. */
const assetCore = {
  name: z.string().trim().min(1).check(utf16Max(200)),
  description: z.string().trim().check(utf16Max(1000)).optional(),
  categoryId: objectId(),
  serialNumber: z.string().trim().min(1).check(utf16Max(120)).optional(),
  model: z.string().trim().check(utf16Max(120)).optional(),
  manufacturer: z.string().trim().check(utf16Max(120)).optional(),
  /** A pre-existing printed tag/barcode number — legacy labels keep working (design §2.2). */
  externalTag: z.string().trim().min(1).check(utf16Max(120)).optional(),
  branchId: objectId(),
  /**
   * «وصف المكان» — free text, kept as it was. The place a department holds a device at is the
   * custody interval's `locationId` (the «المواقع» list), not this.
   */
  location: z.string().trim().check(utf16Max(200)).optional(),
  purchase: ItAssetPurchaseSchema.optional(),
  warranty: ItAssetWarrantySchema.optional(),
  notes: z.string().trim().check(utf16Max(2000)).optional(),
  specs: ItAssetSpecsSchema.optional(),
  accessories: ItAssetAccessoriesSchema.optional(),
};

export const CreateItAssetSchema = z.object(assetCore).strict();
export type CreateItAsset = z.infer<typeof CreateItAssetSchema>;

export const UpdateItAssetSchema = z
  .object({
    name: assetCore.name.optional(),
    description: assetCore.description.nullable().optional(),
    categoryId: objectId().optional(),
    serialNumber: assetCore.serialNumber.nullable().optional(),
    model: assetCore.model.nullable().optional(),
    manufacturer: assetCore.manufacturer.nullable().optional(),
    externalTag: assetCore.externalTag.nullable().optional(),
    location: assetCore.location.nullable().optional(),
    purchase: ItAssetPurchaseSchema.nullable().optional(),
    warranty: ItAssetWarrantySchema.nullable().optional(),
    notes: assetCore.notes.nullable().optional(),
    /** The whole table, replaced — `null` clears it. */
    specs: ItAssetSpecsSchema.nullable().optional(),
    /** The whole list, replaced — `[]` clears it. */
    accessories: ItAssetAccessoriesSchema.optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItAsset = z.infer<typeof UpdateItAssetSchema>;

export const ListItAssetsQuerySchema = PaginationQuerySchema.extend({
  /** Matches assetCode, name, serialNumber and externalTag — the strings an operator has. */
  search: z.string().trim().check(utf16Max(200)).optional(),
  /**
   * «الفئات» — one or more categories (`?categoryId=a,b`; a single id still parses): an asset in
   * any of them.
   */
  categoryId: listQuery(objectId()),
  status: ItAssetStatusSchema.optional(),
  branchId: objectId().optional(),
  /** The assets this employee holds right now — an OPEN custody interval, not a past one. */
  holderEmployeeId: objectId().optional(),
  /**
   * «جهة الاستلام» — the assets held right now by an employee, or by a department. Like every
   * holder filter, it means the OPEN interval; it intersects with the others.
   */
  holderKind: ItAssetHolderKindSchema.optional(),
  /** «الإدارة» — the assets this department holds right now (an OPEN interval). */
  holderDepartmentId: objectId().optional(),
  /**
   * «الموقع» — the assets held at this place right now (an OPEN interval) — «إيه اللي في غرفة
   * السيرفرات». Not the free-text `location` («وصف المكان»).
   */
  locationId: objectId().optional(),
  /**
   * «الاسم» — one or more of the register's own names (`GET /it/assets/names`), each matched
   * EXACTLY, so a pick means every asset by that name. A name may hold a comma, so the list is a
   * name list (`joinNameList`), never a plain comma-split one.
   */
  name: nameListQuery(),
  /**
   * The assets whose warranty ends within this many days from today (ended ones excluded) — the
   * dashboard's «ضمان ينتهي خلال ٣٠ يومًا» opened as a list.
   */
  warrantyEndsWithinDays: zod3CoercedNumber().check(integer()).min(1).max(365).optional(),
}).strict();
export type ListItAssetsQuery = z.infer<typeof ListItAssetsQuerySchema>;

/**
 * The register's distinct asset names, for the name filter («Drop Down مع قابليه للكتابة»): every
 * name the reader's scope holds, sorted — a list typed into, not a page.
 */
export interface ItAssetNamesDto {
  names: string[];
  /**
   * The register holds more names than the list carries (it is capped). A name missing from a
   * truncated list may still exist, so nothing may be dropped for being absent from it.
   */
  truncated: boolean;
}

/**
 * The name filter's options follow the category filter («والبيانات اللى فى فلتر الفئات هي نفسها
 * تتفلتر بناء على الفئات»): with categories chosen, only the names of assets in them.
 */
export const ListItAssetNamesQuerySchema = z.object({ categoryId: listQuery(objectId()) }).strict();
export type ListItAssetNamesQuery = z.infer<typeof ListItAssetNamesQuerySchema>;

/**
 * Label sheet request (design §4.2). Bounded: a print batch, not a bulk read — the sheet grows in
 * pages, the request does not grow past the bound.
 */
export const ItAssetLabelsSchema = z
  .object({ assetIds: z.array(objectId()).min(1).max(100) })
  .strict();
export type ItAssetLabels = z.infer<typeof ItAssetLabelsSchema>;

// ── Custody: assignments (design §2.5) ──────────────────────────────────────

export interface ItAssetAssignmentDto {
  id: string;
  assetId: string;
  /** Who holds the asset over this interval — `employee` on every interval before 2026-11-19. */
  holderKind: ItAssetHolderKind;
  /** The employee holder; null for a department interval. */
  assignedToEmployeeId: string | null;
  /**
   * The holder's code and name, read through the platform directory at RESPONSE time (IT-6).
   *
   * Not denormalized onto the row: a custody interval is a record of who held the asset, and a
   * corrected name must correct everywhere rather than leave the old spelling frozen on an
   * interval. Both are `null` when the employee cannot be read — a deployment with no HR source,
   * or a record that has since gone — and the screen then falls back to the id it already had.
   * A figure nobody can verify is better shown as a reference than as a guess.
   */
  assignedToEmployeeCode: string | null;
  assignedToEmployeeName: string | null;
  /**
   * A department interval: the department, the place it is kept at, and who signed for it — all
   * null for an employee. Labelled at response time under the same rule as the employee's (never
   * denormalized onto the interval); a name is null when it cannot be read.
   */
  departmentId: string | null;
  departmentName: { ar: string; en: string } | null;
  locationId: string | null;
  locationName: { ar: string; en: string } | null;
  responsibleEmployeeId: string | null;
  responsibleEmployeeCode: string | null;
  responsibleEmployeeName: string | null;
  /**
   * WHAT was received — the register's own subject, which it did not name until IT-6.
   *
   * The table listed when, who and where and never what, so the asset could only be reached by
   * navigating away from the row. Read at response time through the caller's own scope, so a
   * branch reader cannot print another branch's labels; null when the asset cannot be read, and
   * `assetId` is still there to navigate by.
   */
  assetCode: string | null;
  assetName: string | null;
  /**
   * The asset's serial — «تزود سيريال الأصول لما أعمل Extract». Read with the code and the name,
   * under the same scope; null when the asset has none or cannot be read.
   */
  assetSerialNumber: string | null;
  assignedByUserId: string | null;
  assignedAt: string;
  conditionOnIssue: string | null;
  expectedReturnAt: string | null;
  /** `null` while the interval is OPEN — the field that closes it (design §6). */
  returnedAt: string | null;
  returnedToUserId: string | null;
  conditionOnReturn: string | null;
  notes: string | null;
  /** The asset's branch when the interval opened — denormalized so the register filters on it. */
  branchId: string;
  /**
   * The custody receipt (إيصال استلام) this interval was handed over on — null for an interval
   * opened before receipts existed, which the screen offers to issue one for (FR-18).
   */
  receiptId: string | null;
  /** Whether that receipt's signed copy has been uploaded; null when there is no receipt. */
  receiptSigned: boolean | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The four custody actions are NAMED (design §4.3) — never a generic PATCH — because each is a
 * distinct business act with its own guard, its own event and its own audit action. A PATCH that
 * happened to set `assignedToEmployeeId` would be none of those things.
 *
 * None of them carries a `version`: a custody action is not an edit of a record the caller is
 * holding, it is a transition of the ASSET, and its precondition is the asset's own state (in
 * stock / out / disposed) which the server checks inside the transaction. Optimistic locking
 * guards the registry edit form; the state machine guards these.
 */
export const AssignItAssetSchema = z
  .object({
    /** The holder: an employee, or a department at a place — exactly one. */
    employeeId: objectId().optional(),
    department: ItCustodianDepartmentInputSchema.optional(),
    assignedAt: z.coerce.date().optional(),
    conditionOnIssue: z.string().trim().check(utf16Max(500)).optional(),
    expectedReturnAt: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    refineOneHolder(value, ctx, HAND_OVER_ONE_HOLDER);
    if (
      value.expectedReturnAt !== undefined &&
      value.assignedAt !== undefined &&
      value.expectedReturnAt.getTime() < value.assignedAt.getTime()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expectedReturnAt'],
        message: 'the expected return cannot precede the assignment',
      });
    }
  });
export type AssignItAsset = z.infer<typeof AssignItAssetSchema>;

export const ReturnItAssetSchema = z
  .object({
    returnedAt: z.coerce.date().optional(),
    conditionOnReturn: z.string().trim().check(utf16Max(500)).optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type ReturnItAsset = z.infer<typeof ReturnItAssetSchema>;

/**
 * Transfer moves custody in ONE fact (design §2.5): person→person, branch→branch, or both. It is
 * never expressed as return + assign, because the history must show intent rather than mechanics.
 * At least one destination is required — a transfer to nowhere is not a transfer.
 *
 * The new holder is an employee (`toEmployeeId`) or a department at a place (`toDepartment`), never
 * both. A change of the department, the place or the responsible person is a new holder — a room
 * change and a re-signing after the responsible person left are transfers too. The SERVER refuses
 * moving a department-held asset to another branch without a new holder: a place does not travel.
 */
export const TransferItAssetSchema = z
  .object({
    toEmployeeId: objectId().optional(),
    toDepartment: ItCustodianDepartmentInputSchema.optional(),
    toBranchId: objectId().optional(),
    at: z.coerce.date().optional(),
    conditionOnReturn: z.string().trim().check(utf16Max(500)).optional(),
    conditionOnIssue: z.string().trim().check(utf16Max(500)).optional(),
    expectedReturnAt: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
    /**
     * A transfer to a NEW holder is a hand-over on its own receipt (FR-18): the number printed on
     * that paper. Ignored when the holder does not change.
     */
    formNumber: zod3Number().check(integer()).positive().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.toEmployeeId !== undefined && value.toDepartment !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toEmployeeId'],
        message: 'a transfer names one new holder — an employee or a department, not both',
      });
    }
    if (
      value.toEmployeeId === undefined &&
      value.toDepartment === undefined &&
      value.toBranchId === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toEmployeeId'],
        message: 'a transfer needs a new holder (employee or department), a new branch, or both',
      });
    }
  });
export type TransferItAsset = z.infer<typeof TransferItAssetSchema>;

/** Disposal is terminal and set once (FR-4); `reason` is required because it is the record. */
export const DisposeItAssetSchema = z
  .object({
    method: ItDisposalMethodSchema,
    reason: z.string().trim().min(1).check(utf16Max(500)),
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type DisposeItAsset = z.infer<typeof DisposeItAssetSchema>;

// «عايز إمكانية نقل أصل أو مستهلك إلى فرع تاني» (2026-11-11): several assets at once, at once — no
// paper, the history is the record («لا، السجل كفاية»). An asset in stock simply changes branch; one
// held by an employee moves WITH its custody («ينتقل مع عهدته») — exactly the custody transfer to a
// new branch in the same hands. One in maintenance or disposed is not moved.

/** A move is a few shelves' worth, not the register: the screen's page, at most. */
export const IT_ASSET_MOVE_MAX = 100;

/** «نقل إلى فرع» — every asset named, to ONE branch, in one transaction: all of them or none. */
export const MoveItAssetsToBranchSchema = z
  .object({
    assetIds: z.array(objectId()).min(1).max(IT_ASSET_MOVE_MAX),
    toBranchId: objectId(),
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.assetIds.forEach((id, index) => {
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['assetIds', index],
          message: 'an asset is named twice',
        });
      }
      seen.add(id);
    });
  });
export type MoveItAssetsToBranch = z.infer<typeof MoveItAssetsToBranchSchema>;

/** What a move did, asset by asset — in the order the request named them. */
export interface ItAssetBranchMoveDto {
  assetId: string;
  assetCode: string;
  fromBranchId: string;
  toBranchId: string;
  /** The employee who still holds it, when it moved with its custody; null for one in stock. */
  holderEmployeeId: string | null;
}

export interface ItAssetsBranchMoveResultDto {
  toBranchId: string;
  moved: ItAssetBranchMoveDto[];
}

// ── Assets: bulk upload («رفع جماعي») ───────────────────────────────────────
//
// «في الأصول عايز زرار Bulk Upload للأصول بنفس شكل عهدة الأفرع ويكون فى Preview الأول للى هيتضاف
// ويوضح لو فى تكرار أو تضارب مع بيانات موجوده» (2026-11-16). The sheet is the branches' custody
// sheet («عهدة الأفرع», reviewed into the 2026-11 go-live): one branch per file, chosen on the
// screen (the sheet's name «عهدة فرع X» suggests it). Every line is decided against the live
// register exactly as that go-live decided its own — a device it does not hold is registered in
// stock, one it holds gets only what it lacks («أكمّل الناقص بس»), one in stock in another branch
// moves to the chosen one («يتنقل لفرع الملف»), one somebody holds elsewhere stays — and nothing is
// written until the preview has been seen and confirmed, line by line.

/** A file is one branch's register page, not the whole register. */
export const IT_ASSET_IMPORT_MAX_ROWS = 500;
export const IT_ASSET_IMPORT_MAX_MB = 5;

/**
 * The sheet's header row, column A onward — the branches' custody sheets', word for word. The
 * accessories take two columns (L and M), the header naming the first only.
 */
export const IT_ASSET_IMPORT_COLUMNS = [
  'النوع',
  'اسم الصنف',
  'سيريال (Serial)',
  'الشركة المُصنعة',
  'الموديل',
  'الملصق المطبوع (Tag)',
  'المعالج',
  'إجمالي ذاكرة النظام',
  'نوع النظام',
  'إجمالي سعة الأقراص الصلبة',
  'كارت الشاشة',
  'المشتملات',
] as const;

/** What a line comes to — one of these, decided against the live register. */
export const IT_ASSET_IMPORT_DECISIONS = [
  /** Not on the register: registered in the chosen branch, in stock. */
  'new',
  /** On the register in the chosen branch: what it lacks is filled. */
  'fill',
  /** On the register in stock in another branch: moved to the chosen one (and filled). */
  'move',
  /** On the register in the chosen branch with nothing to fill: left as it is. */
  'complete',
  /** On the register, held (or in maintenance) in another branch: not moved; filled if it lacks. */
  'heldElsewhere',
  /** On the register where the caller may not write — reported, never touched. */
  'outOfScope',
  /** Its serial or tag is an earlier line's: the first line wins. */
  'duplicateInFile',
  /** Two devices or more answer to its identifiers: neither is guessed at. */
  'ambiguous',
  /** Neither serial nor tag («لو مفيش تاجات فخلاص متضيفهمش»). */
  'noIdentifier',
  /** A new line whose «النوع» has no category yet — one is chosen on the screen. */
  'unknownKind',
  /** A cell the line cannot be written with (no name, a value too long …) — `message` says which. */
  'invalid',
] as const;
export const ItAssetImportDecisionSchema = z.enum(IT_ASSET_IMPORT_DECISIONS);
export type ItAssetImportDecision = z.infer<typeof ItAssetImportDecisionSchema>;

/** Doubts that leave a line OFF by default (the reviewer may still tick it). */
export const IT_ASSET_IMPORT_WARNINGS = [
  /** A new line one or two characters off a device of the chosen branch the file does not list. */
  'nearSerial',
  /** Its only label is a maker's product number (HP's «…AV»), not a serial. */
  'productNumber',
] as const;
export const ItAssetImportWarningSchema = z.enum(IT_ASSET_IMPORT_WARNINGS);
export type ItAssetImportWarning = z.infer<typeof ItAssetImportWarningSchema>;

/**
 * The text fields of the upload (multipart, beside the file `file`). Without `apply` it is a
 * preview: nothing is written. With `apply`, the same file again, the preview's two hashes and the
 * lines kept — refused if the file or the plan changed since (somebody registered a device in
 * between): the reviewer confirms what they saw, never something else.
 */
export const ItAssetImportFieldsSchema = z
  .object({
    /** The branch the file is for; omitted on a first preview, the sheet's name suggests it. */
    branchId: objectId().optional(),
    /** JSON `{ "<النوع>": "<categoryId>" }` — the category each kind is filed under. */
    kindCategories: z.string().check(utf16Max(20_000)).optional(),
    apply: z
      .string()
      .optional()
      .check(validBeforeTransform())
      .transform((v) => v === 'true'),
    fileSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    planHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    /** JSON `number[]` — the sheet rows to write. */
    rows: z.string().check(utf16Max(10_000)).optional(),
  })
  .strict()
  .superRefine((fields, ctx) => {
    if (!fields.apply) return;
    for (const path of ['branchId', 'fileSha256', 'planHash', 'rows'] as const) {
      if (fields[path] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [path],
          message: `${path} is required to apply`,
        });
      }
    }
  });
export type ItAssetImportFields = z.infer<typeof ItAssetImportFieldsSchema>;

/** `kindCategories`, once parsed. */
export const ItAssetImportKindCategoriesSchema = zod3Record(
  z.string().trim().min(1).check(utf16Max(100)),
  objectId(),
);
/** `rows`, once parsed. */
export const ItAssetImportRowsSchema = z
  .array(zod3Number().check(integer()).min(2))
  .max(IT_ASSET_IMPORT_MAX_ROWS);

/** One line of the preview — what the sheet says and what would happen to it. */
export interface ItAssetImportRowDto {
  /** The sheet's row number (the header is row 1). */
  row: number;
  kind: string | null;
  name: string | null;
  serial: string | null;
  tag: string | null;
  manufacturer: string | null;
  model: string | null;
  decision: ItAssetImportDecision;
  warnings: ItAssetImportWarning[];
  /** The register's device it answers to — only one the caller may see. */
  asset: { id: string; assetCode: string; branchId: string; status: ItAssetStatus } | null;
  /** `new`: what it is registered with. */
  serialNumber: string | null;
  externalTag: string | null;
  categoryId: string | null;
  /** The fields filled (`specs.processor`, `accessories`, `externalTag`, `manufacturer`, `model`). */
  fills: string[];
  /** Values the register already has that the sheet disagrees with — kept. */
  kept: { field: string; register: string; sheet: string }[];
  /** `move` / `heldElsewhere`: the branch it is registered in. */
  fromBranchId: string | null;
  /** `duplicateInFile`: the earlier row that takes the device. */
  firstRow: number | null;
  /** `nearSerial`: the device it is close to. */
  near: { assetCode: string; serialNumber: string } | null;
  /** `invalid` / `outOfScope` / `ambiguous`: why, in a few words. */
  message: string | null;
  /** Whether it can be written at all, and whether it is ticked when the preview opens. */
  selectable: boolean;
  selected: boolean;
}

export interface ItAssetImportPreviewDto {
  fileSha256: string;
  /** The plan the rows describe — sent back with `apply` so the write is the plan that was seen. */
  planHash: string;
  sheetName: string;
  /** The branch planned for, and the one the sheet's name points to (null when none matches). */
  branchId: string;
  suggestedBranchId: string | null;
  /** Each «النوع» of the file, the category it is filed under (null until chosen), its lines. */
  kinds: { kind: string; categoryId: string | null; rows: number }[];
  rows: ItAssetImportRowDto[];
  counts: Record<ItAssetImportDecision, number>;
}

export interface ItAssetImportResultDto {
  created: number;
  filled: number;
  moved: number;
  /** Lines kept on the screen but written as nothing (complete, or decided otherwise). */
  unchanged: number;
  assets: {
    row: number;
    assetId: string;
    assetCode: string;
    action: 'created' | 'filled' | 'moved';
  }[];
}

/**
 * The branches the caller may move assets — or send consumables — to: every active branch the
 * action's own grant reaches (`itAsset.assign` at `GET /it/assets/move-targets`,
 * `itConsumable.assign` at `GET /it/consumables/transfer-targets`), judged by the server's own
 * rule, so the pickers never offer a branch the action would refuse (the account's `branchIds` are
 * the reach of ALL its grants, not this one).
 */
export interface ItMoveTargetsDto {
  branchIds: string[];
}

/** The custody register's receipt filter: the paper signed and filed, waiting, or none at all. */
export const IT_ASSIGNMENT_RECEIPT_STATES = ['signed', 'unsigned', 'none'] as const;
export const ItAssignmentReceiptStateSchema = z.enum(IT_ASSIGNMENT_RECEIPT_STATES);
export type ItAssignmentReceiptState = z.infer<typeof ItAssignmentReceiptStateSchema>;

export const ListItAssignmentsQuerySchema = PaginationQuerySchema.extend({
  /** `true` → only the open interval; `false` → only closed ones. Omitted → both. */
  open: booleanQuery().optional(),
  assetId: objectId().optional(),
  /** The employee holder — never who signed for a department (that is `responsibleEmployeeId`). */
  employeeId: objectId().optional(),
  branchId: objectId().optional(),
  /** «جهة الاستلام» — the intervals held by an employee, or by a department. */
  holderKind: ItAssetHolderKindSchema.optional(),
  /** The department intervals of this department. */
  departmentId: objectId().optional(),
  /** The department intervals at this place. */
  locationId: objectId().optional(),
  /**
   * The department intervals this person signed for — «عهد إدارات وقّع عليها» on their page. Not
   * their own custody, which is `employeeId`.
   */
  responsibleEmployeeId: objectId().optional(),
  // «زود الفلتر بتاع الجدول ببيانات الجدول» — a filter for each of the register's columns.
  /** The asset — its code, name or serial, matched as typed. */
  search: z.string().trim().check(utf16Max(200)).optional(),
  /** The asset's category — one or more (`?categoryId=a,b`; a single id still parses). */
  categoryId: listQuery(objectId()),
  /**
   * «الصنف» — one or more asset names, each matched exactly: the names the asset register's name
   * filter offers (`GET /it/assets/names`, narrowed by the categories chosen). A name list.
   */
  assetName: nameListQuery(),
  /** «تاريخ التسليم» from / to — either bound alone is a question too. */
  assignedFrom: z.coerce.date().optional(),
  assignedTo: z.coerce.date().optional(),
  /** «تاريخ الاسترجاع» from / to — only a closed interval has one. */
  returnedFrom: z.coerce.date().optional(),
  returnedTo: z.coerce.date().optional(),
  /** «موعد الإعادة» passed and the asset still out. */
  overdue: booleanQuery().optional(),
  /** «إيصال الاستلام» — signed, waiting for the signature, or none. */
  receipt: ItAssignmentReceiptStateSchema.optional(),
  /**
   * `true` → the intervals whose holder HR shows as having left (FR-13's «assets held by exited
   * employees», the dashboard's panel opened as a list); `false` → the others. EMPLOYEE custody
   * either way: a department interval is in neither answer (its responsible person leaving is
   * flagged in the audit, and the custody stands).
   */
  holderExited: booleanQuery().optional(),
}).strict();
export type ListItAssignmentsQuery = z.infer<typeof ListItAssignmentsQuerySchema>;

// ── Custody receipts — إيصال استلام (FR-18) ─────────────────────────────────
//
// «وأنا بسلم الموظف جهاز او أصل يكون فى طباعة إيصال الأول وبعد الطباعة يسلم الجهاز على السيستم ..
// ويكون فى إمكانية رفع صورة الإيصال مره أخري بعد توقيع الموظف (وإمكانية طباعة الإيصال بردو بعد
// التسليم)».
//
// The paper is the IT department's «إقرار استلام» (EGYCASH | IT Dept.): «أقر أنا / … بوظيفة …
// بأنني قد استلمت جهاز لاب توب برقم مسلسل … ومواصفاته كالتالي:», the device's specifications
// table, «ومشتملاته كالتالي:», the undertaking, and «المقر بما فيه» with name, signature and date.
// A hand-over is ONE receipt over one or more assets, under one number, and every interval it
// opens points back at it: one device prints the form's page, several print ONE sheet — one
// statement, a row per line, one signature (2026-11-24). The receipt keeps what it
// printed (a snapshot): it is the document the employee signed, and a later edit of the asset or
// the person must not reprint a different paper.

/** The Files category the signed copies are filed under. */
export const IT_CUSTODY_RECEIPT_FILE_CATEGORY = 'it-custody-receipts';

/**
 * The paper's number, printed in its footer («EGYCASH | IT Dept. | EGYCASH-IT-F-14-0001»). Every
 * print takes its OWN number, one more each time («ابدأ بـ 0001 وكل طباعة زود رقم»).
 */
export const IT_CUSTODY_RECEIPT_FORM = {
  prefix: 'EGYCASH-IT-F-14',
  /** The number pads to four digits and grows past them — it never truncates. */
  digits: 4,
} as const;

/** `7` → `EGYCASH-IT-F-14-0007`. */
export const formatCustodyReceiptNumber = (formNumber: number): string =>
  `${IT_CUSTODY_RECEIPT_FORM.prefix}-${String(formNumber).padStart(IT_CUSTODY_RECEIPT_FORM.digits, '0')}`;

/** The number a printed paper carries: allocated by the server, positive, never reused. */
export const ItCustodyReceiptNumberSchema = zod3Number().check(integer()).positive();

/** One device handed over — one page of the acknowledgment. */
export const ItHandOverLineSchema = z
  .object({
    assetId: objectId(),
    /** The condition it was handed over in (N for new, …) — kept on the custody interval. */
    conditionOnIssue: z.string().trim().check(utf16Max(500)).optional(),
    /** Kept on the custody interval. */
    notes: z.string().trim().check(utf16Max(500)).optional(),
    /**
     * «مشتملاته» — what is handed over with this device, as the acknowledgment lists it. Omitted,
     * the asset's own list is used.
     */
    accessories: ItAssetAccessoriesSchema.optional(),
  })
  .strict();
export type ItHandOverLine = z.infer<typeof ItHandOverLineSchema>;

/**
 * A receipt is a paper, not a register — one device prints the form's page, several print one sheet
 * with a row each (2026-11-24) — and an asset is on it once. Twenty rows still print, the table
 * running on to further pages, each headed by the paper's number.
 */
export const IT_HAND_OVER_MAX_LINES = 20;

const handOverShape = {
  /**
   * The holder — exactly one of the two. `employeeId`: the employee who holds and signs.
   * `department`: «في عهدة إدارة …» at a place, signed by its responsible person; every line must
   * then be in the place's branch (the SERVER's refusal, `department.locationId` `OTHER_BRANCH`),
   * so a department paper lists one branch's assets.
   */
  employeeId: objectId().optional(),
  department: ItCustodianDepartmentInputSchema.optional(),
  lines: z.array(ItHandOverLineSchema).min(1).max(IT_HAND_OVER_MAX_LINES),
  assignedAt: z.coerce.date().optional(),
  expectedReturnAt: z.coerce.date().optional(),
};

const refineHandOver = (
  value: {
    employeeId?: string | undefined;
    department?: ItCustodianDepartmentInput | undefined;
    lines: { assetId: string }[];
    assignedAt?: Date | undefined;
    expectedReturnAt?: Date | undefined;
  },
  ctx: z.RefinementCtx,
): void => {
  refineOneHolder(value, ctx, HAND_OVER_ONE_HOLDER);
  const seen = new Set<string>();
  value.lines.forEach((line, index) => {
    if (seen.has(line.assetId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines', index, 'assetId'],
        message: 'an asset appears on the receipt twice',
      });
    }
    seen.add(line.assetId);
  });
  if (
    value.expectedReturnAt !== undefined &&
    value.assignedAt !== undefined &&
    value.expectedReturnAt.getTime() < value.assignedAt.getTime()
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['expectedReturnAt'],
      message: 'the expected return cannot precede the assignment',
    });
  }
};

/**
 * Hand-over: one employee — or one department at one place — one or more in-stock assets, ONE
 * receipt — in one transaction (FR-3), so a paper never lists an asset the system did not hand
 * over, nor the reverse.
 */
export const HandOverItAssetsSchema = z
  .object({
    ...handOverShape,
    /**
     * The number printed on the paper the employee signed — the one the last print before this
     * hand-over was given. Omitted (an API caller that printed nothing), the hand-over takes the
     * next one itself.
     */
    formNumber: ItCustodyReceiptNumberSchema.optional(),
  })
  .strict()
  .superRefine(refineHandOver);
export type HandOverItAssets = z.infer<typeof HandOverItAssetsSchema>;

/**
 * What to print BEFORE anything is recorded. `handOver` checks exactly what the hand-over will
 * (a current employee — or an active department, an active place in the lines' branch and a
 * current responsible person — and assets in stock), so the paper is never printed for a
 * hand-over the system would then refuse; `transfer` is the one-line paper of a transfer to a new
 * holder, whose asset is out (with somebody else) rather than in stock.
 */
export const PreviewItCustodyReceiptSchema = z
  .object({ ...handOverShape, kind: z.enum(['handOver', 'transfer']).default('handOver') })
  .strict()
  .superRefine((value, ctx) => {
    refineHandOver(value, ctx);
    if (value.kind === 'transfer' && value.lines.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines'],
        message: 'a transfer hands over exactly one asset',
      });
    }
  });
export type PreviewItCustodyReceipt = z.infer<typeof PreviewItCustodyReceiptSchema>;

export interface ItCustodyReceiptLineDto {
  assetId: string;
  /** The interval this line opened — null on a preview, which opens nothing. */
  assignmentId: string | null;
  assetCode: string;
  name: string;
  /** «برقم مسلسل». */
  serialNumber: string | null;
  /** Recorded with the hand-over; the acknowledgment does not print it. */
  conditionOnIssue: string | null;
  /** Recorded with the hand-over; the acknowledgment does not print it. */
  notes: string | null;
  /**
   * The device's kind — its asset category's Arabic name. It is the word the statement calls the
   * item by («شاشة Dell / …», «ماوس …»; «جهاز» for a computer or when null), followed by its make
   * and model («جهاز Lenovo / ThinkCentre …»), or its name when neither is known.
   */
  deviceType: string | null;
  manufacturer: string | null;
  model: string | null;
  /** The specifications table, as printed. Null for a receipt from before specifications. */
  specs: ItAssetSpecsDto | null;
  /** «مشتملاته». */
  accessories: string[];
}

/**
 * The paper itself — everything the printed form shows, and nothing it does not. A preview
 * answers this; a stored receipt answers it as it was printed.
 */
export interface ItCustodyReceiptDocumentDto {
  /**
   * The paper's own number (`formatCustodyReceiptNumber`). A print before the hand-over is given
   * a new one every time; a stored receipt keeps the one it was handed over on. Null only for a
   * receipt from before numbering, until it is printed again.
   */
  formNumber: number | null;
  /** «التاريخ» — the hand-over's own date. */
  issuedAt: string;
  /**
   * The SIGNER — the employee who holds the devices, or, on a department paper, the department's
   * responsible person who signs for it. Every field below (name, code, job, national ID, section,
   * department) is the signer's.
   */
  employeeId: string;
  /** «أقر أنا /» and «الاسم:». Null when the directory could not name the employee. */
  employeeName: string | null;
  employeeCode: string | null;
  /** «بوظيفة». */
  jobTitle: { ar: string; en: string } | null;
  /**
   * «بطاقة رقم قومي» — the FULL number, for a caller holding the paper's own grant —
   * `itAsset.viewNationalId` on a device receipt, `itMobileLine.viewNationalId` on a line's
   * (Security Architecture §3: a national ID is shown in full only behind a sensitive-data grant).
   * Null otherwise, or when HR has none — `nationalIdVisible` tells the two apart, and either way
   * the paper leaves the line for the pen.
   */
  nationalId: string | null;
  nationalIdVisible: boolean;
  /** «صادرة من قسم …» — the employee's section, as it was when the paper was printed. */
  section: { ar: string; en: string } | null;
  /** «– …» — the employee's department («الإدارة»). */
  department: { ar: string; en: string } | null;
  /**
   * A DEPARTMENT CUSTODY paper — «ليكون في عهدة إدارة … بموقع …»: the department that holds the
   * devices and the place they are kept at, as they were named when the paper was written. Null on
   * an employee's paper, and on every receipt written before department custody.
   */
  custodian: ItCustodianDepartmentDto | null;
  lines: ItCustodyReceiptLineDto[];
}

/** The scan or photo of the paper after the employee signed it. */
export interface ItCustodyReceiptSignedCopyDto {
  fileId: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: string;
}

export interface ItCustodyReceiptDto extends ItCustodyReceiptDocumentDto {
  id: string;
  issuedByUserId: string | null;
  branchId: string;
  signedCopy: ItCustodyReceiptSignedCopyDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A hand-over's answer: the receipt it recorded, which the screen can print again at once. */
export interface ItHandOverResultDto {
  receipt: ItCustodyReceiptDto;
  assets: ItAssetDto[];
}

export const ItCustodyReceiptIdParamSchema = z.object({ id: objectId() }).strict();

// ── People: the employees IT names ──────────────────────────────────────────
//
// «اعمل شاشه فيها كل المواظفيين اللى مشيوا واللى موجودين واللى ادوس عليه يجيب الهيستورى بتاعه كله
// ونفس الموضوع فى الفلاتر فى كل الشاشات لكن فى حاله اضافه اى حاجه لازم يكون المواظفيين يكونوا
// موجودين».
//
// Custody references employees (§9.1), and any employee in the company may hold an asset, a line or
// a consumable — so IT names people it does not own. It used to ask HR's employee endpoint under
// HR's `employee.view`, which is the whole HR file: letting a technician see who holds a laptop
// meant handing them «الموظفون». IT now answers under its OWN grants — any of the three registers'
// read grants (`itAsset.view`, `itMobileLine.view`, `itConsumable.view`) — through the platform
// directory, with exactly what its screens print — a name, a code, a placement, a status — and
// nothing a register does not.
//
// IT still owns none of it (§9.1): nothing here is stored or written by IT, and every fact is
// HR's, read fresh. What changed is which grant a reader needs to see the names IT already showed.

/**
 * Who is listed. A SEARCH and the register mean everybody — `all`, the default; a HAND-OVER means
 * the people who work here today — `employed`. `exited` is the register's «left» filter.
 */
export const IT_PERSON_STATUSES = ['all', 'employed', 'exited'] as const;
export const ItPersonStatusSchema = z.enum(IT_PERSON_STATUSES);
export type ItPersonStatus = z.infer<typeof ItPersonStatusSchema>;

export const ListItPeopleQuerySchema = PaginationQuerySchema.extend({
  /** The code or the name, matched the way HR's own register matches them. */
  search: z.string().trim().check(utf16Max(100)).optional(),
  status: ItPersonStatusSchema.default('all'),
  branchId: objectId().optional(),
  sortBy: z.enum(['name', 'code']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListItPeopleQuery = z.infer<typeof ListItPeopleQuerySchema>;

export const ItPersonIdParamSchema = z.object({ employeeId: objectId() }).strict();

export interface ItPersonDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** HR's employment status. `exited` is the one every IT screen marks as «left». */
  status: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited';
  branchId: string | null;
  departmentId: string | null;
  jobTitleId: string | null;
  hiredAt: string | null;
  /** When the employment ended — null while employed. */
  exitedAt: string | null;
  /**
   * The person's login, or null without one. A ticket names its requester and its technician by
   * LOGIN, so this is what joins a person to their tickets — and why someone without a login can
   * have custody but no tickets.
   */
  userId: string | null;
  /**
   * Assets this person holds right now — open custody intervals the reader may see, counted within
   * the reader's `itAsset.view`. A reader without it (one who opened the list on the lines' or the
   * consumables' grant) may see none, so every person reads 0 for them: the list does not tell
   * them how many devices anybody holds.
   */
  openCustodyCount: number;
}

/**
 * The technicians a ticket may be assigned to: the IT departments' people (`it.technicianDepartmentIds`).
 * `employed` — the default — for ASSIGNING work, which only somebody who works here today can take;
 * `all` for a FILTER over work already done, where a technician who has since left still did it.
 */
export const ListItTechniciansQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(100)).optional(),
  status: z.enum(['employed', 'all']).default('employed'),
  sortBy: z.enum(['name', 'code']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListItTechniciansQuery = z.infer<typeof ListItTechniciansQuerySchema>;

export interface ItTechnicianDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  status: ItPersonDto['status'];
  /** The login a ticket is assigned to. Null → an IT employee who cannot be assigned work yet. */
  userId: string | null;
}

/**
 * The technician list's answer: the page, and whether the IT departments are configured at all —
 * «nobody is configured» and «nobody matches» are different states, and only one of them is fixed
 * in the help-desk settings.
 */
export interface ItTechniciansPageDto {
  configured: boolean;
  items: ItTechnicianDto[];
}

// ── Recipients: who a hand-over may name, in every branch ──────────────────────
//
// «لما حد فى فرع بيسلم جهاز لحد فى فرع تاني مش بيعرف يشوف اسمه سواء فى الأصول أو المستهلكات .. أسمح
// إنه يعرف يسلم لحد فى فرع تاني» (owner, 2026-11-18). The person search above is the registers' own
// and reaches only the people the reader's read grants reach — a branch keeper's own branch. A
// HAND-OVER's box asks this instead: anybody who works here today, in any branch, opened by the act's
// own grant (`itAsset.assign`, `itMobileLine.assign` or `itConsumable.assign` — the owner's choice:
// «صاحب صلاحية التسليم»), with only what the box prints — a name, a code, the branch — so the
// company's staff list is not opened beyond the box. Searched always, a few at a time: it answers
// a name or a code typed, never a page to scroll through.

export const ListItRecipientsQuerySchema = z
  .object({
    /** The code or the name — required: the box answers what is typed, and lists nobody unasked. */
    search: z.string().trim().min(1).check(utf16Max(100)),
    pageSize: zod3CoercedNumber().check(integer()).min(1).max(20).default(8),
  })
  .strict();
export type ListItRecipientsQuery = z.infer<typeof ListItRecipientsQuerySchema>;

/** One person a hand-over may name: who, and where HR places them — nothing else. */
export interface ItRecipientDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** HR's placement — the box says the branch, so two people of one name are told apart. */
  branchId: string | null;
}

// ── Custody: the asset's business history (design §2.3) ─────────────────────

/**
 * The closed vocabulary of `it_asset_events`. IT-2 writes five of these; the maintenance types
 * arrive with IT-4. Declared whole now so the history renderer is written once — the same reason
 * the status vocabulary was complete in IT-1.
 */
export const IT_ASSET_EVENT_TYPES = [
  'registered',
  'updated',
  'assigned',
  'returned',
  'transferred',
  'maintenanceStarted',
  'maintenanceCompleted',
  'warrantyUpdated',
  'disposed',
] as const;
export const ItAssetEventTypeSchema = z.enum(IT_ASSET_EVENT_TYPES);
export type ItAssetEventType = z.infer<typeof ItAssetEventTypeSchema>;

export interface ItAssetHistoryEntryDto {
  id: string;
  assetId: string;
  type: ItAssetEventType;
  at: string;
  actorUserId: string | null;
  /** Denormalized so the history survives a user rename or deactivation. */
  actorName: string;
  /**
   * Extra facts for the types that have them — empty for the ones that do not. Consumers switch
   * on `type` and never probe keys (design §2.3): a renderer that inspected metadata would break
   * silently the day a type stopped carrying a key.
   */
  metadata: Record<string, unknown>;
  notes: string | null;
}

export const ListItAssetHistoryQuerySchema = PaginationQuerySchema.extend({
  type: ItAssetEventTypeSchema.optional(),
}).strict();
export type ListItAssetHistoryQuery = z.infer<typeof ListItAssetHistoryQuerySchema>;

// ── Events (design §8.1) ────────────────────────────────────────────────────

export const ItEvents = {
  AssetRegistered: 'it.asset.registered',
  AssetUpdated: 'it.asset.updated',
  AssetAssigned: 'it.asset.assigned',
  AssetReturned: 'it.asset.returned',
  AssetTransferred: 'it.asset.transferred',
  AssetDisposed: 'it.asset.disposed',
  TicketOpened: 'it.ticket.opened',
  TicketAssigned: 'it.ticket.assigned',
  // ONE event for every transition. resolved / closed / reopened / cancelled are `to` VALUES an
  // automation filter selects, not four more event names (§8.1) — the vocabulary stays
  // one-name-per-fact, and only facts a filter cannot express get their own name.
  TicketStatusChanged: 'it.ticket.statusChanged',
  TicketSlaBreached: 'it.ticket.slaBreached',
  // §8.1 names these `it.maintenance.orderCreated` / `.orderCompleted`. Corrected to a
  // `maintenanceOrder` ENTITY (§17): the shared `EVENT_ENTITY_NAMES.maintenance` key already means
  // Fleet's "Maintenance visit", and reusing it would label an IT order with Fleet's word in the
  // automation picker. Same semantics, same payloads — the entity/action split just lands where
  // the vocabulary can express it, exactly as `fleet.maintenanceAlarm.raised` does.
  MaintenanceOrderCreated: 'it.maintenanceOrder.created',
  MaintenanceOrderCompleted: 'it.maintenanceOrder.completed',
  SparePartBelowMin: 'it.sparePart.belowMin',
  // §8.1 names the warranty pair `it.asset.warrantyExpiring` / `.warrantyExpired`. Corrected to an
  // `assetWarranty` ENTITY (§17), the same rule IT-4 applied: the noun belongs to the entity, not
  // to the action — and this way both reuse the `expiring` / `expired` action words the catalog
  // already has instead of inventing two more that nothing else would ever use.
  AssetWarrantyExpiring: 'it.assetWarranty.expiring',
  AssetWarrantyExpired: 'it.assetWarranty.expired',
  LicenseExpiring: 'it.license.expiring',
  LicenseExpired: 'it.license.expired',
  LicenseSeatsExceeded: 'it.license.seatsExceeded',
} as const;
export type ItEventName = (typeof ItEvents)[keyof typeof ItEvents];

export const ItAssetEventPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  categoryId: objectId(),
});
export type ItAssetEventPayload = z.infer<typeof ItAssetEventPayloadV1>;

/**
 * The department holder's fields on a custody event (2026-11-19). Optional — an event published
 * before department custody has none of them — and null on an employee's. `employeeId` is null on
 * a department's: the event names the holder, and the department is the holder, not its signer.
 */
const departmentHolderEventFields = {
  holderKind: ItAssetHolderKindSchema.nullable().optional(),
  departmentId: objectId().nullable().optional(),
  locationId: objectId().nullable().optional(),
  responsibleEmployeeId: objectId().nullable().optional(),
};

export const ItAssetAssignedPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  employeeId: objectId().nullable(),
  assignmentId: objectId(),
  ...departmentHolderEventFields,
});
export type ItAssetAssignedPayload = z.infer<typeof ItAssetAssignedPayloadV1>;

export const ItAssetReturnedPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  employeeId: objectId().nullable(),
  condition: z.string().nullable(),
  ...departmentHolderEventFields,
});
export type ItAssetReturnedPayload = z.infer<typeof ItAssetReturnedPayloadV1>;

export const ItAssetTransferredPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  fromEmployeeId: objectId().nullable(),
  toEmployeeId: objectId().nullable(),
  fromBranchId: objectId().nullable(),
  toBranchId: objectId().nullable(),
  /** A department holder before / after — absent on an event from before department custody. */
  fromDepartmentId: objectId().nullable().optional(),
  toDepartmentId: objectId().nullable().optional(),
  fromLocationId: objectId().nullable().optional(),
  toLocationId: objectId().nullable().optional(),
});
export type ItAssetTransferredPayload = z.infer<typeof ItAssetTransferredPayloadV1>;

export const ItAssetDisposedPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  method: ItDisposalMethodSchema,
  reason: z.string(),
});
export type ItAssetDisposedPayload = z.infer<typeof ItAssetDisposedPayloadV1>;

// ── Help desk: priorities (design §2.6) ─────────────────────────────────────
//
// THE PRIORITY *IS* THE SLA POLICY. v1.0 of the design split them into two collections joined
// 1:1; that is normalization without a purpose — an admin tunes the name, the rank and the targets
// as one decision on one screen, and the module carries one collection and one grant less.

export interface ItTicketPriorityDto {
  id: string;
  name: { ar: string; en: string };
  /** Ordering and severity in one number; lower sorts first. */
  rank: number;
  responseMinutes: number;
  resolutionMinutes: number;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const priorityCore = {
  name: LocalizedStringSchema,
  rank: zod3Number().check(integer()).min(0).max(1000),
  responseMinutes: zod3Number()
    .check(integer())
    .min(1)
    .max(60 * 24 * 365),
  resolutionMinutes: zod3Number()
    .check(integer())
    .min(1)
    .max(60 * 24 * 365),
};

export const CreateItTicketPrioritySchema = z
  .object(priorityCore)
  .strict()
  .superRefine((value, ctx) => {
    if (value.resolutionMinutes < value.responseMinutes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resolutionMinutes'],
        message: 'the resolution target cannot be shorter than the response target',
      });
    }
  });
export type CreateItTicketPriority = z.infer<typeof CreateItTicketPrioritySchema>;

export const UpdateItTicketPrioritySchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    rank: priorityCore.rank.optional(),
    responseMinutes: priorityCore.responseMinutes.optional(),
    resolutionMinutes: priorityCore.resolutionMinutes.optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItTicketPriority = z.infer<typeof UpdateItTicketPrioritySchema>;

export const ListItTicketPrioritiesQuerySchema = PaginationQuerySchema.extend({
  isActive: booleanQuery().optional(),
}).strict();
export type ListItTicketPrioritiesQuery = z.infer<typeof ListItTicketPrioritiesQuerySchema>;

// ── Help desk: tickets (design §2.6, §4.4) ──────────────────────────────────

export const IT_TICKET_STATUSES = [
  'open',
  'inProgress',
  'onHold',
  'resolved',
  'closed',
  'cancelled',
] as const;
export const ItTicketStatusSchema = z.enum(IT_TICKET_STATUSES);
export type ItTicketStatus = z.infer<typeof ItTicketStatusSchema>;

/** Which clock a breach belongs to (§4.5). Stamped once per phase, never cleared. */
export const IT_SLA_PHASES = ['response', 'resolution'] as const;
export const ItSlaPhaseSchema = z.enum(IT_SLA_PHASES);
export type ItSlaPhase = z.infer<typeof ItSlaPhaseSchema>;

/**
 * The SLA state of one ticket.
 *
 * `policy` is a SNAPSHOT taken at creation, not a reference: editing a priority later must not
 * rewrite history or move a running clock (the contract-template-versioning reasoning). Breach
 * stamps are set once and never cleared — a late resolution does not un-breach the ticket, and
 * reports read the stamps rather than recomputing a clock (FR-6).
 */
export interface ItTicketSlaDto {
  policy: { responseMinutes: number; resolutionMinutes: number };
  responseDueAt: string;
  resolutionDueAt: string;
  firstResponseAt: string | null;
  responseBreachedAt: string | null;
  resolutionBreachedAt: string | null;
  /** Milliseconds the resolution clock spent paused in `onHold`. The response clock never pauses. */
  pausedMs: number;
  holdStartedAt: string | null;
}

export interface ItTicketResolutionDto {
  summary: string;
  resolvedByUserId: string;
  resolvedAt: string;
}

export interface ItTicketDto {
  id: string;
  ticketCode: string;
  title: string;
  description: string;
  requesterUserId: string;
  branchId: string | null;
  categoryId: string;
  priorityId: string;
  assetId: string | null;
  assignedTechnicianUserId: string | null;
  status: ItTicketStatus;
  sla: ItTicketSlaDto;
  resolution: ItTicketResolutionDto | null;
  closedAt: string | null;
  reopenCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * `ticketCode`, `status`, `sla`, `resolution`, `reopenCount` and `requesterUserId` are all
 * SERVER-owned and appear on no write schema. The code comes from the sequence (FR-1), the status
 * only from a named transition (§4.4), the SLA from the snapshot at creation (§4.5), and the
 * requester from the authenticated caller — a client that could name a requester could open a
 * ticket as someone else.
 */
const ticketCore = {
  title: z.string().trim().min(1).check(utf16Max(200)),
  description: z.string().trim().min(1).check(utf16Max(5000)),
  categoryId: objectId(),
  priorityId: objectId(),
  assetId: objectId().optional(),
};

export const CreateItTicketSchema = z.object(ticketCore).strict();
export type CreateItTicket = z.infer<typeof CreateItTicketSchema>;

/** Editing the ticket's own fields. Status moves through its named actions, never through here. */
export const UpdateItTicketSchema = z
  .object({
    title: ticketCore.title.optional(),
    description: ticketCore.description.optional(),
    categoryId: objectId().optional(),
    priorityId: objectId().optional(),
    assetId: objectId().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItTicket = z.infer<typeof UpdateItTicketSchema>;

export const AssignItTicketSchema = z
  .object({
    technicianUserId: objectId(),
    note: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type AssignItTicket = z.infer<typeof AssignItTicketSchema>;

/**
 * The generic transition, for the moves that carry no extra payload: start work, put on hold,
 * take off hold. `resolve`, `close`, `reopen` and `cancel` have their own endpoints because each
 * carries a different required fact — but ALL of them emit one `statusChanged` event and write one
 * `statusChanged` history row (§8.1: `to` is a filter, not four more event names).
 */
export const ChangeItTicketStatusSchema = z
  .object({
    to: z.enum(['inProgress', 'onHold']),
    reason: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // §4.4: going on hold requires a reason — the pause has to be explainable later.
    if (value.to === 'onHold' && (value.reason === undefined || value.reason.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'putting a ticket on hold requires a reason',
      });
    }
  });
export type ChangeItTicketStatus = z.infer<typeof ChangeItTicketStatusSchema>;

export const ResolveItTicketSchema = z
  .object({ summary: z.string().trim().min(1).check(utf16Max(5000)) })
  .strict();
export type ResolveItTicket = z.infer<typeof ResolveItTicketSchema>;

export const CloseItTicketSchema = z
  .object({ note: z.string().trim().check(utf16Max(2000)).optional() })
  .strict();
export type CloseItTicket = z.infer<typeof CloseItTicketSchema>;

export const ReopenItTicketSchema = z
  .object({ reason: z.string().trim().min(1).check(utf16Max(2000)) })
  .strict();
export type ReopenItTicket = z.infer<typeof ReopenItTicketSchema>;

export const CancelItTicketSchema = z
  .object({ reason: z.string().trim().min(1).check(utf16Max(2000)) })
  .strict();
export type CancelItTicket = z.infer<typeof CancelItTicketSchema>;

export const ListItTicketsQuerySchema = PaginationQuerySchema.extend({
  /** Matches the code, the title and the description — the strings a dispatcher has. */
  search: z.string().trim().check(utf16Max(200)).optional(),
  status: ItTicketStatusSchema.optional(),
  categoryId: objectId().optional(),
  priorityId: objectId().optional(),
  assetId: objectId().optional(),
  branchId: objectId().optional(),
  assignedTechnicianUserId: objectId().optional(),
  /**
   * The tickets one person opened, by their LOGIN — the filter's «مقدّم الطلب», and a person's
   * history. Narrows inside the caller's scope like every other filter, so an `own` reader asking
   * about somebody else gets nothing rather than somebody else's tickets.
   */
  requesterUserId: objectId().optional(),
  /** `true` → only the caller's own tickets. The requester view (FR-8). */
  mine: booleanQuery().optional(),
  /** `true` → only tickets that have breached either clock. Reads the STAMPS, never a clock. */
  breached: booleanQuery().optional(),
  /** `true` → open/inProgress/onHold; `false` → resolved/closed/cancelled. */
  active: booleanQuery().optional(),
}).strict();
export type ListItTicketsQuery = z.infer<typeof ListItTicketsQuerySchema>;

// ── Help desk: the ticket stream (design §2.6) ──────────────────────────────
//
// ONE append-only collection that is both the history AND the conversation — the recruitment
// timeline precedent, where notes are entries rather than a sibling collection. The ticket page
// renders it as-is: no interleaving of two sources, no ordering ambiguity.

export const IT_TICKET_EVENT_TYPES = [
  'opened',
  'assigned',
  'statusChanged',
  'priorityChanged',
  'commented',
  'slaBreached',
] as const;
export const ItTicketEventTypeSchema = z.enum(IT_TICKET_EVENT_TYPES);
export type ItTicketEventType = z.infer<typeof ItTicketEventTypeSchema>;

export const IT_COMMENT_VISIBILITIES = ['public', 'internal'] as const;
export const ItCommentVisibilitySchema = z.enum(IT_COMMENT_VISIBILITIES);
export type ItCommentVisibility = z.infer<typeof ItCommentVisibilitySchema>;

export interface ItTicketEventDto {
  id: string;
  ticketId: string;
  type: ItTicketEventType;
  at: string;
  actorUserId: string | null;
  actorName: string;
  /** Populated on `statusChanged` rows; null elsewhere. Typed fields, not metadata probing. */
  fromStatus: ItTicketStatus | null;
  toStatus: ItTicketStatus | null;
  /** Populated on `commented` rows; null elsewhere. */
  body: string | null;
  visibility: ItCommentVisibility | null;
  metadata: Record<string, unknown>;
  notes: string | null;
}

/**
 * Posting a comment. `visibility` defaults to `public` deliberately: the safe default is the one
 * the requester can see, so an internal note is always a conscious choice rather than an accident
 * of a missing field. Only holders of `itTicket.edit` may post `internal` (§7, FR-7).
 */
export const CreateItTicketCommentSchema = z
  .object({
    body: z.string().trim().min(1).check(utf16Max(5000)),
    visibility: ItCommentVisibilitySchema.default('public'),
  })
  .strict();
export type CreateItTicketComment = z.infer<typeof CreateItTicketCommentSchema>;

export const ListItTicketEventsQuerySchema = PaginationQuerySchema.extend({
  type: ItTicketEventTypeSchema.optional(),
}).strict();
export type ListItTicketEventsQuery = z.infer<typeof ListItTicketEventsQuerySchema>;

// ── Help desk: settings (design §8.3) ───────────────────────────────────────

export const ItSettingKeys = {
  /** Percentage of the SLA window after which a ticket counts as at risk (a dashboard query). */
  SlaAtRiskPercent: 'it.sla.atRiskPercent',
  /** Days a `resolved` ticket waits before the sweep closes it. 0 disables auto-close. */
  TicketAutoCloseDays: 'it.ticket.autoCloseDays',
  /** How far ahead the preventive sweep looks for due plans (§4.6, §8.3). */
  PreventiveHorizonDays: 'it.maintenance.preventiveHorizonDays',
  /** Days before a warranty ends that `it.assetWarranty.expiring` fires. 0 disables it. */
  WarrantyWarnDays: 'it.warranty.warnDays',
  /** Days before a license expires that `it.license.expiring` fires. 0 disables it. */
  LicenseWarnDays: 'it.license.warnDays',
  /**
   * HR department ids whose people ARE the help desk's technicians — «الفنى يكون من موظفين الـ IT
   * بس». The org chart, not a list IT keeps: a new hire in those departments is a technician the
   * day HR files them. Empty means not configured yet.
   */
  TechnicianDepartmentIds: 'it.technicianDepartmentIds',
} as const;
export type ItSettingKey = (typeof ItSettingKeys)[keyof typeof ItSettingKeys];

export const ItTicketOpenedPayloadV1 = z.object({
  ticketId: objectId(),
  ticketCode: z.string(),
  categoryId: objectId(),
  priorityId: objectId(),
  requesterUserId: objectId(),
  assetId: objectId().nullable(),
});
export type ItTicketOpenedPayload = z.infer<typeof ItTicketOpenedPayloadV1>;

export const ItTicketAssignedPayloadV1 = z.object({
  ticketId: objectId(),
  ticketCode: z.string(),
  technicianUserId: objectId(),
});
export type ItTicketAssignedPayload = z.infer<typeof ItTicketAssignedPayloadV1>;

export const ItTicketStatusChangedPayloadV1 = z.object({
  ticketId: objectId(),
  ticketCode: z.string(),
  from: ItTicketStatusSchema,
  to: ItTicketStatusSchema,
  summary: z.string().nullable(),
});
export type ItTicketStatusChangedPayload = z.infer<typeof ItTicketStatusChangedPayloadV1>;

export const ItTicketSlaBreachedPayloadV1 = z.object({
  ticketId: objectId(),
  ticketCode: z.string(),
  phase: ItSlaPhaseSchema,
  dueAt: z.string(),
});
export type ItTicketSlaBreachedPayload = z.infer<typeof ItTicketSlaBreachedPayloadV1>;

// ── Maintenance: plans (design §2.7, §4.6) ──────────────────────────────────
//
// A plan is a PREVENTIVE schedule for one asset. `nextDueAt` advances only when the generated
// order COMPLETES, and from the completion date rather than the due date — the Fleet alarm-baseline
// lesson: advancing from the due date compounds drift every time a service runs late.

export interface ItMaintenancePlanDto {
  id: string;
  assetId: string;
  name: string;
  intervalDays: number;
  checklist: string | null;
  lastCompletedAt: string | null;
  nextDueAt: string;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const planCore = {
  assetId: objectId(),
  name: z.string().trim().min(1).check(utf16Max(200)),
  intervalDays: zod3Number().check(integer()).min(1).max(3650),
  checklist: z.string().trim().check(utf16Max(5000)).optional(),
  /** Absent → the schedule starts one interval from today. */
  nextDueAt: z.coerce.date().optional(),
};

export const CreateItMaintenancePlanSchema = z.object(planCore).strict();
export type CreateItMaintenancePlan = z.infer<typeof CreateItMaintenancePlanSchema>;

/**
 * `lastCompletedAt` and `active` appear on no write schema: the first is stamped by a completing
 * order and the second moves through the named activate/deactivate actions, so neither is a field
 * a client can set.
 */
export const UpdateItMaintenancePlanSchema = z
  .object({
    name: planCore.name.optional(),
    intervalDays: planCore.intervalDays.optional(),
    checklist: z.string().trim().check(utf16Max(5000)).nullable().optional(),
    nextDueAt: z.coerce.date().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItMaintenancePlan = z.infer<typeof UpdateItMaintenancePlanSchema>;

export const ListItMaintenancePlansQuerySchema = PaginationQuerySchema.extend({
  assetId: objectId().optional(),
  active: booleanQuery().optional(),
  /** `true` → plans already due. Reads `nextDueAt`, never a recomputed schedule. */
  due: booleanQuery().optional(),
}).strict();
export type ListItMaintenancePlansQuery = z.infer<typeof ListItMaintenancePlansQuerySchema>;

// ── Maintenance: orders (design §2.7, §4.7) ─────────────────────────────────

export const IT_MAINTENANCE_KINDS = ['preventive', 'corrective'] as const;
export const ItMaintenanceKindSchema = z.enum(IT_MAINTENANCE_KINDS);
export type ItMaintenanceKind = z.infer<typeof ItMaintenanceKindSchema>;

export const IT_MAINTENANCE_ORDER_STATUSES = [
  'open',
  'inProgress',
  'completed',
  'cancelled',
] as const;
export const ItMaintenanceOrderStatusSchema = z.enum(IT_MAINTENANCE_ORDER_STATUSES);
export type ItMaintenanceOrderStatus = z.infer<typeof ItMaintenanceOrderStatusSchema>;

/**
 * One order, two shapes discriminated by `kind` (the Fleet violations precedent).
 *
 * The consumed parts are NOT here: they are movement rows keyed by `orderId` (ADR-024). One source
 * of truth — an embedded list would drift from the ledger the first time either was edited.
 */
export interface ItMaintenanceOrderDto {
  id: string;
  orderCode: string;
  kind: ItMaintenanceKind;
  assetId: string;
  planId: string | null;
  ticketId: string | null;
  status: ItMaintenanceOrderStatus;
  scheduledFor: string | null;
  startedAt: string | null;
  completedAt: string | null;
  performedByUserId: string | null;
  vendorId: string | null;
  cost: number | null;
  summary: string | null;
  /** The custody status the asset held before `start` — what `complete` restores it to. */
  assetStatusBefore: ItAssetStatus | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * `orderCode`, `status`, the timestamps and `assetStatusBefore` are SERVER facts and appear on no
 * write schema. `kind` is `corrective` here because a preventive order is born from the sweep, not
 * from a caller.
 */
export const CreateItMaintenanceOrderSchema = z
  .object({
    assetId: objectId(),
    ticketId: objectId().optional(),
    scheduledFor: z.coerce.date().optional(),
    vendorId: objectId().optional(),
    summary: z.string().trim().check(utf16Max(5000)).optional(),
  })
  .strict();
export type CreateItMaintenanceOrder = z.infer<typeof CreateItMaintenanceOrderSchema>;

export const UpdateItMaintenanceOrderSchema = z
  .object({
    scheduledFor: z.coerce.date().nullable().optional(),
    vendorId: objectId().nullable().optional(),
    summary: z.string().trim().check(utf16Max(5000)).nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItMaintenanceOrder = z.infer<typeof UpdateItMaintenanceOrderSchema>;

/** One consumed part, named at completion. The movement rows are written from this list. */
export const ItMaintenancePartUsageSchema = z
  .object({ partId: objectId(), qty: zod3Number().check(integer()).min(1).max(100_000) })
  .strict();
export type ItMaintenancePartUsage = z.infer<typeof ItMaintenancePartUsageSchema>;

export const CompleteItMaintenanceOrderSchema = z
  .object({
    summary: z.string().trim().min(1).check(utf16Max(5000)),
    cost: zod3Number().min(0).max(100_000_000).optional(),
    /** Consumption is always order-tied (FR-9); this is the only way to write a negative movement. */
    parts: z.array(ItMaintenancePartUsageSchema).max(100).optional(),
  })
  .strict();
export type CompleteItMaintenanceOrder = z.infer<typeof CompleteItMaintenanceOrderSchema>;

export const CancelItMaintenanceOrderSchema = z
  .object({ reason: z.string().trim().min(1).check(utf16Max(2000)) })
  .strict();
export type CancelItMaintenanceOrder = z.infer<typeof CancelItMaintenanceOrderSchema>;

export const StartItMaintenanceOrderSchema = z
  .object({ note: z.string().trim().check(utf16Max(2000)).optional() })
  .strict();
export type StartItMaintenanceOrder = z.infer<typeof StartItMaintenanceOrderSchema>;

export const ListItMaintenanceOrdersQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  kind: ItMaintenanceKindSchema.optional(),
  status: ItMaintenanceOrderStatusSchema.optional(),
  assetId: objectId().optional(),
  planId: objectId().optional(),
  ticketId: objectId().optional(),
  vendorId: objectId().optional(),
  /** `true` → open/inProgress; `false` → completed/cancelled. */
  active: booleanQuery().optional(),
}).strict();
export type ListItMaintenanceOrdersQuery = z.infer<typeof ListItMaintenanceOrdersQuerySchema>;

// ── Spare parts and the movement ledger (design §2.7, ADR-024) ──────────────
//
// A minimal STORE record, deliberately not inventory accounting: no valuation, no locations, no
// reservations. `onHandQty` is derived from the ledger and denormalized by the same atomic write.

export interface ItSparePartDto {
  id: string;
  partCode: string;
  name: string;
  unit: string;
  onHandQty: number;
  minQty: number | null;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const partCore = {
  partCode: z.string().trim().min(1).check(utf16Max(50)),
  name: z.string().trim().min(1).check(utf16Max(200)),
  unit: z.string().trim().min(1).check(utf16Max(20)),
  minQty: zod3Number().check(integer()).min(0).max(1_000_000).optional(),
};

/** `onHandQty` is absent by design: stock arrives through a receipt movement, never as a field. */
export const CreateItSparePartSchema = z.object(partCore).strict();
export type CreateItSparePart = z.infer<typeof CreateItSparePartSchema>;

export const UpdateItSparePartSchema = z
  .object({
    name: partCore.name.optional(),
    unit: partCore.unit.optional(),
    minQty: zod3Number().check(integer()).min(0).max(1_000_000).nullable().optional(),
    active: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItSparePart = z.infer<typeof UpdateItSparePartSchema>;

export const ReceiveItSparePartSchema = z
  .object({
    qty: zod3Number().check(integer()).min(1).max(1_000_000),
    note: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type ReceiveItSparePart = z.infer<typeof ReceiveItSparePartSchema>;

export const ListItSparePartsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  active: booleanQuery().optional(),
  /** `true` → on-hand at or below the part's own minimum. A reorder view, not a stored state. */
  belowMin: booleanQuery().optional(),
}).strict();
export type ListItSparePartsQuery = z.infer<typeof ListItSparePartsQuerySchema>;

export interface ItSparePartMovementDto {
  id: string;
  partId: string;
  /** Positive on receipt, negative on consumption. */
  qty: number;
  orderId: string | null;
  at: string;
  byUserId: string | null;
  note: string | null;
  createdAt: string;
}

export const ListItSparePartMovementsQuerySchema = PaginationQuerySchema.extend({
  partId: objectId().optional(),
  orderId: objectId().optional(),
  /** `in` → receipts, `out` → consumption. The sign of `qty`, named so a filter reads. */
  direction: z.enum(['in', 'out']).optional(),
}).strict();
export type ListItSparePartMovementsQuery = z.infer<typeof ListItSparePartMovementsQuerySchema>;

// ── Maintenance events (§8.1, renamed per §17) ──────────────────────────────

export const ItMaintenanceOrderCreatedPayloadV1 = z.object({
  orderId: objectId(),
  orderCode: z.string(),
  kind: ItMaintenanceKindSchema,
  assetId: objectId(),
  assetCode: z.string(),
  planId: objectId().nullable(),
  ticketId: objectId().nullable(),
});
export type ItMaintenanceOrderCreatedPayload = z.infer<typeof ItMaintenanceOrderCreatedPayloadV1>;

export const ItMaintenanceOrderCompletedPayloadV1 = z.object({
  orderId: objectId(),
  orderCode: z.string(),
  assetId: objectId(),
  assetCode: z.string(),
  cost: zod3Number().nullable(),
  partsCount: zod3Number().check(integer()).min(0),
});
export type ItMaintenanceOrderCompletedPayload = z.infer<
  typeof ItMaintenanceOrderCompletedPayloadV1
>;

export const ItSparePartBelowMinPayloadV1 = z.object({
  partId: objectId(),
  partCode: z.string(),
  onHandQty: zod3Number().check(integer()),
  minQty: zod3Number().check(integer()),
});
export type ItSparePartBelowMinPayload = z.infer<typeof ItSparePartBelowMinPayloadV1>;

// ── IT-5: software products, installations and licenses (design §2.8) ───────
//
// A product NAME is a plain string, not a LocalizedString: "Microsoft Office" is a proper noun
// that no locale translates. Same reasoning as the vendor's name above, and the reason products
// are their own collection rather than a third `it_catalog_items` kind — that collection's names
// are localized and its rows carry no publisher.

export interface ItSoftwareProductDto {
  id: string;
  name: string;
  publisher: string | null;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const softwareProductCore = {
  name: z.string().trim().min(1).check(utf16Max(200)),
  publisher: z.string().trim().check(utf16Max(200)).optional(),
};

export const CreateItSoftwareProductSchema = z.object(softwareProductCore).strict();
export type CreateItSoftwareProduct = z.infer<typeof CreateItSoftwareProductSchema>;

export const UpdateItSoftwareProductSchema = z
  .object({
    name: softwareProductCore.name.optional(),
    publisher: z.string().trim().check(utf16Max(200)).nullable().optional(),
    active: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItSoftwareProduct = z.infer<typeof UpdateItSoftwareProductSchema>;

export const ListItSoftwareProductsQuerySchema = PaginationQuerySchema.extend({
  /** Present from day one — a product picker searches the server (ADR-019 rule 5, §12). */
  search: z.string().trim().check(utf16Max(200)).optional(),
  active: booleanQuery().optional(),
}).strict();
export type ListItSoftwareProductsQuery = z.infer<typeof ListItSoftwareProductsQuerySchema>;

// ── Licenses ────────────────────────────────────────────────────────────────

/**
 * The four states a license can read as. DERIVED from `expiresAt` and the warn window (design §6:
 * "no stored state") — there is no status field, no transition and no named action, because a date
 * passing is not something anyone does.
 */
export const IT_LICENSE_STATES = ['perpetual', 'active', 'expiringSoon', 'expired'] as const;
export const ItLicenseStateSchema = z.enum(IT_LICENSE_STATES);
export type ItLicenseState = z.infer<typeof ItLicenseStateSchema>;

export interface ItLicensePurchaseDto {
  vendorId: string | null;
  date: string | null;
  cost: number | null;
  invoiceRef: string | null;
}

export interface ItLicenseDto {
  id: string;
  productId: string;
  licenseKey: string | null;
  /** `null` = unlimited seats. */
  seats: number | null;
  purchase: ItLicensePurchaseDto | null;
  /** `null` = perpetual. */
  expiresAt: string | null;
  notes: string | null;
  /**
   * COMPUTED, never stored (FR-10): the count of installations that reference this license and
   * have not been removed. A stored copy would drift the first time an installation was removed
   * by any path that forgot to decrement it.
   */
  seatsUsed: number;
  /** Derived from `expiresAt` at read time — see `IT_LICENSE_STATES`. */
  state: ItLicenseState;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const ItLicensePurchaseSchema = z
  .object({
    vendorId: objectId().nullable().optional(),
    date: z.coerce.date().nullable().optional(),
    cost: zod3Number().min(0).max(1_000_000_000).nullable().optional(),
    invoiceRef: z.string().trim().check(utf16Max(100)).nullable().optional(),
  })
  .strict();

const licenseCore = {
  productId: objectId(),
  licenseKey: z.string().trim().check(utf16Max(500)).optional(),
  /** Absent → unlimited. A zero-seat license is a license nobody may use, which is not a license. */
  seats: zod3Number().check(integer()).min(1).max(1_000_000).optional(),
  purchase: ItLicensePurchaseSchema.optional(),
  /** Absent → perpetual. */
  expiresAt: z.coerce.date().optional(),
  notes: z.string().trim().check(utf16Max(2000)).optional(),
};

export const CreateItLicenseSchema = z.object(licenseCore).strict();
export type CreateItLicense = z.infer<typeof CreateItLicenseSchema>;

/**
 * `productId` is fixed at creation: re-pointing a license would move every seat it has already
 * issued to a product those installations never used. `seatsUsed` and `state` are derived and
 * appear on no write schema at all.
 */
export const UpdateItLicenseSchema = z
  .object({
    licenseKey: z.string().trim().check(utf16Max(500)).nullable().optional(),
    seats: zod3Number().check(integer()).min(1).max(1_000_000).nullable().optional(),
    purchase: ItLicensePurchaseSchema.nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    notes: z.string().trim().check(utf16Max(2000)).nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItLicense = z.infer<typeof UpdateItLicenseSchema>;

export const ListItLicensesQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  productId: objectId().optional(),
  vendorId: objectId().optional(),
  /** Filter on the DERIVED state — the sweep's queryable twin (§11). */
  state: ItLicenseStateSchema.optional(),
  /** `true` → seats issued beyond the licensed count. A report, never a block (FR-10). */
  overSeats: booleanQuery().optional(),
}).strict();
export type ListItLicensesQuery = z.infer<typeof ListItLicensesQuerySchema>;

// ── Installations ───────────────────────────────────────────────────────────

/**
 * The design (§2.8) calls the software's version string `version`. On the wire it is
 * `softwareVersion`, because `version` is the platform's optimistic-concurrency field on EVERY
 * DTO and every update schema — the `FileDto` precedent, which documents its `version` as "the
 * METADATA document, not the content version" for exactly this reason. Two different numbers
 * under one name is the kind of collision a generic client resolves by corrupting data.
 */
export interface ItSoftwareInstallationDto {
  id: string;
  assetId: string;
  productId: string;
  softwareVersion: string | null;
  licenseId: string | null;
  installedAt: string;
  /** `null` while the software is still on the machine. The row survives removal (history). */
  removedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const CreateItSoftwareInstallationSchema = z
  .object({
    assetId: objectId(),
    productId: objectId(),
    softwareVersion: z.string().trim().check(utf16Max(50)).optional(),
    licenseId: objectId().optional(),
    installedAt: z.coerce.date().optional(),
  })
  .strict();
export type CreateItSoftwareInstallation = z.infer<typeof CreateItSoftwareInstallationSchema>;

/**
 * `assetId` and `productId` are fixed at creation — moving an installation to another machine is
 * a removal and a new install, not an edit, and the partial unique index depends on the pair
 * being stable. `removedAt` is absent because `POST /:id/remove` owns it.
 */
export const UpdateItSoftwareInstallationSchema = z
  .object({
    softwareVersion: z.string().trim().check(utf16Max(50)).nullable().optional(),
    licenseId: objectId().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItSoftwareInstallation = z.infer<typeof UpdateItSoftwareInstallationSchema>;

export const RemoveItSoftwareInstallationSchema = z
  .object({
    removedAt: z.coerce.date().optional(),
    note: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type RemoveItSoftwareInstallation = z.infer<typeof RemoveItSoftwareInstallationSchema>;

export const ListItSoftwareInstallationsQuerySchema = PaginationQuerySchema.extend({
  assetId: objectId().optional(),
  productId: objectId().optional(),
  licenseId: objectId().optional(),
  /** `true` → still installed; `false` → removed. Reads `removedAt`, never a stored status. */
  active: booleanQuery().optional(),
}).strict();
export type ListItSoftwareInstallationsQuery = z.infer<
  typeof ListItSoftwareInstallationsQuerySchema
>;

// ── IT-5 events (§8.1, entity naming per §17) ───────────────────────────────

export const ItLicenseExpiringPayloadV1 = z.object({
  licenseId: objectId(),
  productId: objectId(),
  productName: z.string(),
  expiresAt: z.string(),
  seats: zod3Number().check(integer()).nullable(),
});
export type ItLicenseExpiringPayload = z.infer<typeof ItLicenseExpiringPayloadV1>;

export const ItLicenseExpiredPayloadV1 = ItLicenseExpiringPayloadV1;
export type ItLicenseExpiredPayload = z.infer<typeof ItLicenseExpiredPayloadV1>;

export const ItLicenseSeatsExceededPayloadV1 = z.object({
  licenseId: objectId(),
  productId: objectId(),
  productName: z.string(),
  seats: zod3Number().check(integer()),
  seatsUsed: zod3Number().check(integer()),
});
export type ItLicenseSeatsExceededPayload = z.infer<typeof ItLicenseSeatsExceededPayloadV1>;

export const ItAssetWarrantyExpiringPayloadV1 = z.object({
  assetId: objectId(),
  assetCode: z.string(),
  warrantyEnd: z.string(),
  vendorId: objectId().nullable(),
});
export type ItAssetWarrantyExpiringPayload = z.infer<typeof ItAssetWarrantyExpiringPayloadV1>;

export const ItAssetWarrantyExpiredPayloadV1 = ItAssetWarrantyExpiringPayloadV1;
export type ItAssetWarrantyExpiredPayload = z.infer<typeof ItAssetWarrantyExpiredPayloadV1>;

// ── Mobile lines — خطوط المحمول (FR-19) ─────────────────────────────────────
//
// «الـ 3 فايلات دول عبارة عن خطوط موبايل عايز أعملهم صفحة لإدارتهم وتسليمهم وبردو بفلتر لكل شبكة
// مع بيانات كل شبكة».
//
// The company's SIM lines on its three networks' business accounts: a register of its own, beside
// the assets rather than inside them — a line is a number on a network's account, not a device
// with a serial, a category and a specifications table. It is handed over and returned the way a
// device is — on grants of its own since 2026-11-17 (`itMobileLine.*`, page «خطوط المحمول»; the
// asset grants carried it before) — and an employee signs the same department form for it («إقرار
// استلام», the F-14 series); a tracker SIM is held by a CAR instead, written as the car's code and
// plate the way the network's sheet names it.
//
// As with assets, `status` and `currentAssignmentId` are on no write schema: they follow from the
// named actions (hand over / return / suspend / reactivate) and nothing else.

export const IT_MOBILE_NETWORKS = ['vodafone', 'etisalat', 'orange'] as const;
export const ItMobileNetworkSchema = z.enum(IT_MOBILE_NETWORKS);
export type ItMobileNetwork = z.infer<typeof ItMobileNetworkSchema>;

/** The networks' own names — what a paper prints, in either language. */
export const IT_MOBILE_NETWORK_NAMES: Readonly<
  Record<ItMobileNetwork, { ar: string; en: string }>
> = {
  vodafone: { ar: 'فودافون', en: 'Vodafone' },
  etisalat: { ar: 'اتصالات', en: 'Etisalat' },
  orange: { ar: 'أورانج', en: 'Orange' },
};

/**
 * `inStock` — with IT, nobody holds it; `assigned` — an employee or a car holds it (one OPEN
 * custody interval); `suspended` — stopped on the network, and held by nobody until reactivated.
 */
export const IT_MOBILE_LINE_STATUSES = ['inStock', 'assigned', 'suspended'] as const;
export const ItMobileLineStatusSchema = z.enum(IT_MOBILE_LINE_STATUSES);
export type ItMobileLineStatus = z.infer<typeof ItMobileLineStatusSchema>;

/** A physical SIM carries its ICCID; an eSIM has no card to read one from. */
export const IT_MOBILE_SIM_KINDS = ['physical', 'esim'] as const;
export const ItMobileSimKindSchema = z.enum(IT_MOBILE_SIM_KINDS);
export type ItMobileSimKind = z.infer<typeof ItMobileSimKindSchema>;

/** Who holds a line: an employee, or a car (the SIM inside its tracker). */
export const IT_MOBILE_LINE_HOLDER_KINDS = ['employee', 'vehicle'] as const;
export const ItMobileLineHolderKindSchema = z.enum(IT_MOBILE_LINE_HOLDER_KINDS);
export type ItMobileLineHolderKind = z.infer<typeof ItMobileLineHolderKindSchema>;

/**
 * «مسلسل الشريحة» — the ICCID printed on the card: 18 to 22 digits, typed in either digit set and
 * with any spaces or dashes the card groups it by; stored as ASCII digits, as a STRING (a number
 * of that length loses its last digits).
 */
export const ItMobileSimSerialSchema = z
  .string()
  .check(validBeforeTransform())
  .transform((raw) => asciiDigits(raw).replace(/[\s-]/gu, ''))
  .pipe(z.string().regex(/^\d{18,22}$/u, 'a SIM serial is 18 to 22 digits'));

/** The open custody interval of a line, as the register shows it beside the line. */
export interface ItMobileLineHolderDto {
  assignmentId: string;
  kind: ItMobileLineHolderKind;
  /** An employee holder; null for a car. */
  employeeId: string | null;
  /** Read through the platform directory at response time — null when it cannot be read. */
  employeeCode: string | null;
  employeeName: string | null;
  /** A car holder — its code and plate as written when it was handed over; null for an employee. */
  vehicleCode: string | null;
  vehiclePlate: string | null;
  assignedAt: string;
  /** The acknowledgment the employee signed — null for a car, which signs nothing. */
  receiptId: string | null;
  receiptSigned: boolean | null;
}

export interface ItMobileLineDto {
  id: string;
  network: ItMobileNetwork;
  /** The 11-digit local number («01…»), ASCII. Unique in the register. */
  phoneNumber: string;
  /** The network account the line is billed on («9.000003»). */
  accountNumber: string | null;
  /** «الباقة» — the network's own name for the plan. */
  ratePlan: string | null;
  simKind: ItMobileSimKind;
  /** The ICCID; null for an eSIM, or a card nobody read. Unique in the register when present. */
  simSerial: string | null;
  status: ItMobileLineStatus;
  /** The branch the line is kept by — the scope it is read and written under. */
  branchId: string;
  notes: string | null;
  /** Head of the OPEN custody interval — null unless `assigned`. */
  currentAssignmentId: string | null;
  /** The open interval itself, resolved for the register; null unless `assigned`. */
  holder: ItMobileLineHolderDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const mobileLineCore = {
  network: ItMobileNetworkSchema,
  phoneNumber: PhoneNumberSchema,
  accountNumber: z.string().trim().min(1).check(utf16Max(40)).optional(),
  ratePlan: z.string().trim().min(1).check(utf16Max(120)).optional(),
  simKind: ItMobileSimKindSchema.default('physical'),
  simSerial: ItMobileSimSerialSchema.optional(),
  branchId: objectId(),
  notes: z.string().trim().check(utf16Max(2000)).optional(),
};

const refuseEsimSerial = (
  value: { simKind?: ItMobileSimKind | undefined; simSerial?: string | null | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (value.simKind === 'esim' && typeof value.simSerial === 'string') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['simSerial'],
      message: 'an eSIM has no card serial',
    });
  }
};

export const CreateItMobileLineSchema = z
  .object(mobileLineCore)
  .strict()
  .superRefine(refuseEsimSerial);
export type CreateItMobileLine = z.infer<typeof CreateItMobileLineSchema>;

/** The register's facts, edited — never the status or the holder, which only the actions move. */
export const UpdateItMobileLineSchema = z
  .object({
    network: ItMobileNetworkSchema.optional(),
    phoneNumber: PhoneNumberSchema.optional(),
    accountNumber: mobileLineCore.accountNumber.unwrap().nullable().optional(),
    ratePlan: mobileLineCore.ratePlan.unwrap().nullable().optional(),
    simKind: ItMobileSimKindSchema.optional(),
    simSerial: ItMobileSimSerialSchema.nullable().optional(),
    branchId: objectId().optional(),
    notes: mobileLineCore.notes.unwrap().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .superRefine(refuseEsimSerial);
export type UpdateItMobileLine = z.infer<typeof UpdateItMobileLineSchema>;

export const ListItMobileLinesQuerySchema = PaginationQuerySchema.extend({
  /** Matches the number, the SIM serial, the plan, the account, a car's code or plate, the notes. */
  search: z.string().trim().check(utf16Max(100)).optional(),
  /** Comma-separated; absent or empty → every network. */
  networks: listQuery(ItMobileNetworkSchema, IT_MOBILE_NETWORKS.length),
  status: ItMobileLineStatusSchema.optional(),
  branchId: objectId().optional(),
  /** The lines this employee holds right now — an OPEN interval, not a past one. */
  holderEmployeeId: objectId().optional(),
  /** Lines held by an employee, or by a car. */
  holderKind: ItMobileLineHolderKindSchema.optional(),
}).strict();
export type ListItMobileLinesQuery = z.infer<typeof ListItMobileLinesQuerySchema>;

/**
 * «مع بيانات كل شبكة» — each network's figures under the register's filters (everything but the
 * network itself and the paging): how many lines, in which state, on which accounts and plans.
 */
export const ItMobileLinesSummaryQuerySchema = z
  .object({
    search: ListItMobileLinesQuerySchema.shape.search,
    status: ListItMobileLinesQuerySchema.shape.status,
    branchId: ListItMobileLinesQuerySchema.shape.branchId,
    holderEmployeeId: ListItMobileLinesQuerySchema.shape.holderEmployeeId,
    holderKind: ListItMobileLinesQuerySchema.shape.holderKind,
  })
  .strict();
export type ItMobileLinesSummaryQuery = z.infer<typeof ItMobileLinesSummaryQuerySchema>;

export interface ItMobileLineCountDto {
  /** An account number or a plan name; null for the lines that have none. */
  value: string | null;
  count: number;
}

export interface ItMobileNetworkSummaryDto {
  network: ItMobileNetwork;
  total: number;
  inStock: number;
  assigned: number;
  suspended: number;
  /** Largest first. */
  accounts: ItMobileLineCountDto[];
  /** Largest first. */
  ratePlans: ItMobileLineCountDto[];
}

/** One entry per network, in `IT_MOBILE_NETWORKS` order — a network with no lines counts zero. */
export interface ItMobileLinesSummaryDto {
  networks: ItMobileNetworkSummaryDto[];
}

/**
 * Hand a line over (named, like every custody action — no `version`): to an EMPLOYEE, who signs an
 * acknowledgment for it, or to a CAR, written by its code and/or plate. Exactly one of the two.
 */
export const AssignItMobileLineSchema = z
  .object({
    employeeId: objectId().optional(),
    vehicleCode: z.string().trim().min(1).check(utf16Max(40)).optional(),
    vehiclePlate: z.string().trim().min(1).check(utf16Max(40)).optional(),
    assignedAt: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(500)).optional(),
    /** The number printed on the acknowledgment the employee signed (F-14). Employees only. */
    formNumber: ItCustodyReceiptNumberSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const toCar = value.vehicleCode !== undefined || value.vehiclePlate !== undefined;
    if ((value.employeeId === undefined) === !toCar) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['employeeId'],
        message: 'a line is handed over to an employee or to a car — exactly one',
      });
    }
    if (toCar && value.formNumber !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['formNumber'],
        message: 'a car signs no acknowledgment',
      });
    }
  });
export type AssignItMobileLine = z.infer<typeof AssignItMobileLineSchema>;

export const ReturnItMobileLineSchema = z
  .object({
    returnedAt: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict();
export type ReturnItMobileLine = z.infer<typeof ReturnItMobileLineSchema>;

/** Suspend (a line in stock) or reactivate (a suspended one): when, and why. */
export const ItMobileLineStatusActionSchema = z
  .object({
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict();
export type ItMobileLineStatusAction = z.infer<typeof ItMobileLineStatusActionSchema>;

export const ItMobileLineIdParamSchema = z.object({ id: objectId() }).strict();

// ── Mobile lines: custody intervals ─────────────────────────────────────────

export interface ItMobileLineAssignmentDto {
  id: string;
  lineId: string;
  /** The line's network, number and plan, read at response time under the caller's scope. */
  network: ItMobileNetwork | null;
  phoneNumber: string | null;
  ratePlan: string | null;
  holderKind: ItMobileLineHolderKind;
  assignedToEmployeeId: string | null;
  assignedToEmployeeCode: string | null;
  assignedToEmployeeName: string | null;
  vehicleCode: string | null;
  vehiclePlate: string | null;
  assignedByUserId: string | null;
  assignedAt: string;
  /** `null` while the interval is OPEN. */
  returnedAt: string | null;
  returnedToUserId: string | null;
  notes: string | null;
  /** The line's branch when the interval opened. */
  branchId: string;
  receiptId: string | null;
  receiptSigned: boolean | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const ListItMobileLineAssignmentsQuerySchema = PaginationQuerySchema.extend({
  /** `true` → only open intervals; `false` → only closed ones. Omitted → both. */
  open: booleanQuery().optional(),
  lineId: objectId().optional(),
  employeeId: objectId().optional(),
  branchId: objectId().optional(),
}).strict();
export type ListItMobileLineAssignmentsQuery = z.infer<
  typeof ListItMobileLineAssignmentsQuerySchema
>;

// ── Mobile lines: the acknowledgment (إقرار استلام, F-14) ──────────────────
//
// The department's form, with the line's facts where a device's would be: «بأنني قد استلمت خط
// محمول رقم … وبياناته كالتالي:» and a table — network, number, SIM serial, plan. ONE line per
// paper, so the form's wording (لاستخدامه، عليه، برده) is the form's own. Its number comes from the
// same F-14 counter as the devices' papers: one department, one series, every print one more.

/** The Files category a signed line acknowledgment is filed under. */
export const IT_MOBILE_LINE_RECEIPT_FILE_CATEGORY = 'it-mobile-line-receipts';

/** Print before the hand-over: the employee and the line, checked exactly as the hand-over will. */
export const PreviewItMobileLineReceiptSchema = z
  .object({
    lineId: objectId(),
    employeeId: objectId(),
    assignedAt: z.coerce.date().optional(),
  })
  .strict();
export type PreviewItMobileLineReceipt = z.infer<typeof PreviewItMobileLineReceiptSchema>;

export interface ItMobileLineReceiptLineDto {
  lineId: string;
  /** The interval it opened — null on a preview, which opens nothing. */
  assignmentId: string | null;
  network: ItMobileNetwork;
  phoneNumber: string;
  simKind: ItMobileSimKind;
  simSerial: string | null;
  ratePlan: string | null;
  accountNumber: string | null;
}

/**
 * The paper: the device acknowledgment's header, and the one line it is for. A line is held by an
 * employee or a car, never by a department, so the device paper's `custodian` is not carried.
 */
export interface ItMobileLineReceiptDocumentDto extends Omit<
  ItCustodyReceiptDocumentDto,
  'lines' | 'custodian'
> {
  line: ItMobileLineReceiptLineDto;
}

export interface ItMobileLineReceiptDto extends ItMobileLineReceiptDocumentDto {
  id: string;
  issuedByUserId: string | null;
  branchId: string;
  signedCopy: ItCustodyReceiptSignedCopyDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A hand-over's answer: the line, and the acknowledgment it recorded (null for a car). */
export interface ItMobileLineAssignResultDto {
  line: ItMobileLineDto;
  receipt: ItMobileLineReceiptDto | null;
}

// ── Mobile lines: history ───────────────────────────────────────────────────

export const IT_MOBILE_LINE_EVENT_TYPES = [
  'registered',
  'updated',
  'assigned',
  'returned',
  'suspended',
  'reactivated',
] as const;
export const ItMobileLineEventTypeSchema = z.enum(IT_MOBILE_LINE_EVENT_TYPES);
export type ItMobileLineEventType = z.infer<typeof ItMobileLineEventTypeSchema>;

export interface ItMobileLineHistoryEntryDto {
  id: string;
  lineId: string;
  type: ItMobileLineEventType;
  at: string;
  actorUserId: string | null;
  actorName: string;
  /** Per type, never probed: `assigned` → holder; `updated` → fields; … (as for assets). */
  metadata: Record<string, unknown>;
  notes: string | null;
}

export const ListItMobileLineHistoryQuerySchema = PaginationQuerySchema.extend({
  type: ItMobileLineEventTypeSchema.optional(),
}).strict();
export type ListItMobileLineHistoryQuery = z.infer<typeof ListItMobileLineHistoryQuerySchema>;

// ── Consumables — المستهلكات (FR-20) ────────────────────────────────────────
//
// «وعايز بقى شاشة تانية تحت خطوط المحمول تكون للمستهلكات زي: حبارات - كابلات بأنواعها - كونفرترات
// (محولات) بأنواعها - ماوس - كيبرود - رامات - هاردات - فلاشات - وهكذا .. وأقدر أحدد عندي Stock إيه من
// كل واحده وإيه الهالك وأتبدل لمين واطبعله مذكره ولو حاجة بتتركب فى حاجة تانية زى الهرد والماوس
// والكابلات أقدر أذكر الجهاز اللى أتركب عليه من اللأصول».
//
// A store of its own, beside the spare parts rather than inside them: a spare part leaves the store
// only through a maintenance order (FR-9), a consumable is handed to a person — on a memo they sign
// — and may be named as installed on one of the register's assets. Each branch keeps its own stock,
// so an item is a row PER BRANCH; its quantities are derived from an append-only ledger and moved
// atomically with it, and are on no write schema. Its own grants since 2026-11-17
// (`itConsumable.*`, page «المستهلكات»); the asset grants carried it before.

/**
 * Every way stock moves: in from a delivery, out to a person, out as scrap, back from a person — and
 * between two branches' stores («ممكن أنقل 5 لفرع تاني»): out of one (`transferredOut`) and into the
 * other (`transferredIn`), the pair written together and sharing one `transferId`.
 */
export const IT_CONSUMABLE_MOVEMENT_KINDS = [
  'received',
  'issued',
  'scrapped',
  'returned',
  'transferredOut',
  'transferredIn',
] as const;
export const ItConsumableMovementKindSchema = z.enum(IT_CONSUMABLE_MOVEMENT_KINDS);
export type ItConsumableMovementKind = z.infer<typeof ItConsumableMovementKindSchema>;

/**
 * Why an item is issued: a new need, or in place of a damaged one («بدل تالف») — the damaged unit
 * is then counted as scrap, though it was never on hand.
 */
export const IT_CONSUMABLE_ISSUE_REASONS = ['new', 'replacement'] as const;
export const ItConsumableIssueReasonSchema = z.enum(IT_CONSUMABLE_ISSUE_REASONS);
export type ItConsumableIssueReason = z.infer<typeof ItConsumableIssueReasonSchema>;

export interface ItConsumableDto {
  id: string;
  /** Server-allocated, permanent («CON-00001»). */
  code: string;
  /** «حبر HP 85A», «كابل HDMI 3 متر» — a plain name, as the IT team calls it. */
  name: string;
  /** Its type — an IT catalog row of kind `consumableType` («حبارات», «كابلات» …). */
  typeId: string;
  /** «قطعة», «علبة», «متر». */
  unit: string;
  /** The branch whose store keeps it — the scope it is read and written under. */
  branchId: string;
  minQty: number | null;
  notes: string | null;
  active: boolean;
  /** What the store holds now. */
  onHandQty: number;
  /** Everything ever issued from it. */
  issuedQty: number;
  /** Everything ever scrapped — from the store, and the damaged units issues replaced. */
  scrappedQty: number;
  /** On hand at or below the minimum — a reorder hint, not a stored state. */
  belowMin: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const consumableQty = zod3Number().check(integer()).min(1).max(1_000_000);

const consumableCore = {
  name: z.string().trim().min(1).check(utf16Max(200)),
  typeId: objectId(),
  unit: z.string().trim().min(1).check(utf16Max(20)),
  branchId: objectId(),
  minQty: zod3Number().check(integer()).min(0).max(1_000_000).optional(),
  notes: z.string().trim().check(utf16Max(2000)).optional(),
};

/** No quantity is a field: an opening quantity is a `received` movement written with the item. */
export const CreateItConsumableSchema = z
  .object({ ...consumableCore, openingQty: consumableQty.optional() })
  .strict();
export type CreateItConsumable = z.infer<typeof CreateItConsumableSchema>;

/** The store's facts, edited — never a quantity, and never the branch: a store's item stays in it. */
export const UpdateItConsumableSchema = z
  .object({
    name: consumableCore.name.optional(),
    typeId: objectId().optional(),
    unit: consumableCore.unit.optional(),
    minQty: zod3Number().check(integer()).min(0).max(1_000_000).nullable().optional(),
    notes: z.string().trim().check(utf16Max(2000)).nullable().optional(),
    active: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateItConsumable = z.infer<typeof UpdateItConsumableSchema>;

export const ListItConsumablesQuerySchema = PaginationQuerySchema.extend({
  /** Matches the code and the name. */
  search: z.string().trim().check(utf16Max(200)).optional(),
  typeId: objectId().optional(),
  branchId: objectId().optional(),
  /** `true` → on hand at or below the item's own minimum. */
  belowMin: booleanQuery().optional(),
  active: booleanQuery().optional(),
}).strict();
export type ListItConsumablesQuery = z.infer<typeof ListItConsumablesQuerySchema>;

/** «توريد» — stock in. */
export const ReceiveItConsumableSchema = z
  .object({
    qty: consumableQty,
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type ReceiveItConsumable = z.infer<typeof ReceiveItConsumableSchema>;

/** «هالك» — out of the store as scrap; why is the record. */
export const ScrapItConsumableSchema = z
  .object({
    qty: consumableQty,
    reason: z.string().trim().min(1).check(utf16Max(500)),
    at: z.coerce.date().optional(),
  })
  .strict();
export type ScrapItConsumable = z.infer<typeof ScrapItConsumableSchema>;

/** «مرتجع» — back to the store in working order, from a person when known. */
export const ReturnItConsumableSchema = z
  .object({
    qty: consumableQty,
    employeeId: objectId().optional(),
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
  })
  .strict();
export type ReturnItConsumable = z.infer<typeof ReturnItConsumableSchema>;

/**
 * «قراءة عداد الطابعة» — a printer's counter as its display shows it: whole pages, cumulative
 * (2026-11-19, «عايز يبقى فى Counter لعدد لورق المطبوع للطابعة اللى بيركب عليها الحبارة»).
 */
export const IT_PRINTER_COUNTER_MAX = 999_999_999;
const printerCounterReading = zod3Number().check(integer()).min(0).max(IT_PRINTER_COUNTER_MAX);

/** One item of an issue — one row of the memo. */
export const ItConsumableIssueLineSchema = z
  .object({
    consumableId: objectId(),
    qty: consumableQty,
    reason: ItConsumableIssueReasonSchema.default('new'),
    /** «الجهاز اللى أتركب عليه» — the register's asset it was installed on, if any. */
    assetId: objectId().optional(),
    /**
     * The counter of the printer named in `assetId` as this toner goes in. Required by the SERVER
     * when the item's type `requiresCounterReading` (with `assetId`, and `qty` 1 — one cartridge a
     * line), and refused on any other item: the contract cannot see the type. The server also holds
     * it STRICTLY above the printer's last reading, and strictly below a later one when the issue is
     * backdated (`IT_CONSUMABLE_COUNTER_BELOW_PREVIOUS` / `…_ABOVE_NEXT`).
     */
    counterReading: printerCounterReading.optional(),
    /**
     * «تم تصفير عداد الطابعة» — the printer's counter was reset: this reading may be at or below the
     * printer's last one, and starts its count again (the pages across it are unknown). Absent = false.
     */
    counterReset: z.boolean().optional(),
  })
  .strict();
export type ItConsumableIssueLine = z.infer<typeof ItConsumableIssueLineSchema>;

/** A memo is a page, not a register — and an item is on it once. */
export const IT_CONSUMABLE_ISSUE_MAX_LINES = 20;

/**
 * «صرف لموظف»: one employee — or one department at one place, signed for by its responsible person
 * («صرف لإدارة») — one or more items from ONE branch's store, ONE memo — in one transaction, so the
 * paper never lists what the store did not give, nor the reverse. A department's place must be in
 * the store's branch (the SERVER's refusal, `department.locationId` `OTHER_BRANCH`).
 *
 * The printer counter's own cross-field rules: a reset names the reading it starts from; a reading
 * belongs to the printer the line names; and two lines on ONE printer carry ONE reading — one memo
 * has one `at`, and a printer has one display, so its lines are one placement on its counter. They
 * hold whoever the memo is for: a toner onto a department-held printer takes its reading too.
 */
export const IssueItConsumablesSchema = z
  .object({
    /** Who it goes to — exactly one of the two. */
    employeeId: objectId().optional(),
    department: ItCustodianDepartmentInputSchema.optional(),
    issuedAt: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
    lines: z.array(ItConsumableIssueLineSchema).min(1).max(IT_CONSUMABLE_ISSUE_MAX_LINES),
  })
  .strict()
  .superRefine((value, ctx) => {
    refineOneHolder(value, ctx, 'a memo is issued to an employee or to a department — exactly one');
    const seen = new Set<string>();
    /** The first reading line of each printer — what every later line on it must repeat. */
    const readingOf = new Map<string, { reading: number; reset: boolean }>();
    value.lines.forEach((line, index) => {
      if (seen.has(line.consumableId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', index, 'consumableId'],
          message: 'an item appears on the memo twice',
        });
      }
      seen.add(line.consumableId);

      if (line.counterReset === true && line.counterReading === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', index, 'counterReset'],
          message: 'a reset names the reading it starts from',
        });
      }
      if (line.counterReading === undefined) return;
      if (line.assetId === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', index, 'assetId'],
          message: 'a counter reading belongs to the printer the item is installed on',
        });
        return;
      }
      const reading = { reading: line.counterReading, reset: line.counterReset === true };
      const first = readingOf.get(line.assetId);
      if (first === undefined) {
        readingOf.set(line.assetId, reading);
      } else if (first.reading !== reading.reading || first.reset !== reading.reset) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', index, 'counterReading'],
          message: 'two lines on one printer carry one counter reading',
        });
      }
    });
  });
export type IssueItConsumables = z.infer<typeof IssueItConsumablesSchema>;

/** One item of a transfer — how many of it leave its store. */
export const ItConsumableTransferLineSchema = z
  .object({ consumableId: objectId(), qty: consumableQty })
  .strict();
export type ItConsumableTransferLine = z.infer<typeof ItConsumableTransferLineSchema>;

/** A transfer carries a few shelves' worth, as a memo does — the screen's page, at most. */
export const IT_CONSUMABLE_TRANSFER_MAX_LINES = 50;

/**
 * «تحويل إلى فرع» — «لو مثلاً فى 10 ماوس .. فممكن أنقل 5 لفرع تاني»: one or more items of ONE
 * branch's store, each with how many, to ONE other branch, at once and with no paper («السجل
 * كفاية»). In one transaction: every line leaves its store and reaches the other or none does. Each
 * reaches the other store's item of the SAME name (a store holds one item per name), which is made
 * there — same name, type and unit — when that store has none yet.
 */
export const TransferItConsumablesSchema = z
  .object({
    toBranchId: objectId(),
    at: z.coerce.date().optional(),
    notes: z.string().trim().check(utf16Max(2000)).optional(),
    lines: z.array(ItConsumableTransferLineSchema).min(1).max(IT_CONSUMABLE_TRANSFER_MAX_LINES),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.lines.forEach((line, index) => {
      if (seen.has(line.consumableId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', index, 'consumableId'],
          message: 'an item appears on the transfer twice',
        });
      }
      seen.add(line.consumableId);
    });
  });
export type TransferItConsumables = z.infer<typeof TransferItConsumablesSchema>;

/** One line of a transfer, as it was written — both stores' items. */
export interface ItConsumableTransferLineDto {
  fromConsumableId: string;
  fromCode: string;
  toConsumableId: string;
  toCode: string;
  name: string;
  unit: string;
  qty: number;
  /** The receiving store had no item of that name: this transfer made it. */
  created: boolean;
}

export interface ItConsumableTransferResultDto {
  transferId: string;
  fromBranchId: string;
  toBranchId: string;
  at: string;
  lines: ItConsumableTransferLineDto[];
}

export const ItConsumableIdParamSchema = z.object({ id: objectId() }).strict();

/** One movement of the ledger, labelled for the register at response time. */
export interface ItConsumableMovementDto {
  id: string;
  consumableId: string;
  kind: ItConsumableMovementKind;
  /** Always positive — the kind says which way it moved. */
  qty: number;
  at: string;
  branchId: string;
  consumableCode: string | null;
  consumableName: string | null;
  typeId: string | null;
  /** The person an issue went to, or a return came from. Null on an issue to a department. */
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  /**
   * An issue to a department: the department, the place, and who signed the memo for it — labelled
   * at response time (a name is null when it cannot be read). All null on every other row.
   */
  departmentId: string | null;
  departmentName: { ar: string; en: string } | null;
  locationId: string | null;
  locationName: { ar: string; en: string } | null;
  responsibleEmployeeId: string | null;
  responsibleEmployeeCode: string | null;
  responsibleEmployeeName: string | null;
  /** The asset an issued item was installed on. */
  assetId: string | null;
  assetCode: string | null;
  assetName: string | null;
  /**
   * `issued`, of a type that takes the printer's counter: the reading of the printer (`assetId`)
   * when it went in — as typed, or as «تعديل الجهاز» last corrected it. Null on every other row, and
   * on a toner issued before the counter was asked (2026-11-19).
   */
  counterReading: number | null;
  /** «تم تصفير عداد الطابعة» — that reading started the printer's counter again. False otherwise. */
  counterReset: boolean;
  /** Issued: `new` | `replacement`; scrapped: why. Null otherwise. */
  reason: string | null;
  memoId: string | null;
  memoNumber: number | null;
  /** Whether the memo's signed copy is filed; null when there is no memo (or it is gone). */
  memoSigned: boolean | null;
  /** A transfer between two stores: the id both of its movements share. Null otherwise. */
  transferId: string | null;
  /** `transferredOut`: the branch it went to; `transferredIn`: the branch it came from. */
  counterpartBranchId: string | null;
  /** The other store's item of the same transfer (same name, the other branch). */
  counterpartConsumableId: string | null;
  counterpartConsumableCode: string | null;
  byUserId: string | null;
  notes: string | null;
  /**
   * The row's `__v` — what «تعديل الجهاز» sends back, so a change somebody else made first is a
   * conflict rather than overwritten. It moves only when that one correctable fact does.
   */
  version: number;
  createdAt: string;
}

/**
 * «تعديل الجهاز» — «وضيف إمكانية تعديل الجهاز اللى عليه المستهلك بعد التسليم» (2026-11-17): the device an
 * ISSUED unit sits in, corrected after the issue — the ledger's one correctable fact, because it
 * describes the unit and moves no quantity. `null` is «بدون جهاز». The memo's line follows it, so a
 * reprint prints the new device; the signed copy already filed stays as it is.
 *
 * On a COUNTED issue (its row carries a `counterReading`) the reading taken on the device is part of
 * that one fact (2026-11-19): it moves with the device and is checked again on the printer it lands
 * on; the same device with a new reading corrects it; «بدون جهاز» takes it off with the device. The
 * rule follows the ROW, never the type's flag as it stands now — an issue recorded without a reading
 * takes none afterwards.
 */
export const SetItConsumableInstalledOnSchema = z
  .object({
    assetId: objectId().nullable(),
    /**
     * A counted issue only: the reading on the device named — required by the server whenever the
     * row carries a reading and `assetId` names a device (the same device included: that corrects
     * it), and refused on a row recorded without one.
     */
    counterReading: printerCounterReading.optional(),
    /** «تم تصفير عداد الطابعة» on that reading. Absent = false. */
    counterReset: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.assetId === null &&
      (value.counterReading !== undefined || value.counterReset === true)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterReading'],
        message: 'a counter reading belongs to a device; «بدون جهاز» takes none',
      });
    }
    if (value.counterReset === true && value.counterReading === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterReset'],
        message: 'a reset names the reading it starts from',
      });
    }
  });
export type SetItConsumableInstalledOn = z.infer<typeof SetItConsumableInstalledOnSchema>;

export const ListItConsumableMovementsQuerySchema = PaginationQuerySchema.extend({
  kind: ItConsumableMovementKindSchema.optional(),
  consumableId: objectId().optional(),
  typeId: objectId().optional(),
  /** The person an issue went to (or a return came from) — never a department's signer. */
  employeeId: objectId().optional(),
  /** Issues to this department. */
  departmentId: objectId().optional(),
  /** Issues to a department at this place. */
  locationId: objectId().optional(),
  /** Issues to a department this person signed the memo for. */
  responsibleEmployeeId: objectId().optional(),
  assetId: objectId().optional(),
  branchId: objectId().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** The item's code or name. */
  search: z.string().trim().check(utf16Max(200)).optional(),
}).strict();
export type ListItConsumableMovementsQuery = z.infer<typeof ListItConsumableMovementsQuerySchema>;

// ── Consumables: the printer counter («عداد الطابعة», 2026-11-19) ─────────────
//
// A printer's readings are the `counterReading`s of the counted issues onto it, ordered by `at`
// then id, across every store. The pages a cartridge printed are never stored: they are the next
// reading of the SAME item (by name) on that printer, less its own, computed when read — so a
// device change, a correction or a rename is always reflected. A reset starts the count again, and
// every pair across it is of unknown pages. Each answer is one object over the whole timeline, not
// a page: the pairing needs every row, and a printer has dozens a year.

/** One reading of a printer's counter — `GET /it/assets/:id/counter-readings`. */
export interface ItPrinterCounterReadingDto {
  movementId: string;
  at: string;
  reading: number;
  /** The counter started again here: every cartridge it replaced is of unknown pages. */
  reset: boolean;
  /** The toner the reading was taken with. */
  consumableId: string;
  consumableCode: string | null;
  consumableName: string | null;
  /**
   * The previous cartridge of the SAME item on this printer, and what it printed (this reading less
   * its own). `pages` is null when a reset lies between them. The whole field is null when this is
   * that item's first on the printer (a new model or colour).
   */
  replaced: { movementId: string; at: string; reading: number; pages: number | null } | null;
}

export interface ItPrinterCounterDto {
  assetId: string;
  /**
   * The newest reading — `readings[0]` without its pairing, with the toner it was taken with: what
   * «صرف» shows under the reading field («آخر قراءة مسجّلة لهذه الطابعة»). An issue dated at or after
   * it must read strictly above it unless it ticks «تم تصفير عداد الطابعة» (a backdated one is judged
   * by the server against the readings around its date). Null: no reading yet.
   */
  latest: Omit<ItPrinterCounterReadingDto, 'replaced'> | null;
  /** Newest first. */
  readings: ItPrinterCounterReadingDto[];
}

/** One cartridge of a toner item, on the printer it went into. */
export interface ItConsumableCartridgeDto {
  movementId: string;
  at: string;
  assetId: string;
  assetCode: string | null;
  assetName: string | null;
  installReading: number;
  /**
   * The next cartridge of the same item (by name, from any store) on that printer. Null: none yet —
   * this is still the latest of its item there.
   */
  removedAt: string | null;
  removedReading: number | null;
  /** removedReading − installReading. Null while not replaced, or when a reset lies between. */
  pages: number | null;
}

/** A toner item's cartridge life — `GET /it/consumables/:id/cartridges`. */
export interface ItConsumableCartridgesDto {
  consumableId: string;
  /** The mean of the known `pages`, rounded. Null when none is known. */
  averagePages: number | null;
  /** How many cartridges that mean is over. */
  counted: number;
  /** Newest first. */
  cartridges: ItConsumableCartridgeDto[];
}

// ── Consumables: the memo (مذكرة صرف مستهلكات) ─────────────────────────────

/** The Files category a signed memo is filed under. */
export const IT_CONSUMABLE_MEMO_FILE_CATEGORY = 'it-consumable-memos';

/** The memo's own series — «EGYCASH-IT-CON-0001», one more on every issue. */
export const IT_CONSUMABLE_MEMO_FORM = { prefix: 'EGYCASH-IT-CON', digits: 4 } as const;

export const formatConsumableMemoNumber = (memoNumber: number): string =>
  `${IT_CONSUMABLE_MEMO_FORM.prefix}-${String(memoNumber).padStart(IT_CONSUMABLE_MEMO_FORM.digits, '0')}`;

export interface ItConsumableMemoLineDto {
  consumableId: string;
  movementId: string;
  code: string;
  name: string;
  /** The item's type, as it was named when the memo was written. */
  typeName: { ar: string; en: string } | null;
  unit: string;
  qty: number;
  reason: ItConsumableIssueReason;
  assetId: string | null;
  assetCode: string | null;
  assetName: string | null;
}

/** The paper — what the printed memo shows, as it was written (a snapshot). */
export interface ItConsumableMemoDocumentDto {
  memoNumber: number;
  issuedAt: string;
  /**
   * The SIGNER — the employee it went to, or, on a department memo, the responsible person who
   * received it for the department («المستلم عن الإدارة»). The name, code and job are the signer's.
   */
  employeeId: string;
  employeeName: string | null;
  employeeCode: string | null;
  jobTitle: { ar: string; en: string } | null;
  /**
   * A department memo — «لصالح إدارة … بموقع …»: the department and the place, as named when the
   * memo was written. Null on an employee's memo, and on every memo written before 2026-11-19.
   */
  custodian: ItCustodianDepartmentDto | null;
  /** Who issued it — the IT signature block's name. */
  issuedByName: string | null;
  notes: string | null;
  lines: ItConsumableMemoLineDto[];
}

export interface ItConsumableMemoDto extends ItConsumableMemoDocumentDto {
  id: string;
  branchId: string;
  issuedByUserId: string | null;
  signedCopy: ItCustodyReceiptSignedCopyDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** An issue's answer: the memo to print at once, and the items as they now stand. */
export interface ItConsumableIssueResultDto {
  memo: ItConsumableMemoDto;
  consumables: ItConsumableDto[];
}

// ── The IT home dashboard (design §11) ──────────────────────────────────────
//
// «عايزك تعمل فى الـ /it الرئيسية.. Dashboard بدل اللى موجود فيها يظهر إجمالى الأصول وإيه فى
// المخزن وإيه متسلم بس أقدر أفلتر بـالفئة.. من خلال Drop Down بـ Multiselection». Derived queries
// over the live collections — no new collection, no stored figure (§11).

/** The dashboard's filters: one or more categories, one branch — both optional. */
export const ItDashboardQuerySchema = z
  .object({
    categoryId: listQuery(objectId()),
    branchId: objectId().optional(),
  })
  .strict();
export type ItDashboardQuery = z.infer<typeof ItDashboardQuerySchema>;

/** How many assets are in each state, and all of them. */
export interface ItAssetStatusCountsDto {
  inStock: number;
  assigned: number;
  underMaintenance: number;
  disposed: number;
  total: number;
}

export interface ItDashboardAssetsDto {
  /** Under both filters. */
  totals: ItAssetStatusCountsDto;
  /**
   * Every category the reader's assets fall in, under the BRANCH filter only — so the panel can
   * show the categories not chosen beside the chosen ones.
   */
  byCategory: (ItAssetStatusCountsDto & { categoryId: string })[];
  /** Every branch the reader's assets are in, under the CATEGORY filter only. */
  byBranch: (ItAssetStatusCountsDto & { branchId: string })[];
  /** «يحتاج متابعة» — under both filters. */
  attention: {
    /** Open custody intervals whose holder HR shows as having left (FR-13). */
    heldByLeavers: number;
    /** Open intervals handed over on a receipt whose signed copy is not filed. */
    receiptsAwaitingSignature: number;
    /** Open intervals past their «موعد الإعادة». */
    overdueReturns: number;
    /** Assets (not disposed) whose warranty ends within `warrantyWindowDays` from today. */
    warrantyEndingSoon: number;
    warrantyWindowDays: number;
  };
}

/** One line of «آخر الحركات»: an asset registered, handed over, returned, moved, serviced, disposed. */
export const IT_DASHBOARD_ACTIVITY_KINDS = [
  'registered',
  'assigned',
  'returned',
  'transferred',
  'maintenanceStarted',
  'maintenanceCompleted',
  'disposed',
] as const;
export type ItDashboardActivityKind = (typeof IT_DASHBOARD_ACTIVITY_KINDS)[number];

export interface ItDashboardActivityItemDto {
  /** The history entry's id, or the asset's own for a registration (which writes none). */
  id: string;
  kind: ItDashboardActivityKind;
  at: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  branchId: string;
  /** The person handed to (assigned, transferred to) or returned from; null otherwise. */
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  /**
   * The department handed to (assigned, transferred to) or returned from, and its place — when the
   * holder was a department («إدارة …»); null otherwise.
   */
  departmentId: string | null;
  departmentName: { ar: string; en: string } | null;
  locationName: { ar: string; en: string } | null;
  /** A move between branches. */
  fromBranchId: string | null;
  toBranchId: string | null;
}

export interface ItDashboardActivityDto {
  items: ItDashboardActivityItemDto[];
}

// ── Vehicle device checks — فحص أجهزة السيارة (FR-21) ──────────────────────
//
// «I need to create a new form for specific users to use on Mobile to inform about the car status»
// (docs/12-planning/it-vehicle-checks-design.md). One report per send: the car, the Cairo day the
// check is for, an answer per device, a note and up to five photos. Several reports per car per day
// are allowed; "the latest" is the latest `checkDate`, then the latest filing time.
//
// A report's car, day, answers and notes never change once filed; only photos are added, by the
// reporter, within `IT_VEHICLE_CHECK_PHOTO_WINDOW_HOURS`. `clientRequestId` makes a repeated send
// return the report that already exists. The car list's query is the shared
// `PaginationQuerySchema`; the items' labels live in the web's i18n, not here.

/** 'YYYY-MM-DD' that is a real calendar day — refuses 2026-02-30. */
const ymd = () => z.string().refine(isYmd, 'Expected a calendar day, YYYY-MM-DD');

/**
 * The eleven devices, in the owner's order: the screen; the eight cameras (front, right rear, left
 * rear, rear, driver's cabin, specialists' cabin, inside safe 1, inside safe 2); the DVR; the radio
 * (Motorola).
 */
export const IT_VEHICLE_CHECK_ITEMS = [
  'screen',
  'camera1',
  'camera2',
  'camera3',
  'camera4',
  'camera5',
  'camera6',
  'camera7',
  'camera8',
  'dvr',
  'radio',
] as const;
export type ItVehicleCheckItem = (typeof IT_VEHICLE_CHECK_ITEMS)[number];

/** «يعمل» / «لا يعمل». An item left unanswered is `null` (also a device the car does not have). */
export const IT_VEHICLE_CHECK_ANSWERS = ['works', 'notWorking'] as const;
export type ItVehicleCheckAnswer = (typeof IT_VEHICLE_CHECK_ANSWERS)[number];

export const IT_VEHICLE_CHECK_MAX_PHOTOS = 5;
/** Photos are added to one's own report within this many hours of filing it. */
export const IT_VEHICLE_CHECK_PHOTO_WINDOW_HOURS = 24;
export const IT_VEHICLE_CHECK_NOTES_MAX = 1000;

/**
 * «كمان عايز الملاحظة إجبارى لو فى حاجة لا تعمل» (2026-11-09): a report with any device «لا يعمل»
 * carries a note saying what is wrong. The form asks for it before sending, and the server refuses
 * a new report without it (`IT_VEHICLE_CHECK_NOTES_REQUIRED`).
 */
export const vehicleCheckNeedsNotes = (
  items: Partial<Record<ItVehicleCheckItem, ItVehicleCheckAnswer | null>> | undefined,
): boolean => IT_VEHICLE_CHECK_ITEMS.some((item) => items?.[item] === 'notWorking');

/**
 * «وكمان الصورة كدا كدا إجبارى فى كل الحالات» (2026-11-09): every report goes with at least one
 * photo. The form will not send without one. The server cannot hold a report to it, because photos
 * are uploaded after the report is filed (design §6.1). A report whose uploads all failed offers
 * «إعادة رفع الصور» only while its sent screen stays open: «تقرير لسيارة أخرى» and the back arrow
 * ask once before leaving it, and a reload asks while failed photos wait (a killed tab cannot).
 */
export const IT_VEHICLE_CHECK_MIN_PHOTOS = 1;
export const IT_VEHICLE_CHECK_PHOTO_FILE_CATEGORY = 'it-vehicle-check-photos';
export const IT_VEHICLE_CHECK_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IT_VEHICLE_CHECK_PHOTO_MAX_MB = 10;

const answer = z.enum(IT_VEHICLE_CHECK_ANSWERS).nullable().default(null);

/**
 * File a report. Every answer is optional — a missing key becomes `null` — and the schema requires
 * the car, the day and the request id. The day is never after today in Cairo. The service also
 * refuses a device «لا يعمل» with no note (`vehicleCheckNeedsNotes`, `IT_VEHICLE_CHECK_NOTES_REQUIRED`).
 */
export const CreateItVehicleCheckSchema = z
  .object({
    vehicleId: objectId(),
    checkDate: ymd().refine((d) => d <= cairoYmd(new Date()), 'checkDate is after today in Cairo'),
    items: z
      .object(
        Object.fromEntries(IT_VEHICLE_CHECK_ITEMS.map((k) => [k, answer])) as Record<
          ItVehicleCheckItem,
          typeof answer
        >,
      )
      .strict()
      .prefault({}),
    /** Trimmed; '' is dropped by the service (an empty note is absent). */
    notes: z.string().trim().check(utf16Max(IT_VEHICLE_CHECK_NOTES_MAX)).optional(),
    /** Made once per report by the form, so a repeated send is the same report. */
    clientRequestId: z.string().guid(),
  })
  .strict();
export type CreateItVehicleCheck = z.infer<typeof CreateItVehicleCheckSchema>;

export const ItVehicleCheckIdParamSchema = z.object({ id: objectId() }).strict();

/** The multipart field beside `file` on a photo upload; a repeated `clientPhotoId` adds nothing. */
export const ItVehicleCheckPhotoFieldsSchema = z
  .object({ clientPhotoId: z.string().guid() })
  .strict();

/** One active car in the form's dropdown, in Fleet's code order. */
export interface ItVehicleOptionDto {
  id: string;
  code: string;
}

export interface ItVehicleCheckPhotoDto {
  clientPhotoId: string;
  fileId: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: string;
}

export interface ItVehicleCheckDto {
  id: string;
  version: number;
  vehicleId: string;
  /** The car's code and branch at filing: a renamed or moved car keeps its old reports readable. */
  vehicleCode: string;
  branchId: string | null;
  /** YYYY-MM-DD */
  checkDate: string;
  items: Record<ItVehicleCheckItem, ItVehicleCheckAnswer | null>;
  notes: string | null;
  photos: ItVehicleCheckPhotoDto[];
  /** The reporter's user id and display name at filing. */
  reportedByUserId: string;
  reportedByName: string;
  clientRequestId: string;
  createdAt: string;
}

// ── The vehicle checks dashboard (FR-21, 2026-11-10) ─────────────────────────────────────────────
// «تمام نفذا الـ Dashboard بتاعت الفحص» — the approved sample, built: the reports the phone form
// files, read back under `itVehicleCheck.view` and the reader's data scope (the car's branch at
// filing); a wrong report deleted under `itVehicleCheck.delete`
// (docs/12-planning/it-vehicle-checks-design.md §11).

/** «لم تُفحص منذ ٧ أيام»: an active car with no report for this many Cairo days, today included. */
export const IT_VEHICLE_CHECK_OVERDUE_DAYS = 7;

/**
 * The dashboard's window — Cairo days on `checkDate`, both ends included. Absent: the last
 * `IT_VEHICLE_CHECK_OVERDUE_DAYS` days, today included. `to` never after today; `from` ≤ `to`.
 */
export const ItVehicleCheckDashboardQuerySchema = z
  .object({
    from: ymd().optional(),
    to: ymd().optional(),
    branchId: objectId().optional(),
  })
  .strict()
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    message: 'from is after to',
    path: ['from'],
  });
export type ItVehicleCheckDashboardQuery = z.infer<typeof ItVehicleCheckDashboardQuerySchema>;

/**
 * The reports list, newest first (the latest day, then the latest filing). Every filter is ANDed:
 * the window (Cairo days on `checkDate`), the branch at filing, one car by id, a car code typed
 * («كود السيارة», matched anywhere in the code, letter case ignored, the reader's characters taken
 * literally), only reports with a device «لا يعمل», and only reports where THAT device is «لا يعمل».
 */
export const ListItVehicleChecksQuerySchema = PaginationQuerySchema.extend({
  from: ymd().optional(),
  to: ymd().optional(),
  branchId: objectId().optional(),
  vehicleId: objectId().optional(),
  carCode: z.string().trim().check(utf16Max(50)).optional(),
  faultsOnly: booleanQuery().optional(),
  device: z.enum(IT_VEHICLE_CHECK_ITEMS).optional(),
}).strict();
export type ListItVehicleChecksQuery = z.infer<typeof ListItVehicleChecksQuerySchema>;

/** One photo of one report, by its Files id — the bytes, for a reader of the report. */
export const ItVehicleCheckPhotoParamSchema = z
  .object({ id: objectId(), fileId: objectId() })
  .strict();

/** «حالة أجهزة كل سيارة — آخر تقرير»: an active car and its latest live report. */
export interface ItVehicleCheckLatestDto {
  reportId: string;
  vehicleId: string;
  vehicleCode: string;
  /** The report's branch at filing — the data-scope anchor. */
  branchId: string | null;
  /** YYYY-MM-DD */
  checkDate: string;
  createdAt: string;
  items: Record<ItVehicleCheckItem, ItVehicleCheckAnswer | null>;
  photoCount: number;
  hasNotes: boolean;
  reportedByName: string;
}

/** «لم تُفحص منذ ٧ أيام»: an active car the reader may see, and when it was last checked. */
export interface ItVehicleCheckOverdueDto {
  vehicleId: string;
  vehicleCode: string;
  /** The car's branch NOW (Fleet's), since it has no recent report to carry one. */
  branchId: string | null;
  /** YYYY-MM-DD of its latest live report, or null for a car never checked. */
  lastCheckDate: string | null;
  /** Whole Cairo days from `lastCheckDate` to today; null for a car never checked. */
  daysSince: number | null;
}

export interface ItVehicleCheckDashboardDto {
  /** The window the period figures cover, YYYY-MM-DD, both ends included. */
  from: string;
  to: string;
  totals: {
    /** Reports filed for a day in the window. */
    reports: number;
    /** Distinct reporters of those reports. */
    reporters: number;
    /**
     * Distinct cars those reports are on, counted among `activeCars` only — the tile reads «X من Y
     * سيارة نشطة», so a car out of service or out of the reader's sight is not counted.
     */
    carsChecked: number;
    /** Active cars the reader may see (Fleet's list, under the scope and the branch filter). */
    activeCars: number;
    /** Active cars whose latest report has a device «لا يعمل». */
    carsWithFaults: number;
    /** Devices «لا يعمل» summed over those latest reports. */
    devicesNotWorking: number;
    /** Active cars with no report in the last `overdueDays` days. */
    overdueCars: number;
    /** Reports in the window that hold no photo. */
    reportsWithoutPhoto: number;
  };
  /** For each device, the active cars whose latest report has it «لا يعمل». */
  faultsByDevice: Record<ItVehicleCheckItem, number>;
  /** The latest live report of each active car the reader may see, in Fleet's code order. */
  latest: ItVehicleCheckLatestDto[];
  /** The overdue cars, the longest unchecked first (never checked first of all), then by code. */
  overdue: ItVehicleCheckOverdueDto[];
  overdueDays: number;
}
