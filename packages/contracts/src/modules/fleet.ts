// Fleet module contracts (docs/12-planning/fleet-module-design.md, FROZEN v1.0).
//
// The legacy system informed the DOMAIN here, never the shapes: everything derivable (km, alarm
// level, "in workshop", "current driver") is absent from stored DTOs on purpose — FR-12 makes
// derived facts query-time facts, and a field that does not exist cannot go stale.
import { z } from 'zod';
import {
  integer,
  partialKeepAbsent,
  utf16Max,
  utf16Min,
  validBeforeTransform,
  zod3CoercedNumber,
  zod3Number,
  zod3Record,
  zod3Transform,
} from '../common/zod-compat.js';
import { LocalizedStringSchema, type LocalizedString } from '../common/localized.js';
import {
  MAX_PAGE_SIZE,
  PaginationQuerySchema,
  booleanQuery,
  listQuery,
  objectId,
  type PageMeta,
} from '../common/index.js';

/** Money in EGP. A plain nonnegative number — multi-currency is not a fleet fact. */
const egp = () => zod3Number().nonnegative();

// ── The company-wide tools' menu rows ────────────────────────────────────────

/**
 * The Fleet menu rows whose screen is a company-wide tool: every read behind it is an ORG_ONLY
 * route (design «Every Fleet screen by the reader's branch», A2), so the server answers anyone not
 * organization-wide 403 and the web shows him the forbidden page (`RequireOrgWide`). The menu lists
 * them only to a holder of the row's key at `organization` scope — the Fleet manifest declares them
 * (`orgWideScreens`) and the platform's navigation honours it — so a branch holder is not offered a
 * screen that opens onto a refusal.
 *
 *   «العهدة» and «مصروفات العهدة»   the custody fund, its memos and what it paid
 *   «مصروفات التراخيص»              licence-expense memos (several cars of several branches)
 *   «مطابقة أرصدة الكروت»           the fuel sheet's reconcile and its card-number repair
 *
 * The go-live log, the one other ORG_ONLY screen, has no menu row.
 */
export const FLEET_ORG_WIDE_SCREENS = [
  '/fleet/custody',
  '/fleet/custody-expenses',
  '/fleet/license-expenses',
  '/fleet/fuel-cards/reconcile',
] as const;

// ── Vehicle types (catalog + the per-type maintenance rule) ─────────────────

export interface FleetVehicleTypeDto {
  id: string;
  name: { ar: string; en: string };
  /** Service interval in km; 0 = no periodic-maintenance rule for this type. */
  maintenanceIntervalKm: number;
  isActive: boolean;
  /** Its place in the makes' list, as arranged on «قوائم الحركة»; `null` until it is placed. */
  sortOrder: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const CreateFleetVehicleTypeSchema = z
  .object({
    name: LocalizedStringSchema,
    maintenanceIntervalKm: zod3Number().check(integer()).min(0).default(0),
  })
  .strict();
export type CreateFleetVehicleType = z.infer<typeof CreateFleetVehicleTypeSchema>;

export const UpdateFleetVehicleTypeSchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    maintenanceIntervalKm: zod3Number().check(integer()).min(0).optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetVehicleType = z.infer<typeof UpdateFleetVehicleTypeSchema>;

// ── Catalogs ────────────────────────────────────────────────────────────────

export const FLEET_CATALOG_KINDS = [
  'workshop',
  'workType',
  'sparePart',
  'missionType',
  'violationType',
  'unavailabilityReason',
  // Three kinds added for the vehicle registry's typed references. They are catalogs for the same
  // reason the first six are: an admin-owned vocabulary the domain points AT, never a string the
  // domain carries. `licenseClass` is §13-Q7's answer arriving as data rather than an enum — the
  // admin names the classes, so no code change is needed when the authority renames one.
  'licenseClass',
  'operation',
  'insuranceCompany',
  // Three kinds for the DRIVERS registry, and they are catalogs for the reason the nine above
  // are: «سائق أ» and «صراف الى» are grades a house invents and renames, «سزوكى» is a vehicle
  // class somebody adds the week the first one arrives, and «اولى»/«تانيه» are the licence
  // classes the authority issues. Each of the three used to be — or was about to become — a
  // literal array inside the drivers screen, where adding a value needs a release.
  'driverJob',
  'driverSpecialization',
  'driverLicenseType',
  // «مصروفات التراخيص»: the items a licensing-expenses memo lists — «براءة ذمة», «تأمين إجباري»,
  // «ضرائب»… The department's own vocabulary, so the screen picks from a list an admin keeps.
  'licenseExpenseItem',
  // «تمام الإضافي»: what a driver's extra shift was on — ATM, عمليات, احتياطي… — on «إضافي
  // السائقين». A list the department keeps, seeded with those three and extended from the catalogs.
  'extraShiftDuty',
] as const;
export const FleetCatalogKindSchema = z.enum(FLEET_CATALOG_KINDS);
export type FleetCatalogKind = z.infer<typeof FleetCatalogKindSchema>;

/**
 * Which half of the violations screen a violation TYPE belongs to.
 *
 * The two halves are two ledgers, not one filtered twice: «الانتظار في الممنوع» is something the
 * company pays and «سرعة» is something a driver pays, and neither belongs in the other's form.
 * That split used to live only as a comment beside the seed, so both entry forms offered all
 * seven types and nothing stopped a company fine being filed against a driver.
 *
 * It is a property of the TYPE, held in the admin's own catalog, because the house decides what
 * it fines drivers for — a list compiled into the client would need a release to change.
 */
export const FLEET_VIOLATION_SIDES = ['company', 'driver'] as const;
export const FleetViolationSideSchema = z.enum(FLEET_VIOLATION_SIDES);
export type FleetViolationSide = z.infer<typeof FleetViolationSideSchema>;

/**
 * The two licensing-expenses memos: renewing licences («تجديد تراخيص») and extending their term
 * («مد مدة»). Declared here, ahead of the catalogs, because a `licenseExpenseItem` says which of
 * the two offers it — see `licenseExpenseKind`.
 */
export const FLEET_LICENSE_EXPENSE_KINDS = ['renewal', 'extension'] as const;
export const FleetLicenseExpenseKindSchema = z.enum(FLEET_LICENSE_EXPENSE_KINDS);
export type FleetLicenseExpenseKind = z.infer<typeof FleetLicenseExpenseKindSchema>;

/**
 * By the traffic department's card («فيزا»), or in cash («نقدي»). Declared here, ahead of the
 * catalogs, because a `licenseExpenseItem` says which of the two pays for it — see
 * `licenseExpensePaidBy` — and the catalog schemas below are evaluated at import.
 */
export const FLEET_LICENSE_EXPENSE_PAYMENTS = ['visa', 'cash'] as const;
export const FleetLicenseExpensePaidBySchema = z.enum(FLEET_LICENSE_EXPENSE_PAYMENTS);
export type FleetLicenseExpensePaidBy = z.infer<typeof FleetLicenseExpensePaidBySchema>;

export interface FleetCatalogItemDto {
  id: string;
  kind: FleetCatalogKind;
  name: { ar: string; en: string };
  /** `workType` only: closing a visit of this type resets the maintenance-alarm baseline. */
  countsForAlarm: boolean;
  /** `violationType` only: which half of the violations screen offers it. Null elsewhere. */
  violationSide: FleetViolationSide | null;
  /**
   * `licenseExpenseItem` only: which memo counts it — «هضيف البنود واحدد تبع تجديد التراخيص ولا مد
   * المده». `null` is both, which every item was before the question was asked; null elsewhere.
   */
  licenseExpenseKind: FleetLicenseExpenseKind | null;
  /**
   * `licenseExpenseItem` only: «طريقة الصرف» — the group of the memo it is offered in: the
   * traffic department's card («فيزا»), cash («نقدي»), or `null` for both («كليهما»), which every
   * item was before the question was asked; null elsewhere.
   */
  licenseExpensePaidBy: FleetLicenseExpensePaidBy | null;
  /**
   * Seeded by the boot (`createdBy === null`) rather than added by the owner. Such an item is
   * archived, never deleted — the boot would only seed it again.
   */
  builtIn: boolean;
  isActive: boolean;
  /**
   * Where the item sits in its list — «اقدر ارتبهم عن طريق الشد والترك». Every list of this kind,
   * on this screen and in every Fleet dropdown, reads in this order. `null` until the list has
   * been arranged once; such items read by name.
   */
  sortOrder: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * PUT /fleet/catalog-items/order — one list of one kind, in the order it was dragged into. Items
 * of the kind left out keep their relative order after the ones named.
 */
export const OrderFleetCatalogSchema = z
  .object({
    kind: FleetCatalogKindSchema,
    ids: z
      .array(objectId())
      .min(1)
      .max(1000)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'An item is listed twice' }),
  })
  .strict();
export type OrderFleetCatalog = z.infer<typeof OrderFleetCatalogSchema>;

/** «قوائم الحركه اكيد هيرتب برضو الماركات» — the makes' order, as the catalogs' is. */
export const OrderFleetVehicleTypesSchema = z
  .object({
    ids: z
      .array(objectId())
      .min(1)
      .max(1000)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'A make is listed twice' }),
  })
  .strict();
export type OrderFleetVehicleTypes = z.infer<typeof OrderFleetVehicleTypesSchema>;

export const CreateFleetCatalogItemSchema = z
  .object({
    kind: FleetCatalogKindSchema,
    name: LocalizedStringSchema,
    countsForAlarm: z.boolean().default(false),
    violationSide: FleetViolationSideSchema.optional(),
    /** Left out or null: both memos. Nothing here is required — «ومش عاوز اى داتا اجبارى». */
    licenseExpenseKind: FleetLicenseExpenseKindSchema.nullable().optional(),
    /** «طريقة الصرف» — left out or null: both groups («كليهما»). */
    licenseExpensePaidBy: FleetLicenseExpensePaidBySchema.nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.countsForAlarm && value.kind !== 'workType') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['countsForAlarm'],
        message: 'only a workType can count for the maintenance alarm',
      });
    }
    // A violation type with no side would be offered by neither form — invisible rather than
    // merely unclassified — so it is required exactly where it means something, and refused
    // everywhere else for the same reason `countsForAlarm` is.
    if (value.kind === 'violationType' && value.violationSide === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['violationSide'],
        message: 'a violationType must say which half of the screen files it',
      });
    }
    if (value.kind !== 'violationType' && value.violationSide !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['violationSide'],
        message: 'only a violationType has a side',
      });
    }
    if (
      value.kind !== 'licenseExpenseItem' &&
      value.licenseExpenseKind !== undefined &&
      value.licenseExpenseKind !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['licenseExpenseKind'],
        message: 'only a licenseExpenseItem belongs to a licensing-expenses memo',
      });
    }
    if (
      value.kind !== 'licenseExpenseItem' &&
      value.licenseExpensePaidBy !== undefined &&
      value.licenseExpensePaidBy !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['licenseExpensePaidBy'],
        message: 'only a licenseExpenseItem is paid by card or in cash',
      });
    }
  });
export type CreateFleetCatalogItem = z.infer<typeof CreateFleetCatalogItemSchema>;

export const UpdateFleetCatalogItemSchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    countsForAlarm: z.boolean().optional(),
    violationSide: FleetViolationSideSchema.optional(),
    /** null puts the item back in both memos. */
    licenseExpenseKind: FleetLicenseExpenseKindSchema.nullable().optional(),
    /** null puts the item back in both groups («كليهما»); refused by the service on another kind. */
    licenseExpensePaidBy: FleetLicenseExpensePaidBySchema.nullable().optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetCatalogItem = z.infer<typeof UpdateFleetCatalogItemSchema>;

// ── Sorting by SEVERAL columns at once (Fleet tables) ───────────────────────
//
// «لو دوس على انتهاء الترخيص هيلغى اللى كنت عامله فى الكود ... انا عاوز اقدر اعمل الاتنين مع بعض».
// A registry of two hundred cars is read by more than one question at a time — the licences that
// lapse first, and within a day, by car code — and a sort that can only hold one column answers
// half of it and throws the other half away on the next click.
//
// ONE STRING, `code:asc,licenseExpiresAt:desc`, in the order the reader clicked. It is the same
// string the browser already keeps in `?sort=`, so the address bar, the request and the server's
// `.sort()` all say the same thing, and a link somebody sends a colleague carries the whole order
// rather than its first column.
//
// `sortBy` / `sortDir` stay exactly as they were, and every screen still sends them: they are the
// platform's pagination contract, every other module uses them, and a Fleet request that reached
// an older API would still come back sorted by the reader's FIRST column instead of by nothing.

/** As many columns as a table has room to show a precedence badge for. */
export const FLEET_SORT_MAX = 4;

export interface FleetSortEntry {
  by: string;
  dir: 'asc' | 'desc';
}

/** A field name, as the wire may spell it — `code`, `name.ar`. Nothing exotic reaches a query. */
const SORT_FIELD = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$/;

/** The `sort=` parameter itself. Bounded, because it is a string a stranger can type. */
export const fleetSortQuery = () => z.string().trim().check(utf16Max(200)).optional();

/**
 * `code:asc,licenseExpiresAt:desc` → the columns, in order.
 *
 * FORGIVING, because this comes off an address bar a person can edit: junk entries are dropped
 * rather than failing the request, a missing direction reads as ascending, a column named twice
 * keeps its first place, and the list is capped. What survives is still checked against the
 * collection's own sortable fields on the way to the database — this only decides what is
 * well-formed, never what is allowed.
 */
export const parseFleetSort = (raw: string | null | undefined): FleetSortEntry[] => {
  if (raw === null || raw === undefined) return [];
  const entries: FleetSortEntry[] = [];
  const seen = new Set<string>();
  for (const piece of raw.split(',')) {
    const [field, direction] = piece.trim().split(':');
    const by = (field ?? '').trim();
    if (by === '' || !SORT_FIELD.test(by) || seen.has(by)) continue;
    seen.add(by);
    entries.push({ by, dir: direction?.trim() === 'desc' ? 'desc' : 'asc' });
    if (entries.length === FLEET_SORT_MAX) break;
  }
  return entries;
};

/** The columns, back into one parameter. Empty → `null`: nothing to put in the address bar. */
export const formatFleetSort = (entries: readonly FleetSortEntry[]): string | null =>
  entries.length === 0 ? null : entries.map((entry) => `${entry.by}:${entry.dir}`).join(',');

export const ListFleetCatalogQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  kind: FleetCatalogKindSchema.optional(),
  /** Narrows `violationType` to one half's own list — the company form, or the drivers' bar. */
  violationSide: FleetViolationSideSchema.optional(),
  isActive: booleanQuery().optional(),
}).strict();
export type ListFleetCatalogQuery = z.infer<typeof ListFleetCatalogQuerySchema>;

// ── Vehicles ────────────────────────────────────────────────────────────────

export const FLEET_VEHICLE_STATUSES = ['active', 'outOfService', 'disposed'] as const;
export const FleetVehicleStatusSchema = z.enum(FLEET_VEHICLE_STATUSES);
export type FleetVehicleStatus = z.infer<typeof FleetVehicleStatusSchema>;

/**
 * The stored license-image reference — platform Files owns the bytes, the record owns the link.
 *
 * One shape, two owners: a VEHICLE's license (رخصة السيارة) and a DRIVER's license (رخصة
 * القيادة) are different documents about different subjects, but the link Fleet keeps to each is
 * the same five facts. The two aliases below exist so a reader of either DTO sees the name of the
 * thing being described rather than a shared type they have to go look up.
 */
export interface FleetLicenseImageDto {
  fileId: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: string;
}
export type FleetVehicleLicenseImageDto = FleetLicenseImageDto;

/**
 * What the licence photo's fix did (the wand in its preview, `POST …/license-image/fix`): the
 * reader found the licence by its QR code and the cut, upright, is now the photo (`fixed`; the one
 * before it stays as an earlier version); or it could not find the licence (`notFound`); or the
 * reader is not reachable (`unavailable`). Only `fixed` changes anything.
 */
export interface FleetVehicleLicenseFixDto {
  outcome: 'fixed' | 'notFound' | 'unavailable';
  /** Part of the licence lies outside the photo: the cut cannot show it. */
  notWhole: boolean;
  vehicle: FleetVehicleDto;
}
export type FleetDriverLicenseImageDto = FleetLicenseImageDto;

export interface FleetVehicleDto {
  id: string;
  code: string;
  typeId: string;
  plateNumber: string;
  chassisNumber: string;
  motorNumber: string;
  joinedAt: string;
  licenseExpiresAt: string;
  /** §13-Q7 answered as DATA: a `licenseClass` catalog reference, no longer a free string. */
  licenseClassId: string | null;
  /** `operation` catalog reference (التشغيل) — the operating group the vehicle runs under. */
  operationId: string | null;
  /** `insuranceCompany` catalog reference (شركة التأمين). */
  insuranceCompanyId: string | null;
  /**
   * REQUIRED since the catalogs slice: a vehicle belongs to a branch, and the branch is what data
   * scopes filter on. Nullable in the DTO only because vehicles created before the rule may still
   * carry null — those rows stay readable and editable, and an edit must name a branch.
   */
  branchId: string | null;
  departmentId: string | null;
  radio: { issi: string | null; motorolaSn: string | null };
  status: FleetVehicleStatus;
  statusReason: string | null;
  /** null = no license image on file; the UI offers the upload action instead of view/delete. */
  licenseImage: FleetVehicleLicenseImageDto | null;
  /** DERIVED (FR-12): an open maintenance visit exists. Never stored. */
  inWorkshop: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A licence class is a traffic unit and a letter — «برقاش م», «العجوزة ت» — and the letter moves
 * with the expiry date: «لو غير فئة الترخيص من ت ل م او م ل ت … لازم يعدل تاريخ انتهاء الترخيص».
 * The class's letter is its last word, «م» or «ت»; `null` for a class without one.
 */
/** A `YYYY-MM` month, as the vehicles screen's licence-expiry filter sends it. */
export const FLEET_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/u;

/** A `YYYY-MM` month as its first and last instant (UTC, as the licence dates are stored). */
export const fleetMonthWindow = (month: string): { from: Date; before: Date } | null => {
  if (!FLEET_MONTH_PATTERN.test(month)) return null;
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  return {
    from: new Date(Date.UTC(year, index, 1)),
    before: new Date(Date.UTC(year, index + 1, 1) - 1),
  };
};

export const fleetLicenseLetter = (name: string): 'م' | 'ت' | null => {
  const last = name.trim().split(/\s+/u).at(-1);
  return last === 'م' || last === 'ت' ? last : null;
};

const vehicleCore = {
  code: z.string().trim().min(1).check(utf16Max(20)),
  typeId: objectId(),
  plateNumber: z.string().trim().min(1).check(utf16Max(30)),
  chassisNumber: z.string().trim().min(1).check(utf16Max(60)),
  motorNumber: z.string().trim().min(1).check(utf16Max(60)),
  joinedAt: z.coerce.date(),
  licenseExpiresAt: z.coerce.date(),
  // The three catalog references. Optional facts — a vehicle may legitimately have no insurer on
  // file — but when given they must name a LIVE catalog item of the right kind (service-enforced).
  licenseClassId: objectId().nullish(),
  operationId: objectId().nullish(),
  insuranceCompanyId: objectId().nullish(),
  // NOT nullish, unlike every other reference here: `null` is rejected by the schema, so neither a
  // create nor an update can leave a vehicle branchless. The service additionally proves the branch
  // exists and is active — a well-formed id for a deleted branch is still not a branch.
  branchId: objectId(),
  departmentId: objectId().nullish(),
  radio: z
    .object({
      issi: z.string().trim().min(1).check(utf16Max(60)).nullish(),
      motorolaSn: z.string().trim().min(1).check(utf16Max(60)).nullish(),
    })
    .strict()
    .default({}),
};

export const CreateFleetVehicleSchema = z.object(vehicleCore).strict();
export type CreateFleetVehicle = z.infer<typeof CreateFleetVehicleSchema>;

export const UpdateFleetVehicleSchema = partialKeepAbsent(z.object(vehicleCore))
  .extend({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type UpdateFleetVehicle = z.infer<typeof UpdateFleetVehicleSchema>;

/** The create form's branch default (§16) — resolved from LIVE branch data, never a baked-in id. */
export interface FleetDefaultBranchDto {
  /** null = no branch matches the configured default name; the user must pick one. */
  branchId: string | null;
  name: { ar: string; en: string } | null;
  /** The name the lookup used, so the UI can say WHICH default was not found. */
  configuredName: string;
}

/** Lifecycle §4.1: reason is REQUIRED when leaving `active`; a `disposed` car returns to `active`. */
export const ChangeFleetVehicleStatusSchema = z
  .object({
    status: FleetVehicleStatusSchema,
    reason: z.string().trim().min(1).check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status !== 'active' && value.reason === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'a reason is required when a vehicle leaves active service',
      });
    }
  });
export type ChangeFleetVehicleStatus = z.infer<typeof ChangeFleetVehicleStatusSchema>;

/** One identifier filter: substring, case-insensitive — the list page's per-column search boxes. */
const identifierFilter = () => z.string().trim().min(1).check(utf16Max(60)).optional();

// ── Vehicle codes, as a filter (one control, six screens) ───────────────────
//
// Every screen that filters by car asks the same question — "which cars?" — so they ask it in one
// vocabulary: `vehicleCodes=215,216,217`, exact, ORed. One parser reads it, and the filter box and
// the query schema both run that one, so what a person types and what the server matches cannot
// drift.
//
// THE HYPHEN, and the rule that settles it without guessing. A vehicle code is free text
// (`z.string().max(20)`), so `A-15` and `FLT-210` are legal codes and `215-216-217` is three cars
// written together. Nothing about the characters tells them apart.
//
// So the separator is not the dash — it is the SPACE around it. `215 - 216 - 217` is three; `215-216`
// is one code, because it might genuinely be one. That keeps every real hyphenated code intact,
// costs the reader one space when they mean a list, and has no second interpretation to be
// surprised by: the same text always parses the same way, here, on the URL, and on the server.
//
// THE SPACE, and the cars that have one. This used to say "a code cannot contain a space", and the
// registry says otherwise: «MG 1», «MG 2», «بيجو 5008», «تويوتا 1», «فورتشنر 2», «كوستر 1»,
// «كورولا 1» — a model's name and the number that tells two of them apart. Splitting on every space
// read «كورولا 1» as two cars nobody has, «كورولا» and «1», whether it was typed, picked from the
// list, or carried on a link — «مش بيجيب العربيه و بيسرش اكن الاسم بتاع العربيه حاجه والرقم اللى
// جمبها حاجه تانيه». So:
//
//   • commas, semicolons, newlines and a spaced dash ALWAYS separate;
//   • plain whitespace separates too, EXCEPT that a word followed by a number is one code: a token
//     with anything in it besides digits and dashes, then whitespace, then a token of digits only,
//     is that car — written back with a single space. `كورولا 1` and `MG 2` are one code each;
//     `150 151` is still two cars, and `كورولا 1 150` is «كورولا 1» and 150 (one number per word).
//
// Still deterministic, still nothing to look up: the shape of the text decides, never the registry,
// so the same words mean the same filter on every screen and every reload. Arabic-Indic digits
// count as digits («كورولا ١»), since a box may be typed on an Arabic keyboard before anything
// folds them.
//
// The alternative — asking the registry whether the whole run happens to be a code — reads better
// in the easy cases and worse in the hard one: the same string would split or not depending on what
// the search had answered a moment earlier, so a reader who typed the same thing twice could get
// two different filters.

/**
 * Separators no vehicle code contains: commas, semicolons, newlines, a spaced dash.
 *
 * Only ever run over text whose runs of other whitespace are already ONE space
 * (`ONE_SPACE_RUNS`): `\s*` and `\s+` then never face a long run with no separator in it, which
 * they would re-scan from every position of it — quadratic on text the server parses from a query
 * string before any length limit applies.
 */
const CODE_SEPARATORS = /\s*[,;\n\r]\s*|\s+-\s+/;
/** A run of whitespace that is not a line break — written as one space before splitting. */
const ONE_SPACE_RUNS = /[^\S\r\n]+/g;
/** A number — the part of «كورولا 1» that tells two of a model apart. Arabic-Indic digits too. */
const DIGITS_ONLY = /^[0-9\u0660-\u0669\u06F0-\u06F9]+$/;
/** A WORD: anything besides digits and dashes, so `215-216` is not one and `A-15` is. */
const HAS_WORD = /[^0-9\u0660-\u0669\u06F0-\u06F9-]/;

/**
 * One code as the registry means it: no whitespace at either end, and one space wherever there was
 * a run of it. `«فورتشنر 2 »` and `«فورتشنر  2»` are both «فورتشنر 2».
 */
export const normalizeVehicleCode = (code: string): string => code.trim().replace(/\s+/g, ' ');

/**
 * Do these two spellings name the same car? Whitespace as `normalizeVehicleCode` reads it, and the
 * case of a Latin letter ignored (`mg 2` is «MG 2») — the comparison the server's match makes.
 */
export const sameVehicleCode = (a: string, b: string): boolean =>
  normalizeVehicleCode(a).toLowerCase() === normalizeVehicleCode(b).toLowerCase();

/**
 * Is this token a WORD that a following number joins — see the rule above. Exported for the box
 * being typed into, which holds such a word back until it knows whether a number follows.
 */
export const vehicleCodeTakesNumber = (token: string): boolean =>
  token.trim() !== '' && !/\s/.test(token.trim()) && HAS_WORD.test(token.trim());

/** The codes in one stretch of text between hard separators: whitespace splits, word + number joins. */
const codesBetweenSeparators = (segment: string): string[] => {
  const tokens = segment.split(/\s+/).filter((token) => token !== '');
  const out: string[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at] as string;
    const next = tokens[at + 1];
    if (next !== undefined && HAS_WORD.test(token) && DIGITS_ONLY.test(next)) {
      out.push(`${token} ${next}`);
      at += 1;
    } else {
      out.push(token);
    }
  }
  return out;
};

/**
 * The vehicle codes a piece of text names — deduplicated, in the order first written.
 *
 * Used for what a person types into the filter box AND for what arrives on the URL, deliberately:
 * one function means `?vehicleCodes=A-15` reloads as the code the reader picked, rather than as two
 * codes nobody has — and `?vehicleCodes=كورولا 1` as «كورولا 1».
 */
export const splitVehicleCodeList = (raw: string | readonly string[]): string[] => {
  // An array is already one code per entry (a repeated query parameter): only tidied, not re-read.
  const parts = Array.isArray(raw)
    ? (raw as readonly string[]).map(normalizeVehicleCode)
    : String(raw)
        .replace(ONE_SPACE_RUNS, ' ')
        .split(CODE_SEPARATORS)
        .flatMap(codesBetweenSeparators);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const code = part.trim();
    if (code === '') continue;
    // A lone dash is punctuation the reader is in the middle of typing (`150 -`), not a car. No
    // code is only dashes, so dropping it costs nothing and stops `-` becoming a search term.
    if (/^-+$/.test(code)) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(code);
  }
  return out;
};

/**
 * `vehicleCodes` as a query field.
 *
 * Deliberately NOT `listQuery()`: that helper splits on commas alone and keeps duplicates, and it
 * is shared by branch, status, level and alert filters whose meaning must not move for this.
 */
export const vehicleCodesQuery = (max = 50) =>
  z.preprocess(
    (raw) => {
      if (raw === undefined || raw === null) return undefined;
      const codes = splitVehicleCodeList(raw as string | readonly string[]);
      return codes.length === 0 ? undefined : codes;
    },
    z
      .array(z.string().trim().min(1).check(utf16Max(20)))
      .min(1)
      .max(max)
      .optional(),
  );

/**
 * The vehicle-set filter (fleet dashboard, plan D10): the cars of these types, operations and
 * registered branches — each a list ORed within itself, ANDed with the others and with
 * `vehicleCodes`. Resolved server-side against the registry, deleted cars included (an old record of
 * a car since removed still matches), by each screen the way it resolves its own codes.
 */
const vehicleSetFilters = () => ({
  /** «النوع» — vehicle type ids. */
  typeIds: listQuery(objectId()),
  /** «التشغيل» — vehicle operation ids. */
  operationIds: listQuery(objectId()),
  /** «الفرع» — the branch the car is registered to. */
  branchIds: listQuery(objectId()),
});

/**
 * The registry query a VEHICLE-CODE selector asks — code only, and nothing else.
 *
 * Every control in the application whose job is to pick or filter A CAR asks by the code: the
 * multi-select on the six filtered fleet screens, the pickers in the odometer and maintenance
 * dialogs, and Gold's receiving picker. They all send this, so "what does a vehicle-code box
 * search?" has ONE answer written down once, in the same file as the parser that reads the box.
 *
 * It is `code` and not `search` because those are different questions. `search` is the registry
 * page's own box, deliberately spanning code, plate, chassis and motor at once — right for
 * BROWSING the registry, wrong for a control labelled with the code, where a plate number matching
 * some other car offers that car under a heading that says its code. A reader who ticks it filters
 * by a car they never asked for and cannot see why it was offered.
 *
 * The trailing fragment of a typed list arrives here (`readTypedVehicleCodes` takes the completed
 * codes out first), so an empty or whitespace term is normal and asks for no narrowing at all.
 */
export const vehicleCodeSearchQuery = (term: string): { code?: string } => {
  const code = term.trim();
  return code === '' ? {} : { code };
};

export const ListFleetVehiclesQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  /**
   * SEVERAL STATUSES AT ONCE, ORed — «اى فلتر ف الحركه زياده عن اتنين اختار ما بينهم».
   *
   * «المتاحة والمتوقفة، من غير المكهّنة» is one question about the fleet, and a single-value
   * parameter made the reader ask it twice and add the two pages up by hand. The list shape is
   * the platform's own (`listQuery` — a comma-separated string or a repeated parameter), so a
   * link carrying one status still means exactly one status and every saved link keeps working.
   */
  status: listQuery(FleetVehicleStatusSchema),
  /** The vehicle TYPE is the make/model the registry knows (اختر الماركة). Several, ORed. */
  typeId: listQuery(objectId()),
  branchId: listQuery(objectId()),
  /** Substring match across code/plate/chassis/motor at once. */
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
  /**
   * The cars named EXACTLY, ORed — the filter bar's vehicle-code picker (one control, six screens).
   *
   * Exact, where `search` stays substring: they answer different questions, and the picker's
   * checkboxes can only mean the codes they tick. A code no car carries narrows to NOTHING rather
   * than being dropped, so an unrecognized pick is reported honestly instead of widening the page.
   */
  vehicleCodes: vehicleCodesQuery(),
  // Per-identifier filters, ANDed with each other and with `search`: narrowing by plate AND
  // chassis is a different question from searching either, and the list page asks both.
  /**
   * Substring over the CODE alone — what every vehicle-code selector searches.
   *
   * The sibling of `vehicleCodes` rather than a leftover of it: that one is the EXACT cars a set
   * of ticked checkboxes names, this one is the substring a half-typed code is still matching. A
   * picker needs both — it narrows the offered list with `code` as the operator types, and filters
   * the page with `vehicleCodes` once they tick. Build it with `vehicleCodeSearchQuery`.
   *
   * Distinct from `search`, which spans four identifiers at once and belongs to the registry page.
   */
  code: identifierFilter(),
  plateNumber: identifierFilter(),
  chassisNumber: identifierFilter(),
  motorNumber: identifierFilter(),
  // The three catalog references, each taking SEVERAL ids ORed within itself and ANDed with the
  // others: «فئة الرخصة: أ أو ب» narrows to two classes, and asking it beside «التشغيل» still
  // means both questions at once.
  licenseClassId: listQuery(objectId()),
  operationId: listQuery(objectId()),
  insuranceCompanyId: listQuery(objectId()),
  /**
   * The licence-expiry window — «تاريخ انتهاء الترخيص … أقدر أختار شهر فى سنه معينه». The screen
   * sends one month as its first instant (`From`) and its last (`Before`); either bound alone is
   * an ordinary question too.
   */
  licenseExpiresFrom: z.coerce.date().optional(),
  licenseExpiresBefore: z.coerce.date().optional(),
  /**
   * Several months at once — «أختار أكتر من شهر»: `?licenseExpiryMonths=2026-11,2027-01`. A car
   * matches when its licence runs out in ANY of them.
   */
  licenseExpiryMonths: listQuery(z.string().regex(FLEET_MONTH_PATTERN)),
}).strict();
export type ListFleetVehiclesQuery = z.infer<typeof ListFleetVehiclesQuerySchema>;

// ── Driver profiles (FR-11 — fleet-owned facts about an HR employee) ────────

/**
 * The LEGACY specialization enum, kept for the rows that carry it and for nothing else.
 *
 * «التخصص» is a `driverSpecialization` CATALOG now — «نقل اموال», «ملاكى», «ATM», «سزوكى», and
 * whatever else the house adds — because three values compiled into the client could not express
 * the fourth. The enum stays readable so no stored profile loses a fact and the dashboard's
 * cash/ATM split keeps answering for a profile nobody has re-classified yet; nothing writes it.
 */
export const FLEET_DRIVER_SPECIALIZATIONS = ['cashTransport', 'atm', 'both'] as const;
export const FleetDriverSpecializationSchema = z.enum(FLEET_DRIVER_SPECIALIZATIONS);
export type FleetDriverSpecialization = z.infer<typeof FleetDriverSpecializationSchema>;

export interface FleetDriverProfileDto {
  id: string;
  employeeId: string;
  /** null = not on file yet. See `CreateFleetDriverProfileSchema` for why that is a legal state. */
  licenseNumber: string | null;
  /** null = not on file yet — the profile is neither «expiring» nor «valid», it is unjudgeable. */
  licenseExpiresAt: string | null;
  /**
   * «الوظيفة» — a `driverJob` catalog reference (سائق أ / سائق ب / سائق ج / سائق صراف الى).
   *
   * FLEET'S OWN FACT, and not the HR job title: HR's seat says «سائق» and decides who is on this
   * registry at all (`requiresDrivingTest`); this says which driving grade the house runs them
   * as, which is a Fleet decision the house renames without an HR personnel action.
   */
  jobId: string | null;
  /** «التخصص» — a `driverSpecialization` catalog reference. Null until somebody classifies them. */
  specializationId: string | null;
  /** «الرخصة» — a `driverLicenseType` catalog reference (اولى / تانيه / …). */
  licenseTypeId: string | null;
  /** LEGACY. Read-only, never written; see `FLEET_DRIVER_SPECIALIZATIONS`. */
  specialization: FleetDriverSpecialization | null;
  area: string | null;
  isActive: boolean;
  /**
   * The driver's own licence scan (صورة الرخصة). null = nothing on file, and the registry offers
   * the upload action instead of view/delete.
   *
   * FR-11 holds: this is a FLEET-owned fact. HR's `drivingLicenses` records that a person is
   * licensed; the scan Fleet keeps is the operational document the dispatcher checks, and it
   * lives on the profile Fleet owns rather than on the employee record Fleet may not write.
   */
  licenseImage: FleetDriverLicenseImageDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// The three catalog references are NULLISH rather than required, and deliberately so: a driver is
// on the registry because of their seat, and their licence gets written down long before anybody
// decides which grade they drive at. Refusing the record until all three are chosen would put the
// screen back where it started — a registry that stays empty because enrolment is too heavy.
export const CreateFleetDriverProfileSchema = z
  .object({
    employeeId: objectId(),
    /**
     * BOTH OPTIONAL — «عاوز كل البيانات الموجوده دى اختيارى».
     *
     * A driver reaches this registry because of their SEAT, not their licence: the person is on
     * the roster on their first day and the paperwork follows. Requiring the licence to enrol them
     * meant the clerk either waited — leaving a working driver off every board — or typed a
     * placeholder, which is worse, because a made-up number is indistinguishable from a real one.
     *
     * `null` is a fact here, not a gap in the record: it says «we have not been given this yet».
     * Every reader treats it that way — a profile with no expiry is not reported as expiring, and
     * not reported as valid either; it simply cannot be judged on a date nobody has.
     */
    licenseNumber: z.string().trim().min(1).check(utf16Max(60)).nullish(),
    licenseExpiresAt: z.coerce.date().nullish(),
    jobId: objectId().nullish(),
    specializationId: objectId().nullish(),
    licenseTypeId: objectId().nullish(),
    area: z.string().trim().min(1).check(utf16Max(120)).nullish(),
  })
  .strict();
export type CreateFleetDriverProfile = z.infer<typeof CreateFleetDriverProfileSchema>;

export const UpdateFleetDriverProfileSchema = z
  .object({
    licenseNumber: z.string().trim().min(1).check(utf16Max(60)).optional(),
    licenseExpiresAt: z.coerce.date().optional(),
    jobId: objectId().nullish().optional(),
    specializationId: objectId().nullish().optional(),
    licenseTypeId: objectId().nullish().optional(),
    area: z.string().trim().min(1).check(utf16Max(120)).nullish().optional(),
    isActive: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetDriverProfile = z.infer<typeof UpdateFleetDriverProfileSchema>;

// What is filterable here is what FLEET holds — its own profile fields, plus the two facts the
// directory seam already hands it about each driver (who they are, and their branch). Name,
// employee code, address, governorate and phone are HR's, read by the browser from HR's own API
// with HR's own permission and arriving here as `employeeIds`. Filtering a fleet-paginated list
// on them would mean Fleet querying HR's collection — the one thing the module hierarchy forbids.
/**
 * A row on the drivers registry: a DRIVER, and what Fleet knows about them so far.
 *
 * WHO IS A DRIVER IS THE ORG CHART, not a list Fleet keeps. It is every employed person whose job
 * title requires a driving test — `requiresDrivingTest`, the flag the job-title form calls "the
 * single place driver-ness is decided" and recruitment already reads to decide which documents a
 * candidate is asked for. Fleet asks the same flag, so a driver hired this morning is on the
 * registry this morning.
 *
 * Before this, membership WAS the profile: a row existed only if somebody had created one, and the
 * only thing that could create one was an endpoint no screen called. So the registry showed
 * nothing however many drivers the company hired — the failure this shape removes.
 *
 * `profile` is therefore nullable, and null means "nothing recorded yet", never "carries nothing":
 * the licence number and its expiry are facts Fleet is the authority on and nobody has filled in.
 * Inventing them would file three made-up facts about a real person, so the row says so instead.
 */
export interface FleetDriverRowDto {
  /** The person. HR's facts about them are read by the browser, under HR's own permission (FR-11). */
  employeeId: string;
  /** What Fleet knows: licence, expiry, specialization, area, scan. null until somebody records it. */
  profile: FleetDriverProfileDto | null;
}

export const ListFleetDriversQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  /**
   * «الفرع» — filtered HERE, on the roster Fleet already holds.
   *
   * It used to be part of the HR two-step, and there it could not work. That step asks HR for the
   * matching employees and may carry ONE page of them (`MAX_PAGE_SIZE`) — but a branch's employees
   * are its whole payroll, drivers and everybody else, so any real branch matched more than a page
   * and the screen answered «narrow your filter» and filtered nothing. There was no narrowing that
   * would have helped: the filter's own subject was what overflowed.
   *
   * Fleet does not have to ask. The roster arrives from the directory seam with each driver's
   * branch already on it — the same seam, the same fact, and only drivers — so the branch is
   * matched against the rows in hand. No page limit is involved, because no page is fetched.
   */
  branchId: listQuery(objectId()),
  // The three catalog references, each SEVERAL ids ORed within itself — «سائق أ أو سائق ب» is one
  // question about the registry, and the single-value parameter made it two.
  /** «الوظيفة» — `driverJob` catalog ids. */
  jobId: listQuery(objectId()),
  /** «التخصص» — `driverSpecialization` catalog ids. */
  specializationId: listQuery(objectId()),
  /** «الرخصة» — `driverLicenseType` catalog ids. */
  licenseTypeId: listQuery(objectId()),
  /** LEGACY, for the rows still classified by the enum. No screen sends it. */
  specialization: FleetDriverSpecializationSchema.optional(),
  isActive: booleanQuery().optional(),
  licenseExpiresBefore: z.coerce.date().optional(),
  /** `$gte`, beside `licenseExpiresBefore` (`$lte`) — the same pair the vehicles API has. */
  licenseExpiresFrom: z.coerce.date().optional(),
  /** `true` → only profiles with no licence expiry recorded («بلا تاريخ»). */
  licenseNotRecorded: booleanQuery().optional(),
  /** Substring match on the licence number (المنطقة has its own parameter). */
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
  /** Substring match on the fleet-owned area (المنطقة). */
  area: z.string().trim().min(1).check(utf16Max(120)).optional(),
  /** true → only drivers WITH a licence scan on file; false → only those without. */
  hasLicenseImage: booleanQuery().optional(),
  /**
   * The HR half of the filter bar, already resolved to ids.
   *
   * Address, governorate and phone are HR's facts, and HR's own list endpoint filters on them.
   * The browser asks HR first and hands the answer here — two server-side queries joined by id,
   * which is how the drivers table already reads HR names. The alternative, Fleet querying HR's
   * collection, is the one thing the module hierarchy forbids.
   *
   * It also carries the drivers a reader PICKED BY NAME from the filter bar's multi-select. That
   * needs no HR page at all: the selection is already a list of ids, and it is intersected with
   * the HR match rather than replacing it, so «سائق أحمد, in Maadi» asks both questions.
   *
   * The cap is 100 because that is `MAX_PAGE_SIZE`: this parameter carries exactly ONE page of HR
   * results and no more. A wider HR match cannot be expressed here, and the caller must say so
   * rather than send the first hundred — a truncated `$in` is a filter that lies.
   */
  employeeIds: listQuery(objectId(), MAX_PAGE_SIZE),
}).strict();
export type ListFleetDriversQuery = z.infer<typeof ListFleetDriversQuerySchema>;

// ── Driver unavailability (التمامات — the operational overlay over HR leave) ─

export interface FleetDriverUnavailabilityDto {
  id: string;
  employeeId: string;
  from: string;
  to: string;
  reason: string;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const CreateFleetUnavailabilitySchema = z
  .object({
    employeeId: objectId(),
    from: z.coerce.date(),
    to: z.coerce.date(),
    reason: z.string().trim().min(1).check(utf16Max(200)),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'unavailability cannot end before it starts',
      });
    }
  });
export type CreateFleetUnavailability = z.infer<typeof CreateFleetUnavailabilitySchema>;

export const UpdateFleetUnavailabilitySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    reason: z.string().trim().min(1).check(utf16Max(200)).optional(),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetUnavailability = z.infer<typeof UpdateFleetUnavailabilitySchema>;

export const ListFleetUnavailabilityQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  employeeId: objectId().optional(),
  /** Rows whose [from, to] covers this date. */
  coversDate: z.coerce.date().optional(),
}).strict();
export type ListFleetUnavailabilityQuery = z.infer<typeof ListFleetUnavailabilityQuerySchema>;

// The alarm's vocabulary lives here, above BOTH its consumers: the odometer list filters on a
// level and the maintenance projection reports one, and a `const` used before its declaration is
// a TDZ error at import time, not a compile-time complaint.
export const FLEET_ALARM_LEVELS = ['none', 'yellow', 'red'] as const;
export const FleetAlarmLevelSchema = z.enum(FLEET_ALARM_LEVELS);
export type FleetAlarmLevel = z.infer<typeof FleetAlarmLevelSchema>;

// ── Odometer (FR-2 — continuity: one reading closes the previous period) ────

export interface FleetOdometerLogDto {
  id: string;
  /**
   * `null` for a reading brought across from the old book on a car the registry never had —
   * «194», «تويوتا1». The row is kept because the company refers back to it; the car is not
   * invented. `vehicleCode` then carries the code the book wrote.
   */
  vehicleId: string | null;
  /**
   * The registry's code for that vehicle, resolved SERVER-side for the row.
   *
   * A reader calls a car "150", not by its id, so every screen showing a reading has to show a
   * code — and a client cannot resolve one it has not got. Reading the registry a page at a time
   * to build the map bounds the answer at `MAX_PAGE_SIZE` vehicles and leaves every car past that
   * page nameless, which is why the roster and the violations rollup already carry the code on the
   * row rather than asking the client to join for it.
   *
   * `null` only when the vehicle no longer exists at all — a soft-deleted one keeps its code, so
   * history stays readable. For a row with no `vehicleId` it is the code the old book wrote.
   */
  vehicleCode: string | null;
  /**
   * The CAR's «الفرع» (`vehicle.branchId`) — «إضافة بيان الفرع فى شاشة العدادات + الفلتر».
   *
   * Read off the registry for the row like `vehicleCode`, so it names the branch the car is
   * assigned to TODAY: a car that moved shows its old readings under its new branch, as on the
   * workshop register, and it is the same branch the `branchIds` filter matches. A soft-deleted
   * car keeps its branch. `null` for a reading kept from the old book on a car the registry never
   * had, and for a car with no branch on file.
   */
  branchId: string | null;
  date: string;
  /**
   * `null` = A DAY RECORDED WITH NO READING — «سيبوا فاضى». A day missed between two readings can
   * be recorded for who drove it without a counter nobody wrote down. Such a row is on no chain:
   * `inReading` and `km` are null too, nothing is measured from it, and the maintenance alarm
   * counts it so the distance it reports is not read as the whole truth.
   */
  outReading: number | null;
  /** null = the OPEN period; closed by the vehicle's next reading. */
  inReading: number | null;
  /** SERVER-derived, never client-supplied. */
  km: number | null;
  /**
   * «فارق عداد الصيانة» AT THIS ROW — «مش بيخصم الكيلومترات اللى بتخش كل يوم بيجيب الفرق». SERVER-derived.
   *
   * The row's reading (`max(outReading, inReading ?? outReading)`) less the counter of the
   * counting service IN FORCE on the row's day: the latest closed, alarm-counting visit checked
   * out STRICTLY before that day, its counter chosen exactly as the maintenance alarm chooses it
   * (exit, else entry, else the stand-in reading; the same bounds). So each row of a car reads the
   * distance the car had run since its service ON THAT DAY, and the figure grows day by day; the
   * newest row equals the alarm's `sinceServiceKm`.
   *
   * `null` when there is nothing honest to show: a row with no car, a day recorded without a
   * reading, no counting service before the row's day, a counter the alarm would refuse, or a car
   * the alarm does not cover (not active, or its make has no «مسافة الصيانة»).
   */
  serviceGapKm: number | null;
  driver1EmployeeId: string | null;
  driver2EmployeeId: string | null;
  /**
   * The driver's NAME as the old book wrote it, kept only where HR has no employee for the
   * spelling — a driver who was there and has gone, or a name typed differently. Shown in the
   * driver column in place of the employee; never set on a row that has an employee.
   */
  driver1Name: string | null;
  driver2Name: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Recording carries ONE reading (§4.3): it closes the previous open period and opens the next.
 * There is deliberately no `km` and no `inReading` input — both are derived.
 */
export const RecordFleetOdometerSchema = z
  .object({
    vehicleId: objectId(),
    date: z.coerce.date(),
    /**
     * SHAPE ONLY. Whether the reading may actually be left out depends on where the date sits in
     * THIS vehicle's chain — a day between two recorded readings may be logged for who drove it
     * without a counter nobody wrote down — and no schema can see a chain. `odometer.service`
     * decides it from the same bracket that already enforces FR-2, and refuses a missing reading
     * anywhere else.
     */
    reading: zod3Number().check(integer()).min(0).nullish(),
    driver1EmployeeId: objectId().nullish(),
    driver2EmployeeId: objectId().nullish(),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish(),
  })
  .strict();
export type RecordFleetOdometer = z.infer<typeof RecordFleetOdometerSchema>;

/** `fleetOdometer.correct` only — an audited exception to the monotonic guard, not an edit. */
export const CorrectFleetOdometerSchema = z
  .object({
    outReading: zod3Number().check(integer()).min(0).optional(),
    inReading: zod3Number().check(integer()).min(0).nullish().optional(),
    date: z.coerce.date().optional(),
    driver1EmployeeId: objectId().nullish().optional(),
    driver2EmployeeId: objectId().nullish().optional(),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CorrectFleetOdometer = z.infer<typeof CorrectFleetOdometerSchema>;

/** H2's fate — the server, not the client, computes the next expected reading. */
export interface FleetExpectedReadingDto {
  vehicleId: string;
  /** null = the vehicle has no readings yet. */
  expectedReading: number | null;
  /**
   * The date of the READING THAT SET `expectedReading` — the same document, never another.
   *
   * Without it "this counter is below the chain" cannot be told apart from "this visit is being
   * entered for a date before the chain got there", and a workshop counter legitimately sits
   * below the floor on a back-dated visit. `null` exactly when `expectedReading` is null.
   *
   * Note it is the date of the highest reading, which is how the floor is chosen — not
   * necessarily the most recent one by date. That is the honest description of the value.
   */
  asOf: string | null;
}

export const FleetVehicleIdQuerySchema = z.object({ vehicleId: objectId() }).strict();
export type FleetVehicleIdQuery = z.infer<typeof FleetVehicleIdQuerySchema>;

/**
 * Where a workshop counter dated `on` would have to sit to be a point on the odometer chain.
 *
 * The maintenance visit's counters and `fleet_odometer_logs` are written by different endpoints
 * into different collections, and nothing links them — so "is this counter a reading of the same
 * instrument?" has never been answerable. It is answerable in ONE way that needs no new data: a
 * reading is monotonic in time, so a counter measured on day D must sit at or above everything
 * recorded on or before D, and at or below everything recorded after it.
 *
 *     lowerBound ≤ counter ≤ upperBound
 *
 * Both sides are `null` when that side of the chain is empty, and a `null` side simply does not
 * constrain — a car whose first ever reading comes after its service has no lower bound, and one
 * that has not been read since has no upper bound. Neither absence is suspicious.
 *
 * The dates come back beside the numbers because a bound without its date cannot be explained to
 * the person typing: "below the 59,800 recorded on 20 August" is actionable, "below 59,800" is a
 * riddle. Each date belongs to the very row its number came from.
 */
export interface FleetOdometerBracketDto {
  vehicleId: string;
  /** The date the bracket was computed FOR — echoed back, so a stale answer is recognisable. */
  on: string;
  /** Highest reading dated on or before `on`; `null` when the chain has none that early. */
  lowerBound: number | null;
  lowerBoundAt: string | null;
  /** Lowest reading dated after `on`; `null` when the chain has none that late. */
  upperBound: number | null;
  upperBoundAt: string | null;
}

/**
 * The bracket asks about a DATE as well as a vehicle: the same car has a different bracket for a
 * visit closed last month than for one closed today, which is exactly why a back-dated visit may
 * legitimately carry a counter far below where the chain has since reached.
 */
export const FleetOdometerBracketQuerySchema = z
  .object({ vehicleId: objectId(), on: z.coerce.date() })
  .strict();
export type FleetOdometerBracketQuery = z.infer<typeof FleetOdometerBracketQuerySchema>;

/** The odometer log's FILTERS — shared by the list and its total (`/fleet/odometer/summary`). */
const odometerFilters = {
  /** Single vehicle — kept because the vehicle profile links here with it. */
  vehicleId: objectId().optional(),
  /**
   * Several vehicles at once, BY CODE, because the code is what the registry calls a car and what
   * a shared link should read as. Resolution to ids happens server-side against the live registry,
   * so a code that no longer exists narrows to nothing rather than being ignored.
   */
  vehicleCodes: vehicleCodesQuery(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /**
   * The driver half of the filter bar, already resolved to ids.
   *
   * A driver's NAME is HR's fact, so the browser asks HR first and hands the answer here — the
   * same two-step join the drivers registry uses. A reading matches when the employee sits in
   * EITHER slot: asking "which days did this person drive?" must not miss the evening shift.
   */
  driverEmployeeIds: listQuery(objectId(), MAX_PAGE_SIZE),
  /**
   * Maintenance-alarm levels to keep. The level is DERIVED per vehicle (FR-3), so this narrows
   * the vehicles first and then the readings — the thresholds stay in settings, never here.
   */
  alerts: listQuery(FleetAlarmLevelSchema),
  /**
   * Part of the reading's own NOTE, matched case-insensitively — «خلى في انبوت يسمح ان ابحث
   * بالملاحظات».
   *
   * The log already SHOWS «ملاحظات» as a column, which is where the things this screen has no
   * field for end up: why the counter jumped, which trip it was, who took the car out without
   * signing. A column you can read but not search is a column you scroll past — and this register
   * runs to thousands of rows. Bounded and matched exactly as the accidents file and the workshop
   * visit search their own notes, so the three read alike.
   */
  notes: z.string().trim().min(1).check(utf16Max(100)).optional(),
  ...vehicleSetFilters(),
};

export const ListFleetOdometerQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  /**
   * Hand back the total over the same filter (`FleetOdometerListMetaDto.summary`) — honoured only
   * under an `alerts` filter, where the list computed the alarm projection anyway. OPT-IN, because
   * the total reads every matching row: the screen asks for it while it holds no total for these
   * filters, never on the next page of the same view, and the Excel walk never does.
   */
  withSummary: booleanQuery().optional(),
  ...odometerFilters,
}).strict();
export type ListFleetOdometerQuery = z.infer<typeof ListFleetOdometerQuerySchema>;

/**
 * `GET /fleet/odometer/summary` — the list's filters WITHOUT paging or sorting, so the total
 * describes every row the filters match, never one page (the accidents summary's guarantee).
 */
export const FleetOdometerSummaryQuerySchema = z.object(odometerFilters).strict();
export type FleetOdometerSummaryQuery = z.infer<typeof FleetOdometerSummaryQuerySchema>;

/** R-14: the distance the matching rows record. */
export interface FleetOdometerSummaryDto {
  /** Σ valid km of the rows the filter matches. */
  km: number;
  /** Rows counted in `km`. */
  validRows: number;
  /**
   * Closed rows excluded from `km` (km < 0, or above a cap if one is ever set) —
   * «قراءات تحتاج مراجعة».
   */
  invalidRows: number;
  /** Chain rows still open (km = null). */
  openRows: number;
}

/**
 * The per-car maintenance figures a register may be ORDERED by — «فارق عداد الصيانة» and «المتبقي».
 * Ordering by one makes the list compute the whole fleet's alarm projection to sort with, as
 * filtering by `alerts` does; the screen reads this list to know when its own list will.
 */
export const FLEET_ALARM_SORT_KEYS = ['alarmSinceService', 'alarmRemaining'] as const;
export type FleetAlarmSortKey = (typeof FLEET_ALARM_SORT_KEYS)[number];

/**
 * `GET /fleet/odometer`'s `meta`: the page block — and, on a request that computed the alarm
 * projection to order or filter its rows, what the screen would otherwise have asked the
 * projection a second time for (owner, 2026-12-13: «منع تكرار الطلب في الصفحة»):
 *   • `alarms` — the projection's rows for the cars ON THIS PAGE (a car the projection does not
 *     cover is absent, as from `GET /fleet/odometer/alarms`);
 *   • `summary` — on a request filtered by `alerts` that asked for it (`withSummary`), R-14 over
 *     the same filter, as `GET /fleet/odometer/summary` answers it.
 * Absent on every other request: the screen then asks those two as before.
 */
export interface FleetOdometerListMetaDto extends PageMeta {
  alarms?: FleetMaintenanceAlarmDto[];
  summary?: FleetOdometerSummaryDto;
}

// ── Maintenance alarm (FR-3 — derived, never stored) ────────────────────────

/** Query-time projection per vehicle; attached to odometer lists and the vehicle profile. */
/**
 * WHY a vehicle has no alarm figure — the guard that stopped `computeAlarm`, named.
 *
 * `level: 'none'` means two entirely different things: a car whose cycle was measured and found
 * healthy, and a car whose cycle could not be measured at all. Five separate conditions produce
 * the second, and every one of them used to reach the reader as the same word. This says which.
 *
 * `null` means the alarm WAS computed — including a computed `none`, which is a healthy car and
 * not a missing answer.
 */
export type FleetNoAlarmReason =
  /** The vehicle's TYPE has no maintenance interval, so there is no cycle to measure against. */
  | 'noInterval'
  /** The vehicle has no odometer reading at all. */
  | 'noReading'
  /** No closed, alarm-counting workshop visit yet — nothing to measure FROM. */
  | 'noService'
  /**
   * There is a service and a reading, but the reading predates the service: it describes the
   * cycle BEFORE the last one and says nothing about distance since.
   */
  | 'readingOlderThanService'
  /**
   * The reading is eligible in every other way, yet it sits BELOW the baseline it would be
   * measured from — so the subtraction would produce a negative distance travelled.
   *
   * That is not a distance; it is a sign that the two numbers are not readings of the same
   * counter (a mistyped exit reading, a replaced instrument, a workshop that wrote a trip meter).
   * A defensive integrity guard, and nothing more: it does NOT say which of the two is wrong, and
   * it does not make the baseline trustworthy — that remains a separate domain question.
   */
  | 'baselineAboveReading'
  /**
   * The baseline sits BELOW a reading the odometer chain already held when that counter was taken
   * — judged at the check-in day for an entry counter, the check-out day for an exit one. Which
   * readings of that day take part is the projection's rule, not this type's.
   *
   * A counter cannot be lower than one recorded before it was read — an odometer does not run
   * backwards. So this pair is not two readings of one instrument, and the distance between them
   * is not a distance. Reported ahead of `readingOlderThanService` deliberately: waiting for a newer reading is a state that heals itself, and this one does not
   * — a fresh reading would only be subtracted from the same unusable baseline.
   *
   * It says the two numbers do not line up. It does NOT say which of them is untrue: the workshop
   * counter stays the authoritative record of what the workshop measured, and no rule here
   * replaces it with a chain reading.
   */
  | 'baselineBelowChain';

/**
 * Which number of the baseline visit the cycle is measured from: its exit counter («عداد الخروج
 * من الصيانة»), its entry counter («العداد عند الصيانة»), or — for a visit that wrote neither —
 * the odometer reading on or before its check-out day, standing in for one.
 */
export const FLEET_ALARM_COUNTER_SOURCES = ['exit', 'entry', 'reading'] as const;
export type FleetAlarmCounterSource = (typeof FLEET_ALARM_COUNTER_SOURCES)[number];

/** One point of the odometer chain: a reading and its day (the format of `lastServiceAt`). */
export interface FleetAlarmChainPointDto {
  reading: number;
  date: string;
}

/** A make, a work type or a workshop, as the alarm names it — both languages, read from its catalog. */
export interface FleetAlarmNamedDto {
  id: string;
  name: { ar: string; en: string };
}

/**
 * What the figure was JUDGED BY — so «كيف حُسب الفارق» never has to ask another screen.
 *
 * «مفيش إنذار والمسافة كبيرة»: a car can run a long way without an alarm because its make's
 * interval is long, and a reader who sees only the distance cannot tell that apart from a broken
 * rule. The interval and the two thresholds come back beside the figure, exactly as this answer
 * resolved them, so the card can show the arithmetic and name where each number is set. They are
 * on the alarm, not joined on the screen, because a reader of the odometer may hold no grant on
 * the catalogs or the settings.
 */
export interface FleetAlarmRuleDto {
  /** The car's make (`vehicle.typeId`); `null` when it has none or the make is gone. */
  vehicleType: FleetAlarmNamedDto | null;
  /** The make's «مسافة الصيانة» (`maintenanceIntervalKm`); 0 = no rule (then `noAlarmReason` is `noInterval`). */
  intervalKm: number;
  /** `fleet.alarm.yellowKm` / `fleet.alarm.redKm` as resolved for this answer. */
  yellowKm: number;
  redKm: number;
}

/**
 * The service the cycle is measured FROM, as the alarm actually used it — so a screen can say why
 * a figure is what it is, or why there is none, without recomputing anything.
 */
export interface FleetAlarmBaselineDto {
  /** The visit — always `FleetMaintenanceAlarmDto.lastServiceVisitId`. */
  visitId: string;
  /** Its check-in and check-out days; `outDate` is always `lastServiceAt`. */
  inDate: string;
  outDate: string;
  /** The visit's two counters exactly as stored; `null` when not written. */
  entryCounter: number | null;
  exitCounter: number | null;
  /** Which number was used (`counter`). */
  source: FleetAlarmCounterSource;
  /** The number actually measured from; `null` when the stand-in reading does not exist either. */
  counter: number | null;
  /** The day `counter` belongs to: the check-out day for `exit` and `reading`, check-in for `entry`. */
  counterDate: string;
  /** The highest chain reading the counter was judged against; `null` when there was none. */
  judgedAgainst: FleetAlarmChainPointDto | null;
  /**
   * The exit counter, when it was written and NOT used because a reading contradicts it — below
   * the chain, or above the latest reading — and the entry counter stood on its own. `null` when
   * the exit counter was used, was never written, or there was nothing to fall back to.
   */
  exitSetAside: {
    because: 'belowChain' | 'aboveReading';
    conflict: FleetAlarmChainPointDto;
  } | null;
  /** The visit's work type, as the card names it; `null` when it has none or the type is gone. */
  workType: FleetAlarmNamedDto | null;
}

/**
 * Why a newer visit is not the one measured from: it is still open, its work type does not count,
 * or — `checkedOutEarlier` — it is closed and counts, but another counting visit was checked out
 * after it (the baseline is the latest CHECK-OUT, the newest visit is the latest CHECK-IN).
 */
export type FleetAlarmUncountedWhy = 'open' | 'notCounting' | 'checkedOutEarlier';

/**
 * The car's newest visit, when the alarm does not measure from it — so a screen can say why.
 *
 * `checkedOutEarlier`: the newest visit by check-in is closed and counts, but another counting
 * visit was checked out after it, so the cycle is measured from that one.
 */
export interface FleetAlarmUncountedVisitDto {
  visitId: string;
  inDate: string;
  /** `null` while the visit is still open. */
  outDate: string | null;
  why: FleetAlarmUncountedWhy;
  /** The visit's work type; `null` when it has none or the type is gone. */
  workType: FleetAlarmNamedDto | null;
  /** The visit's workshop; `null` when it has none or the workshop is gone. */
  workshop: FleetAlarmNamedDto | null;
  /**
   * Does the visit's work type count for the alarm — today's «يُحتسب للإنذار» list? `false` for
   * `notCounting` and `true` for `checkedOutEarlier` by definition; for an `open` visit it says
   * whether closing it would make it the one measured from, so the card can say «لا يُحتسب حتى بعد
   * إغلاقها» without guessing from the work type's name.
   */
  counts: boolean;
}

/**
 * Invariants, held by the projection and pinned by its tests:
 * - `baseline === null` ⇔ `lastServiceVisitId === null`;
 * - `baseline.visitId === lastServiceVisitId` and `baseline.outDate === lastServiceAt`;
 * - `latestReadingAt === null` ⇔ `latestReading === null`;
 * - when the alarm is computed, `sinceServiceKm === latestReading − baseline.counter`.
 */
export interface FleetMaintenanceAlarmDto {
  vehicleId: string;
  code: string;
  /**
   * The CAR's «الفرع» (`vehicle.branchId`) TODAY — «عاوز الفرع اللى العربيه متعينه عليه».
   *
   * Read with the car, so the board names and filters the branch the car is assigned to now, in
   * the browser like `level`, and the dashboard's links carry `branch` rather than a list of the
   * level's cars. `null` when the car has no branch on file.
   */
  branchId: string | null;
  level: FleetAlarmLevel;
  /** interval − (latest reading − reading at last alarm-counting service); null = no rule/data. */
  remainingKm: number | null;
  sinceServiceKm: number | null;
  lastServiceAt: string | null;
  /**
   * The VISIT that set the baseline — the last closed, alarm-counting workshop visit.
   *
   * `null` for exactly the reason `lastServiceAt` is: no such visit exists, so there is no cycle
   * to measure and no record to point at. Present so a reader looking at a remaining-km figure can
   * reach the service it is counted from, on any screen that shows the alarm.
   */
  lastServiceVisitId: string | null;
  /**
   * The guard that stopped the calculation, or `null` when it ran.
   *
   * The FIRST guard in `computeAlarm`'s own order, not every condition that happens to hold: it
   * names what actually stopped the arithmetic. Fixing it can reveal the next one, which is the
   * honest behaviour — the answer was never "one thing is missing", only "this is what stopped it".
   */
  noAlarmReason: FleetNoAlarmReason | null;
  /**
   * DAYS THIS CAR RAN SINCE ITS LAST SERVICE WITH NOBODY WRITING THE COUNTER.
   *
   * «لا اما يسيبو فاضى ويدله انذار ان العربيه دى المفروض تدخل الرقم عشان احسب الصيانه». A day
   * recorded without a reading is on no chain, so it moves none of the figures above — and that
   * is the point: `sinceServiceKm` is the distance somebody MEASURED, and this is how many days
   * of the cycle nobody did. A non-zero figure means the real distance is at least what the
   * screen says, and the way to make it exact is to record the counter for those days.
   *
   * Counted since the last alarm-counting service; for a car with no such service, since ever.
   */
  daysWithoutReading: number;
  /**
   * The car's CURRENT odometer reading — «أعلى قراءة عدّاد وصلتها العربية».
   *
   * Already the number this projection measures `sinceServiceKm` from, so carrying it costs
   * nothing and saves the board a second question. It is here rather than computed on the screen
   * for the reason every other figure on this row is: the subtraction belongs to the server, and
   * a screen that re-derived it would be a second copy of the rule that could drift from the one
   * the alarm actually used.
   */
  latestReading: number | null;
  /** The day of `latestReading` (the format of `lastServiceAt`); `null` exactly when it is. */
  latestReadingAt: string | null;
  /** The odometer-log row `latestReading` came from; `null` when there is none. */
  latestReadingLogId: string | null;
  /** The service the cycle is measured from, as used; `null` exactly when `lastServiceVisitId` is. */
  baseline: FleetAlarmBaselineDto | null;
  /**
   * The car's newest visit when it is not the baseline and does not count — still open, or its
   * work type does not count — or counts but was checked out before the baseline
   * (`checkedOutEarlier`); `null` otherwise.
   */
  newerUncountedVisit: FleetAlarmUncountedVisitDto | null;
  /** The interval and thresholds this figure was judged by — the card's «المسافة» and «الحدود». */
  rule: FleetAlarmRuleDto;
  /**
   * The NEWEST-dated reading on the chain. It differs from `latestReading` (the HIGHEST) only when
   * the highest reading is not the newest — a typo, or a reading entered on the wrong car — which
   * the card says in so many words («أعلى قراءة ليست أحدث قراءة»). `null` when there is no reading.
   */
  newestReading: FleetAlarmChainPointDto | null;
}

/**
 * One car's last odometer reading — the car card's «آخر قراءة عداد» («تمام وزود اخر عداد»).
 *
 * `GET /fleet/odometer/latest-readings` (`fleetOdometer.view` or `fleetMaintenance.view`): one
 * row for EVERY registry car (not soft-deleted, ANY status) that has a reading on file. The alarm
 * projection covers active cars only, so a car taken out of service after an accident would have
 * read «—» there although its log has readings. The figures are the alarm's own (`latestReadings`):
 * `latestReading`/`latestReadingAt` and `newest` here equal the alarm row's `latestReading`/
 * `latestReadingAt` and `newestReading` for an active car. The card shows `newest` as «آخر قراءة
 * عداد», and names `latestReading` as «أعلى قراءة» beside it only when the two differ.
 */
export interface FleetVehicleLatestReadingDto {
  vehicleId: string;
  /**
   * How far the car's top reading got — `FleetMaintenanceAlarmDto.latestReading`: the HIGHEST
   * reading, the alarm's figure («أعلى قراءة»). Not necessarily the newest; see `newest`.
   */
  latestReading: number;
  /** The day of `latestReading`, as the alarm row carries it. */
  latestReadingAt: string;
  /**
   * «آخر قراءة عداد» — the NEWEST row on the car's chain, as the odometer register lists it first:
   * the latest day (the last entered on a tie), reported by its effective reading. The alarm row's
   * `newestReading`; `date` in the format of `latestReadingAt`. Equal to (`latestReading`, `latestReadingAt`) on a healthy
   * chain; it differs only when the highest reading is not the newest (a typo, or a reading
   * entered on the wrong car), and then the card names both.
   */
  newest: FleetAlarmChainPointDto;
}

// ── Maintenance visits (§4.2) ───────────────────────────────────────────────

export interface FleetMaintenanceVisitDto {
  id: string;
  /** `null` for a visit from the old book on a car the registry never had — see the odometer log. */
  vehicleId: string | null;
  /**
   * The registry's code for that vehicle, resolved SERVER-side for the row — the same reason the
   * odometer log carries one: a client cannot resolve a code for a car outside the page of the
   * registry it happens to hold, so every car past that page would print a dash.
   *
   * `null` only when the vehicle no longer exists at all; a soft-deleted one keeps its code.
   * For a row with no `vehicleId` it is the code the old book wrote.
   */
  vehicleCode: string | null;
  /**
   * The car's «التشغيل» (`operation` catalog id) — «ضيف عمود فى الجدول ب نوع التشغيل».
   *
   * A fact about the CAR, not the visit, read off the registry for the row like the code is — so
   * it names the car's operation TODAY. `null` when the car has none on file, and on a visit kept
   * from the old book for a car the registry never had.
   */
  operationId: string | null;
  /**
   * The CAR's «الفرع» (`vehicle.branchId`) — «عاوز الفرع اللى العربيه متعينه عليه مش الفرع اللى
   * فيه الصيانه».
   *
   * Read off the registry for the row like `operationId`, so it names the branch the car is
   * assigned to TODAY — never the branch whose workshop it went to, and the same branch the
   * `branchIds` filter matches. A soft-deleted car keeps its branch. `null` when the car has none
   * on file, and on a visit kept from the old book for a car the registry never had.
   */
  branchId: string | null;
  /** The drivers' NAMES as the old book wrote them, where HR has no employee — see the odometer log. */
  driverInName: string | null;
  driverOutName: string | null;
  /**
   * The DRIVER the vehicle came in with, chosen explicitly at check-in and STORED on the visit.
   *
   * Not read from the duty roster: the roster says who was planned to drive that day, which is a
   * different claim from who actually brought the car to the workshop, and it can be re-planned
   * afterwards. A visit records what happened.
   *
   * Required on every new visit; `null` only on visits written before the field existed.
   */
  driverInEmployeeId: string | null;
  /**
   * The DRIVER who took the vehicle away, chosen explicitly at check-out and stored.
   *
   * `null` while the visit is open — nobody has driven it away yet — and on visits closed before
   * the field existed. Reopening a visit clears it, as it clears the rest of the exit.
   */
  driverOutEmployeeId: string | null;
  inDate: string;
  /** null = in workshop (the open state). */
  outDate: string | null;
  workshopId: string;
  workTypeId: string;
  /**
   * Free-text parts, as visits recorded before the catalog existed carry them.
   *
   * `sparePartIds` replaced it and the web form does not send it — but it is still ACCEPTED on
   * check-in and on update, and stored verbatim, so a caller written before the catalog existed
   * is not refused outright. It is never matched against the catalog: guessing which part a
   * spelling meant is exactly the silent data loss the catalog replaced, which is also why these
   * words were kept rather than migrated.
   */
  spareParts: string[];
  /** Parts chosen from the `sparePart` catalog. The field new visits write. */
  sparePartIds: string[];
  /** The counter when the vehicle went IN — `null` when none was written. */
  odometerAtService: number | null;
  /**
   * The counter when it came OUT, recorded at check-out. `null` while the visit is open, and on
   * visits closed before this was collected.
   *
   * This is the maintenance BASELINE for a closed visit: the distance since a service is measured
   * from the reading the car left the workshop on, not the one it arrived on — the two differ by
   * whatever the workshop drove, and counting that against the next service shortens it.
   */
  exitOdometer: number | null;
  takenInByEmployeeId: string | null;
  takenOutByEmployeeId: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const CheckInFleetMaintenanceSchema = z
  .object({
    vehicleId: objectId(),
    inDate: z.coerce.date(),
    workshopId: objectId(),
    workTypeId: objectId(),
    sparePartIds: z.array(objectId()).max(50).default([]),
    /**
     * DEPRECATED free text, still accepted so a caller written before the catalog existed is not
     * refused outright. Stored VERBATIM in the legacy field — never matched against the catalog,
     * because guessing which part a spelling meant is exactly the silent data loss this replaces.
     * The web form does not send it.
     */
    spareParts: z
      .array(z.string().trim().min(1).check(utf16Max(120)))
      .max(50)
      .optional(),
    /**
     * The counter on arrival. OPTIONAL — «مش اجبارى … انه يكتب عداد بس لو كتب ميدخلش اقل من القيمة
     * اللى قبلها»: absent or null is a visit with no counter; a counter below the last reading
     * before the visit is refused by the server.
     */
    odometerAtService: zod3Number().check(integer()).min(0).nullish(),
    /**
     * Who drove the vehicle in. OPTIONAL — «سائق الدخول ميكونش اجبارى يكون اختيارى».
     *
     * It was required on the reasoning that the roster is a plan and a plan is not a record of who
     * actually arrived. That reasoning still holds for the VALUE: when it is given it is a record,
     * never inferred from the roster. What it does not justify is refusing the check-in outright,
     * because the car is in the workshop either way and a visit nobody can open is a visit nobody
     * records. The document has always stored `null` here.
     *
     * The check-OUT driver stays required: that write also sets the alarm's baseline, and it is
     * made by someone standing in front of the car.
     */
    driverInEmployeeId: objectId().nullish(),
    /**
     * Custody, and normally NOT sent: the server records whoever is logged in. Kept accepted for
     * the case the seam cannot answer — a platform account with no employee behind it — so the
     * fact stays recordable rather than silently lost. NOT the driver above.
     */
    takenInByEmployeeId: objectId().nullish(),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish(),
  })
  .strict();
export type CheckInFleetMaintenance = z.infer<typeof CheckInFleetMaintenanceSchema>;

export const CheckOutFleetMaintenanceSchema = z
  .object({
    outDate: z.coerce.date(),
    /**
     * The counter the vehicle leaves on. OPTIONAL, as on check-in; when given it becomes the
     * baseline later maintenance calculations measure from, and it may not be below the arrival
     * counter or the last reading before the check-out.
     */
    exitOdometer: zod3Number().check(integer()).min(0).nullish(),
    /** Who drove the vehicle away. REQUIRED — this write also sets the alarm's baseline. */
    driverOutEmployeeId: objectId(),
    /**
     * The parts fitted, REPLACING whatever the check-in recorded — «قطع الغيار دى بتكون لما باجى
     * اخرجه من الورشه برضو».
     *
     * They belong here because this is when they are known: a car goes in for a fault and the
     * workshop finds out what it needs while it has it. Absent means «leave the check-in list
     * alone», and an empty array means «there were none» — the two are different answers, and a
     * check-out that cannot express the first would quietly erase a list somebody typed.
     */
    sparePartIds: z.array(objectId()).max(50).optional(),
    /** As on check-in: the server records the logged-in user; this is the fallback. */
    takenOutByEmployeeId: objectId().nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CheckOutFleetMaintenance = z.infer<typeof CheckOutFleetMaintenanceSchema>;

/** Undo a mistaken check-out (legacy deleted_dock=5) — version-aware like every mutation. */
export const ReopenFleetMaintenanceSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type ReopenFleetMaintenance = z.infer<typeof ReopenFleetMaintenanceSchema>;

export const UpdateFleetMaintenanceSchema = z
  .object({
    inDate: z.coerce.date().optional(),
    workshopId: objectId().optional(),
    workTypeId: objectId().optional(),
    sparePartIds: z.array(objectId()).max(50).optional(),
    /** DEPRECATED, as on check-in — accepted, stored verbatim, never interpreted. */
    spareParts: z
      .array(z.string().trim().min(1).check(utf16Max(120)))
      .max(50)
      .optional(),
    odometerAtService: zod3Number().check(integer()).min(0).nullish(),
    exitOdometer: zod3Number().check(integer()).min(0).nullish().optional(),
    /**
     * Correctable, like the rest of the check-in facts this endpoint edits. A required field with
     * no correction path turns one mistyped driver into a permanent one.
     */
    driverInEmployeeId: objectId().optional(),
    /**
     * «سائق الخروج», correctable too — «عاوز اقدر اعدل السواق التانى اللى هو سائق الخروج». Before,
     * fixing it meant reopening the visit, which also wipes the exit date, the exit counter and
     * the custody, and checking it out again.
     *
     * Only on a CLOSED visit: an open one has no exit yet, and check-out sets it (400 on an open
     * visit). A correction, never a clear, as for the entry driver: `null` is refused. The server
     * checks the employee only when the value differs from the one stored.
     */
    driverOutEmployeeId: objectId().optional(),
    takenInByEmployeeId: objectId().nullish().optional(),
    notes: z.string().trim().min(1).check(utf16Max(1000)).nullish().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetMaintenance = z.infer<typeof UpdateFleetMaintenanceSchema>;

export const ListFleetMaintenanceQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  vehicleId: objectId().optional(),
  /**
   * «حالة الصيانة» — the visit's ONE state: `true` = in the workshop (`outDate` null), `false` =
   * out of it.
   *
   * §4.2 gives the visit exactly two states, `open` ↔ `closed`, and §2.6 stores no status field
   * beside them — the legacy `deleted_dock` codes were deliberately left behind (§11). So "which
   * cars are in the workshop" and "which have come out" are the two halves of THIS field, not two
   * filters, and nothing here invents a third state.
   *
   * The derived ALARM level (FR-3) is a different subject entirely — a property of the VEHICLE,
   * not of a visit — and is deliberately not offered here as a maintenance "status".
   */
  open: booleanQuery().optional(),
  /** Several vehicles at once, BY CODE — resolved server-side against the live registry. */
  vehicleCodes: vehicleCodesQuery(),
  /**
   * Drivers, already resolved to employee ids by the caller — the same two-step join the odometer
   * uses, because a driver's NAME is HR's fact. A visit matches when the employee drove it in OR
   * drove it out: asking "which visits did this person drive" must not miss either end.
   */
  driverEmployeeIds: listQuery(objectId(), MAX_PAGE_SIZE),
  workshopId: objectId().optional(),
  workshopIds: listQuery(objectId()),
  workTypeId: objectId().optional(),
  workTypeIds: listQuery(objectId()),
  sparePartIds: listQuery(objectId()),
  /**
   * «انا اقدر اعمل فلتر ب نوع التشغيل» — visits of cars whose «التشغيل» is one of these. Resolved
   * server-side against the registry, like `vehicleCodes`; a car the registry never had has no
   * operation and matches none.
   */
  operationIds: listQuery(objectId()),
  /**
   * «الفرع» — visits of cars registered to one of these branches. The branch is the registry's
   * fact, resolved server-side like `operationIds`; a car the registry never had has no branch.
   */
  branchIds: listQuery(objectId()),
  /** «النوع» — visits of cars of these vehicle types, resolved like `operationIds`. */
  typeIds: listQuery(objectId()),
  /** Substring over the visit's own note. */
  notes: z.string().trim().min(1).check(utf16Max(100)).optional(),
  /** Inclusive bounds on the counter the vehicle went in on. */
  odometerFrom: zod3CoercedNumber().check(integer()).min(0).optional(),
  odometerTo: zod3CoercedNumber().check(integer()).min(0).optional(),
  /** Check-IN date window. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** Check-OUT date window — a different question from the one above, so a different pair. */
  outFrom: z.coerce.date().optional(),
  outTo: z.coerce.date().optional(),
}).strict();
export type ListFleetMaintenanceQuery = z.infer<typeof ListFleetMaintenanceQuerySchema>;

/**
 * An id, settled to its CANONICAL spelling at the boundary — shared by both assignment boards.
 *
 * An ObjectId is a NUMBER written in hex, and `objectId()` accepts either case. But every key the
 * services build from a document is `String(doc.field)`, which mongo always renders lowercase, so
 * the uppercase spelling of a vehicle is the SAME row to the database and a DIFFERENT string to a
 * `Map` key, a `Set`, or the duplicate checks below.
 *
 * That mismatch is not cosmetic. On the daily board it makes the existing-assignment lookup miss
 * (so an edit takes the insert branch), the FR-5 workshop guard miss (so an in-workshop vehicle
 * becomes assignable), and the FR-7 occupancy check miss (so one driver can be planned onto two
 * vehicles for one date). On the fixed board it produced a second crew row for one vehicle.
 *
 * Settling the spelling once, here, is what makes every string comparison after it sound. It is
 * declared above the first schema that uses it because a `const` read before its declaration is a
 * TDZ error at import time, not a compile-time complaint.
 */
const canonicalId = () =>
  objectId()
    .check(validBeforeTransform())
    .transform((id) => id.toLowerCase());

// ── Daily duty roster (§4.5) ────────────────────────────────────────────────

export interface FleetDutyAssignmentDto {
  id: string;
  vehicleId: string;
  date: string;
  missionTypeId: string | null;
  driver1EmployeeId: string | null;
  driver2EmployeeId: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Why a driver is not available on a date — the availability seam's verdicts, in its precedence.
 *
 * `licenceExpired` is checked LAST (R-04), so every unavailable driver carries exactly one reason;
 * the seam returns it only while `fleet.roster.refuseExpiredLicence` is on (plan D2). Off, an expired
 * licence is a FLAG (`FleetDriverLicenceState`) beside an available verdict.
 */
export const FLEET_DRIVER_UNAVAILABLE_REASONS = [
  'notADriver',
  'profileInactive',
  'notEmployed',
  'fleetUnavailability',
  'hrLeave',
  'licenceExpired',
] as const;
export type FleetDriverUnavailableReason = (typeof FLEET_DRIVER_UNAVAILABLE_REASONS)[number];

/**
 * A driver's licence on the board's date (R-02: expired ON the expiry day). `notRecorded` — a profile
 * with no expiry date; `noProfile` — nobody recorded a profile. Neither ever blocks.
 */
export const FLEET_DRIVER_LICENCE_STATES = [
  'valid',
  'expired',
  'notRecorded',
  'noProfile',
] as const;
export type FleetDriverLicenceState = (typeof FLEET_DRIVER_LICENCE_STATES)[number];

/** R-06: a seat whose FIXED driver is unavailable on the date, and that no available driver mans. */
export interface FleetRosterCrewGapDto {
  seat: 1 | 2;
  employeeId: string;
  reason: FleetDriverUnavailableReason;
}

/** One board row: the assignment merged with the DERIVED vehicle-side facts. */
export interface FleetRosterRowDto {
  vehicleId: string;
  code: string;
  plateNumber: string;
  typeId: string;
  /** Derived §2.7/H5: an open maintenance visit covers the date — unassignable. */
  inMaintenance: boolean;
  /**
   * Does a `fleet_duty_assignment` EXIST for this (vehicle, date)?
   *
   * The one fact that says where the rest of this row came from. `true` — the stored day, read
   * back verbatim. `false` — nothing has been written for this vehicle on this date, so the row
   * is DERIVED from the standing crew and exists only in this response.
   *
   * It is on the wire because the difference is not cosmetic downstream: `operations/crew-board`
   * lists the day by iterating the duty documents, so a vehicle whose mission was only ever
   * derived is absent from it entirely. The board needs to know which of its rows are still
   * only a projection in order to offer to MATERIALISE them — otherwise "the dispatcher changed
   * nothing" and "there is nothing to save" look identical, and the operation quietly never
   * reaches Operations.
   */
  planned: boolean;
  missionTypeId: string | null;
  driver1EmployeeId: string | null;
  driver2EmployeeId: string | null;
  notes: string | null;
  // ── Derived on the board's date (R-03, R-06). Optional on the wire for older fixtures only: the
  // server always fills them, and a reader treats `undefined` as the legacy meaning.
  /** R-03: active ∧ ¬inMaintenance ∧ licence not expired on the board's date. */
  assignable?: boolean;
  /** The vehicle's licence expired on the board's date (a null date → false). */
  licenceExpired?: boolean;
  /** R-06: ≥ 1 seat names a driver available on the date (R-04, licence included). */
  manned?: boolean;
  /** R-06: per seat whose FIXED driver is unavailable and that seat is not manned. */
  crewGaps?: FleetRosterCrewGapDto[];
  /** Seats whose fixed driver is unavailable but that are manned by a substitute. */
  crewCovered?: number;
  /** A PLANNED seat names an unavailable driver who is not this car's fixed driver. */
  stalePlan?: boolean;
}

export interface FleetRosterDayDto {
  date: string;
  rows: FleetRosterRowDto[];
  /** Active driver profiles, split by availability on the date (§4.5 pool). */
  availableDrivers: {
    employeeId: string;
    assignedVehicleId: string | null;
    /** The licence on the date; 'expired' appears here only while `licenceRule` is 'flag'. */
    licence?: FleetDriverLicenceState;
  }[];
  /** `reason` is one of `FLEET_DRIVER_UNAVAILABLE_REASONS`. */
  unavailableDrivers: { employeeId: string; reason: string }[];
  /** `fleet.roster.refuseExpiredLicence` for this answer: off → 'flag', on → 'refuse'. */
  licenceRule?: 'flag' | 'refuse';
}

export const PlanFleetRosterRowSchema = z
  .object({
    vehicleId: canonicalId(),
    missionTypeId: canonicalId().nullish(),
    driver1EmployeeId: canonicalId().nullish(),
    driver2EmployeeId: canonicalId().nullish(),
    notes: z.string().trim().min(1).check(utf16Max(500)).nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.driver1EmployeeId != null &&
      value.driver2EmployeeId != null &&
      value.driver1EmployeeId === value.driver2EmployeeId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver2EmployeeId'],
        message: 'the two driver slots cannot hold the same person',
      });
    }
    // A second driver needs a first — the same rule the standing crew carries, for the same
    // reason. The slots are ORDERED: slot 1 is the crew's driver, slot 2 the second man beside
    // them, and `operations/crew-board` reads slot 1 as "the driver" of the day. A day holding
    // only a second driver therefore reaches Operations as a crewless vehicle with a real person
    // committed to it.
    //
    // Applied here as well as on the fixed crew because the daily row is what Operations
    // actually reads: leaving the rule on the standing crew alone would mean the record it
    // protects can still be created one day at a time.
    if (value.driver1EmployeeId == null && value.driver2EmployeeId != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver2EmployeeId'],
        message: 'a second driver needs a first — assign driver 1 before driver 2',
      });
    }
  });
export type PlanFleetRosterRow = z.infer<typeof PlanFleetRosterRowSchema>;

/** Upsert per (vehicle, date) — only CHANGED rows are sent (H4's fate). */
export const PlanFleetRosterSchema = z
  .object({
    date: z.coerce.date(),
    rows: z.array(PlanFleetRosterRowSchema).min(1).max(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seenVehicles = new Set<string>();
    const seenDrivers = new Set<string>();
    value.rows.forEach((row, index) => {
      if (seenVehicles.has(row.vehicleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rows', index, 'vehicleId'],
          message: 'a vehicle appears twice in one plan',
        });
      }
      seenVehicles.add(row.vehicleId);
      for (const driver of [row.driver1EmployeeId, row.driver2EmployeeId]) {
        if (driver == null) continue;
        if (seenDrivers.has(driver)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rows', index],
            message: 'a driver may hold one assignment per date (FR-7)',
          });
        }
        seenDrivers.add(driver);
      }
    });
  });
export type PlanFleetRoster = z.infer<typeof PlanFleetRosterSchema>;

export const FleetRosterQuerySchema = z.object({ date: z.coerce.date() }).strict();
export type FleetRosterQuery = z.infer<typeof FleetRosterQuerySchema>;

// ── Fixed crew (الطقم الثابت) ───────────────────────────────────────────────
//
// A DIFFERENT question from the daily roster above, and deliberately a different shape.
//
// The roster answers "who was planned on this vehicle on day D": its identity is the pair
// (vehicle, date), a driver's eligibility is `driverAvailabilityOn(D)`, and an open workshop
// visit covering D makes the vehicle unassignable. Every one of those facts is a fact ABOUT A
// DAY. The fixed crew answers "who is this vehicle's standing crew" — a fact about the vehicle,
// true until somebody changes it. So there is no date here and no availability verdict: a driver
// on leave next Tuesday is still the car's fixed driver. What a row carries beside its two slots —
// the mission type the car normally runs and a note — is dateless too: facts about the car, kept
// until somebody changes them, never a plan for a day.
//
// The two exclusivity rules ARE shared, because they are not about days: the same person cannot
// hold both slots of one vehicle, and one driver belongs to one crew. They are re-stated below
// rather than imported, because a rule that reads the same in two places must be readable in
// both — but they are the same rules the roster enforces, not new ones.

/** One board row: the vehicle, plus whatever standing crew it carries. */
export interface FleetFixedCrewRowDto {
  vehicleId: string;
  code: string;
  plateNumber: string;
  typeId: string;
  /** Derived, shown for context only — a car in the workshop still HAS a fixed crew. */
  inMaintenance: boolean;
  /**
   * A `missionType` catalog item (أنواع المهمات), or null. The NAME is resolved by the client.
   *
   * The SAME vocabulary the daily roster's «نوع المهمة» points at — this is the dateless half of
   * that question ("what does this car normally run"), so it must not be a second list. It is
   * deliberately NOT `workType` (أنواع الأعمال), which is the workshop's vocabulary: that catalog
   * carries `countsForAlarm` and feeds maintenance visits, and a maintenance work type is not a
   * mission a crew is sent on.
   */
  missionTypeId: string | null;
  driver1EmployeeId: string | null;
  driver2EmployeeId: string | null;
  notes: string | null;
}

export interface FleetFixedRosterDto {
  rows: FleetFixedCrewRowDto[];
  /**
   * The pool: the drivers registry — every employee in a driving seat — undivided, less only a
   * fleet profile that EXISTS and has been switched off (the one thing the save also refuses).
   *
   * There is no unavailable half. `driverAvailabilityOn` answers a question about a DATE, and
   * this screen has none — so the pool is exactly the drivers the fleet has, each carrying the
   * vehicle it is already fixed to (or `null`), which is what a board needs to show a move.
   */
  drivers: { employeeId: string; assignedVehicleId: string | null }[];
}

export const SaveFleetFixedCrewRowSchema = z
  .object({
    vehicleId: canonicalId(),
    missionTypeId: canonicalId().nullish(),
    driver1EmployeeId: canonicalId().nullish(),
    driver2EmployeeId: canonicalId().nullish(),
    // `.min(1)` rather than allowing '': a note is either something or nothing, and nothing is
    // spelled `null` — the same shape every other note in this module uses, so "cleared" and
    // "never written" cannot drift apart into two different empty values.
    notes: z.string().trim().min(1).check(utf16Max(500)).nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.driver1EmployeeId != null &&
      value.driver2EmployeeId != null &&
      value.driver1EmployeeId === value.driver2EmployeeId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver2EmployeeId'],
        message: 'the two driver slots cannot hold the same person',
      });
    }
    // The slots are ORDERED, not interchangeable. Slot 1 is the crew's driver and slot 2 is the
    // second man beside them, so a car carrying a second driver and no first is not a small
    // inconsistency — it is a crew that does not exist. It also reads as data corruption
    // downstream: every screen that shows "the driver" reads slot 1, so such a row appears
    // crewless while a real person is committed to it.
    //
    // Enforced HERE rather than only in the page because the rule is about the record, not the
    // form: an API client, an import, or a future screen must not be able to write the state the
    // board refuses to draw. Rows already stored this way keep parsing — nothing re-validates
    // them on read; the rule binds what is WRITTEN from here on.
    if (value.driver1EmployeeId == null && value.driver2EmployeeId != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driver2EmployeeId'],
        message: 'a second driver needs a first — assign driver 1 before driver 2',
      });
    }
  });
export type SaveFleetFixedCrewRow = z.infer<typeof SaveFleetFixedCrewRowSchema>;

/**
 * Upsert per vehicle — only CHANGED rows are sent, exactly as a plan save does.
 *
 * That matters for moves: taking a driver off vehicle A and onto vehicle B changes BOTH rows,
 * so both travel, and the server sees a payload that is internally consistent. A payload that
 * claims a driver another row still holds is refused rather than silently duplicating them.
 */
export const SaveFleetFixedRosterSchema = z
  .object({ rows: z.array(SaveFleetFixedCrewRowSchema).min(1).max(500) })
  .strict()
  .superRefine((value, ctx) => {
    const seenVehicles = new Set<string>();
    const seenDrivers = new Set<string>();
    value.rows.forEach((row, index) => {
      if (seenVehicles.has(row.vehicleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rows', index, 'vehicleId'],
          message: 'a vehicle appears twice in one save',
        });
      }
      seenVehicles.add(row.vehicleId);
      for (const driver of [row.driver1EmployeeId, row.driver2EmployeeId]) {
        if (driver == null) continue;
        if (seenDrivers.has(driver)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rows', index],
            message: 'a driver belongs to one fixed crew',
          });
        }
        seenDrivers.add(driver);
      }
    });
  });
export type SaveFleetFixedRoster = z.infer<typeof SaveFleetFixedRosterSchema>;

// ── Accidents (§4.6) ────────────────────────────────────────────────────────

export const FLEET_ACCIDENT_STATUSES = ['open', 'closed'] as const;
export const FleetAccidentStatusSchema = z.enum(FLEET_ACCIDENT_STATUSES);
export type FleetAccidentStatus = z.infer<typeof FleetAccidentStatusSchema>;

export interface FleetAccidentDto {
  id: string;
  /** `null` for a file from the old book on a car the registry never had — see the odometer log. */
  vehicleId: string | null;
  /** The registry's code, resolved server-side; the old book's code for a row with no `vehicleId`. */
  vehicleCode: string | null;
  /** `null` only on a file from the old book that recorded no date. Nothing else may leave it out. */
  occurredAt: string | null;
  culprit: string;
  /** The DRIVER at fault, when it was one of ours. `null` for a third party. The first of `culpritEmployeeIds`. */
  culpritEmployeeId: string | null;
  /**
   * EVERY driver of ours at fault — «يقدر يختار اكتر من سواق فى المره الواحده». Empty for a third
   * party. A file from before several could be picked reads as its one driver.
   */
  culpritEmployeeIds: string[];
  statement: string;
  companyCost: number;
  amountCollected: number;
  paidAmount: number;
  /**
   * What this file has TAKEN from other cars' remaining — «المبلغ ده يضاف للعربيه اللى عامل عليه
   * تعديل». The sum of its live transfers; the detail is in the car's log.
   */
  transferredIn: number;
  /**
   * What other files have taken OUT of this one's remaining. A transfer names a CAR to take from,
   * and the amount is drawn from that car's files oldest first — this is this file's share.
   */
  transferredOut: number;
  /**
   * Does this file's CAR have at least one transfer in its log, in either direction? The row's
   * «السجل» button is yellow when it does — «لو السجل فى عمليه واحده على الاقل يخليه باللون الاصفر».
   */
  carHasTransfers: boolean;
  status: FleetAccidentStatus;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * «اختار عربيه و جمبها مبلغ» — take `amount` out of other cars' remaining and add it to the file
 * being recorded or edited.
 *
 * Two caps, both checked by the server inside the same transaction as the write, nothing written
 * when either refuses:
 * - the RECEIVING file's negative (owner-approved 2026-11-09): a take brings the file up to zero
 *   and never past it — `FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT`, details `{deficit, amount}`;
 * - what the cars sent have left, together, over ALL their files —
 *   `FLEET_ACCIDENT_TRANSFER_SHORT`, details `{available, amount}`. The screen plans within what it
 *   was shown, so this answers a race: another clerk took from one of those cars a moment ago.
 * Within a car the amount is drawn from its files oldest first.
 *
 * The screen's plan (`planTransfer`) decides which cars and how much each gives; the body carries
 * only the cars that give something, in the plan's row order, with `amount` = Σ of their takes.
 */
export const FleetAccidentTransferInputSchema = z
  .object({
    /**
     * The cars to take from, IN THIS ORDER: the first gives all it has left before the second
     * gives anything — «لازم يوصل ل 0 فى العربيه اللى بينقص منها عشان يبدا ينقاص من العربيه
     * التانيه». The screen sends its plan's rows (his picks first, then the ones it completed with)
     * and never more than twenty.
     */
    fromVehicleIds: z
      .array(objectId())
      .min(1)
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'A car is listed twice' }),
    amount: egp()
      .positive()
      // Within a hair of a whole piastre, not EXACTLY one: `19.99 * 100` is 1998.9999999999998 in
      // binary floating point, and an exact comparison refused every ordinary amount like it.
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
        message: 'At most two decimal places',
      }),
  })
  .strict();
export type FleetAccidentTransferInput = z.infer<typeof FleetAccidentTransferInputSchema>;

const accidentCore = {
  vehicleId: objectId(),
  occurredAt: z.coerce.date(),
  /**
   * WHO was at fault, written down.
   *
   * Still a name, and still required: an accident is not always one of ours — a third party, an
   * unknown car, «سائق الطرف الآخر» — and a record that could only name an employee could not be
   * filed for the commonest kind of accident there is.
   */
  culprit: z.string().trim().min(1).check(utf16Max(200)),
  /**
   * …and WHICH DRIVER, when it was one of ours.
   *
   * Beside the name rather than instead of it. The name is what the board, the export and the
   * print-out have always shown and is the historical fact — a driver renamed next year did not
   * change who caused this accident. The id is what makes «show me everything سائق X caused» a
   * question the server can answer exactly, instead of a substring search that matches two people
   * who share a first name.
   */
  culpritEmployeeId: objectId().nullish(),
  /**
   * …or SEVERAL drivers. Sent, it is the whole list and `culpritEmployeeId` becomes its first;
   * `culprit` then carries all their names.
   */
  culpritEmployeeIds: z.array(objectId()).max(20).optional(),
  statement: z.string().trim().min(1).check(utf16Max(2000)),
  companyCost: egp(),
  amountCollected: egp(),
  paidAmount: egp(),
  notes: z.string().trim().min(1).check(utf16Max(1000)).nullish(),
};

/** A car cannot take from itself — that would move nothing and log a transfer. */
const transferFromAnotherCar = (
  value: { vehicleId?: string | undefined; transfer?: FleetAccidentTransferInput | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (
    value.transfer !== undefined &&
    value.vehicleId !== undefined &&
    value.transfer.fromVehicleIds.includes(value.vehicleId)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['transfer', 'fromVehicleIds'],
      message: 'Pick a car other than the accident’s own',
    });
  }
};

export const CreateFleetAccidentSchema = z
  .object({ ...accidentCore, transfer: FleetAccidentTransferInputSchema.optional() })
  .strict()
  .superRefine(transferFromAnotherCar);
export type CreateFleetAccident = z.infer<typeof CreateFleetAccidentSchema>;

/**
 * `transfer` on an edit ADDS one more transfer to the file; the ones already on it stay. A wrong
 * one is removed from the car's log, which puts the amount back where it came from.
 */
export const UpdateFleetAccidentSchema = z
  .object(accidentCore)
  .partial()
  .extend({
    version: zod3Number().check(integer()).min(0),
    transfer: FleetAccidentTransferInputSchema.optional(),
  })
  .strict()
  .superRefine(transferFromAnotherCar);
export type UpdateFleetAccident = z.infer<typeof UpdateFleetAccidentSchema>;

/** Open↔closed, both directions (legacy toggles; both audited + published). */
export const SetFleetAccidentStatusSchema = z
  .object({ status: FleetAccidentStatusSchema, version: zod3Number().check(integer()).min(0) })
  .strict();
export type SetFleetAccidentStatus = z.infer<typeof SetFleetAccidentStatusSchema>;

/**
 * The filters an accident list answers to — stated ONCE, so the page and its totals cannot drift.
 *
 * `code` and `vehicleId` are two independent narrowings of the same axis and are deliberately NOT
 * folded into one: a reader types part of a code to sweep, and picks one from the list to pin.
 * Sending both means BOTH apply (an AND) — picking `213` while searching `21` shows `213`, and
 * picking `213` while searching `15` shows nothing at all. Neither may override or silently
 * cancel the other, because a filter the screen shows as active and the server ignores is a lie
 * about what the reader is looking at.
 */
const accidentFilters = {
  /**
   * The cars named EXACTLY, ORed — resolved to ids against the registry, since an accident stores
   * its vehicle by id and never carries the code.
   *
   * This is the whole vehicle question on this screen. It replaced two controls that could ask
   * contradictory things at once: a dropdown naming one car AND a typed code naming another, which
   * intersected to an empty page the filter bar itself said was possible.
   */
  vehicleCodes: vehicleCodesQuery(),
  /** @deprecated Superseded by `vehicleCodes`; still honoured for saved links. */
  vehicleId: objectId().optional(),
  /**
   * Part of a vehicle CODE, matched case-insensitively. Resolved against the registry.
   *
   * @deprecated Superseded by `vehicleCodes`, which is exact. Still honoured for saved links.
   */
  code: z.string().trim().min(1).check(utf16Max(50)).optional(),
  /** Part of the at-fault name, matched case-insensitively — the only way to find a third party. */
  culprit: z.string().trim().min(1).check(utf16Max(200)).optional(),
  /** The drivers asked about, ORed — exact, where the name search is a guess. */
  culpritEmployeeId: listQuery(objectId()),
  status: FleetAccidentStatusSchema.optional(),
  /**
   * Part of the file's own NOTE, matched case-insensitively — «عاوز اقدر ابحث فى الملاحظات».
   *
   * The note is where the things this screen has no column for end up: which garage, which
   * cheque, what the other side promised. Once a fleet has a few hundred files, the only way
   * back to one of them is the sentence somebody wrote on it. The workshop register searches
   * its own note the same way, with the same bound.
   */
  notes: z.string().trim().min(1).check(utf16Max(100)).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  ...vehicleSetFilters(),
};

export const ListFleetAccidentsQuerySchema = PaginationQuerySchema.extend({
  ...accidentFilters,
  /** Several columns at once — see `parseFleetSort`. */
  sort: fleetSortQuery(),
}).strict();
export type ListFleetAccidentsQuery = z.infer<typeof ListFleetAccidentsQuerySchema>;

/**
 * The same filters, WITHOUT pagination — and that absence is the guarantee, not an omission.
 *
 * The totals below describe every accident the filters match, not the page in front of the
 * reader: a figure that changed when you turned the page would be a figure that means nothing.
 * Because this schema is `.strict()` and has no `page` or `pageSize`, paging cannot reach the
 * sum even by accident — the request carrying it would be refused.
 */
export const FleetAccidentSummaryQuerySchema = z.object(accidentFilters).strict();
export type FleetAccidentSummaryQuery = z.infer<typeof FleetAccidentSummaryQuerySchema>;

/** Sums over EVERY accident the filters match — never over one page. */
export interface FleetAccidentTotalsDto {
  count: number;
  amountCollected: number;
  companyCost: number;
  paidAmount: number;
  /** Sums of the matched files' `transferredIn` / `transferredOut`. Equal over the whole fleet. */
  transferredIn: number;
  transferredOut: number;
  /** Derived, never stored: see `fleetAccidentRemaining`. */
  remaining: number;
}

/**
 * GET /fleet/accidents/car-balances — every registry car with MORE THAN ZERO remaining over its
 * files, the list the «كود السيارة المأخوذ منها» picker offers: a car with nothing left has nothing
 * to give.
 *
 * Only cars a save can take from: a soft-deleted car is left out (the save refuses it, 404), and a
 * file kept from the old book under a code counts for the LIVE car carrying that code, never a
 * deleted one that once carried it. Sorted by the fleet's code order.
 */
export interface FleetAccidentCarBalanceDto {
  vehicleId: string;
  vehicleCode: string;
  /**
   * Always > 0 — the car's NET «إجمالي المتبقي» over its live files, the same figure a transfer
   * from this car is capped by when nothing else moved it since this list was read.
   */
  remaining: number;
}

/** GET /fleet/accidents/transfers — one car's log, both directions. */
export const FleetAccidentTransfersQuerySchema = z.object({ vehicleId: objectId() }).strict();
export type FleetAccidentTransfersQuery = z.infer<typeof FleetAccidentTransfersQuerySchema>;

/** One transfer, as the car the log is about sees it. */
export interface FleetAccidentTransferEntryDto {
  /** The transfer itself — what «حذف» names. */
  transferId: string;
  /** The file that RECEIVED the amount; the transfer lives on it. */
  accidentId: string;
  /** `in` — this car's file was paid from `otherVehicleCode`; `out` — this car paid `otherVehicleCode`. */
  direction: 'in' | 'out';
  otherVehicleId: string | null;
  otherVehicleCode: string | null;
  amount: number;
  at: string;
  byName: string | null;
}

export interface FleetAccidentCarTransfersDto {
  vehicleId: string;
  vehicleCode: string;
  /**
   * The car's «إجمالي المتبقي» over ALL its files, open and closed, transfers included — the
   * figure a new transfer from this car is capped by, computed by the same code that checks it.
   */
  remaining: number;
  /** Newest first. */
  entries: FleetAccidentTransferEntryDto[];
}
/**
 * What an accident file still owes: «إجمالي المتبقي».
 *
 *   remaining = amountCollected + companyCost − paidAmount + transferredIn − transferredOut
 *
 * The last two are what other cars' files moved in and out (see `FleetAccidentTransferInputSchema`);
 * both are zero on a file no transfer has touched, so its figure is the three facts alone.
 *
 * Derived on READ and stored NOWHERE. There is no column for it, no migration behind it, and no
 * second copy to fall out of step with the three facts it is made of — change one of them and the
 * figure follows on the next read.
 *
 * It lives in the contract because two places compute it — the row in the table and the sum under
 * it — and a formula written twice is a formula that will eventually be written two ways.
 *
 * ROUNDING IS PART OF THE ANSWER, not presentation. Money entered to the piastre still adds up in
 * binary floating point, where `0.1 + 0.2 - 0.3` is not zero, and a two-decimal rendering of that
 * residue is `-0.00` — a debt of nothing, printed with a minus sign. Rounding to the piastre here
 * settles it once, for the row and the total alike; and a result of zero is returned as POSITIVE
 * zero, because `Intl.NumberFormat` faithfully prints `-0` as "-0" and no reader has ever been
 * helped by that.
 */
export const fleetAccidentRemaining = (of: {
  amountCollected: number;
  companyCost: number;
  paidAmount: number;
  /**
   * Moved in from, and out to, other cars' files (see `FleetAccidentTransferInputSchema`). Optional
   * so a caller holding only the three facts still gets their figure; absent means none.
   */
  transferredIn?: number | undefined;
  transferredOut?: number | undefined;
}): number => {
  const rounded =
    Math.round(
      (of.amountCollected +
        of.companyCost -
        of.paidAmount +
        (of.transferredIn ?? 0) -
        (of.transferredOut ?? 0)) *
        100,
    ) / 100;
  // `=== 0` is true of -0 as well, so this is the one place negative zero is turned back.
  return rounded === 0 ? 0 : rounded;
};

// ── Violations (§4.7 — one collection, two shapes) ──────────────────────────

export const FLEET_VIOLATION_KINDS = ['vehicle', 'driver'] as const;
export const FleetViolationKindSchema = z.enum(FLEET_VIOLATION_KINDS);
export type FleetViolationKind = z.infer<typeof FleetViolationKindSchema>;

export interface FleetViolationDto {
  id: string;
  kind: FleetViolationKind;
  /** `null` for a row from the old book on a car the registry never had — see the odometer log. */
  vehicleId: string | null;
  /** The registry's code, resolved server-side; the old book's code for a row with no `vehicleId`. */
  vehicleCode: string | null;
  violationTypeId: string;
  /** SERVER-computed for `vehicle` rows (count × unitValue); entered for `driver` rows. */
  amount: number;
  /** vehicle shape */
  year: number | null;
  count: number | null;
  unitValue: number | null;
  /** driver shape */
  date: string | null;
  /**
   * WHICH YEAR-BLOCK THIS ROW IS COUNTED IN, when that is not the one its own date says.
   *
   * «فى عربيات بتخلص مخالفاتها ٢٠٢٦ وفى سواقين عاملين مخالفاتها سنة ٢٥ ... عاوز يبقوا تبع العربيه
   * دى». A driver's fine from an earlier year turns up late, after the car's current year has been
   * worked through; the clerk closing that car needs it in front of them, in that car's block.
   *
   * IT IS NOT THE DATE, AND IT NEVER REWRITES IT. `date` is when the fine happened and stays true:
   * the drivers' board still lists the row on its own day, and the audit trail still has the day it
   * was filed against. This is an administrative answer to a different question — «which statement
   * is this being carried on» — and it is `null` for every row nobody has moved, which is almost
   * all of them.
   *
   * On a `vehicle` row it is always `null`: a statement row already STORES its year, so it has
   * nothing to override and the board's tick reads that stored year directly.
   */
  filedYear: number | null;
  /**
   * THE CAR THIS FINE CAME FROM, while it is being carried on another one's statement.
   *
   * «لو كانت على 150 واتنقلت ف الكود هيكون بتاع العربيه الجديدة ... طب لو رجعتها هتكون 150 زى ما
   * كانت». Carrying a fine DOES move it onto the other car — `vehicleId` becomes 151 and the board
   * lists it there, which is the whole point. But the move has to be undoable, and an overwrite
   * with nothing kept is not: pressing «محمولة على» cleared the year and left the fine stranded on
   * a car it was never committed on.
   *
   * So this holds where it came from, for exactly as long as it is away. It is `null` on every row
   * that is not carried, and it is written ONLY on the first carry — a fine carried 150 → 151 and
   * then 151 → 152 still remembers 150, because home is where it started, not the last stop.
   */
  homeVehicleId: string | null;
  driverEmployeeId: string | null;
  /** The driver's NAME as the old book wrote it, where HR has no employee — see the odometer log. */
  driverName: string | null;
  /**
   * Has this fine's money actually been taken in?
   *
   * A recorded violation and a collected one are different facts, and the screen colours the row
   * on the second. Recording says the authority fined us; collecting says the amount left the
   * driver's dues or reached the authority. Nothing derives it — a person marks it, and the
   * board shows that state to whoever opens it next.
   */
  collected: boolean;
  /**
   * THIS ROW CAME FROM THE OLD SYSTEM'S BOOK, not from somebody typing it here.
   *
   * «وكل اللى فى الملف ضيفه ويكون الصف لونه اخضر». The violations recorded on this system up to
   * 23 September were cleared and the old book's `car_violations` export was written again in
   * their place (`go-live/violations-reload.ts`); every row that reload writes carries `true`, and
   * the two boards paint it green so a reader can tell the book's history from what was filed
   * here since. A row somebody records on the screen is `false`, and so is every row stored before
   * the field existed — the server answers `false` for a row that has no value, never «unknown».
   *
   * Set ONLY by the import. No form sends it and the update schema does not accept it: where a
   * row came from is a fact about its history, not something a correction can change.
   */
  fromOldBook: boolean;
  /**
   * Who named the driver of this fine while it was «مجهول» (owner, 2026-12-14, B2). `null` until
   * then. Set only by `PATCH /:id/driver`; a full edit that changes the driver clears it.
   */
  driverNamedBy: string | null;
  /** When that happened (ISO). `null` with `driverNamedBy`. */
  driverNamedAt: string | null;
  /** The signed-in reader named this driver himself: the «حددته أنت» tag. */
  namedByMe: boolean;
  /**
   * The named driver's name and code, filled ONLY on `namedByMe` rows. A branch user who names
   * drivers may not hold `fleetDriver.view`, so the people map cannot name the row for him.
   */
  namedDriver: { fullNameAr: string; code: string } | null;
  /**
   * The signed-in reader may name this fine's driver now: the «حدد السائق» button. The list sets it
   * with the naming route's own test: a «مجهول» driver fine on a car whose branch is inside his
   * `fleetViolation.nameDriver` reach. `false` on every other answer.
   */
  canNameDriver: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Bulk yearly statement row (H8's fate: the YEAR is the fact — no synthesized date). */
export const RecordFleetVehicleViolationSchema = z
  .object({
    vehicleId: objectId(),
    year: zod3Number().check(integer()).min(2000).max(2100),
    violationTypeId: objectId(),
    count: zod3Number().check(integer()).min(1),
    unitValue: egp(),
    // no `amount`: FR-9 computes it server-side
  })
  .strict();
export type RecordFleetVehicleViolation = z.infer<typeof RecordFleetVehicleViolationSchema>;

/**
 * «مجهول» — the driver of a fine nobody could name. «يقدر يسجل اسم سواق مجهول»: a driver fine may
 * be filed with `driverEmployeeId: null`, and it is stored with no employee and this as its name —
 * the same spelling the old book used for the same thing, so the two read as one.
 */
export const FLEET_UNKNOWN_DRIVER_NAME = 'مجهول';

/** Is this fine's driver «مجهول» — no employee, and either this name or none at all? */
export const isUnknownFleetDriver = (row: {
  driverEmployeeId: string | null;
  driverName: string | null;
}): boolean => {
  if (row.driverEmployeeId !== null) return false;
  const name = (row.driverName ?? '').trim();
  return name === '' || name === FLEET_UNKNOWN_DRIVER_NAME;
};

export const RecordFleetDriverViolationSchema = z
  .object({
    vehicleId: objectId(),
    date: z.coerce.date(),
    /** `null` is «مجهول» — see `FLEET_UNKNOWN_DRIVER_NAME`. */
    driverEmployeeId: objectId().nullable(),
    violationTypeId: objectId(),
    amount: egp(),
  })
  .strict();
export type RecordFleetDriverViolation = z.infer<typeof RecordFleetDriverViolationSchema>;

export const UpdateFleetViolationSchema = z
  .object({
    /**
     * The car a filed fine belongs to, and — for a statement row — the year it belongs in.
     *
     * Both were once fixed at recording time and shown read-only afterwards, on the argument that
     * moving a fine is a different act from correcting one. In practice the commonest correction
     * IS the car or the year: a statement arrives naming one plate, is keyed against another, and
     * the only way back was to delete the row and re-file it — which loses the row's history to
     * fix a typo. The service still owns which of the two each shape may carry.
     */
    vehicleId: objectId().optional(),
    year: zod3Number().check(integer()).min(2000).max(2100).optional(),
    violationTypeId: objectId().optional(),
    count: zod3Number().check(integer()).min(1).optional(),
    unitValue: egp().optional(),
    date: z.coerce.date().optional(),
    /** `null` sets the driver to «مجهول». */
    driverEmployeeId: objectId().nullable().optional(),
    amount: egp().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetViolation = z.infer<typeof UpdateFleetViolationSchema>;

/**
 * `PATCH /fleet/violations/:id/driver`: «حدد السائق» (owner, 2026-12-14, B3). A driver fine that is
 * «مجهول» gets a driver of its car's branch, once. Never back to «مجهول», and no other field.
 */
export const NameFleetViolationDriverSchema = z
  .object({
    driverEmployeeId: objectId(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type NameFleetViolationDriver = z.infer<typeof NameFleetViolationDriverSchema>;

/**
 * The detail code of the 400 `VALIDATION_FAILED` that `PATCH /:id/driver` answers when the driver
 * is not one of the drivers of the fine's car's branch (current or departed).
 */
export const FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH = 'DRIVER_OUTSIDE_BRANCH' as const;

/** `GET /fleet/violations/:id/driver-choices`: the drivers of the fine's car's branch (B3). */
export interface FleetViolationDriverChoiceDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** Left work. Still a choice: current or departed drivers count. */
  exited: boolean;
}

/**
 * MOVE SEVERAL DRIVER FINES INTO ONE CAR'S YEAR-BLOCK — one act, one request.
 *
 * The board is worked a car at a time, and the fines that belong with a car arrive in a handful:
 * a reader ticks four of them and drops them on the group. Sending four `PATCH /:id` calls, each
 * carrying its own `version`, would let a stale version anywhere leave the move half-applied —
 * some fines carried onto the statement and some not, with nothing on screen saying which.
 *
 * So the ids travel together and the service writes them in ONE transaction: all of them land, or
 * none does and the reader tries again with the same selection.
 *
 * NO `version` HERE, deliberately. Optimistic locking guards a field two people might be editing
 * at the same moment; this changes only which block a row is counted in, and the row's own facts —
 * its date, its driver, its amount, whether it is collected — are untouched. Refusing the move
 * because somebody ticked one of the fines a second ago would be refusing for no reason.
 */
export const MoveFleetViolationsSchema = z
  .object({
    /** The fines being carried over. Driver rows only — the service refuses a statement row. */
    ids: z.array(objectId()).min(1).max(MAX_PAGE_SIZE),
    /**
     * The car whose block they are carried onto — CARRYING ONLY.
     *
     * A return has no target to name: each fine goes back to the car it came from, which the row
     * itself remembers in `homeVehicleId`, and a caller passing one could only be guessing. So
     * this is required when `filedYear` is a year and refused when it is `null`, rather than
     * accepted and ignored — a field the server ignores is a field that lies to whoever reads it.
     */
    vehicleId: objectId().optional(),
    /** The year of that block. `null` puts each fine back on its own car, under its own date. */
    filedYear: zod3Number().check(integer()).min(2000).max(2100).nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.filedYear === null && value.vehicleId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vehicleId'],
        message: 'a return takes no vehicle — each fine goes back to the car it came from',
      });
    }
    if (value.filedYear !== null && value.vehicleId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vehicleId'],
        message: 'name the car whose block these fines are carried onto',
      });
    }
  });
export type MoveFleetViolations = z.infer<typeof MoveFleetViolationsSchema>;

/**
 * Mark one violation collected, or put it back. Its own write, not part of the edit dialog:
 * collecting is a different act from correcting, done by different people at different times,
 * and folding it into `UpdateFleetViolation` would let a mis-click on a row's amount silently
 * change whether the money is in.
 */
export const SetFleetViolationCollectedSchema = z
  .object({ collected: z.boolean(), version: zod3Number().check(integer()).min(0) })
  .strict();
export type SetFleetViolationCollected = z.infer<typeof SetFleetViolationCollectedSchema>;

/**
 * One vehicle's driver fines, filed together.
 *
 * The drivers' bar is a counting exercise — how many speeding, how many seatbelt — and it opens
 * one card per fine to name the driver, the date and the amount. Those cards are ONE act of
 * data entry, so they are one request: a per-row POST that fails on card six leaves the reader
 * with five stored fines and no way to tell which five without re-reading the board.
 */
export const RecordFleetDriverViolationsSchema = z
  .object({
    vehicleId: objectId(),
    rows: z
      .array(
        z
          .object({
            date: z.coerce.date(),
            /** `null` is «مجهول». */
            driverEmployeeId: objectId().nullable(),
            violationTypeId: objectId(),
            amount: egp(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_PAGE_SIZE),
  })
  .strict();
export type RecordFleetDriverViolations = z.infer<typeof RecordFleetDriverViolationsSchema>;

/** One figure per (vehicle, year) — H9's fate: stored once, not stamped on every row. */
export const SetFleetGrievanceSchema = z
  .object({
    vehicleId: objectId(),
    year: zod3Number().check(integer()).min(2000).max(2100),
    totalBeforeGrievance: egp(),
  })
  .strict();
export type SetFleetGrievance = z.infer<typeof SetFleetGrievanceSchema>;

/** FL-6 additive: the stored grievance row, as the set/update endpoint answers. */
export interface FleetGrievanceDto {
  id: string;
  vehicleId: string;
  year: number;
  totalBeforeGrievance: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const ListFleetViolationsQuerySchema = PaginationQuerySchema.extend({
  /** Several columns at once — see `parseFleetSort`. `sortBy`/`sortDir` still carry the first. */
  sort: fleetSortQuery(),
  kind: FleetViolationKindSchema.optional(),
  /**
   * The cars named EXACTLY, ORed — resolved to ids, as on accidents: a violation stores its
   * vehicle by id. A code no car carries narrows to nothing.
   */
  vehicleCodes: vehicleCodesQuery(),
  /** @deprecated Superseded by `vehicleCodes`; still honoured for saved links. */
  vehicleId: objectId().optional(),
  /**
   * The drivers asked about, ORed. A LIST because a supervisor asks about a crew, not one person —
   * and because the screen was already sending several and getting a 400 for it: the bar offered a
   * driver filter whose every use broke the list.
   *
   * A single id still parses, as a one-item list, so every saved link keeps working.
   */
  driverEmployeeId: listQuery(objectId()),
  /**
   * «مجهول» in the drivers filter — the fines with no named driver. ORed with `driverEmployeeId`:
   * a reader may ask for «مجهول» and two drivers at once.
   */
  unknownDriver: z.enum(['true', 'false']).optional(),
  /**
   * «قيمة المخالفة» — the EXACT amount as filed, not a range.
   *
   * Exact because that is how these are looked up: a clerk reconciling a batch has the figure off
   * the notice in front of them and wants the rows carrying it. A range would be a different
   * question, and one nobody on this screen has asked for.
   */
  amount: zod3CoercedNumber().min(0).optional(),
  /**
   * WHICH KINDS of violation — «سرعة», «حزام», «رسوم قضائية» — by catalog id, ORed.
   *
   * A LIST, like `driverEmployeeId` above and for the same reason: a clerk reconciling a stack
   * asks «speeding and seatbelt», not one kind at a time, and a single-value filter made them
   * look twice and add the answers up by hand.
   *
   * A single id still parses, as a one-item list, so every saved link keeps working.
   */
  violationTypeId: listQuery(objectId()),
  /**
   * SETTLED or not — «الحالة» on the bar.
   *
   * The tick is the commonest thing a clerk changes on this board and the commonest question they
   * ask of it: «what is still outstanding». It was answerable only by reading every row's tick,
   * which on a paged board means reading every page.
   */
  collected: booleanQuery().optional(),
  /**
   * SEVERAL years, ORed — «عاوز فلتر السنه عند السواقيين كمان»: the drivers' half got the same
   * «السنة» picker as the company's, and that one has always taken several («٢٠٢٥ جنب ٢٠٢٦»).
   *
   * A single year still parses, as a one-item list, so every saved link and every dashboard link
   * (`dyear`) keeps working. Capped like the rollup's.
   */
  year: listQuery(zod3CoercedNumber().check(integer()).min(2000).max(2100), 20),
  /**
   * The FINE's day from (`$gte`), WHOLE days: the server takes the start of this calendar day — an
   * old-book row may be stored off midnight. A company statement carries a year and no day, so a
   * period lists driver rows only. The dashboard's «مخالفات السائقين في الفترة» names its range so.
   */
  from: z.coerce.date().optional(),
  /** The FINE's day up to (inclusive), WHOLE days: the server takes the end of this calendar day. */
  to: z.coerce.date().optional(),
  ...vehicleSetFilters(),
}).strict();
export type ListFleetViolationsQuery = z.infer<typeof ListFleetViolationsQuerySchema>;

/**
 * `GET /fleet/violations`'s `meta`: the page block, plus two sums over the WHOLE filter.
 *
 * Both are taken over EVERY live row the list's filter finds — all pages, under the very filter
 * the list was asked (its `kind` half, years, dates, cars, set, «الحالة», …), never the loaded
 * page's sum. With no `kind` they span both halves.
 *
 * `totalAmount` — the amount of every one of those rows, collected or not. The drivers' footer
 * «إجمالي السائقين» prints it (rev 1.35, «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا
 * عاملها»): under «الحالة» = الكل it is collected + owed, under «غير محصّل» owed only, under «محصّل»
 * collected only. The dashboard's «قائمة على السائقين» opens the list with «غير محصّل», so there the
 * footer still names the dashboard's figure.
 *
 * `outstandingAmount` — the OWED part (`collected !== true`) of the same rows (D03). Kept, and
 * additive beside `totalAmount`, for any reader that wants what is still owed.
 */
export type FleetViolationsListMeta = PageMeta & {
  outstandingAmount: number;
  totalAmount: number;
};

/** FL-6 additive: the rollup's axis is the YEAR; one vehicle optionally narrows it. */
export const FleetViolationRollupQuerySchema = z
  .object({
    /**
     * Omit for EVERY year, one row per (vehicle, year).
     *
     * The board is read as a history — a vehicle's 2025 beside its 2026 — and a rollup that could
     * only answer about a single year forced the screen either to hide the past or to ask once
     * per year and stitch the answers together.
     */
    /**
     * SEVERAL years, ORed — «اى فلتر ف الحركه زياده عن اتنين اختار ما بينهم».
     *
     * The board compares years («٢٠٢٥ جنب ٢٠٢٦»), and one year at a time made the comparison a
     * thing the reader held in their head between two loads. Capped well under the platform's
     * default: a fleet's whole history is a handful of years, and a longer list is a filter that
     * has stopped narrowing anything.
     */
    year: listQuery(zod3CoercedNumber().check(integer()).min(2000).max(2100), 20),
    /**
     * SEVERAL cars, BY CODE — what the board's picker has always written, and what it could not
     * send.
     *
     * The rollup used to take ONE `vehicleId`, so the screen resolved a single picked code and
     * sent nothing at all when the reader picked two or more. The chips said «١٥٠، ١٥١ +٢» and
     * the table quietly answered for the whole fleet — the filter reading as broken rather than
     * as absent, which is the worse of the two failures.
     *
     * Codes rather than ids, as on every other board: the code is what a reader calls a car, and
     * resolving it server-side is what lets a (code, year) kept from the old book — on a car the
     * registry never had — still be found by the code the book wrote.
     */
    vehicleCodes: vehicleCodesQuery(),
    /** @deprecated One car, by id — still honoured for links saved before the codes existed. */
    vehicleId: objectId().optional(),
    ...vehicleSetFilters(),
  })
  .strict();
export type FleetViolationRollupQuery = z.infer<typeof FleetViolationRollupQuerySchema>;

/** Annual rollup per (vehicle, year) — derived at query time (§2.9). */
export interface FleetViolationRollupDto {
  /** `null` for a (code, year) whose rows came from the old book on a car the registry never had. */
  vehicleId: string | null;
  code: string;
  year: number;
  vehicleCount: number;
  vehicleAmount: number;
  driverCount: number;
  driverAmount: number;
  totalCount: number;
  totalAmount: number;
  /**
   * THE SAME THREE HALVES, MINUS WHAT HAS BEEN TICKED — what is still owed.
   *
   * «عاوز لما اعمل على عربيه صح كل الارقام بتاعت العربيه تفضل موجوده متتحولش ل صفر بس الاجماليات
   * بتاعت الجدول العربيه اللى خلصت تتطرح من الجدول».
   *
   * The figures above are what the year CAME TO and do not move when a row is settled — a tick is
   * a statement about payment, not a delete, and a line that zeroed itself took away the figures
   * the reader had just agreed. These three are what the board's FOOTER adds up, so settling a car
   * takes its money out of the running totals while its own line goes on saying what it was.
   *
   * Per ROW, not per group: a car half-settled contributes the half it still owes. That is the
   * drivers' half's own behaviour, which is where the rule comes from — «المبلغ موجود عادى ٤٠٠ او
   * ٧٠٠ ... بس الخلفية خضرا والاجمالى بتاع السواقيين بينقص».
   */
  outstandingVehicleAmount: number;
  outstandingDriverAmount: number;
  outstandingTotalAmount: number;
  /**
   * …AND HOW MANY FINES THAT IS. The counts beside the outstanding money, for the same reason the
   * full figures carry counts: they sit in the same row, and a line reading «٠ مخالفات · ٥٢٣٫٧٠»
   * contradicts itself.
   *
   * The PRINTED sheet is what needs them. «لما باجى اطبع بيجيب اللى خلص واللى مخلصش ف الجدول لا
   * انا عاوز الجدول يجيب اللى مخلصش بس يعنى هيبقوا 3 كدا مش 8» — the signed document reports what
   * is still owed, so its table has to count what is still owed too, and the screen goes on
   * showing both halves.
   */
  outstandingVehicleCount: number;
  outstandingDriverCount: number;
  outstandingTotalCount: number;
  totalBeforeGrievance: number;
  /**
   * How many of this (vehicle, year)'s COMPANY rows exist, and how many have been collected.
   *
   * The board's tick is a GROUP's state, and a group is only «collected» when every row in it is.
   * Two numbers rather than a boolean because the third state — some collected, some not — is the
   * one a reader most needs to see, and a boolean cannot carry it.
   *
   * EVERY ROW OF THE GROUP IS IN THESE — the statement rows and the drivers' fines alike, because
   * «عاوز لما اعمل علامه صح على عربيه يعملى صح برضو على كل السواقيين» and the tick now settles the
   * whole block. They must count exactly what that tick sets: counting less would leave a settled
   * group reporting «بعضها» for ever, counting more one that can never turn green.
   */
  rowCount: number;
  collectedCount: number;
}

/** Tick or untick every row of one (vehicle, year) at once — what the board's own tick does. */
export const SetRollupCollectedSchema = z
  .object({
    vehicleId: objectId(),
    year: zod3CoercedNumber().check(integer()).min(2000).max(2100),
    collected: z.boolean(),
  })
  .strict();
export type SetRollupCollected = z.infer<typeof SetRollupCollectedSchema>;

// ── Events (ADR-008 `<module>.<entity>.<event>`) ────────────────────────────

export const FleetEvents = {
  VehicleCreated: 'fleet.vehicle.created',
  VehicleUpdated: 'fleet.vehicle.updated',
  VehicleStatusChanged: 'fleet.vehicle.statusChanged',

  // The license image is its own subject, not a vehicle field: its two facts are "a document
  // arrived" and "a document was withdrawn", and an automation wanting either would otherwise have
  // to diff `fleet.vehicle.updated` payloads to find them.
  VehicleLicenseImageUploaded: 'fleet.vehicleLicenseImage.uploaded',
  VehicleLicenseImageDeleted: 'fleet.vehicleLicenseImage.deleted',

  // The driver's licence scan, for the same reason: "a licence document arrived / was withdrawn"
  // is a fact a compliance automation wants without diffing profile updates.
  DriverLicenseImageUploaded: 'fleet.driverLicenseImage.uploaded',
  DriverLicenseImageDeleted: 'fleet.driverLicenseImage.deleted',

  OdometerRecorded: 'fleet.odometer.recorded',
  OdometerCorrected: 'fleet.odometer.corrected',

  MaintenanceCheckedIn: 'fleet.maintenance.checkedIn',
  MaintenanceCheckedOut: 'fleet.maintenance.checkedOut',
  MaintenanceReopened: 'fleet.maintenance.reopened',
  MaintenanceAlarmRaised: 'fleet.maintenanceAlarm.raised',

  VehicleLicenseExpiring: 'fleet.vehicleLicense.expiring',
  VehicleLicenseExpired: 'fleet.vehicleLicense.expired',
  DriverLicenseExpiring: 'fleet.driverLicense.expiring',
  DriverLicenseExpired: 'fleet.driverLicense.expired',

  RosterPlanned: 'fleet.roster.planned',
  AssignmentChanged: 'fleet.assignment.changed',

  UnavailabilityRecorded: 'fleet.driverUnavailability.recorded',
  UnavailabilityEnded: 'fleet.driverUnavailability.ended',

  AccidentRecorded: 'fleet.accident.recorded',
  AccidentClosed: 'fleet.accident.closed',
  AccidentReopened: 'fleet.accident.reopened',

  ViolationRecorded: 'fleet.violation.recorded',
  GrievanceApplied: 'fleet.violation.grievanceApplied',
} as const;
export type FleetEventName = (typeof FleetEvents)[keyof typeof FleetEvents];

export const FleetVehicleEventPayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  typeId: objectId(),
});

export const FleetVehicleLicenseImagePayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  /** null on deletion — the file is gone, and the event says which vehicle lost it. */
  fileId: objectId().nullable(),
});

export const FleetDriverLicenseImagePayloadV1 = z.object({
  driverProfileId: objectId(),
  /** The HR employee the profile extends — the join key every consumer already speaks. */
  employeeId: objectId(),
  /** null on deletion — the file is gone, and the event says which driver lost it. */
  fileId: objectId().nullable(),
});

export const FleetVehicleStatusChangedPayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  from: FleetVehicleStatusSchema,
  to: FleetVehicleStatusSchema,
  reason: z.string().nullable(),
});

export const FleetOdometerRecordedPayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  logId: objectId(),
  outReading: zod3Number().check(integer()),
  /** km of the period this reading CLOSED; null when it opened the vehicle's first period. */
  closedKm: zod3Number().check(integer()).nullable(),
});

export const FleetOdometerCorrectedPayloadV1 = z.object({
  vehicleId: objectId(),
  logId: objectId(),
  field: z.string(),
  old: z.string().nullable(),
  new: z.string().nullable(),
});

export const FleetMaintenancePayloadV1 = z.object({
  visitId: objectId(),
  vehicleId: objectId(),
  code: z.string(),
  workshopId: objectId(),
  workTypeId: objectId(),
  odometerAtService: zod3Number().check(integer()).nullable(),
});

export const FleetMaintenanceAlarmPayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  level: z.enum(['yellow', 'red']),
  remainingKm: zod3Number().check(integer()),
});

export const FleetLicenseExpiryPayloadV1 = z.object({
  /** vehicleId for vehicle-license events, employeeId for driver-license events. */
  subjectId: objectId(),
  code: z.string(),
  expiresAt: z.coerce.date(),
});

export const FleetRosterPlannedPayloadV1 = z.object({
  date: z.coerce.date(),
  changedCount: zod3Number().check(integer()).min(0),
});

export const FleetAssignmentChangedPayloadV1 = z.object({
  vehicleId: objectId(),
  code: z.string(),
  date: z.coerce.date(),
  missionTypeId: objectId().nullable(),
  driver1EmployeeId: objectId().nullable(),
  driver2EmployeeId: objectId().nullable(),
});

export const FleetUnavailabilityPayloadV1 = z.object({
  employeeId: objectId(),
  from: z.coerce.date(),
  to: z.coerce.date(),
  reason: z.string(),
});

export const FleetAccidentPayloadV1 = z.object({
  accidentId: objectId(),
  vehicleId: objectId(),
  code: z.string(),
  companyCost: zod3Number(),
  amountCollected: zod3Number(),
  paidAmount: zod3Number(),
});

export const FleetViolationRecordedPayloadV1 = z.object({
  violationId: objectId(),
  kind: FleetViolationKindSchema,
  vehicleId: objectId(),
  driverEmployeeId: objectId().nullable(),
  year: zod3Number().check(integer()).nullable(),
  amount: zod3Number(),
});

export const FleetGrievanceAppliedPayloadV1 = z.object({
  vehicleId: objectId(),
  year: zod3Number().check(integer()),
  totalBeforeGrievance: zod3Number(),
});

// ── Files categories (platform Files; additive over legacy) ─────────────────

export const FLEET_VEHICLE_FILE_CATEGORY = 'fleet-vehicle-documents';
export const FLEET_DRIVER_FILE_CATEGORY = 'fleet-driver-documents';
export const FLEET_ACCIDENT_FILE_CATEGORY = 'fleet-accident-attachments';
export const FLEET_VIOLATION_FILE_CATEGORY = 'fleet-violation-attachments';
/** The scanned invoices the dealership screen (التوكيل) attaches to a workshop exit. */
export const FLEET_DEALERSHIP_FILE_CATEGORY = 'fleet-dealership-invoices';

// ── Declared settings (owner principle 4 — nothing threshold-like hardcoded) ─

export const FleetSettingKeys = {
  /** Remaining-km threshold that turns the maintenance alarm yellow. */
  AlarmYellowKm: 'fleet.alarm.yellowKm',
  /** Remaining-km threshold that turns it red. */
  AlarmRedKm: 'fleet.alarm.redKm',
  /** Availability also consults HR leave (§13-Q1 — owner: yes; fleet adds only the daily operational overlay). */
  UseHrLeave: 'fleet.availability.useHrLeave',
  /** Days before vehicle-license expiry that `fleet.vehicleLicense.expiring` fires. */
  VehicleLicenseWarnDays: 'fleet.license.vehicleWarnDays',
  /** Days before driver-license expiry that `fleet.driverLicense.expiring` fires. */
  DriverLicenseWarnDays: 'fleet.license.driverWarnDays',
  /**
   * The branch the new-vehicle form preselects, BY NAME — resolved against live branch data on
   * every request. A name rather than an id because ids are environment-specific: the same default
   * has to work in dev, staging and production without a per-environment code change.
   */
  DefaultBranchName: 'fleet.vehicle.defaultBranchName',
  /**
   * The branch whose users edit «السيارات» and «السائقين» in full, BY NAME («المهندسين»), resolved
   * against live branch data on every request. A user whose grant reaches it, or the whole company,
   * edits in full; any other branch user edits no car, and on a driver only the licence date and
   * picture (owner, 2026-12-22). A name that matches no active branch exempts nobody.
   */
  FullEditBranchName: 'fleet.edit.fullEditBranchName',
  /**
   * THE SIGNATURE BLOCK every Fleet report is printed with — six lines, all admin-editable.
   *
   * A printed Fleet table is not a screenshot: it is a company document that goes up for signature
   * and into a binder, so it carries who prepared it, who approves it and who endorses the totals.
   * Those are PEOPLE, and people move — «في إعدادات الحركة» is where they belong, because the
   * alternative is a code change and a release every time somebody is promoted.
   *
   * Titles are settings too, not literals beside them: «مدير إدارة الحركة» is an office whose name
   * the company may restructure, and a title frozen in source beside an editable name would drift
   * apart from it the first time that happened.
   */
  ReportPreparedByTitle: 'fleet.report.preparedByTitle',
  ReportPreparedByName: 'fleet.report.preparedByName',
  ReportApprovedByTitle: 'fleet.report.approvedByTitle',
  ReportApprovedByName: 'fleet.report.approvedByName',
  /** The line asking for endorsement, above the executive who gives it. */
  ReportEndorsementNote: 'fleet.report.endorsementNote',
  ReportEndorsedByName: 'fleet.report.endorsedByName',
  /**
   * Fuel prices, EGP per litre — what the receipts screen turns an amount into litres with:
   * «يظهر جامبه عدد اللترات على اساس القيم اللى حاططها فى شاشه /fleet/settings».
   */
  FuelPricePetrol80: 'fleet.fuel.price.petrol80',
  FuelPricePetrol92: 'fleet.fuel.price.petrol92',
  FuelPricePetrol95: 'fleet.fuel.price.petrol95',
  FuelPriceDiesel: 'fleet.fuel.price.diesel',
  /** Days before a fuel card's expiry that the cards screen flags it. */
  FuelCardExpiryWarnDays: 'fleet.fuelCard.expiryWarnDays',
  /** A card balance below this reads yellow on the charging screen; below `BalanceRed`, red. */
  FuelCardBalanceYellow: 'fleet.fuelCard.balanceYellow',
  FuelCardBalanceRed: 'fleet.fuelCard.balanceRed',
  /**
   * Planning REFUSES a driver or a vehicle whose licence expired (Q-01). Off by default: the roster
   * only FLAGS them until the owner has checked the list of expired licences and switched it on.
   * A licence with no recorded date never blocks.
   */
  RosterRefuseExpiredLicence: 'fleet.roster.refuseExpiredLicence',
  /** R-07: an active car with no counter reading for this many days is flagged (default 3). */
  OdometerMissingReadingDays: 'fleet.odometer.missingReadingDays',
} as const;
export type FleetSettingKey = (typeof FleetSettingKeys)[keyof typeof FleetSettingKeys];

const FLEET_SETTING_KEY_LIST = Object.values(FleetSettingKeys) as [
  FleetSettingKey,
  ...FleetSettingKey[],
];

/**
 * `PATCH /fleet/settings/values` — ONE Fleet setting saved from «إعدادات الحركة».
 *
 * «انا عملت دور بالشاشات دى … الشاشات بتتفتح ومش بيعرفوا يعدلوا»: the screen's own key
 * (`fleetMaintenanceRule.manage`) opens the save, so the platform's `setting.edit` — which opens
 * EVERY setting in the system — is not needed for these. Only the Fleet keys are accepted, and
 * only at organization scope, the one scope every Fleet setting is declared with.
 */
export const SetFleetSettingSchema = z
  .object({
    key: z.enum(FLEET_SETTING_KEY_LIST),
    scope: z.literal('organization'),
    // Optional: zod 4 requires an `unknown` key unless it is optional (as `SetSettingSchema`).
    value: z.unknown().optional(),
  })
  .strict();
export type SetFleetSetting = z.infer<typeof SetFleetSettingSchema>;

// ── Notification template keys (seeded at boot by the module) ───────────────

export const FleetTemplates = {
  MaintenanceDue: 'fleet.maintenanceDue',
  VehicleLicenseExpiring: 'fleet.vehicleLicenseExpiring',
  DriverLicenseExpiring: 'fleet.driverLicenseExpiring',
  RosterPlanned: 'fleet.rosterPlanned',
} as const;
export type FleetTemplateKey = (typeof FleetTemplates)[keyof typeof FleetTemplates];

// ── Go-live runs ──────────────────────────────────────────────────────────────
//
// The boot-time go-live steps (the vehicle registry, the drivers' licence scans) record what
// they did — or why they refused, or what failed — on a row per step. This is that row, read-only,
// for whoever may create vehicles or manage drivers: the owner cannot read the server log, and
// two production imports failed with nobody able to say why.

export type FleetGoLiveRunStatus = 'running' | 'done';

export interface FleetGoLiveRunDto {
  /** `go-live:vehicles:v3`, `go-live:driver-photos:v1` — versioned, see the api's `go-live/`. */
  key: string;
  status: FleetGoLiveRunStatus;
  startedAt: string;
  finishedAt: string | null;
  /** While `running`: the instant after which another boot may take the job over. */
  leaseUntil: string;
  /**
   * What the step reported. Free-form by design — counts on success (`created`, `attached`…),
   * `refused: true` plus the reasons when the step would not start, `failed` plus `failures`
   * when it started and could not finish. The screen prints it as it is.
   */
  outcome: Record<string, unknown> | null;
}

export interface FleetGoLiveRunsDto {
  runs: FleetGoLiveRunDto[];
}

// ── Licensing board (التراخيص) ────────────────────────────────────────────────
//
// The paperwork half of a licence renewal: the insurance papers and the tax papers, each handed
// in and then collected back. The board carries no money and no dates — it is a checklist a clerk
// works down, and «تسليم/استلام» is the whole of what it records.
//
// WHICH CARS ARE ON IT IS NOT A CHOICE ANYBODY MAKES HERE. A vehicle appears because its licence
// class is one whose name ends «ت» — «برقاش ت», «العجوزة ت» — and disappears the moment that
// class becomes «برقاش م». «لما العربيه تبقى اخرها م زى برقاش م تتشال من الجدول خالص ... اخرها ت
// تتحط ت من جديد». So membership is DERIVED at read time from the registry, never stored here:
// a stored copy would be a second answer to «هل العربية دى بتترخص؟» and would go stale the first
// time an admin renamed a class.
//
// A CAR THAT LEAVES THE BOARD LOSES ITS TICKS — «لو رجعت كل العلامات تتشال». The ticks record
// papers handed to a particular office for a particular licence, so once the licence has moved
// they describe an errand that no longer applies, and a car coming back to «ت» that arrived
// already half-done would be telling the clerk work was finished that nobody did.
//
// They are retired rather than erased: the row is soft-deleted, so what was done stays in the
// database and simply leaves the screen, and the returning car starts on a fresh row.

/** The four ticks a row carries — two papers, each handed in and collected back. */
export const FLEET_LICENSING_MARKS = [
  'insuranceHandover',
  'insuranceReceipt',
  'taxHandover',
  'taxReceipt',
] as const;
export const FleetLicensingMarkSchema = z.enum(FLEET_LICENSING_MARKS);
export type FleetLicensingMark = z.infer<typeof FleetLicensingMarkSchema>;

export interface FleetLicensingRowDto {
  vehicleId: string;
  code: string;
  plateNumber: string;
  chassisNumber: string;
  /**
   * The licence class the car is on the board FOR, as the admin named it («برقاش ت»). Shown
   * because a board whose membership rule is invisible is a board whose absences cannot be
   * explained — a clerk looking for a car that is not there needs to see what the others have.
   */
  licenseClass: string | null;
  /**
   * WHEN THE LICENCE RUNS OUT — the registry's own `licenseExpiresAt`, carried here rather than
   * looked up per row.
   *
   * It is the date the whole errand exists for: «تسليم» and «استلام» are steps towards a renewal,
   * and a board that showed the steps without the deadline could not be read in the order the work
   * is actually done. Filtering by a period over it is what turns the board into a worklist.
   */
  licenseExpiresAt: string;
  insuranceHandover: boolean;
  insuranceReceipt: boolean;
  taxHandover: boolean;
  taxReceipt: boolean;
}

/**
 * One tick, named. No `version`: a tick is a statement about a single square that the clerk can
 * make and unmake at will, and the row it lands on may not exist yet — there is nothing for two
 * writers to disagree about, and an optimistic check would only refuse the second clerk for no
 * gain. It is the same reasoning the violations board's group tick is written under.
 */
export const SetFleetLicensingMarkSchema = z
  .object({
    vehicleId: objectId(),
    mark: FleetLicensingMarkSchema,
    value: z.boolean(),
  })
  .strict();
export type SetFleetLicensingMark = z.infer<typeof SetFleetLicensingMarkSchema>;

// ── How a fleet is ORDERED by its car codes ──────────────────────────────────

/**
 * THE FIRST CODE OF THE WORKING FLEET. Below it a car is «ملاكى» — privately owned, driven by its
 * owner, and not what anybody opens a Fleet screen to look at.
 *
 * A number rather than a flag because that is how the company numbers its cars: the working fleet
 * was issued 150 upward and the private ones kept the old low numbers, so the code IS the fact.
 * Naming it here keeps the boundary in one place; nothing else in the code may spell 150.
 */
export const FLEET_FIRST_WORKING_CODE = 150;

/** Wide enough that no real code is truncated — the registry caps a code at twenty characters. */
const CODE_PAD = 20;

/**
 * ONE SORTABLE KEY FOR A CAR CODE, so every Fleet screen and every list orders its cars the same
 * way — «اى عربيات تتعرض من اول 150 وانت طالع ... وبعدين الملاكى».
 *
 * Three groups, in this order:
 *
 *   0. the working fleet — a numeric code of 150 or more, counting up: 150, 151, 152 …
 *   1. the cars written in WORDS — «العربيات اللى متسجله بالكلام», any code that is not a number,
 *      alphabetically among themselves;
 *   2. «الملاكى» — a numeric code below 150, counting up: 61, 62 …
 *
 * The key is a STRING, not a number, because the three groups have to be ordered together and the
 * middle one has no numeric value at all. The digits are LEFT-PADDED so that text order and
 * numeric order agree: without it «9» sorts after «150», which is the bug this whole helper is
 * here to end.
 *
 * `null`/empty answers `null`, which every caller already treats as "missing, sorts last" — a
 * reading kept from the old book on a car the registry never had has no code to order by.
 */
export const fleetVehicleCodeOrderKey = (code: string | null | undefined): string | null => {
  if (typeof code !== 'string' || code.trim() === '') return null;
  const trimmed = code.trim();
  if (!/^\d+$/u.test(trimmed)) return `1${trimmed}`;
  const group = Number(trimmed) >= FLEET_FIRST_WORKING_CODE ? '0' : '2';
  return `${group}${trimmed.padStart(CODE_PAD, '0')}`;
};

/** Compare two car codes by the fleet's own order. Missing codes sort last, either direction. */
export const compareFleetVehicleCodes = (a: string | null, b: string | null): number => {
  const [ka, kb] = [fleetVehicleCodeOrderKey(a), fleetVehicleCodeOrderKey(b)];
  if (ka === null) return kb === null ? 0 : 1;
  if (kb === null) return -1;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};

// ── Fleet's own people ───────────────────────────────────────────────────────
//
// «انا عاوز اعرض السواقيين بتوع الحركه للناس اللى واخده موديول الحركه بس ... عشان يظهر لازم اخش
// اديله من الاتش ار صفحه الموظفون ف بيعرض ... كل المواظفين بتوع الشركه لا انا عاوز الحركه يظهر
// الناس بتاعت الحركه بس».
//
// Every Fleet screen that prints a driver's name used to read HR's employee endpoint under HR's
// own `employee.view`. That grant is the whole HR directory: to let a dispatcher see who drove
// car 150 yesterday, somebody had to hand them «الموظفون» and with it every employee in the
// company, which is a far larger thing than the job needs.
//
// So Fleet answers it itself, for ITS OWN PEOPLE and nobody else. The roster is the same one the
// drivers registry is built from — every employee whose job title requires a driving test — and
// it arrives through the directory seam, which is a read the org chart already offers and which
// grants nothing. What this endpoint publishes is exactly the facts a Fleet screen prints; it is
// read-only, stores nothing, and cannot reach a person who does not hold a driving seat.
//
// FR-11 IS UNTOUCHED. Fleet still does not OWN people: it does not write these facts, does not
// keep them, and every one of them is HR's. What changes is which grant a reader needs to see the
// ones Fleet already shows.

/**
 * GET /fleet/people. `includeExited=true` adds the drivers who have LEFT — asked by the violations
 * screen only, where a fine from before someone resigned is still theirs.
 */
export const FleetPeopleQuerySchema = z
  .object({ includeExited: z.enum(['true', 'false']).optional() })
  .strict();
export type FleetPeopleQuery = z.infer<typeof FleetPeopleQuerySchema>;

export interface FleetPersonDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** HR employment status — the registry already grays an exited driver, and so may a cell. */
  status: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited';
  branchId: string | null;
  /** The official address where there is one, the current one behind it; null when neither. */
  address: string | null;
  governorate: string | null;
  phone: string | null;
  hiredAt: string | null;
}

// ── Notices (الإخطارات) ──────────────────────────────────────────────────────
//
// «عاوز اعمل شاشه جديده للاخطارات ... كل اخطار هيكون فيه داتا مختلفه وشكل الاخطار فى الطباعه
// مختلف». Each insurer has its own printed form, with its own boxes; a notice is one filled copy
// of one of them. WHICH boxes a form has is the web client's (it draws the form), so the server
// stores the answers as a plain map of box → text, and the ticks as box → chosen options.
//
// «ومش عاوز اى داتا اجبارى» — nothing on a notice is required. An empty notice is a valid one.

/** The printed forms the screen knows how to fill. */
export const FLEET_NOTICE_TEMPLATES = ['misrInsurance', 'deltaInsurance'] as const;
export const FleetNoticeTemplateSchema = z.enum(FLEET_NOTICE_TEMPLATES);
export type FleetNoticeTemplate = z.infer<typeof FleetNoticeTemplateSchema>;

/**
 * A box's name — letters and digits only, starting with a letter. It becomes a key inside a stored
 * document, so nothing Mongo reads as an operator or a path (`$`, `.`) can get in.
 */
const noticeKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,59}$/u);

const noticeValues = zod3Record(noticeKey, z.string().check(utf16Max(2000))).refine(
  (values) => Object.keys(values).length <= 200,
  'too many boxes',
);
const noticeChecks = zod3Record(
  noticeKey,
  z.array(z.string().trim().min(1).check(utf16Max(60))).max(20),
).refine((checks) => Object.keys(checks).length <= 50, 'too many choices');

export const CreateFleetNoticeSchema = z
  .object({
    template: FleetNoticeTemplateSchema,
    values: noticeValues.default({}),
    checks: noticeChecks.default({}),
    /** What «املأ من السيستم» was pointed at — kept so the notice can be found again by car. */
    vehicleId: objectId().nullish(),
    driverEmployeeId: objectId().nullish(),
    accidentId: objectId().nullish(),
    /** «رقم الإخطار» and its date — the two the notices table lists a notice by. */
    noticeNumber: z.string().trim().check(utf16Max(60)).nullish(),
    noticeDate: z.coerce.date().nullish(),
  })
  .strict();
export type CreateFleetNotice = z.infer<typeof CreateFleetNoticeSchema>;

export const UpdateFleetNoticeSchema = z
  .object({
    values: noticeValues.optional(),
    checks: noticeChecks.optional(),
    vehicleId: objectId().nullish(),
    driverEmployeeId: objectId().nullish(),
    accidentId: objectId().nullish(),
    noticeNumber: z.string().trim().check(utf16Max(60)).nullish(),
    noticeDate: z.coerce.date().nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetNotice = z.infer<typeof UpdateFleetNoticeSchema>;

/** A scan is in, or still owed — the notices screen's two image filters. */
export const FLEET_NOTICE_IMAGE_STATES = ['has', 'missing'] as const;
export const FleetNoticeImageStateSchema = z.enum(FLEET_NOTICE_IMAGE_STATES);
export type FleetNoticeImageState = z.infer<typeof FleetNoticeImageStateSchema>;

/** Open, or closed with «✓». */
export const FLEET_NOTICE_STATUSES = ['open', 'done'] as const;
export const FleetNoticeStatusSchema = z.enum(FLEET_NOTICE_STATUSES);
export type FleetNoticeStatus = z.infer<typeof FleetNoticeStatusSchema>;

/**
 * The notices table's filters — «فلاتر … زى شاشه السيارات»: the car, the number, the months of
 * the notice's date, the insurer's form, open or closed, and whether each scan is in.
 */
const noticeFilters = {
  /** One form — what the editor's list of saved copies asks. */
  template: FleetNoticeTemplateSchema.optional(),
  templates: listQuery(FleetNoticeTemplateSchema),
  vehicleCodes: vehicleCodesQuery(),
  noticeNumber: z.string().trim().check(utf16Max(60)).optional(),
  /** «التاريخ فى الفلاتر خليه من الى» — the notice's date, from and to, both days included. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: FleetNoticeStatusSchema.optional(),
  checkImage: FleetNoticeImageStateSchema.optional(),
  /**
   * «ينقصها مرفق» — the notices missing ANY attachment: the car's or the driver's licence image
   * (each by its source rule: uploaded with the notice, else the registry's when the reader may
   * open it — the rule `missingLicences` counts with) OR «صورة الشيك». The very rule of the
   * dashboard's «إخطارات مفتوحة ينقصها مرفق», so its «فتح» (`status=open&missing=any`) lists the
   * notices that line counts. Absent = no such filter.
   */
  missing: z.enum(['any']).optional(),
  /**
   * The notice follows its CAR: the car's type, operation and CURRENT branch, as every other period
   * screen asks (the dashboard's notices on a branch are that branch's cars' notices). A notice with
   * no car matches no set — it is listed only when none of the three is asked.
   */
  ...vehicleSetFilters(),
};
export const ListFleetNoticesQuerySchema = PaginationQuerySchema.extend(noticeFilters);
export type ListFleetNoticesQuery = z.infer<typeof ListFleetNoticesQuerySchema>;

/** The same filters, for the figures behind «الإحصائيات». */
export const FleetNoticesSummaryQuerySchema = z.object(noticeFilters).strict();
export type FleetNoticesSummaryQuery = z.infer<typeof FleetNoticesSummaryQuerySchema>;

/** «الإحصائيات» of the notices screen, over the notices the filters leave. */
export interface FleetNoticesSummaryDto {
  total: number;
  done: number;
  open: number;
  /** The car's or the driver's licence is not on file and nothing was uploaded with the notice. */
  missingLicences: number;
  /** No «صورة الشيك» yet. */
  missingCheckImage: number;
  byTemplate: { template: FleetNoticeTemplate; count: number }[];
  /** The months of the notices' dates, oldest first — the month filter's options and counts. */
  months: { month: string; count: number }[];
}

export interface FleetNoticeDto {
  id: string;
  template: FleetNoticeTemplate;
  values: Record<string, string>;
  checks: Record<string, string[]>;
  vehicleId: string | null;
  /** The car's code, read from the registry — what the notices table lists first. */
  vehicleCode: string | null;
  driverEmployeeId: string | null;
  accidentId: string | null;
  noticeNumber: string | null;
  noticeDate: string | null;
  /** The signed paper, scanned — «صورة الإخطار». */
  noticeImage: FleetLicenseImageDto | null;
  /**
   * What prints with the form — «صوره الرخصه العربيه وصوره رخصه السواق»: where the car's and the
   * driver's licence images come from — the registry's own, one uploaded with the notice because the
   * registry has none, or nowhere yet.
   */
  vehicleLicense: FleetNoticeLicenceSource;
  driverLicense: FleetNoticeLicenceSource;
  /**
   * Whether the registry holds a licence the reader may open — what «↺ رجوع» falls back to once
   * the picture uploaded with the notice is removed.
   */
  vehicleLicenseOnFile: boolean;
  driverLicenseOnFile: boolean;
  /** The insurer's cheque — «صورة الشيك». A notice is closed only once it is in. */
  checkImage: FleetLicenseImageDto | null;
  /** «✓» — when the notice was closed; `null` while it is open. */
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** The two scans a notice carries: the signed paper and the insurer's cheque. */
/**
 * The images a notice holds: the cheque; the car's and the driver's licences when the registry has
 * none of its own; and `notice`, the signed-form scan of the first release, kept readable for the
 * notices that have one.
 */
export const FLEET_NOTICE_IMAGE_KINDS = [
  'notice',
  'check',
  'vehicleLicense',
  'driverLicense',
] as const;

/** Where a licence image printed with a notice comes from. */
export type FleetNoticeLicenceSource = 'registry' | 'notice' | null;
export const FleetNoticeImageKindSchema = z.enum(FLEET_NOTICE_IMAGE_KINDS);
export type FleetNoticeImageKind = z.infer<typeof FleetNoticeImageKindSchema>;

/** The Files category both scans write into. */
export const FLEET_NOTICE_FILE_CATEGORY = 'fleet-notices';

/** «✓» on the notices table — close a notice, or open it again. */
export const SetFleetNoticeDoneSchema = z
  .object({ done: z.boolean(), version: zod3Number().check(integer()).min(0) })
  .strict();
export type SetFleetNoticeDone = z.infer<typeof SetFleetNoticeDoneSchema>;

// ── A form's set-up (إعداد النماذج) ────────────────────────────────────────
//
// «ادوس عليه اختار النموذج واحط قيم افتراضيه ... قيم بتتكرر فى اكتر من مكان زى كود العربيه و
// تواريخ معينه ف انا عاوز احدد دى برضو». One per form: what each box starts with on a new notice,
// and which boxes share one answer — typed once, written in all of them.

/**
 * What a box starts with. `fixed` — the same words every time. `today` — the day the notice is
 * filled. `system` — what «املأ من السيستم» brings from the car, the driver or the accident.
 * `empty` — typed by hand every time (and never filled by the system).
 */
export const FLEET_NOTICE_DEFAULT_MODES = ['fixed', 'today', 'system', 'empty'] as const;
export const FleetNoticeDefaultModeSchema = z.enum(FLEET_NOTICE_DEFAULT_MODES);
export type FleetNoticeDefaultMode = z.infer<typeof FleetNoticeDefaultModeSchema>;

const noticeDefault = z
  .object({
    mode: FleetNoticeDefaultModeSchema,
    value: z.string().check(utf16Max(2000)).default(''),
  })
  .strict();

const noticeLink = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(60)),
    keys: z.array(noticeKey).min(2).max(20),
  })
  .strict();

export const SaveFleetNoticeSettingsSchema = z
  .object({
    defaults: zod3Record(noticeKey, noticeDefault)
      .refine((values) => Object.keys(values).length <= 200, 'too many boxes')
      .default({}),
    links: z.array(noticeLink).max(30).default([]),
    /**
     * «رقم الإخطار والتاريخ … يتحطه تلقائى»: the boxes of the form the notices table reads its
     * number and its date from. `null` — the form's own default.
     */
    numberField: noticeKey.nullish(),
    dateField: noticeKey.nullish(),
    /** The version read, or absent for a form never set up. */
    version: zod3Number().check(integer()).min(0).optional(),
  })
  .strict();
export type SaveFleetNoticeSettings = z.infer<typeof SaveFleetNoticeSettingsSchema>;

export interface FleetNoticeSettingsDto {
  template: FleetNoticeTemplate;
  defaults: Record<string, { mode: FleetNoticeDefaultMode; value: string }>;
  links: { name: string; keys: string[] }[];
  /** The boxes the notice's number and date are read from; `null` — the form's own default. */
  numberField: string | null;
  dateField: string | null;
  /** `null` — the form has never been set up. */
  version: number | null;
  updatedAt: string | null;
}

// ── Dealership invoices (التوكيل) ─────────────────────────────────────────────
//
// «دى العربيه اللى بتخرج من الصيانه بتظهر فى الشاشه دى بس الصف بيكون باللون الاصفر». Every
// workshop exit opens one row here (two, when the visit's work type was «صيانة + إصلاح» — each
// half carries its own invoice). The row is PENDING, and yellow, until its invoice is recorded.
//
// «التوكيل لما بسجل فاتوره عاوز الحاجات دى تتحفظ زى ما هى ولا تنقص من الكروت ولا تنقص من العهدة
// وملهاش علاقة ب حاجة»: an invoice is saved exactly as entered and moves nothing else — not the
// custody fund (العهدة), not a fuel card. A private car (ملاكي) may still be recorded with no
// invoice number; that is all «ملاكي» decides.
//
// The row's `side` is kept as it was always stored — a row with an invoice number reads
// «dealership», a private car's with none «custody» — but it is history on the row only: no screen
// counts it, and the custody ledger never reads these rows.

/** The two values the stored `side` takes — data on the row, read by nothing. */
export const FLEET_DEALERSHIP_SIDES = ['dealership', 'custody'] as const;
export const FleetDealershipSideSchema = z.enum(FLEET_DEALERSHIP_SIDES);
export type FleetDealershipSide = z.infer<typeof FleetDealershipSideSchema>;

/** Which half of a workshop exit a row is — one of the two a «صيانة + إصلاح» visit splits into. */
export const FLEET_DEALERSHIP_WORK_KINDS = ['maintenance', 'repair'] as const;
export const FleetDealershipWorkKindSchema = z.enum(FLEET_DEALERSHIP_WORK_KINDS);
export type FleetDealershipWorkKind = z.infer<typeof FleetDealershipWorkKindSchema>;

/**
 * Record (or correct) the invoice on a row. Nothing but the version is required: a row is edited
 * piece by piece, and the rule that a non-private car needs an invoice number is checked by the
 * service when an amount is written, where the car is known. Saving it touches nothing but the row.
 */
export const UpdateFleetDealershipInvoiceSchema = z
  .object({
    invoiceNumber: z.string().trim().min(1).check(utf16Max(60)).nullish(),
    invoiceAmount: egp().nullish(),
    /** «ملاكي» — preset from the car's operation, and the clerk's to change. */
    privateCar: z.boolean().optional(),
    /** The insurer the clerk picks under the arrow — the car's own. `null` is «لا يوجد». */
    insuranceCompanyId: objectId().nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateFleetDealershipInvoice = z.infer<typeof UpdateFleetDealershipInvoiceSchema>;

const dealershipFilters = {
  /** The cars named exactly, ORed — resolved to ids against the registry. */
  vehicleCodes: vehicleCodesQuery(),
  /** The workshop EXIT date the row carries. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** `true` — only rows still waiting for their invoice; `false` — only recorded ones. */
  pending: booleanQuery().optional(),
  workKind: FleetDealershipWorkKindSchema.optional(),
  ...vehicleSetFilters(),
};

export const ListFleetDealershipInvoicesQuerySchema = PaginationQuerySchema.extend({
  ...dealershipFilters,
  sort: fleetSortQuery(),
}).strict();
export type ListFleetDealershipInvoicesQuery = z.infer<
  typeof ListFleetDealershipInvoicesQuerySchema
>;

/** The same filters, without paging — the totals describe every row the filters match. */
export const FleetDealershipSummaryQuerySchema = z.object(dealershipFilters).strict();
export type FleetDealershipSummaryQuery = z.infer<typeof FleetDealershipSummaryQuerySchema>;

export interface FleetDealershipInvoiceDto {
  id: string;
  /** The workshop visit this row came from. */
  visitId: string;
  vehicleId: string | null;
  /** The registry's code, resolved server-side; the old book's code for a visit with no `vehicleId`. */
  vehicleCode: string | null;
  /** The workshop exit date — the row's date. */
  outDate: string;
  workKind: FleetDealershipWorkKind;
  /** «صيانة», «إصلاح», or «إصلاح (كهرباء)» — what the row says in the work-type column. */
  workTypeLabel: string;
  privateCar: boolean;
  /** The insurer the bill names — `null` is «لا يوجد», what every bill opens with. */
  insuranceCompanyId: string | null;
  /** The insurer's name, resolved server-side — `null` for «لا يوجد». */
  insuranceCompanyName: string | null;
  /**
   * «التامين اللى فى شاشه السيارات»: the car's own insurer as the vehicles screen records it today
   * — what the bill's arrow offers beside «لا يوجد». Read, never copied onto the bill; `null` when
   * the car has none.
   */
  vehicleInsuranceCompanyId: string | null;
  /** Its name in both languages — the arrow shows the reader's, as قوائم الحركة does. */
  vehicleInsuranceCompanyName: LocalizedString | null;
  /**
   * Whether a bill may be saved with it — still active in قوائم الحركة. An archived one stays on
   * the car but is not offered, and the form says so rather than «the car has no insurer».
   */
  vehicleInsuranceCompanyActive: boolean;
  invoiceNumber: string | null;
  invoiceAmount: number | null;
  image: FleetLicenseImageDto | null;
  /**
   * The side stored with the invoice — `null` while the row waits for it. Kept as saved; it moves
   * no money and no screen counts it.
   */
  side: FleetDealershipSide | null;
  /** No invoice recorded yet — the yellow row. */
  pending: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** The figures between the filters and the table. */
export interface FleetDealershipTotalsDto {
  /** Every row the filters match. */
  count: number;
  /** …of which still waiting for an invoice. */
  pending: number;
  /** Every recorded invoice's amount, summed — private cars' («ملاكي») included. */
  dealershipTotal: number;
}

// ── Fuel cards (الفيز) and their charging ────────────────────────────────────
//
// «فى شاشه للفيز هيكون فيها اسم الكارت رقم الكارت وتاريخ الانتهاء و كود العربيه والباسورد و اسم
// الشركه بالشعار». Every car carries up to two cards, one per company, and each card holds a
// BALANCE that charging adds to, a transfer moves between two cards, and a fuel receipt (the
// receipts screen) takes from. The balance is stored on the card and every change is a movement
// in the card's own log, so «كان كام وبقى كام» is always answerable.

/** The two fuel companies the fleet buys from. Their logos ship with the web client. */
export const FLEET_FUEL_CARD_COMPANIES = ['wataniya', 'chillout'] as const;
/** The Files category the card photos are stored under. */
export const FLEET_FUEL_CARD_FILE_CATEGORY = 'fleet-fuel-cards';
export const FleetFuelCardCompanySchema = z.enum(FLEET_FUEL_CARD_COMPANIES);
export type FleetFuelCardCompany = z.infer<typeof FleetFuelCardCompanySchema>;

/** What the pump sells, each priced in settings. */
export const FLEET_FUEL_TYPES = ['petrol80', 'petrol92', 'petrol95', 'diesel'] as const;
export const FleetFuelTypeSchema = z.enum(FLEET_FUEL_TYPES);
export type FleetFuelType = z.infer<typeof FleetFuelTypeSchema>;

/** The setting that prices one fuel type, per litre. */
export const FLEET_FUEL_PRICE_KEY: Record<FleetFuelType, string> = {
  petrol80: FleetSettingKeys.FuelPricePetrol80,
  petrol92: FleetSettingKeys.FuelPricePetrol92,
  petrol95: FleetSettingKeys.FuelPricePetrol95,
  diesel: FleetSettingKeys.FuelPriceDiesel,
};

/**
 * A card's label and name as every card schema bounds them — exported so a value a company's sheet
 * puts on a card («ربط الكروت بالسيارات», «إضافة») is held to the same limits as one typed.
 */
export const FleetFuelCardLabelSchema = z.string().trim().min(1).check(utf16Max(60));
export const FleetFuelCardNameSchema = z.string().trim().min(1).check(utf16Max(120));

const fuelCardCore = {
  /**
   * The car the card is on — or `null` for a card that is on none («كروت زيادة ملهمش عربيات»: the
   * travel cards, the spare). Such a card is named by its `label` instead.
   */
  vehicleId: objectId().nullable(),
  /** What a card on no car is called on the fuel screens («سفر 1», «اسبير»). */
  label: FleetFuelCardLabelSchema.nullish(),
  company: FleetFuelCardCompanySchema,
  name: FleetFuelCardNameSchema,
  number: z.string().trim().check(utf16Min(4)).check(utf16Max(40)),
  /**
   * REQUIRED — «تاريخ انتهاء الكارت اجبارى». The DTO still reads `null` for the few imported cards
   * neither the photos nor the sheets dated; any save of such a card must give it one.
   */
  // `null` and '' are refused, not coerced: `z.coerce.date()` alone reads null as 1 January 1970.
  expiresAt: z.preprocess(
    (value) => (value === null || value === '' ? undefined : value),
    z.coerce.date(),
  ),
  /**
   * REQUIRED on a new card — «الباسورد اجبارى». Kept, shown only to a reader holding
   * `fleetFuelCard.reveal`.
   */
  password: z.string().trim().min(1).check(utf16Max(120)),
};

/** A card on no car still needs a name to be found by. */
const cardOnACarOrNamed = (
  card: { vehicleId?: string | null | undefined; label?: string | null | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (card.vehicleId === null && (card.label ?? '') === '') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['label'],
      message: 'a card on no car needs a label',
    });
  }
};

export const CreateFleetFuelCardSchema = z
  .object(fuelCardCore)
  .strict()
  .superRefine(cardOnACarOrNamed);
export type CreateFleetFuelCard = z.infer<typeof CreateFleetFuelCardSchema>;

export const UpdateFleetFuelCardSchema = z
  .object({
    vehicleId: fuelCardCore.vehicleId.optional(),
    label: fuelCardCore.label,
    company: fuelCardCore.company.optional(),
    name: fuelCardCore.name.optional(),
    number: fuelCardCore.number.optional(),
    expiresAt: fuelCardCore.expiresAt.optional(),
    /** Absent leaves it as it is; it can be changed, never removed. */
    password: fuelCardCore.password.optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .superRefine(cardOnACarOrNamed);
export type UpdateFleetFuelCard = z.infer<typeof UpdateFleetFuelCardSchema>;

const fuelCardFilters = {
  vehicleCodes: vehicleCodesQuery(),
  company: FleetFuelCardCompanySchema.optional(),
  /** Part of the card number. */
  number: z.string().trim().min(1).check(utf16Max(40)).optional(),
  expiresBefore: z.coerce.date().optional(),
  /** `$gte`, beside `expiresBefore` — the window a dashboard link names. */
  expiresFrom: z.coerce.date().optional(),
  /** `true` — only cards with a charge request waiting. */
  requested: booleanQuery().optional(),
  /** Only cards whose balance is below this. */
  balanceBelow: zod3CoercedNumber().nonnegative().optional(),
  /**
   * «الفرع» — the branch of the card's CURRENT car (a car deleted since by its last branch), ORed.
   * A card on no car («سفر»، «اسبير») matches no branch, so it drops out under this filter.
   */
  branchIds: listQuery(objectId()),
};
export const ListFleetFuelCardsQuerySchema = PaginationQuerySchema.extend({
  ...fuelCardFilters,
  sort: fleetSortQuery(),
}).strict();
export type ListFleetFuelCardsQuery = z.infer<typeof ListFleetFuelCardsQuerySchema>;
export const FleetFuelCardSummaryQuerySchema = z.object(fuelCardFilters).strict();
export type FleetFuelCardSummaryQuery = z.infer<typeof FleetFuelCardSummaryQuerySchema>;

export interface FleetFuelCardDto {
  id: string;
  /** `null` — a card on no car, named by `label`. */
  vehicleId: string | null;
  /** The registry's code, resolved server-side. */
  vehicleCode: string | null;
  /** What a card on no car is called («سفر 1», «اسبير»); `null` on a card that is on a car. */
  label: string | null;
  company: FleetFuelCardCompany;
  name: string;
  number: string;
  /** `null` until it is known. */
  expiresAt: string | null;
  /** Whether a password is on file — the password itself is fetched separately, under its grant. */
  hasPassword: boolean;
  balance: number;
  /** «طلب رصيد» written and not yet approved; `null` when none. */
  requestedAmount: number | null;
  requestedAt: string | null;
  /** When the balance was last added to — the green row for a day. */
  lastChargedAt: string | null;
  /** The photo of the card («صوره كل فيزا»); the bytes are fetched on their own, under the grant. */
  image: FleetLicenseImageDto | null;
  /**
   * A small blurred thumbnail of the photo can be served (`GET /fleet/fuel-cards/:id/image/thumb`,
   * `fleetFuelCard.view`). The full photo shows the PIN sticker, so it is served only to a holder of
   * `fleetFuelCard.reveal`. Optional ON PURPOSE (6d): the server always sends it; a card built
   * elsewhere (a fixture) may leave it out and reads as no thumbnail.
   */
  imageThumb?: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The card photo's thumbnail (6d) — what a reader without `fleetFuelCard.reveal` sees instead of
 * the photo, whose sticker carries the PIN. At most this many pixels on its longer side, and at most
 * this many bytes; JPEG, PNG or WebP. The server never decodes an image: it reads the size from the
 * file's header and refuses a larger one (422 `FLEET_FUEL_CARD_THUMB_INVALID`).
 */
export const FLEET_FUEL_CARD_THUMB_MAX_SIDE = 160;
export const FLEET_FUEL_CARD_THUMB_MAX_BYTES = 16 * 1024;
/**
 * How a thumbnail is made — the go-live thumbnails were made so (ImageMagick: `-resize 160x160>
 * -blur 0x1.2 -quality 55`), and the browser makes a new upload's the same way: a Gaussian blur of
 * this radius in pixels, then JPEG at this quality (0–1). At this size and blur the embossed digits
 * and the sticker's handwriting cannot be read.
 */
export const FLEET_FUEL_CARD_THUMB_BLUR_PX = 1.2;
export const FLEET_FUEL_CARD_THUMB_JPEG_QUALITY = 0.55;

export interface FleetFuelCardSecretDto {
  password: string | null;
}

/** The figures between the filters and the cards on the charging screen. */
export interface FleetFuelCardTotalsDto {
  wataniyaBalance: number;
  chilloutBalance: number;
  requestedCount: number;
  requestedAmount: number;
  /**
   * «شُحن اليوم» — Σ the live `charge` lines since TODAY's Cairo midnight; a charge the company's
   * sheet cancelled («أُلغي بشيت الشركة») is not counted.
   */
  chargedTodayAmount: number;
  cardCount: number;
  /** The cards of each company; `wataniyaCards + chilloutCards = cardCount`. */
  wataniyaCards: number;
  chilloutCards: number;
  /** Cards on no car («سفر»، «اسبير»): how many, and Σ their balance (inside the totals above). */
  noCarCards: number;
  noCarBalance: number;
}

/** «طلب رصيد» — write the amount; `null` takes the request back (the ✕). */
export const RequestFleetFuelChargeSchema = z
  .object({ amount: egp().positive().nullable(), version: zod3Number().check(integer()).min(0) })
  .strict();
export type RequestFleetFuelCharge = z.infer<typeof RequestFleetFuelChargeSchema>;

/** The ✓ — the requested amount joins the balance. */
export const ApproveFleetFuelChargeSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type ApproveFleetFuelCharge = z.infer<typeof ApproveFleetFuelChargeSchema>;

export const TransferFleetFuelBalanceSchema = z
  .object({
    fromCardId: objectId(),
    toCardId: objectId(),
    amount: egp().positive(),
  })
  .strict()
  .refine((value) => value.fromCardId !== value.toCardId, {
    message: 'a card cannot transfer to itself',
    path: ['toCardId'],
  });
export type TransferFleetFuelBalance = z.infer<typeof TransferFleetFuelBalanceSchema>;

/**
 * Several transfers in one press — «اكتر من من ويدى اكتر من الى بس كل واحده لوحدها». Each takes ONE
 * card and gives to one card or more, each with its own amount, all of the first card's company. A
 * card may give in more than one transfer; every step reads the balance the step before left.
 */
export const TransferFleetFuelBatchSchema = z
  .object({
    transfers: z
      .array(
        z
          .object({
            fromCardId: objectId(),
            targets: z
              .array(z.object({ toCardId: objectId(), amount: egp().positive() }).strict())
              .min(1)
              .max(20),
          })
          .strict()
          .refine(
            (value) => value.targets.every((target) => target.toCardId !== value.fromCardId),
            {
              message: 'a card cannot transfer to itself',
              path: ['targets'],
            },
          ),
      )
      .min(1)
      .max(20),
  })
  .strict();
export type TransferFleetFuelBatch = z.infer<typeof TransferFleetFuelBatchSchema>;

/** What a batch of transfers left every card it touched holding. */
export interface FleetFuelTransferBatchResultDto {
  cards: FleetFuelCardDto[];
  /** How many card-to-card moves were written. */
  moves: number;
  total: number;
}

/** What a transfer did to both cards — «اللى انا اخدت منها كانت كام وبقت كام». */
export interface FleetFuelTransferResultDto {
  from: FleetFuelCardDto;
  to: FleetFuelCardDto;
  amount: number;
}

/**
 * A card log's line kinds. The first four keep their order; the next three are written only by
 * «مطابقة أرصدة الكروت»: `sheetAdjust` sets the balance to the company's sheet (✓),
 * `sheetReject` records, with amount 0, that the sheet's figure was refused (✗), and `sheetLink`
 * records, with amount 0, that the card moved car by a sheet decision («نُقل من … إلى … — شيت
 * الشركة»). `dataFix` is written only by «تصحيح أرقام الكروت» (6d): «صُحّح رقم الكارت …» (amount 0)
 * or, on the repair pair, the name and go-live opening swap (amount = the opening's difference). New
 * kinds are only ever appended.
 */
export const FLEET_FUEL_MOVEMENT_KINDS = [
  'charge',
  'transferIn',
  'transferOut',
  'receipt',
  'sheetAdjust',
  'sheetReject',
  'sheetLink',
  'dataFix',
] as const;
export const FleetFuelMovementKindSchema = z.enum(FLEET_FUEL_MOVEMENT_KINDS);
export type FleetFuelMovementKind = z.infer<typeof FleetFuelMovementKindSchema>;

/** One line of a card's log. `amount` is signed: what the balance moved by. */
export interface FleetFuelCardMovementDto {
  id: string;
  cardId: string;
  kind: FleetFuelMovementKind;
  amount: number;
  balanceAfter: number;
  /** The other card of a transfer. */
  counterpartCardId: string | null;
  counterpartNumber: string | null;
  /**
   * The car whose receipt a `receipt` line paid for — a card may pay for another car's fuel
   * («كارت اخر»), and its log says which. `null` on every other line.
   */
  receiptVehicleId: string | null;
  receiptVehicleCode: string | null;
  at: string;
  createdAt: string;
  /** Who made the line, resolved when read; `null` when unknown. */
  byName: string | null;
  /** The sheet a `sheetAdjust` / `sheetReject` line came from; `null` on every other line. */
  sheet: FleetFuelMovementSheetDto | null;
  /**
   * A `charge` the company's sheet cancelled — «تبقى موجودة بس سجل للكرت وبس»: the line stays in
   * the card's log, struck, and no longer counts anywhere else (not in «شحن اليوم», not green).
   * `null` on a live charge and on every other line.
   */
  cancelledBySheet: FleetFuelCancelledBySheetDto | null;
  /** A `sheetLink` line's move — from which car or label to which; `null` on every other line. */
  link: FleetFuelMovementLinkDto | null;
  /** A `dataFix` line's correction («تصحيح أرقام الكروت»); `null` on every other line. */
  repair: FleetFuelMovementRepairDto | null;
}

export const ListFleetFuelCardMovementsQuerySchema = PaginationQuerySchema.extend({
  cardId: objectId(),
}).strict();
export type ListFleetFuelCardMovementsQuery = z.infer<typeof ListFleetFuelCardMovementsQuerySchema>;

/**
 * «لو اديت ل كارت او اخدت من كارت او زود كارت ك رصيد اقدر اعدل او امسح»: a charge or a transfer
 * on a card's log takes a new amount. A transfer is ONE operation on two cards, so its new amount
 * moves both. Receipt lines are the receipts screen's to change, not the log's.
 */
export const UpdateFleetFuelCardMovementSchema = z
  .object({
    amount: egp().positive(),
  })
  .strict();
export type UpdateFleetFuelCardMovement = z.infer<typeof UpdateFleetFuelCardMovementSchema>;

// ── «مطابقة أرصدة الكروت» — the company's balance sheet against the cards ───────────────────
//
// The company sends a sheet of its cards' balances; reading it stores a session and compares it
// with the cards, writing nothing. A decision on chosen cards then either sets each balance to
// the sheet's figure (`apply`, ✓) or records that the figure was refused (`reject`, ✗) — from the
// stored session only, never from the request body.

/** The sheet's three columns, by header text (any order, any case). */
export const FLEET_FUEL_SHEET_COLUMNS = ['Card Number', 'Card Name', 'Card Balance'] as const;

/**
 * What a column of the company's sheet may hold — «الصفحه محتاجه تتظبط جامد»: the data sheet and
 * the statement print different headers, in English or in Arabic, and the reader finds each
 * column by its ROLE, not by one spelling. `number` and `balance` are required; the rest are read
 * when present.
 */
export const FLEET_FUEL_SHEET_ROLES = [
  'number',
  'name',
  'balance',
  'plate',
  'chassis',
  'code',
] as const;
export type FleetFuelSheetRole = (typeof FLEET_FUEL_SHEET_ROLES)[number];

/**
 * Header text, FOLDED: NFKC, lower case, «أ إ آ ٱ» → «ا», «ة» → «ه», «ى» → «ي», no tatweel, no
 * diacritics, no invisible direction marks, and no spaces or `. _ - : / ( )`. «Card  Number» →
 * `cardnumber`, «اللوحة» → `اللوحه`. Pure; the reader and its tests fold with the same function.
 */
export const foldSheetHeader = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\s._\-:/()]/g, '');

/** Each role's headers, already folded (`foldSheetHeader`) — a header names a role when it folds to one. */
export const FLEET_FUEL_SHEET_SYNONYMS: Readonly<Record<FleetFuelSheetRole, readonly string[]>> = {
  number: [
    'cardnumber',
    'cardno',
    'cardnum',
    'number',
    'pan',
    'رقمالكارت',
    'رقمالبطاقه',
    'رقمالكرت',
    'رقمالفيزا',
  ],
  name: ['cardname', 'name', 'cardholder', 'اسمالكارت', 'اسمالبطاقه', 'الاسم', 'اسمالكرت'],
  balance: [
    'cardbalance',
    'balance',
    'currentbalance',
    'الرصيد',
    'رصيد',
    'رصيدالكارت',
    'رصيدالبطاقه',
  ],
  plate: ['لوحه', 'اللوحه', 'رقماللوحه', 'plate', 'plateno', 'platenumber'],
  chassis: ['شاسيه', 'الشاسيه', 'شاسي', 'رقمالشاسيه', 'chassis', 'chassisno', 'vin'],
  code: ['كود', 'الكود', 'code', 'carcode', 'كودالعربيه', 'كودالسياره', 'vehiclecode'],
};

/**
 * Recognised and NEVER read: the card's PIN («pass»), and the company's planned top-up («قيمه
 * الشحن»). They are named in the reading's `layout` so the reader sees they were seen, and their
 * cells are never read — no PIN reaches a row, the session, an answer or a log. Already folded.
 */
export const FLEET_FUEL_SHEET_NEVER_READ = {
  secret: ['pass', 'password', 'pin', 'الرقمالسري', 'باسورد'],
  ignored: ['قيمهالشحن', 'الشحن'],
} as const;

/**
 * How a row's card number is printed: `full` (12–19 digits, as text), `masked` (some digits, a run
 * of `*`/`x`/`•`, then at least the last four), `none` (empty), `imprecise` (a NUMERIC cell of more
 * than 15 digits — the spreadsheet already rounded it, so it is never matched by number), or
 * `other` (anything else; its last four digits are what is compared).
 */
export const FLEET_FUEL_SHEET_NUMBER_KINDS = [
  'full',
  'masked',
  'none',
  'imprecise',
  'other',
] as const;
export type FleetFuelSheetNumberKind = (typeof FLEET_FUEL_SHEET_NUMBER_KINDS)[number];
/** The largest sheet accepted, in MB. */
export const FLEET_FUEL_SHEET_MAX_MB = 10;
/** What each company's card names start with on its sheet. */
export const FLEET_FUEL_SHEET_NAME_PREFIX: Record<FleetFuelCardCompany, string> = {
  wataniya: 'EGYCASH-',
  chillout: 'EGYCASHTCS-',
};
/** The most cards one decision may name. */
export const FLEET_FUEL_RECONCILE_MAX_CARDS = 500;

export const FLEET_FUEL_RECONCILE_DECISIONS = ['apply', 'reject'] as const;
export const FleetFuelReconcileDecisionSchema = z.enum(FLEET_FUEL_RECONCILE_DECISIONS);
export type FleetFuelReconcileDecision = z.infer<typeof FleetFuelReconcileDecisionSchema>;

/**
 * Rows that are never decided: one name with differing numbers or balances on the sheet, a name
 * two live cards share, a balance that cannot be read, a row with no name (kept for the sessions
 * read before the rebuilt names), a number whose last four fit two or more cards
 * (`ambiguousNumber`), one card claimed by two rows (`cardTwice`), and a row with no name to check
 * whose last four fit exactly one card (`lastFourOnly` — listed with its candidate, not decided).
 * New reasons are only ever appended.
 */
export const FLEET_FUEL_SHEET_CONFLICTS = [
  'sheetRowsDiffer',
  'systemNameTwice',
  'badBalance',
  'noName',
  'ambiguousNumber',
  'cardTwice',
  'lastFourOnly',
] as const;
export type FleetFuelSheetConflict = (typeof FLEET_FUEL_SHEET_CONFLICTS)[number];

/**
 * «تاريخ الشيت» — the day the company's sheet is FOR, a multipart text field: '' or absent is
 * none (`null`); `YYYY-MM-DD` is that calendar day, at UTC midnight; anything else is refused.
 * Optional, and never guessed by the server — the screen pre-fills it from the file's name.
 */
const fuelSheetDay = z
  .string()
  .trim()
  .nullish()
  .check(validBeforeTransform())
  .transform(
    zod3Transform((value: string | null | undefined, ctx): Date | null => {
      if (value === undefined || value === null || value === '') return null;
      const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      const day =
        parts === null
          ? null
          : new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
      if (day === null || day.toISOString().slice(0, 10) !== value) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a sheet date is a day, YYYY-MM-DD' });
        return z.NEVER;
      }
      return day;
    }),
  );

/** The multipart text fields beside `file`. */
export const UploadFleetFuelSheetSchema = z
  .object({ company: FleetFuelCardCompanySchema, sheetDate: fuelSheetDay })
  .strict();
export type UploadFleetFuelSheet = z.infer<typeof UploadFleetFuelSheetSchema>;

/** Ids named once each, however they are spelled. */
const distinctIds = (ids: readonly string[]): boolean =>
  new Set(ids.map((id) => id.toLowerCase())).size === ids.length;

/**
 * ✓ or ✗ on chosen cards of one session — each card once, however its id is spelled.
 *
 * With ✓ only, two optional lists: `cancelCharges` — the charges the sheet does not show that the
 * reader ticked to cancel («أُلغي بشيت الشركة»), each a movement id of a stored candidate; and
 * `approveRequests` — the cards (of `cardIds`) whose pending «طلب رصيد» is exactly the sheet's
 * difference and is approved instead of a plain adjustment («اعتماد طلب الرصيد»). A body without
 * them decides exactly as before.
 */
export const DecideFleetFuelReconcileSchema = z
  .object({
    decision: FleetFuelReconcileDecisionSchema,
    cardIds: z
      .array(objectId())
      .min(1)
      .max(FLEET_FUEL_RECONCILE_MAX_CARDS)
      .refine(distinctIds, { message: 'a card is named twice' }),
    cancelCharges: z
      .array(objectId())
      .max(500)
      .refine(distinctIds, { message: 'a charge is named twice' })
      .optional(),
    approveRequests: z
      .array(objectId())
      .max(500)
      .refine(distinctIds, { message: 'a card is named twice' })
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision !== 'apply') {
      for (const field of ['cancelCharges', 'approveRequests'] as const) {
        if ((value[field]?.length ?? 0) > 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: 'only a ✓ (apply) cancels a charge or approves a request',
          });
        }
      }
    }
    const named = new Set(value.cardIds.map((id) => id.toLowerCase()));
    value.approveRequests?.forEach((cardId, i) => {
      if (!named.has(cardId.toLowerCase())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['approveRequests', i],
          message: 'a request is approved only on a card this decision names',
        });
      }
    });
  });
export type DecideFleetFuelReconcile = z.infer<typeof DecideFleetFuelReconcileSchema>;

/** One sheet row as read: its 1-based row number, the number as printed (masked), name, balance. */
export interface FleetFuelSheetRowDto {
  row: number;
  number: string;
  name: string;
  balance: number;
  /**
   * The name that was MATCHED: the sheet's own, or — when the sheet prints only the bare company
   * prefix («EGYCASH») beside a plate or a chassis — rebuilt from them («EGYCASH-3674-B900001»).
   */
  builtName: string;
  /** The sheet's plate and chassis columns, as printed; `null` when the sheet has none. */
  plate: string | null;
  chassis: string | null;
  /** The sheet's car code, as printed; `null` when the sheet has no such column or the cell is empty. */
  code: string | null;
  /** How the number is printed — see `FLEET_FUEL_SHEET_NUMBER_KINDS`. */
  numberKind: FleetFuelSheetNumberKind;
}
/** A card named on a line: its name and its car's code or its label. */
export interface FleetFuelCardRefDto {
  id: string;
  name: string;
  /** The car's code, or the card's label on no car; `null` when neither is known. */
  place: string | null;
}
/** A card matched to its sheet row. */
export interface FleetFuelReconcileLineDto {
  card: FleetFuelCardDto;
  sheet: FleetFuelSheetRowDto;
  /** Sheet − system, to the piastre. */
  difference: number;
  /** The last four digits agree, or the sheet's number shows fewer than four. */
  numberMatches: boolean;
  /** How the row found its card: by name first, else by its full number. */
  matchedBy: 'name' | 'number';
  /** The sheet's name is the card's — `false` only on a line matched by number. */
  nameMatches: boolean;
  /**
   * The live card that holds the sheet's number when it is not this one — a crossed number's
   * partner («الرقم في الشيت مسجَّل في النظام على …»); `null` otherwise.
   */
  numberHolder: FleetFuelCardRefDto | null;
  /** The sheet's car code agrees with the card's car or label — a hint only; `null` without a code. */
  placeMatches: boolean | null;
  /**
   * The card's live charges the sheet does not show — candidates to cancel when the sheet is LOWER
   * (difference < 0); `[]` otherwise. Newest first.
   */
  charges: FleetFuelReconcileChargeDto[];
  /**
   * ✓ held back until «تصحيح أرقام الكروت» runs («ضمن تصحيح الأرقام»): a card of the repair pair, whose
   * name — what the sheet is matched by — sits on the other car's record until then (6d). ✗ is
   * allowed. Lifts by itself for a sheet read after the repair.
   */
  inRepair: boolean;
}
/** A live charge on the card the sheet does not show — a candidate to cancel (difference < 0 only). */
export interface FleetFuelReconcileChargeDto {
  /** The charge's movement id — what `cancelCharges` names. */
  id: string;
  amount: number;
  at: string;
  byName: string | null;
  /** Its Cairo day is LATER than the session's `sheetDate` — listed apart, never pre-ticked. */
  afterSheetDate: boolean;
}
/** A row the sheet repeats identically — counted once, `times` in all. */
export interface FleetFuelSheetDuplicateDto extends FleetFuelSheetRowDto {
  times: number;
}
export interface FleetFuelSheetConflictDto {
  reason: FleetFuelSheetConflict;
  name: string;
  /** The card the name matches, when exactly one does. */
  cardId: string | null;
  /**
   * The cards the row could be — `ambiguousNumber` (two or more) and `lastFourOnly` (one); a code
   * may pre-select one on the screen, never decide. `[]` for every other reason.
   */
  candidateIds: string[];
  /** `balance` is `null` when it could not be read. */
  rows: { row: number; number: string; balance: number | null }[];
}
/** How one column of the sheet was read — the «طريقة قراءة الشيت» line. */
export interface FleetFuelSheetLayoutColumnDto {
  /** `secret` / `ignored`: recognised and never read (`FLEET_FUEL_SHEET_NEVER_READ`). */
  role: FleetFuelSheetRole | 'secret' | 'ignored';
  /** The column's letter — «A», «B», … */
  column: string;
  /** The header as printed; `null` for an untitled column read by its content. */
  header: string | null;
  /** Read by its content, not by its header. */
  assumed: boolean;
}
/** A row that is not a card — no number and no name (a title, a totals line). */
export interface FleetFuelSheetSkippedRowDto {
  row: number;
  /** Its first text cell; '' when none. */
  text: string;
  /** What its balance cell holds, when a number; `null` otherwise. */
  figure: number | null;
}
/** A skipped row's figure checked against Σ the card balances read — the totals chip. */
export interface FleetFuelSheetTotalCheckDto {
  row: number;
  text: string;
  figure: number;
  /** Σ the card rows' balances, to the piastre. */
  sum: number;
  /** `figure === sum` to the piastre. */
  agrees: boolean;
}
/** POST /fleet/fuel-cards/reconcile — the stored session and its comparison; no balance written. */
export interface FleetFuelReconcileDto {
  id: string;
  company: FleetFuelCardCompany;
  fileName: string;
  fileSha256: string;
  /** The sheet's data rows. */
  rows: number;
  /** When the sheet was read (ISO); a card changed after it can no longer be decided. */
  readAt: string;
  /** The company whose name prefix every row carries; `null` when they do not all agree. */
  sheetCompany: FleetFuelCardCompany | null;
  /** Largest |difference| first, then by name. */
  differs: FleetFuelReconcileLineDto[];
  equal: FleetFuelReconcileLineDto[];
  sheetOnly: FleetFuelSheetRowDto[];
  systemOnly: FleetFuelCardDto[];
  duplicates: FleetFuelSheetDuplicateDto[];
  conflicts: FleetFuelSheetConflictDto[];
  /** How each column was read, in sheet order — the «طريقة قراءة الشيت» line. `[]` on an old session. */
  layout: FleetFuelSheetLayoutColumnDto[];
  /** Some names were rebuilt from the company prefix, the plate and the chassis. */
  nameRebuilt: boolean;
  /** Rows read as cards — `rows` less the skipped ones. */
  cardRows: number;
  /** Rows that are not cards (titles, totals). */
  skipped: FleetFuelSheetSkippedRowDto[];
  /** The totals row checked against the card balances; `null` when no skipped row has a figure. */
  totalCheck: FleetFuelSheetTotalCheckDto | null;
  /** The row the layout line shows as its example; `null` when there is none. */
  example: { row: number; builtName: string } | null;
  /** «تاريخ الشيت», `YYYY-MM-DD`, as given at upload; `null` when none. */
  sheetDate: string | null;
  /** The sheet has a car-code column — without one there are no `links`. */
  carColumn: boolean;
  /** «ربط الكروت بالسيارات» — matched cards whose car the sheet says otherwise. */
  links: FleetFuelReconcileLinkDto[];
  /** «كروت في الشيت وليست في النظام» — sheet-only rows, with where the sheet puts them. */
  newCards: FleetFuelReconcileNewCardDto[];
}
/** One card's answer to a decision. */
export interface FleetFuelReconcileResultDto {
  cardId: string;
  decision: FleetFuelReconcileDecision;
  /** The card's balance after it. */
  balance: number;
  at: string;
  byName: string | null;
  /** Σ the charges this decision cancelled on the card; 0 when none. */
  cancelledAmount: number;
  /** The «طلب رصيد» approved instead of an adjustment; `null` when none. */
  approvedRequest: number | null;
}
/** The sheet behind a `sheetAdjust` / `sheetReject` log line. */
export interface FleetFuelMovementSheetDto {
  reconciliationId: string;
  fileName: string;
  sheetBalance: number;
  /** The card's balance when the sheet was read. */
  systemBalance: number;
  /** The charges this adjustment cancelled («وأُلغي شحن …»); `[]` on the lines before it. */
  cancelledCharges: { id: string; amount: number }[];
}
/** Which sheet cancelled a charge, and who decided it. */
export interface FleetFuelCancelledBySheetDto {
  reconciliationId: string;
  fileName: string;
  at: string;
  byName: string | null;
}

// «ربط الكروت بالسيارات» — the sheet's car code against the card's car. Every change is the
// owner's, row by row («كل تغيير بموافقتي»), and leaves a `sheetLink` line in the card's log.

/**
 * What the sheet says about a matched card's car: put a card on no car on one (`attach`), move it
 * to another (`move`), take it off its car (`detach` — the sheet says «سفر…», «اسبير» or has no
 * code), or a code no car or label answers to (`unknownCode` — the reader picks the car).
 */
export const FLEET_FUEL_LINK_KINDS = ['attach', 'move', 'detach', 'unknownCode'] as const;
export type FleetFuelLinkKind = (typeof FLEET_FUEL_LINK_KINDS)[number];
/**
 * How the sheet's code was resolved: a remembered alias («تذكّر هذا الكود», or one brought across
 * at go-live), the registry's car code, or a card's label.
 */
export const FLEET_FUEL_LINK_RESOLVERS = ['alias', 'code', 'label'] as const;
export type FleetFuelLinkResolver = (typeof FLEET_FUEL_LINK_RESOLVERS)[number];
/** A place a card can be: on a car (its id and code), or on none (its label). */
export interface FleetFuelLinkPlaceDto {
  vehicleId: string | null;
  vehicleCode: string | null;
  label: string | null;
}
/** One matched card whose place the sheet says otherwise. */
export interface FleetFuelReconcileLinkDto {
  card: FleetFuelCardDto;
  sheetRow: number;
  /** The sheet's code, as printed; `null` when the cell is empty. */
  sheetCode: string | null;
  kind: FleetFuelLinkKind;
  /** Where the sheet puts it; `null` for an unknown code. */
  to: FleetFuelLinkPlaceDto | null;
  resolvedBy: FleetFuelLinkResolver | null;
  /** The car whose chassis is in the card's name or the sheet's chassis column — evidence only. */
  chassisCar: string | null;
  /** The target car's card of this company that does not move away in the sheet. */
  slotHeldBy: FleetFuelCardRefDto | null;
  /** The other card of a swap or a chain — the two are decided together. */
  pairWith: string | null;
  /** Held back until the card-number repair: ✓ off, «ضمن تصحيح الأرقام». */
  inRepair: boolean;
  /** ✓ or ✗ once decided; `null` until then. */
  decision: FleetFuelReconcileDecision | null;
}
/** A sheet-only row offered as a new card («إضافة») — never with its PIN. */
export interface FleetFuelReconcileNewCardDto {
  sheetRow: number;
  name: string;
  /** The number as the sheet prints it. */
  number: string;
  /** The sheet prints the full number — otherwise «إضافة» asks for it. */
  numberIsFull: boolean;
  balance: number;
  sheetCode: string | null;
  to: FleetFuelLinkPlaceDto | null;
  resolvedBy: FleetFuelLinkResolver | null;
  chassisCar: string | null;
  slotHeldBy: FleetFuelCardRefDto | null;
  /** The card «إضافة» created; `null` until then. */
  cardId: string | null;
}
/** A `sheetLink` line's move. */
export interface FleetFuelMovementLinkDto {
  from: FleetFuelLinkPlaceDto;
  to: FleetFuelLinkPlaceDto;
  sheetCode: string | null;
  reconciliationId: string;
  fileName: string;
}
/**
 * ✓ «تحديث» / ✗ «إبقاء» on chosen link rows of one session — a swap's two cards together, each card
 * once. An `unknownCode` row needs a `pick` on ✓: the car chosen, or none with a label;
 * `remember` saves each picked sheet code as an alias («تذكّر هذا الكود»).
 */
export const DecideFleetFuelLinksSchema = z
  .object({
    decision: FleetFuelReconcileDecisionSchema,
    cardIds: z
      .array(objectId())
      .min(1)
      .max(FLEET_FUEL_RECONCILE_MAX_CARDS)
      .refine(distinctIds, { message: 'a card is named twice' }),
    pick: z
      .array(
        z
          .object({
            cardId: objectId(),
            vehicleId: objectId().nullable(),
            label: FleetFuelCardLabelSchema.nullable().default(null),
          })
          .strict()
          .superRefine(cardOnACarOrNamed),
      )
      .max(500)
      .default([]),
    remember: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision !== 'apply' && value.pick.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pick'],
        message: 'only a ✓ (apply) picks a car',
      });
    }
    const named = new Set(value.cardIds.map((id) => id.toLowerCase()));
    const picked = new Set<string>();
    value.pick.forEach((pick, i) => {
      const id = pick.cardId.toLowerCase();
      if (!named.has(id) || picked.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['pick', i, 'cardId'],
          message: 'a pick names a card of this decision, once',
        });
      }
      picked.add(id);
    });
  });
export type DecideFleetFuelLinks = z.infer<typeof DecideFleetFuelLinksSchema>;
/** One card's answer to a link decision — where it was and where it is now. */
export interface FleetFuelLinkResultDto {
  cardId: string;
  decision: FleetFuelReconcileDecision;
  from: FleetFuelLinkPlaceDto;
  to: FleetFuelLinkPlaceDto;
  at: string;
  byName: string | null;
}
/**
 * «إضافة» a sheet-only card. The number is typed when the sheet's is not full (its last four must
 * agree); the expiry and the PIN are always typed — the sheet's PIN is never read. The rules are
 * «إضافة كارت»'s own.
 */
export const AddFleetFuelSheetCardSchema = z
  .object({
    sheetRow: zod3Number().check(integer()).min(1),
    number: fuelCardCore.number.optional(),
    expiresAt: fuelCardCore.expiresAt,
    password: fuelCardCore.password,
    vehicleId: fuelCardCore.vehicleId,
    label: fuelCardCore.label,
  })
  .strict()
  .superRefine(cardOnACarOrNamed);
export type AddFleetFuelSheetCard = z.infer<typeof AddFleetFuelSheetCardSchema>;

// ── «تصحيح أرقام الكروت» (6d) — the go-live's crossed Wataniya card numbers ─────────────────────
//
// The go-live sheet put 15 Wataniya card NUMBERS on the wrong records, in three closed cycles
// (C4 239→241→243→209 · C5 233→525→284→269→230 · C6 232→800→256→267→251→246; «A→B» = car A's
// record holds car B's physical card number), and swapped the NAME and opening balance of the
// pair (cars 530 and 283, both numbers ending in the same four digits). THE PHYSICAL CARD IS THE
// NUMBER: the PIN, the photo and the expiry belong with the number. The repair, run once by the
// owner after he reviewed the live dry run:
//   · a cycle record keeps its name, car, balance and log, and RECEIVES the number of the card
//     embossed with its name — with that card's PIN (sealed for the card it is on, so opened in
//     memory and sealed again for this one; never returned), photo and expiry. Its balance does not
//     change: the latest company statement, approved afterwards in «مطابقة أرصدة الكروت», gives each
//     card the company's figure for its own physical card;
//   · the pair keeps number, car, photo, expiry and PIN, swaps the names, and moves each balance by
//     the go-live opening's difference (530 −11,872.62 · 283 +11,872.62).
// A unit (one cycle, or the pair) is fixed whole or not at all; a record whose car, number or name
// changed by hand since the go-live holds its whole unit (its expiry, photo and PIN belong to the
// physical card and travel with the number as they are when it runs). Nothing runs by itself. Each
// record gets a `dataFix` log line — what makes its unit read «done» from then on.

/** The four units, in the order they are executed. */
export const FLEET_FUEL_NUMBER_REPAIR_UNITS = ['C4', 'C5', 'C6', 'pair'] as const;
export const FleetFuelNumberRepairUnitSchema = z.enum(FLEET_FUEL_NUMBER_REPAIR_UNITS);
export type FleetFuelNumberRepairUnit = z.infer<typeof FleetFuelNumberRepairUnitSchema>;
/** The three cycles — every unit but the pair. */
export type FleetFuelNumberRepairCycleUnit = Exclude<FleetFuelNumberRepairUnit, 'pair'>;

/**
 * A record's state in the dry run: `ok` — it reads the reviewed «before», its unit is ready;
 * `changed` — it reads neither «before» nor «after» («تغيّر — لن يُلمس»), see `changes`; `held` —
 * it reads «before» but its unit has a changed record («موقوف مع الدائرة»); `done` — its unit is
 * repaired (or was fixed by hand to the «after» values).
 */
export const FLEET_FUEL_NUMBER_REPAIR_ROW_STATES = ['ok', 'changed', 'held', 'done'] as const;
export type FleetFuelNumberRepairRowState = (typeof FLEET_FUEL_NUMBER_REPAIR_ROW_STATES)[number];
/** A unit is `ready` (every record reads «before»), `held` (one does not) or `done`. */
export const FLEET_FUEL_NUMBER_REPAIR_UNIT_STATES = ['ready', 'held', 'done'] as const;
export type FleetFuelNumberRepairUnitState = (typeof FLEET_FUEL_NUMBER_REPAIR_UNIT_STATES)[number];
/** The repair as a whole: no unit done, some, or all four. */
export const FLEET_FUEL_NUMBER_REPAIR_STATES = ['pending', 'partial', 'done'] as const;
export type FleetFuelNumberRepairState = (typeof FLEET_FUEL_NUMBER_REPAIR_STATES)[number];
/**
 * What a changed record differs in: `missing` — no live Wataniya card on the car; `vehicle` — the
 * expected card is on another car (or on none); `number`, `name` (compared exactly); `repairLine` —
 * the pair reads swapped without its two `dataFix` lines, or the reverse, so its balances cannot be
 * known to be right. `expiry`, `photo` and `pin` are no longer reported: they belong to the physical
 * card and never hold a unit (kept in the list so an older reader still parses).
 */
export const FLEET_FUEL_NUMBER_REPAIR_FIELDS = [
  'missing',
  'vehicle',
  'number',
  'name',
  'expiry',
  'photo',
  'pin',
  'repairLine',
] as const;
export type FleetFuelNumberRepairField = (typeof FLEET_FUEL_NUMBER_REPAIR_FIELDS)[number];
/** A `dataFix` line moves a number (a cycle record) or swaps a name and opening (the pair). */
export const FLEET_FUEL_MOVEMENT_REPAIR_KINDS = ['number', 'nameSwap'] as const;
export type FleetFuelMovementRepairKind = (typeof FLEET_FUEL_MOVEMENT_REPAIR_KINDS)[number];

/** A `dataFix` line's correction, as the card's log shows it — last fours only, never a PIN. */
export interface FleetFuelMovementRepairDto {
  /** The repair it belongs to («6d:2026-10-04»). */
  key: string;
  unit: FleetFuelNumberRepairUnit;
  kind: FleetFuelMovementRepairKind;
  /** `number`: «كان •••• 0001 وأصبح •••• 0002»; `null` on `nameSwap`. */
  numberBeforeLast4: string | null;
  numberAfterLast4: string | null;
  /** `number`: a PIN came with the number (`false`: the number has none stored — left empty). */
  pinMoved: boolean | null;
  /** `number`: a photo came with the number. */
  photoMoved: boolean | null;
  /** `number`: the expiry before and after, `YYYY-MM-DD` (equal when it did not change). */
  expiryBefore: string | null;
  expiryAfter: string | null;
  /** `nameSwap`: the name and the go-live opening before and after; `null` on `number`. */
  nameBefore: string | null;
  nameAfter: string | null;
  openingBefore: number | null;
  openingAfter: number | null;
}

/** A photo as the dry run shows it — what the analyst read on it, and where it is now. */
export interface FleetFuelNumberRepairPhotoDto {
  /** The live card that carries this go-live photo now; `null` when none does. */
  cardId: string | null;
  /** That card serves a thumbnail (`GET /fleet/fuel-cards/:id/image/thumb`). */
  thumb: boolean;
  /** The name embossed on the card in the photo. */
  embossedName: string;
  /** The car code written on the card's sticker. */
  stickerCar: string;
  /** «VALID THRU» as printed, `MM/YY`. */
  validThru: string;
  /** The last four of the number the photo is of. */
  last4: string;
}
/** One way a changed record differs from what the owner reviewed. */
export interface FleetFuelNumberRepairChangeDto {
  field: FleetFuelNumberRepairField;
  /**
   * Display values only: a number's last four, a name, a car code, `YYYY-MM-DD`, `'yes'`/`'no'` for
   * the PIN; for the photo, the last four of the go-live photo expected / shown (`'other'` for a
   * photo uploaded since, `null` for none). `null` when there is nothing to show.
   */
  expected: string | null;
  now: string | null;
  /** The newest audit row on that card touching that field, when one is found. */
  at: string | null;
  byName: string | null;
}
/** A charge logged on a record since go-live — for information only; the repair moves no money. */
export interface FleetFuelNumberRepairTopUpDto {
  id: string;
  at: string;
  amount: number;
  /** «أُلغي بشيت الشركة». */
  cancelledBySheet: boolean;
}
/** The record's `dataFix` line, once the repair wrote it. */
export interface FleetFuelNumberRepairLogDto {
  movementId: string;
  at: string;
  byName: string | null;
}
/** One record of a cycle. */
export interface FleetFuelNumberRepairCycleRowDto {
  car: string;
  /** Exactly as the statement spells it (two names carry a chassis typo — kept). */
  name: string;
  /** The live Wataniya card on the car; `null` when there is none. */
  cardId: string | null;
  /** Live; unchanged by the repair. `null` without a card. */
  balance: number | null;
  state: FleetFuelNumberRepairRowState;
  /** The first three digits, «548». */
  numberPrefix: string;
  numberBeforeLast4: string;
  numberAfterLast4: string;
  /** The car whose record holds the right number today. */
  afterIsNowOnCar: string;
  /** The car whose record receives the number this record holds today. */
  beforeGoesToCar: string;
  /**
   * The expiry of the card whose number the record holds today / of the right number's card — as
   * stored now (it travels with the number); the definition's when no live card holds the number.
   */
  expiryBefore: string;
  expiryAfter: string;
  /** A PIN is stored with the number held today / with the right number (yes/no — never a PIN). */
  pinBefore: boolean;
  pinAfter: boolean;
  photoBefore: FleetFuelNumberRepairPhotoDto;
  photoAfter: FleetFuelNumberRepairPhotoDto;
  /** The name's chassis differs from the registry's — the statement's spelling, kept. */
  chassisTypo: boolean;
  /** Up to `FLEET_FUEL_NUMBER_REPAIR_TOP_UPS` charges, oldest first; `topUpsMore` the rest. */
  topUps: FleetFuelNumberRepairTopUpDto[];
  topUpsMore: number;
  /** Why a `changed` record is changed; `[]` otherwise. */
  changes: FleetFuelNumberRepairChangeDto[];
  log: FleetFuelNumberRepairLogDto | null;
}
export interface FleetFuelNumberRepairCycleDto {
  unit: FleetFuelNumberRepairCycleUnit;
  /** «الدائرة 1/2/3». */
  n: 1 | 2 | 3;
  /** The cars in chain order — each record holds the next car's card number. */
  cars: string[];
  /** The last four each record holds before the repair, in the order of `cars`. */
  heldLast4: string[];
  state: FleetFuelNumberRepairUnitState;
  rows: FleetFuelNumberRepairCycleRowDto[];
}
/** One record of the repair pair. */
export interface FleetFuelNumberRepairPairRowDto {
  car: string;
  cardId: string | null;
  state: FleetFuelNumberRepairRowState;
  numberPrefix: string;
  /** Both read the same four digits — the pair is told apart by its car. */
  numberLast4: string;
  expiry: string;
  hasPin: boolean;
  nameBefore: string;
  nameAfter: string;
  openingBefore: number;
  openingAfter: number;
  /** `openingAfter − openingBefore` — what the repair adds to the balance. */
  delta: number;
  /** Live; `null` without a card. */
  balance: number | null;
  /** The live balance + `delta` while pending; the live balance once done. */
  balanceAfter: number | null;
  /** The car's figure on the go-live day's statement, by its own name row. */
  statementOpening: number;
  statementDay: string;
  photo: FleetFuelNumberRepairPhotoDto;
  topUps: FleetFuelNumberRepairTopUpDto[];
  topUpsMore: number;
  changes: FleetFuelNumberRepairChangeDto[];
  log: FleetFuelNumberRepairLogDto | null;
}
/** A company statement's ✓ applied to a pair record — matched by NAME, i.e. the other card's figure. */
export interface FleetFuelNumberRepairSheetAdjustDto {
  cardId: string;
  car: string;
  movementId: string;
  at: string;
  amount: number;
  balanceAfter: number;
  fileName: string;
}
export interface FleetFuelNumberRepairPairDto {
  state: FleetFuelNumberRepairUnitState;
  /** Car 530, then car 283. */
  rows: [FleetFuelNumberRepairPairRowDto, FleetFuelNumberRepairPairRowDto];
  /** Every live `sheetAdjust` on either record since go-live, oldest first. */
  sheetAdjustments: FleetFuelNumberRepairSheetAdjustDto[];
}
/** The most charges listed per record; the rest are counted (`topUpsMore`). */
export const FLEET_FUEL_NUMBER_REPAIR_TOP_UPS = 12;
/** GET /fleet/fuel-cards/number-repair — the live dry run. Masked numbers only; no PIN. */
export interface FleetFuelNumberRepairDto {
  /** «6d:2026-10-04». */
  key: string;
  company: 'wataniya';
  /** The go-live day the definition was read from. */
  goLiveDay: string;
  /** When this dry run was read (ISO). */
  readAt: string;
  state: FleetFuelNumberRepairState;
  /** The newest `dataFix` line of the repair, and who wrote it; `null` before. */
  executedAt: string | null;
  executedByName: string | null;
  counts: {
    /** 17. */
    records: number;
    /** 15 — the cycle records. */
    crossed: number;
    /** 2. */
    pair: number;
    /** Records in units that are ready / held / done. */
    ready: number;
    held: number;
    done: number;
  };
  /** The units ready to execute, in execution order — what «تنفيذ التصحيح» sends. */
  readyUnits: FleetFuelNumberRepairUnit[];
  /**
   * The cars whose record ends (or ended) with no PIN — the number it receives has none stored —
   * among the units not held; the owner types those PINs himself.
   */
  noPinAfterCars: string[];
  cycles: FleetFuelNumberRepairCycleDto[];
  pair: FleetFuelNumberRepairPairDto;
}
/**
 * «تنفيذ التصحيح» — after «راجعتُ الصفوف». `units`: the ready units the reviewed dry run showed, each
 * once. The server re-checks every unit inside its own transaction: a unit not named is never run, a
 * named unit that is held (or already done) at execution is skipped and reported.
 */
export const ExecuteFleetFuelNumberRepairSchema = z
  .object({
    reviewed: z.literal(true),
    units: z
      .array(FleetFuelNumberRepairUnitSchema)
      .min(1)
      .max(FLEET_FUEL_NUMBER_REPAIR_UNITS.length)
      .refine((units) => new Set(units).size === units.length, {
        message: 'a unit is named twice',
      }),
  })
  .strict();
export type ExecuteFleetFuelNumberRepair = z.infer<typeof ExecuteFleetFuelNumberRepairSchema>;
/** POST /fleet/fuel-cards/number-repair/execute — what each unit did, and the fresh dry run. */
export interface FleetFuelNumberRepairResultDto {
  at: string;
  /** Written now. */
  executed: FleetFuelNumberRepairUnit[];
  /** Named, and already done — nothing written. */
  alreadyDone: FleetFuelNumberRepairUnit[];
  /** Named, and held at execution (a record changed since the review) — nothing written. */
  held: FleetFuelNumberRepairUnit[];
  /** Ready, but not named — nothing written. */
  notRequested: FleetFuelNumberRepairUnit[];
  repair: FleetFuelNumberRepairDto;
}

// ── Receipts (خصم الإيصالات) and the custody ledger (العهدة) ───────────────────
//
// «وفى شاشه خصم الايصالات بيكون فوق اختار وقود او كاوتش او غسيل». A receipt is one paper the
// driver brought back: fuel paid with a fuel card OR from the custody fund, tyres, washing and
// maintenance («عاوز اضيف صيانة تكون زى الكاوتش والغسيل وتخصم من العهده») always from the fund. A
// fuel receipt taken off a card is a `receipt` movement on that card, written with the receipt in
// one transaction. What the fund paid — these receipts, and nothing else — is the ledger the
// custody screen sums.
//
// «هل تريد تسجيل كارت اخر حتى لو العربيه عليها كروت»: the card is usually one of the car's own,
// but may be ANY card in the system — another car's, or one on no car («سفر 1», «اسبير»).

export const FLEET_RECEIPT_FILE_CATEGORY = 'fleet-receipts';

/** «وقود», «كاوتش», «غسيل», «صيانة» — the dialog's tabs in this order. */
export const FLEET_RECEIPT_KINDS = ['fuel', 'tyres', 'wash', 'maintenance'] as const;
export const FleetReceiptKindSchema = z.enum(FLEET_RECEIPT_KINDS);
export type FleetReceiptKind = z.infer<typeof FleetReceiptKindSchema>;

/** Where the money came from: a fuel card (the car's own or another), or the custody fund. */
export const FLEET_RECEIPT_SOURCES = ['card', 'custody'] as const;
export const FleetReceiptSourceSchema = z.enum(FLEET_RECEIPT_SOURCES);
export type FleetReceiptSource = z.infer<typeof FleetReceiptSourceSchema>;

const receiptCore = {
  date: z.coerce.date(),
  vehicleId: objectId(),
  /** The driver, when one of Fleet's people; `null` for a name typed by hand. */
  driverEmployeeId: objectId().nullish(),
  /** The driver's name as shown — a snapshot for a known driver, the typed text otherwise. */
  driverName: z.string().trim().min(1).check(utf16Max(200)).nullish(),
  kind: FleetReceiptKindSchema,
  /**
   * The fuel card charged — fuel only; `null` means the custody fund paid. Any live card: the
   * car's own, another car's, or one on no car.
   */
  cardId: objectId().nullish(),
  /** Fuel only — prices the litres from the fleet settings. */
  fuelType: FleetFuelTypeSchema.nullish(),
  amount: egp().positive(),
  /**
   * «ادخال كم (اختيارى عند كتابه مبلغ التفويل)»: the odometer as the paper wrote it at the pump —
   * fuel only, never required. Kept on the receipt alone: it is not a reading on the odometer
   * screen and moves no chain or alarm.
   */
  odometer: zod3Number().check(integer()).min(0).nullish(),
  /**
   * «الشركة» — which of the two fuel companies («وطنية» / «شل أوت») a fuel receipt paid from the
   * custody fund was bought from, so «لوحة تحكم» can split the fund's fuel by company. Optional
   * («ومش عاوز اى داتا اجبارى»): none is «بدون شركة», never guessed. A card receipt's company is
   * its card's (`cardCompany`), so only a fuel receipt with no card names one.
   */
  company: FleetFuelCardCompanySchema.nullish(),
};

const receiptRules = (
  value: {
    kind: FleetReceiptKind;
    cardId?: string | null | undefined;
    fuelType?: FleetFuelType | null | undefined;
    odometer?: number | null | undefined;
    company?: FleetFuelCardCompany | null | undefined;
  },
  ctx: z.RefinementCtx,
): void => {
  if (value.company != null && (value.kind !== 'fuel' || value.cardId != null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['company'],
      message:
        'only a fuel receipt paid from the custody fund names its company — a card has its own',
    });
  }
  if (value.kind !== 'fuel' && value.cardId != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cardId'],
      message:
        'only a fuel receipt is taken off a card — tyres, washing and maintenance come from the fund',
    });
  }
  if (value.kind !== 'fuel' && value.fuelType != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['fuelType'],
      message: 'only a fuel receipt names a fuel type',
    });
  }
  if (value.kind === 'fuel' && value.fuelType == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['fuelType'],
      message: 'a fuel receipt needs its fuel type to price the litres',
    });
  }
  if (value.kind !== 'fuel' && value.odometer != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['odometer'],
      message: 'only a fuel receipt carries the odometer at the pump',
    });
  }
};

export const CreateFleetReceiptSchema = z.object(receiptCore).strict().superRefine(receiptRules);
export type CreateFleetReceipt = z.infer<typeof CreateFleetReceiptSchema>;

export const UpdateFleetReceiptSchema = z
  .object({
    date: receiptCore.date.optional(),
    vehicleId: receiptCore.vehicleId.optional(),
    driverEmployeeId: receiptCore.driverEmployeeId,
    driverName: receiptCore.driverName,
    kind: receiptCore.kind,
    cardId: receiptCore.cardId,
    fuelType: receiptCore.fuelType,
    amount: receiptCore.amount.optional(),
    /** Absent keeps it; `null` clears it. A receipt that stops being fuel loses it either way. */
    odometer: receiptCore.odometer,
    /** Absent keeps it; `null` clears it. A receipt that stops being custody fuel loses it. */
    company: receiptCore.company,
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .superRefine(receiptRules);
export type UpdateFleetReceipt = z.infer<typeof UpdateFleetReceiptSchema>;

const receiptFilters = {
  vehicleCodes: vehicleCodesQuery(),
  /** One kind or several — `?kind=tyres,wash,maintenance`. A link with one kind reads as before. */
  kind: listQuery(FleetReceiptKindSchema),
  source: FleetReceiptSourceSchema.optional(),
  /** Part of the driver's name. */
  driver: z.string().trim().min(1).check(utf16Max(200)).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  ...vehicleSetFilters(),
};
export const ListFleetReceiptsQuerySchema = PaginationQuerySchema.extend({
  ...receiptFilters,
  sort: fleetSortQuery(),
}).strict();
export type ListFleetReceiptsQuery = z.infer<typeof ListFleetReceiptsQuerySchema>;
export const FleetReceiptSummaryQuerySchema = z.object(receiptFilters).strict();
export type FleetReceiptSummaryQuery = z.infer<typeof FleetReceiptSummaryQuerySchema>;

export interface FleetReceiptDto {
  id: string;
  date: string;
  vehicleId: string;
  vehicleCode: string | null;
  driverEmployeeId: string | null;
  driverName: string | null;
  kind: FleetReceiptKind;
  source: FleetReceiptSource;
  cardId: string | null;
  cardCompany: FleetFuelCardCompany | null;
  cardNumber: string | null;
  /**
   * Where the card sits NOW — its car, or `null` for a card on no car — so a card that is not the
   * receipt's own car's is named by its car («كارت 160») or its label («سفر 1»).
   */
  cardVehicleId: string | null;
  cardVehicleCode: string | null;
  /** What a card on no car is called; `null` on a card that is on a car. */
  cardLabel: string | null;
  fuelType: FleetFuelType | null;
  /** The price the litres were computed with — the setting's value on the day. */
  pricePerLitre: number | null;
  litres: number | null;
  amount: number;
  /** «كم» — the odometer the paper wrote at the pump; `null` when none was written. */
  odometer: number | null;
  /**
   * «الشركة» of a fuel receipt the custody fund paid — `null` when none was picked («بدون شركة»),
   * and always on a card receipt (its company is `cardCompany`), tyres, washing and maintenance.
   */
  company: FleetFuelCardCompany | null;
  image: FleetLicenseImageDto | null;
  /**
   * The custody memo («المذكرات») this receipt is a line of — `null` while it is in none («لم تدخل
   * أي مذكرة بعد»), and always on a card receipt. The receipts screen shows it and locks what the
   * memo holds: on a memo, the receipt's kind and source stay and it cannot be deleted; once that
   * memo is taken by a replenishment — held (`held`) or transferred (`replenishedAt`, the transfer's
   * day, YYYY-MM-DD) — its amount, date and car stay too.
   */
  memo: FleetReceiptMemoLinkDto | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** A receipt's custody memo, as the receipts screen names it: «مذكرة … رقم `no`». */
export interface FleetReceiptMemoLinkDto {
  id: string;
  no: number;
  /**
   * The day its replenishment («استعاضة») brought the money back into the fund, YYYY-MM-DD — the
   * transfer day (a legacy replenishment's letter day); `null` while pending, and while held.
   */
  replenishedAt: string | null;
  /** On a replenishment still waiting for its transfer («في انتظار التحويل»). */
  held: boolean;
}

/** The figures between the filters and the table on the receipts screen. */
export interface FleetReceiptTotalsDto {
  count: number;
  custodyTotal: number;
  cardTotal: number;
  fuelTotal: number;
  fuelLitres: number;
  tyresTotal: number;
  washTotal: number;
  maintenanceTotal: number;
  /** Fuel paid from the custody (kind fuel ∧ source custody); `fuelTotal − fuelCustodyTotal` = by card. */
  fuelCustodyTotal: number;
  /** Fuel receipts with no litre price: counted in `fuelTotal`, never in `fuelLitres`. */
  fuelUnpriced: number;
  /** The custody-paid receipts (source custody) — the receipts in `custodyTotal`. */
  custodyCount: number;
}

/**
 * What the custody fund paid for — «صيانة», fuel, tyres, washing: exactly the receipt kinds, each
 * one the receipts screen's own, in the order the custody screen shows them. Nothing else feeds
 * the fund: a dealership invoice («التوكيل») is not among them.
 */
export const FLEET_CUSTODY_SOURCES = ['maintenance', 'fuel', 'tyres', 'wash'] as const;
export const FleetCustodySourceSchema = z.enum(FLEET_CUSTODY_SOURCES);
export type FleetCustodySource = z.infer<typeof FleetCustodySourceSchema>;

const custodyFilters = {
  vehicleCodes: vehicleCodesQuery(),
  /** One source or several — `?source=maintenance,fuel`. A link with one still reads as before. */
  source: listQuery(FleetCustodySourceSchema),
  driver: z.string().trim().min(1).check(utf16Max(200)).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};
export const FleetCustodySummaryQuerySchema = z.object(custodyFilters).strict();
export type FleetCustodySummaryQuery = z.infer<typeof FleetCustodySummaryQuerySchema>;
/**
 * «لوحة تحكم» — the figures' own filters and nothing else: the dashboard reads the SAME set as
 * «الإحصائيات», so its numbers can never disagree with the board's. Never ordered either.
 */
export const FleetCustodyDashboardQuerySchema = z.object(custodyFilters).strict();
export type FleetCustodyDashboardQuery = z.infer<typeof FleetCustodyDashboardQuerySchema>;
export const ListFleetCustodyMovementsQuerySchema = PaginationQuerySchema.extend({
  ...custodyFilters,
  /** The arrows on «كل الحركات», several columns at once — as on every Fleet board. */
  sort: fleetSortQuery(),
  /**
   * «عاوز اضيف علامه السجل لكل عربيه لما ادوس عليها يجيب كل اللى العربيه صرفته ك سجل للعربيه»:
   * one line of «ملخص لكل سيارة» exactly, over (never instead of) the filters above. `vehicleId` is
   * the registry's car. `bookCode` named a line kept from the old book on a car the registry never
   * had; it is still read, so an older link answers, but a receipt is always on a registry car, so
   * it now matches nothing. Both given, both must hold.
   */
  vehicleId: objectId().optional(),
  bookCode: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListFleetCustodyMovementsQuery = z.infer<typeof ListFleetCustodyMovementsQuerySchema>;

/** One car's line in «ملخص لكل سيارة». */
export interface FleetCustodyVehicleRowDto {
  vehicleId: string | null;
  vehicleCode: string | null;
  maintenance: number;
  fuel: number;
  tyres: number;
  wash: number;
  total: number;
}

export interface FleetCustodySummaryDto {
  count: number;
  total: number;
  maintenance: number;
  fuel: number;
  tyres: number;
  wash: number;
  vehicles: FleetCustodyVehicleRowDto[];
  /**
   * «إجمالي العهدة» — the fund itself, in EGP, to the piastre: Σ «شحن العهدة» − Σ custody receipts
   * + Σ «استعاضة عهدة» (transferred or legacy; a held or cancelled one adds nothing) − Σ «تسوية
   * عهدة». It may be negative (more was spent than was ever charged into it). It is the fund, not a
   * sum of the movements: no filter changes it.
   */
  fundTotal: number;
  /** Σ «شحن العهدة» — everything ever charged into the fund. Unfiltered, like `fundTotal`. */
  fundCharged: number;
  /** Σ every live custody receipt — everything the fund ever paid. Unfiltered, like `fundTotal`. */
  fundSpent: number;
}

/** One line of «كل الحركات» — a receipt the fund paid. */
export interface FleetCustodyMovementDto {
  id: string;
  /** Where the line comes from — always the receipts screen («خصم الإيصالات»). */
  ref: 'receipt';
  source: FleetCustodySource;
  date: string;
  vehicleId: string | null;
  vehicleCode: string | null;
  driverEmployeeId: string | null;
  driverName: string | null;
  /** The fuel type of a fuel receipt. */
  fuelType: FleetFuelType | null;
  /** A fuel receipt's «الشركة» (`FleetReceiptDto.company`); `null` when none was picked, and on the rest. */
  company: FleetFuelCardCompany | null;
  /** Kept for the readers that print it; a receipt has none, so it is always `null`. */
  detail: string | null;
  amount: number;
  /**
   * The custody memo this receipt is a line of — exactly `FleetReceiptDto.memo`; `null` while in
   * none (or its memo was deleted). «كل الحركات» shows it under «من».
   */
  memo: FleetReceiptMemoLinkDto | null;
}

/** One stretch of «المصروف عبر الزمن» — a month (`YYYY-MM`), or a day (`YYYY-MM-DD`). */
export interface FleetCustodyTimeBucketDto {
  key: string;
  maintenance: number;
  fuel: number;
  tyres: number;
  wash: number;
  total: number;
  count: number;
}

/**
 * One driver's receipts. Each kind's amount is kept so the line under the name («وقود 65% • كاوتش
 * 25%») is the driver's own split.
 */
export interface FleetCustodyDriverRowDto {
  driverEmployeeId: string | null;
  driverName: string;
  maintenance: number;
  fuel: number;
  tyres: number;
  wash: number;
  total: number;
  count: number;
}

/** The fuel from the fund by its type — `null` for a receipt that names none. */
export interface FleetCustodyFuelTypeRowDto {
  fuelType: FleetFuelType | null;
  count: number;
  amount: number;
  litres: number;
  /**
   * The companies its receipts name, in `FLEET_FUEL_CARD_COMPANIES` order — the badges «وطنية»,
   * «شل أوت + وطنية». Only the companies actually picked; empty when none of them names one.
   */
  companies: FleetFuelCardCompany[];
}

/** A share of the fund's fuel — its money, its receipts and their litres. */
export interface FleetCustodyFuelShareDto {
  amount: number;
  count: number;
  litres: number;
}

/** One fuel type's part of a company's fuel — `null` for the receipts that name no type. */
export interface FleetCustodyFuelTypeShareDto extends FleetCustodyFuelShareDto {
  fuelType: FleetFuelType | null;
}

/**
 * A share of the fund's fuel with its fuel types under it —
 * «تفاصيل استهلاك الوقود يتقسم اتنين وطنيه لوخدها وشيل اوت لوحدها». The types are in their own
 * order (`FLEET_FUEL_TYPES`), the receipts with no type last; only the types its receipts name, so
 * an empty share has none. Their amounts and counts add up to the share's.
 */
export interface FleetCustodyFuelGroupDto extends FleetCustodyFuelShareDto {
  types: FleetCustodyFuelTypeShareDto[];
}

/** One company's share of the fund's fuel, and its fuel types. */
export interface FleetCustodyFuelCompanyRowDto extends FleetCustodyFuelGroupDto {
  company: FleetFuelCardCompany;
}

/** «سيارة 150 قامت بتفويلتين من العهدة في نفس اليوم»: one car, one day, fuelled more than once. */
export interface FleetCustodyDoubleFuelDto {
  vehicleId: string | null;
  vehicleCode: string | null;
  /** The board's UTC day, `YYYY-MM-DD`. */
  date: string;
  /** How many fuel receipts from the fund that car has that day — two or more. */
  count: number;
}

/** «تنبيهات وتدقيق العهدة» — every figure counted from the rows, nothing estimated. */
export interface FleetCustodyAlertsDto {
  /** Newest day first, then the car's code. */
  doubleFuel: FleetCustodyDoubleFuelDto[];
  /** Receipts from the fund in the set with no photo attached. */
  receiptsWithoutPhoto: number;
  /**
   * Receipts that repeat another one — the same car, day, kind and amount; the extra copies only
   * (three alike are two).
   */
  duplicateReceipts: number;
}

/**
 * «داش بورد … كل حاجة بالتفصيل»: everything about the fund's spend over the board's filters, read
 * by the server over the WHOLE filtered set. The summary's own fields come first and are the very
 * numbers `/summary` answers with for the same filters.
 */
export interface FleetCustodyDashboardDto extends FleetCustodySummaryDto {
  /** The cars the movements fall on. */
  vehicleCount: number;
  /** How many movements of each kind. */
  counts: Record<FleetCustodySource, number>;
  /** «المصدر»: the receipts screen — the fund's one source — with its count and sum. */
  bySource: { ref: FleetCustodyMovementDto['ref']; count: number; amount: number }[];
  /**
   * By the day when the filter spans a month at most (both dates chosen), else by the month — the
   * board's own UTC day. Every stretch in between is there, nothing spent included.
   */
  timeline: { granularity: 'day' | 'month'; buckets: FleetCustodyTimeBucketDto[] };
  /** Every driver, dearest first. */
  drivers: FleetCustodyDriverRowDto[];
  /** Receipts that name no driver. */
  noDriver: { count: number; amount: number };
  /** In the fuel types' own order, the receipts with none last; only the types used. */
  fuelTypes: FleetCustodyFuelTypeRowDto[];
  /** The litres the fuel receipts were priced at. */
  litres: number;
  /** Fuel receipts with no litres (no fuel type, or no price on the day). */
  litresMissing: number;
  /**
   * «10 أيام» — the period's days, both ends kept: from the filter's first day to its last when
   * both dates are chosen, else from the first movement's day to the last's; 0 when nothing moved
   * and no period was chosen (or the chosen one is turned round). «معدل N حركات/يوم» is `count`
   * over it, «متوسط X ج.م/سيارة» is `total` over `vehicleCount`.
   */
  periodDays: number;
  /**
   * «شل أوت / وطنية»: the fund's fuel by the company its receipt names — both companies, in their
   * order, zeros kept — and the receipts that name none («بدون شركة»), never folded into either.
   * Each with its fuel types under it (`types`): the same receipts as `fuelTypes`, cut by company.
   */
  fuelByCompany: { companies: FleetCustodyFuelCompanyRowDto[]; none: FleetCustodyFuelGroupDto };
  alerts: FleetCustodyAlertsDto;
  /**
   * The same filtered receipts by where each stands against the memos — every state, zeros kept,
   * each with its kinds. The three add up to `count` / `total`, and a kind's three to that kind's
   * figure. Over no filter, `replenished` is the fund's Σ «استعاضة» (transferred and legacy),
   * `pending` the memos' `pendingTotal` + the fund's `held.amount` (held money is not back yet —
   * `FLEET_CUSTODY_MEMO_STATE_OF_STATUS`), and `outside` Σ `/memos/outside`.
   */
  memoStates: Record<FleetCustodyMemoState, FleetCustodyMemoStateSpendDto>;
}

/** One memo state's share of the dashboard's spend, with each kind's share inside it. */
export interface FleetCustodyMemoStateSpendDto extends FleetCustodyCountAmountDto {
  /** Every kind, zeros kept. */
  byKind: Record<FleetCustodySource, FleetCustodyCountAmountDto>;
}

// ── Licensing expenses (مصروفات التراخيص) ──────────────────────────────────────
//
// «عاوز اضيف شاشه اسمها مصروفات التراخيص»: the department's memo of what renewing licences
// («تجديد تراخيص») or extending their term («مد مدة») cost — the cars by plate, what was paid by the
// traffic department's card and what in cash, and who signs. One record holds a renewal, an
// extension, or both: «ممكن اعمل مد مده لوحده او تجديد ترخيص لوحده او الاتنين». Nothing in it is
// required — «ومش عاوز اى داتا اجبارى» — beyond saying which of the two it is.

// `FLEET_LICENSE_EXPENSE_PAYMENTS` / `FleetLicenseExpensePaidBySchema` («فيزا» / «نقدي») are
// declared ahead of the catalogs, beside `FLEET_LICENSE_EXPENSE_KINDS`: a `licenseExpenseItem`
// says which of the two pays for it, and the catalog schemas are evaluated at import.

const LicenseExpenseVehicleSchema = z
  .object({
    /** The registry's car, when it is one — `null` for a plate typed by hand. */
    vehicleId: objectId().nullable(),
    plate: z.string().trim().check(utf16Max(40)),
  })
  .strict();

const LicenseExpenseItemSchema = z
  .object({
    /** The `licenseExpenseItem` it was picked from — `null` for one written by hand. */
    itemId: objectId().nullable(),
    label: z.string().trim().check(utf16Max(120)),
    amount: egp().max(100_000_000).nullable(),
    count: zod3Number().check(integer()).min(1).max(10_000),
    paidBy: FleetLicenseExpensePaidBySchema,
    /** «متوافر إيصال» when true, «لا يوجد» when false. */
    receipt: z.boolean(),
  })
  .strict();

const LicenseExpensePartSchema = z
  .object({
    vehicles: z.array(LicenseExpenseVehicleSchema).max(500),
    items: z.array(LicenseExpenseItemSchema).max(500),
  })
  .strict();
export type FleetLicenseExpensePart = z.infer<typeof LicenseExpensePartSchema>;

export const FleetLicenseExpenseSignaturesSchema = z
  .object({
    /** مندوب التراخيص */
    agent: z.string().trim().check(utf16Max(200)),
    /** مدير إدارة الحركة */
    director: z.string().trim().check(utf16Max(200)),
    /** The general manager's block, several lines. */
    generalManager: z.string().trim().check(utf16Max(1000)),
  })
  .strict();
export type FleetLicenseExpenseSignatures = z.infer<typeof FleetLicenseExpenseSignaturesSchema>;

const licenseExpenseBody = {
  /** The memo's date — its title is written from it. */
  date: z.coerce.date(),
  renewal: LicenseExpensePartSchema.nullable(),
  extension: LicenseExpensePartSchema.nullable(),
  signatures: FleetLicenseExpenseSignaturesSchema,
};
const eitherKind = (body: { renewal: unknown; extension: unknown }): boolean =>
  body.renewal !== null || body.extension !== null;

export const CreateFleetLicenseExpenseSchema = z
  .object(licenseExpenseBody)
  .strict()
  .refine(eitherKind, { message: 'a renewal, an extension, or both', path: ['renewal'] });
export type CreateFleetLicenseExpense = z.infer<typeof CreateFleetLicenseExpenseSchema>;

export const UpdateFleetLicenseExpenseSchema = z
  .object({ ...licenseExpenseBody, version: zod3Number().check(integer()).min(0) })
  .strict()
  .refine(eitherKind, { message: 'a renewal, an extension, or both', path: ['renewal'] });
export type UpdateFleetLicenseExpense = z.infer<typeof UpdateFleetLicenseExpenseSchema>;

/**
 * «الحالة» of a licensing memo against the custody fund: still waiting for its «تسوية عهدة», or
 * settled by one. Nothing is stored for `waiting` — a memo no settlement names is waiting.
 */
export const FLEET_LICENSE_EXPENSE_SETTLE_STATUSES = ['waiting', 'settled'] as const;
export const FleetLicenseExpenseSettleStatusSchema = z.enum(FLEET_LICENSE_EXPENSE_SETTLE_STATUSES);
export type FleetLicenseExpenseSettleStatus = z.infer<typeof FleetLicenseExpenseSettleStatusSchema>;

/** The table's filters — shared by the list and its figures, so both read the same rows. */
const licenseExpenseFilters = {
  /** Records carrying any of these cars, in either memo. */
  vehicleCodes: vehicleCodesQuery(),
  /** Records carrying this memo. */
  kind: FleetLicenseExpenseKindSchema.optional(),
  /**
   * With `kind`: that memo is settled, or present and not settled. Without it: `waiting` is a
   * record with any present memo not settled, `settled` a record with any memo settled.
   */
  status: FleetLicenseExpenseSettleStatusSchema.optional(),
  /** The memo's date, from and to, both days included. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};
export const ListFleetLicenseExpensesQuerySchema = PaginationQuerySchema.extend({
  ...licenseExpenseFilters,
  /** The arrows, several columns at once — as on every Fleet board. */
  sort: fleetSortQuery(),
}).strict();
export type ListFleetLicenseExpensesQuery = z.infer<typeof ListFleetLicenseExpensesQuerySchema>;
export const FleetLicenseExpenseSummaryQuerySchema = z.object(licenseExpenseFilters).strict();
export type FleetLicenseExpenseSummaryQuery = z.infer<typeof FleetLicenseExpenseSummaryQuerySchema>;

/**
 * «الإحصائيات» of the licensing-expenses board — over EVERY memo the filters match, never one
 * page: how many, how many cars on them, and what was paid by the card and in cash.
 */
export interface FleetLicenseExpenseTotalsDto {
  /**
   * The memos of the matched records that match `kind` / `status` (a record holding a renewal and
   * an extension is two); cars and money over those memos alone (D05).
   */
  count: number;
  cars: number;
  /** To the piastre. */
  visaTotal: number;
  cashTotal: number;
}

export interface FleetLicenseExpenseVehicleDto {
  vehicleId: string | null;
  /** The registry's code, resolved server-side — `null` for a plate typed by hand. */
  code: string | null;
  plate: string;
}

export interface FleetLicenseExpenseItemDto {
  itemId: string | null;
  label: string;
  amount: number | null;
  count: number;
  paidBy: FleetLicenseExpensePaidBy;
  receipt: boolean;
}

/** The «تسوية عهدة» that settled one memo of a record. */
export interface FleetLicenseExpenseSettlementDto {
  /** The custody operation (`FleetCustodyOperationDto.id`, kind `settle`). */
  operationId: string;
  /** The settlement's day, YYYY-MM-DD. */
  date: string;
}

export interface FleetLicenseExpensePartDto {
  vehicles: FleetLicenseExpenseVehicleDto[];
  items: FleetLicenseExpenseItemDto[];
  /**
   * `null` while the custody fund has not settled this memo («لم تُسوَّ بعد»). A record with any
   * memo settled can no longer be edited or deleted — both of its memos are locked.
   */
  settlement: FleetLicenseExpenseSettlementDto | null;
}

export interface FleetLicenseExpenseDto {
  id: string;
  date: string;
  renewal: FleetLicenseExpensePartDto | null;
  extension: FleetLicenseExpensePartDto | null;
  signatures: FleetLicenseExpenseSignatures;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * «عاوز اعمل نموذج للبيانات اللى فيزا و نقدى ل تجديد التراخيص و مد مدة يعنى 4 حالات»: the lines a
 * new memo starts with, for each of the four — renewal by card, renewal in cash, extension by card,
 * extension in cash. How a line was paid is the group it sits in, so a line carries no `paidBy`.
 */
const LicenseExpenseTemplateLineSchema = z
  .object({
    itemId: objectId().nullable(),
    label: z.string().trim().check(utf16Max(120)),
    amount: egp().max(100_000_000).nullable(),
    count: zod3Number().check(integer()).min(1).max(10_000),
    receipt: z.boolean(),
  })
  .strict();
export type FleetLicenseExpenseTemplateLine = z.infer<typeof LicenseExpenseTemplateLineSchema>;

const LicenseExpenseTemplateGroupsSchema = z
  .object({
    visa: z.array(LicenseExpenseTemplateLineSchema).max(200),
    cash: z.array(LicenseExpenseTemplateLineSchema).max(200),
  })
  .strict();

export const FleetLicenseExpenseTemplatesSchema = z
  .object({
    renewal: LicenseExpenseTemplateGroupsSchema,
    extension: LicenseExpenseTemplateGroupsSchema,
  })
  .strict();
export type FleetLicenseExpenseTemplates = z.infer<typeof FleetLicenseExpenseTemplatesSchema>;

/** «تتظبط مرة في الإعداد وتتعدل في كل مذكرة»: the names every new memo starts with. */
export interface FleetLicenseExpenseSettingsDto {
  signatures: FleetLicenseExpenseSignatures;
  /** The four templates; each empty until somebody saves one. */
  templates: FleetLicenseExpenseTemplates;
  /** `null` before anybody saved the set-up — the defaults are then the department's own. */
  version: number | null;
}

export const SaveFleetLicenseExpenseSettingsSchema = z
  .object({
    signatures: FleetLicenseExpenseSignaturesSchema,
    /** Left out, the saved templates stay as they are. */
    templates: FleetLicenseExpenseTemplatesSchema.optional(),
    version: zod3Number().check(integer()).min(0).optional(),
  })
  .strict();
export type SaveFleetLicenseExpenseSettings = z.infer<typeof SaveFleetLicenseExpenseSettingsSchema>;

// ── Custody memos (المذكرات), the fund's operations (سجل العهدة) and their papers ──────────────
//
// «المذكرات» group the custody receipts into the department's memos — one kind each (كاوتش، وقود،
// صيانة، غسيل), numbered, printed on his own Excel papers. «استعاضة عهدة» brings a set of memos
// back into the fund, «تسوية عهدة» takes the licensing memos out of it, «شحن العهدة» charges it;
// each prints his Word letter. «سجل العهدة» is the fund's running ledger over all of it.
//
// DAYS. Every `date`, `from`, `to`, `dateTo` and `replenishedAt` below is a calendar day written
// `YYYY-MM-DD` (the UTC ISO string sliced to 10) — NEVER a full ISO timestamp: the papers split
// them on '-'. Only `createdAt` / `updatedAt` are full ISO strings.
//
// Nothing here is required beyond what the arithmetic needs: a memo needs its kind and one
// receipt, a charge its amount, a replenishment one memo, a settlement one licensing memo.

const custodyText = (max: number) => z.string().trim().check(utf16Max(max)).default('');
const custodyFromTo = (
  value: { from?: Date | null | undefined; to?: Date | null | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (value.from != null && value.to != null && value.from.getTime() > value.to.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'from must not be after to',
    });
  }
};

/**
 * ONE cap for a memo's size: the lines one memo may hold, the waiting receipts the editor is sent
 * (`FleetCustodyMemoCandidatesDto.truncated` beyond it), and what the editor's «تحديد الكل» may
 * tick. One number, so a memo the editor lets you build is always one the API accepts.
 */
export const FLEET_CUSTODY_MEMO_MAX_LINES = 3000;

// Papers and their signatures («إعداد المذكرات»)

/** His three Word letters. */
export const FLEET_CUSTODY_LETTERS = ['replenish', 'settle', 'charge'] as const;
export const FleetCustodyLetterSchema = z.enum(FLEET_CUSTODY_LETTERS);
export type FleetCustodyLetter = z.infer<typeof FleetCustodyLetterSchema>;
/** «إعداد المذكرات» order — the sample's: كاوتش، وقود، صيانة، غسيل، then the three letters. */
export const FLEET_CUSTODY_PAPERS = [
  'tyres',
  'fuel',
  'maintenance',
  'wash',
  'replenish',
  'settle',
  'charge',
] as const;
export const FleetCustodyPaperSchema = z.enum(FLEET_CUSTODY_PAPERS);
export type FleetCustodyPaper = z.infer<typeof FleetCustodyPaperSchema>;
/** المُعِدّ، مدير إدارة الحركة، مدير الإدارة المالية، المدير العام. */
export const FLEET_CUSTODY_SIGN_ROLES = ['preparer', 'director', 'finance', 'endorser'] as const;
export const FleetCustodySignRoleSchema = z.enum(FLEET_CUSTODY_SIGN_ROLES);
export type FleetCustodySignRole = z.infer<typeof FleetCustodySignRoleSchema>;
const MEMO_SIGN_ROLES = ['preparer', 'director', 'endorser'] as const;
const LETTER_SIGN_ROLES = ['director', 'finance', 'endorser'] as const;
/**
 * Each paper's signature blocks, in print order: a memo's preparer · director · endorser, a
 * letter's director · finance · endorser.
 */
export const FLEET_CUSTODY_PAPER_ROLES: Readonly<
  Record<FleetCustodyPaper, readonly FleetCustodySignRole[]>
> = {
  tyres: MEMO_SIGN_ROLES,
  fuel: MEMO_SIGN_ROLES,
  maintenance: MEMO_SIGN_ROLES,
  wash: MEMO_SIGN_ROLES,
  replenish: LETTER_SIGN_ROLES,
  settle: LETTER_SIGN_ROLES,
  charge: LETTER_SIGN_ROLES,
};
/** A memo paper (one of the four Excel memos) — the rest are the letters. */
export const isFleetCustodyMemoPaper = (paper: FleetCustodyPaper): paper is FleetCustodySource =>
  (FLEET_CUSTODY_SOURCES as readonly string[]).includes(paper);

export const FleetCustodySignBlockSchema = z
  .object({
    role: FleetCustodySignRoleSchema,
    /** The office — «مشرف الصيانه». Trims the ENDS only: his inner double spaces are kept. */
    office: z.string().trim().check(utf16Max(200)),
    /** The name exactly as it prints — «النقيب / هشام ناجي عطا». */
    name: z.string().trim().check(utf16Max(300)),
    /** Printed on this paper? The settle letter leaves the general manager off. */
    on: z.boolean(),
  })
  .strict();
export type FleetCustodySignBlock = z.infer<typeof FleetCustodySignBlockSchema>;
export const FleetCustodyPaperSignaturesSchema = z
  .object({
    blocks: z.array(FleetCustodySignBlockSchema).min(1).max(4),
    /** The memos' underlined review line over the endorser; '' on fuel and the letters. */
    note: z.string().trim().check(utf16Max(300)),
  })
  .strict();
export type FleetCustodyPaperSignatures = z.infer<typeof FleetCustodyPaperSignaturesSchema>;
const paperSignaturesFor = (paper: FleetCustodyPaper) =>
  FleetCustodyPaperSignaturesSchema.superRefine((value, ctx) => {
    const want = FLEET_CUSTODY_PAPER_ROLES[paper];
    if (
      value.blocks.length !== want.length ||
      value.blocks.some((block, i) => block.role !== want[i])
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['blocks'],
        message: `roles must be ${want.join(',')}`,
      });
    }
    if (isFleetCustodyMemoPaper(paper)) {
      value.blocks.forEach((block, i) => {
        if ((block.role === 'preparer' || block.role === 'director') && !block.on) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['blocks', i, 'on'],
            message: 'always printed on a memo',
          });
        }
      });
    }
  });
export const FleetCustodyPaperSetSchema = z
  .object({
    tyres: paperSignaturesFor('tyres'),
    fuel: paperSignaturesFor('fuel'),
    maintenance: paperSignaturesFor('maintenance'),
    wash: paperSignaturesFor('wash'),
    replenish: paperSignaturesFor('replenish'),
    settle: paperSignaturesFor('settle'),
    charge: paperSignaturesFor('charge'),
  })
  .strict();
export type FleetCustodyPaperSet = z.infer<typeof FleetCustodyPaperSetSchema>;
export interface FleetCustodyPaperSettingsDto {
  papers: FleetCustodyPaperSet;
  /** `null` before anybody saved: the papers are the code's defaults (offices, blank names). */
  version: number | null;
}
export const SaveFleetCustodyPaperSettingsSchema = z
  .object({
    papers: FleetCustodyPaperSetSchema,
    version: zod3Number().check(integer()).min(0).optional(),
  })
  .strict();
export type SaveFleetCustodyPaperSettings = z.infer<typeof SaveFleetCustodyPaperSettingsSchema>;

// Memos

/**
 * «لم تُستعَض بعد» / «في انتظار التحويل» / «تمت الاستعاضة» — in the filter's order. `held`: taken by
 * a replenishment whose transfer is not confirmed yet.
 */
export const FLEET_CUSTODY_MEMO_STATUSES = ['pending', 'held', 'replenished'] as const;
export const FleetCustodyMemoStatusSchema = z.enum(FLEET_CUSTODY_MEMO_STATUSES);
export type FleetCustodyMemoStatus = z.infer<typeof FleetCustodyMemoStatusSchema>;
/**
 * Where a custody receipt stands against the memos — the dashboard's split of the spend: on a
 * replenished memo («تمت الاستعاضة»), on a memo still waiting («في مذكرات لم تُستعَض»), on no live
 * memo («خارج المذكرات»). In this order.
 */
export const FLEET_CUSTODY_MEMO_STATES = ['replenished', 'pending', 'outside'] as const;
export const FleetCustodyMemoStateSchema = z.enum(FLEET_CUSTODY_MEMO_STATES);
export type FleetCustodyMemoState = z.infer<typeof FleetCustodyMemoStateSchema>;
/**
 * Where a memo of each status puts its receipts in the dashboard's split: a held memo's money is
 * not back in the fund yet, so it counts as still waiting.
 */
export const FLEET_CUSTODY_MEMO_STATE_OF_STATUS: Record<
  FleetCustodyMemoStatus,
  FleetCustodyMemoState
> = { pending: 'pending', held: 'pending', replenished: 'replenished' };

/** One receipt on a memo, with the cells his paper of that kind writes by hand. */
export const FleetCustodyMemoLineSchema = z
  .object({
    receiptId: objectId(),
    /** «المأمورية» — fuel only. */
    mission: custodyText(120),
    /** «البيان» — maintenance only. */
    statement: custodyText(500),
    /** «ملاحظات» — fuel and maintenance. */
    note: custodyText(300),
  })
  .strict();
export type FleetCustodyMemoLineInput = z.input<typeof FleetCustodyMemoLineSchema>;
export type FleetCustodyMemoLine = z.infer<typeof FleetCustodyMemoLineSchema>;

const custodyMemoBody = {
  /** The memo's kind — one custody kind. */
  kind: FleetCustodySourceSchema,
  /** «اسم المذكرة» — free text, optional, shown in the app only and NEVER printed. */
  name: custodyText(120),
  /** «تاريخ المذكرة». Create: absent is today (UTC day). Update: absent keeps the stored one. */
  date: z.coerce.date().optional(),
  /** The period. Absent or null: from its first line's day (and recomputed on update). */
  from: z.coerce.date().nullish(),
  /** Absent or null: its last line's day (and recomputed on update). */
  to: z.coerce.date().nullish(),
  lines: z.array(FleetCustodyMemoLineSchema).min(1).max(FLEET_CUSTODY_MEMO_MAX_LINES),
};
const custodyMemoRules = (
  value: {
    kind: FleetCustodySource;
    from?: Date | null | undefined;
    to?: Date | null | undefined;
    lines: FleetCustodyMemoLine[];
  },
  ctx: z.RefinementCtx,
): void => {
  const seen = new Set<string>();
  value.lines.forEach((line, i) => {
    // A unique multikey index does not refuse the same receipt twice inside ONE memo, so this does.
    const id = line.receiptId.toLowerCase();
    if (seen.has(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines', i, 'receiptId'],
        message: 'a receipt appears once in a memo',
      });
    }
    seen.add(id);
    if (line.mission !== '' && value.kind !== 'fuel') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines', i, 'mission'],
        message: 'mission is for fuel memos',
      });
    }
    if (line.statement !== '' && value.kind !== 'maintenance') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines', i, 'statement'],
        message: 'statement is for maintenance memos',
      });
    }
    if (line.note !== '' && value.kind !== 'fuel' && value.kind !== 'maintenance') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines', i, 'note'],
        message: 'note is for fuel and maintenance memos',
      });
    }
  });
  custodyFromTo(value, ctx);
};
export const CreateFleetCustodyMemoSchema = z
  .object(custodyMemoBody)
  .strict()
  .superRefine(custodyMemoRules);
export type CreateFleetCustodyMemo = z.infer<typeof CreateFleetCustodyMemoSchema>;
/**
 * The whole memo again. `kind` must equal the memo's own — the service refuses a change (422).
 * `date` absent keeps the stored day; `from` / `to` absent or null are recomputed from the lines.
 */
export const UpdateFleetCustodyMemoSchema = z
  .object({ ...custodyMemoBody, version: zod3Number().check(integer()).min(0) })
  .strict()
  .superRefine(custodyMemoRules);
export type UpdateFleetCustodyMemo = z.infer<typeof UpdateFleetCustodyMemoSchema>;

const custodyMemoFilters = {
  kind: listQuery(FleetCustodySourceSchema),
  status: FleetCustodyMemoStatusSchema.optional(),
  /** Period overlap: the memo's `to` on or after `from` … */
  from: z.coerce.date().optional(),
  /** … and its `from` on or before `to` (the whole day). */
  to: z.coerce.date().optional(),
};
export const ListFleetCustodyMemosQuerySchema = PaginationQuerySchema.extend({
  ...custodyMemoFilters,
  /** `no`, `date`, `createdAt`; default `no:desc`. */
  sort: fleetSortQuery(),
}).strict();
export type ListFleetCustodyMemosQuery = z.infer<typeof ListFleetCustodyMemosQuerySchema>;
export const FleetCustodyMemoSummaryQuerySchema = z.object(custodyMemoFilters).strict();
export type FleetCustodyMemoSummaryQuery = z.infer<typeof FleetCustodyMemoSummaryQuerySchema>;
export const FleetCustodyMemoCandidatesQuerySchema = z
  .object({
    kind: FleetCustodySourceSchema,
    /** The memo being edited: its own lines come back too (`inThisMemo`). */
    memoId: objectId().optional(),
  })
  .strict();
export type FleetCustodyMemoCandidatesQuery = z.infer<typeof FleetCustodyMemoCandidatesQuerySchema>;

export interface FleetCustodyMemoRowDto {
  id: string;
  no: number;
  kind: FleetCustodySource;
  /** '' when saved without a name — the app then says «مذكرة <النوع> رقم N». Never printed. */
  name: string;
  /** YYYY-MM-DD, all three. */
  date: string;
  from: string;
  to: string;
  /** Live from its receipts. */
  receipts: number;
  /** Live from its receipts, to the piastre. */
  total: number;
  /**
   * The «استعاضة عهدة» that took it; `null` while pending. `held` while its transfer is not
   * confirmed. `date` (YYYY-MM-DD) is the letter day while held, the transfer day once transferred
   * (a legacy replenishment's letter day).
   */
  replenishment: { id: string; date: string; held: boolean } | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface FleetCustodyMemoLineDto {
  receiptId: string;
  /** The receipt's day, YYYY-MM-DD. */
  date: string;
  vehicleId: string;
  vehicleCode: string | null;
  driverEmployeeId: string | null;
  driverName: string | null;
  amount: number;
  fuelType: FleetFuelType | null;
  litres: number | null;
  mission: string;
  statement: string;
  note: string;
}
export interface FleetCustodyMemoDto extends FleetCustodyMemoRowDto {
  /** Receipt day ascending, then the receipt's `createdAt`. */
  lines: FleetCustodyMemoLineDto[];
  /** The signatures it prints with — taken when it was created, never refreshed. */
  signatures: FleetCustodyPaperSignatures;
}
export interface FleetCustodyMemoTotalsDto {
  count: number;
  receipts: number;
  total: number;
}
/**
 * How many whole UTC days a custody receipt may wait in no memo before the dashboard calls it late
 * («لم يدخل أي مذكرة منذ أكثر من 30 يومًا»): one dated before the UTC start of today less this many
 * days. The owner's figure.
 */
export const FLEET_CUSTODY_STALE_DAYS = 30;
/**
 * «إيصالات لم تدخل أي مذكرة بعد» — one per custody kind, in `FLEET_CUSTODY_SOURCES` order, zeros
 * kept.
 */
export interface FleetCustodyOutsideKindDto {
  kind: FleetCustodySource;
  count: number;
  total: number;
  /** The oldest of those receipts' day, YYYY-MM-DD; `null` when there are none. */
  oldest: string | null;
  /**
   * The ones among them older than `FLEET_CUSTODY_STALE_DAYS` — dated before the UTC start of
   * today less that many days — and what they add up to, to the piastre. Zeros when none.
   */
  stale: { count: number; total: number };
}
export interface FleetCustodyMemoCandidateDto {
  id: string;
  /** The receipt's day, YYYY-MM-DD. */
  date: string;
  vehicleId: string;
  vehicleCode: string | null;
  driverEmployeeId: string | null;
  driverName: string | null;
  amount: number;
  fuelType: FleetFuelType | null;
  litres: number | null;
  company: FleetFuelCardCompany | null;
  /** Fuel only. */
  suggestedMission: string | null;
  /** On an edit: already a line of `memoId`. */
  inThisMemo: boolean;
}
export interface FleetCustodyMemoCandidatesDto {
  /** The «رقم N» preview — may change if somebody saves first. */
  nextNo: number;
  /** Day ascending, then `createdAt`; at most `FLEET_CUSTODY_MEMO_MAX_LINES`. */
  receipts: FleetCustodyMemoCandidateDto[];
  missionOptions: string[];
  /** More than `FLEET_CUSTODY_MEMO_MAX_LINES` were waiting; only the oldest came back. */
  truncated: boolean;
}

// Fund operations

export const FLEET_CUSTODY_OPERATION_KINDS = ['charge', 'replenish', 'settle'] as const;
export const FleetCustodyOperationKindSchema = z.enum(FLEET_CUSTODY_OPERATION_KINDS);
export type FleetCustodyOperationKind = z.infer<typeof FleetCustodyOperationKindSchema>;
/**
 * A replenishment is `held` until «تأكيد التحويل» makes it `done` — or it is `cancelled`, and its
 * memos are free again. A charge and a settlement are always `done`; so is a stored operation
 * that predates the statuses.
 */
export const FLEET_CUSTODY_OPERATION_STATUSES = ['held', 'done', 'cancelled'] as const;
export const FleetCustodyOperationStatusSchema = z.enum(FLEET_CUSTODY_OPERATION_STATUSES);
export type FleetCustodyOperationStatus = z.infer<typeof FleetCustodyOperationStatusSchema>;
/** «تأكيد التحويل» — only the day is required. */
export const ConfirmFleetCustodyTransferSchema = z
  .object({ date: z.coerce.date(), reference: custodyText(120), note: custodyText(500) })
  .strict();
export type ConfirmFleetCustodyTransfer = z.infer<typeof ConfirmFleetCustodyTransferSchema>;
/** «إلغاء الاستعاضة المعلّقة» — nothing required. */
export const CancelFleetCustodyReplenishmentSchema = z
  .object({ reason: custodyText(500) })
  .strict();
export type CancelFleetCustodyReplenishment = z.infer<typeof CancelFleetCustodyReplenishmentSchema>;
/**
 * «حذف العملية» — a charge, a replenishment (transferred, legacy, held or cancelled) or a
 * settlement. A SOFT delete: the operation leaves the ledger and the fund's figures and lives on in
 * «العمليات المحذوفة»; the memos a replenishment took and the licensing parts a settlement settled
 * are free again. The reason is optional; `version` is the operation's version as the dialog read
 * it, so a delete never lands on an operation somebody changed in between.
 */
export const DeleteFleetCustodyOperationSchema = z
  .object({ reason: custodyText(500), version: zod3Number().check(integer()).min(0) })
  .strict();
export type DeleteFleetCustodyOperation = z.infer<typeof DeleteFleetCustodyOperationSchema>;
/** A deleted operation's deletion — who, when, why, and what it did to the fund. */
export interface FleetCustodyDeletionDto {
  /** '' when none was given. */
  reason: string;
  byName: string | null;
  /** Full ISO — the instant of the delete. */
  at: string;
  /** «إجمالي العهدة» just before the delete. */
  fundBefore: number;
  /** … and just after it — equal to `fundBefore` for a held or a cancelled replenishment. */
  fundAfter: number;
}
/**
 * GET /fleet/custody/fund/deleted — «العمليات المحذوفة». `from`/`to` are Cairo days of the
 * delete (`deletion.at`), not of the operation.
 */
export const ListFleetCustodyDeletedQuerySchema = PaginationQuerySchema.extend({
  kind: listQuery(FleetCustodyOperationKindSchema),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** `deletedAt:desc` (default) or `deletedAt:asc` only. */
  sort: fleetSortQuery(),
}).strict();
export type ListFleetCustodyDeletedQuery = z.infer<typeof ListFleetCustodyDeletedQuerySchema>;
/** A held replenishment's confirmed transfer. */
export interface FleetCustodyTransferDto {
  /** YYYY-MM-DD — the day the money entered the fund. */
  date: string;
  /** '' when none. */
  reference: string;
  note: string;
  byName: string | null;
  /** Full ISO — when it was confirmed. */
  at: string;
}
/** A held replenishment's cancellation. */
export interface FleetCustodyCancellationDto {
  /** '' when none was given. */
  reason: string;
  byName: string | null;
  /** Full ISO. */
  at: string;
}
/** The ledger's rows: the three operations, and the receipts the fund paid («صرف»). */
export const FLEET_CUSTODY_LEDGER_OPS = ['charge', 'replenish', 'settle', 'spend'] as const;
export const FleetCustodyLedgerOpSchema = z.enum(FLEET_CUSTODY_LEDGER_OPS);
export type FleetCustodyLedgerOp = z.infer<typeof FleetCustodyLedgerOpSchema>;

/** A letter's date (absent: today) and the period it names (optional). */
const letterHead = {
  date: z.coerce.date().optional(),
  from: z.coerce.date().nullish(),
  to: z.coerce.date().nullish(),
};
export const CreateFleetCustodyChargeSchema = z
  .object({
    date: z.coerce.date().optional(),
    /** The only required figure. To the piastre. */
    amount: egp()
      .positive()
      .max(1_000_000_000)
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
        message: 'At most two decimal places',
      }),
    /** «وذلك نظير …» — the service stores it without a leading «نظير». */
    reason: custodyText(500),
  })
  .strict();
export type CreateFleetCustodyCharge = z.infer<typeof CreateFleetCustodyChargeSchema>;
export const CreateFleetCustodyReplenishmentSchema = z
  .object({ ...letterHead, memoIds: z.array(objectId()).min(1).max(500) })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.memoIds.forEach((memoId, i) => {
      const id = memoId.toLowerCase();
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['memoIds', i],
          message: 'a memo is listed twice',
        });
      }
      seen.add(id);
    });
    custodyFromTo(value, ctx);
  });
export type CreateFleetCustodyReplenishment = z.infer<typeof CreateFleetCustodyReplenishmentSchema>;
export const CreateFleetCustodySettlementSchema = z
  .object({
    ...letterHead,
    parts: z
      .array(z.object({ expenseId: objectId(), part: FleetLicenseExpenseKindSchema }).strict())
      .min(1)
      .max(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.parts.forEach((part, i) => {
      const key = `${part.expenseId.toLowerCase()}:${part.part}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['parts', i],
          message: 'a licensing memo is listed twice',
        });
      }
      seen.add(key);
    });
    custodyFromTo(value, ctx);
  });
export type CreateFleetCustodySettlement = z.infer<typeof CreateFleetCustodySettlementSchema>;

/** A memo as its replenishment recorded it. */
export interface FleetCustodyReplenishedMemoDto {
  memoId: string;
  no: number;
  kind: FleetCustodySource;
  name: string;
  /** YYYY-MM-DD, both. */
  from: string;
  to: string;
  receipts: number;
  amount: number;
}
/** A licensing memo as its settlement recorded it. */
export interface FleetCustodySettledPartDto {
  expenseId: string;
  part: FleetLicenseExpenseKind;
  /** The licensing record's day, YYYY-MM-DD. */
  date: string;
  cars: number;
  codes: string[];
  visaTotal: number;
  cashTotal: number;
  amount: number;
}
export interface FleetCustodyOperationDto {
  id: string;
  kind: FleetCustodyOperationKind;
  /** Only a replenishment is ever `held` or `cancelled`. */
  status: FleetCustodyOperationStatus;
  /** A transferred replenishment's transfer; `null` on the rest (a legacy one included). */
  transfer: FleetCustodyTransferDto | null;
  /** A cancelled replenishment's cancellation; `null` on the rest. */
  cancellation: FleetCustodyCancellationDto | null;
  /** YYYY-MM-DD, all three; the period is `null` when none was given. */
  date: string;
  from: string | null;
  to: string | null;
  /** Positive, as entered or summed; the sign is the kind's. */
  amount: number;
  /** A charge's «وذلك نظير» (without «نظير»); '' on the rest. */
  reason: string;
  /** A replenishment's memos, by `no`; empty on the rest. */
  memos: FleetCustodyReplenishedMemoDto[];
  /** A settlement's licensing memos — day ascending, renewal first; empty on the rest. */
  parts: FleetCustodySettledPartDto[];
  /** «إجمالي العهدة» just before it. */
  fundBefore: number;
  /** Σ «شحن العهدة» at the time (this charge excluded). */
  chargedTotal: number;
  /**
   * The letter's bracket figure, kept so a reprint never changes: a replenishment's «عهده اداره
   * الحركه ( X )» is `chargedTotal`, a settlement's «من العهده ( X )» is `fundBefore`; `null` on a
   * charge.
   */
  letterFigure: number | null;
  /** The signatures it prints with — taken when it was recorded, never refreshed. */
  signatures: FleetCustodyPaperSignatures;
  /** Its place in the fund, from the ledger's fold — on `GET :id` and the create answer. */
  ledger: { before: number; after: number } | null;
  /** A deleted operation's deletion («العمليات المحذوفة»); `null` on a live one. */
  deletion: FleetCustodyDeletionDto | null;
  /** Who recorded it («سجّلها»); `null` when unknown. */
  createdByName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// The ledger («سجل العهدة») and the fund's figures

const custodyLedgerFilters = {
  op: listQuery(FleetCustodyLedgerOpSchema),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};
export const ListFleetCustodyLedgerQuerySchema = PaginationQuerySchema.extend({
  ...custodyLedgerFilters,
  /** `date:asc` or `date:desc` only; default `date:desc`. */
  sort: fleetSortQuery(),
}).strict();
export type ListFleetCustodyLedgerQuery = z.infer<typeof ListFleetCustodyLedgerQuerySchema>;
export const FleetCustodyLedgerSummaryQuerySchema = z.object(custodyLedgerFilters).strict();
export type FleetCustodyLedgerSummaryQuery = z.infer<typeof FleetCustodyLedgerSummaryQuerySchema>;
/** One kind's receipts in a «صرف» row; `outside` = how many of them are in no memo. */
export interface FleetCustodyKindSpendDto {
  count: number;
  amount: number;
  outside: number;
}
export interface FleetCustodyLedgerRowDto {
  /** The operation's id, or `spend:<from>:<to>`. */
  id: string;
  op: FleetCustodyLedgerOp;
  /** The operation's status; `'done'` on a «صرف» row. */
  status: FleetCustodyOperationStatus;
  /**
   * YYYY-MM-DD; a «صرف» row runs from `date` to `dateTo` (its first and last day). A transferred
   * replenishment sits on its transfer day; a held or cancelled one on its letter day.
   */
  date: string;
  dateTo: string | null;
  /** The letter's day — set only on a transferred replenishment, whose `date` is the transfer day. */
  letterDate: string | null;
  /**
   * Signed: a charge and a replenishment +, a settlement and spending −. On a held or cancelled
   * row it is what the row would add — it adds nothing.
   */
  amount: number;
  /**
   * The running «إجمالي العهدة» over the WHOLE history, whatever the filters. `before === after`
   * on a held or cancelled row.
   */
  before: number;
  after: number;
  /** The last row of the whole history («الآن»). */
  latest: boolean;
  /** A charge's reason; `null` on the rest. */
  reason: string | null;
  /** The letter's period, YYYY-MM-DD; `null` when none. */
  from: string | null;
  to: string | null;
  /** A replenishment's memos. */
  memos: { count: number; kinds: FleetCustodySource[] } | null;
  /** A settlement's licensing memos, per kind. */
  licence: Record<FleetLicenseExpenseKind, { count: number; cars: number }> | null;
  /** A «صرف» row's receipts. */
  receipts: number | null;
  byKind: Record<FleetCustodySource, FleetCustodyKindSpendDto> | null;
  memoNos: number[] | null;
  /** A transferred replenishment's transfer; `null` on the rest. */
  transfer: FleetCustodyTransferDto | null;
  /** A cancelled replenishment's cancellation; `null` on the rest. */
  cancellation: FleetCustodyCancellationDto | null;
}
export interface FleetCustodyLedgerTotalsDto {
  operations: number;
  spendLines: number;
}
export interface FleetCustodyCountAmountDto {
  count: number;
  amount: number;
}
export interface FleetCustodyFundSummaryDto {
  /** «إجمالي العهدة» — may be negative. */
  fundTotal: number;
  charged: FleetCustodyCountAmountDto;
  /** `count` = receipts. */
  spent: FleetCustodyCountAmountDto;
  /** Transferred replenishments, and legacy ones — what came back into the fund. */
  replenished: FleetCustodyCountAmountDto & { memos: number };
  /** Replenishments waiting for their transfer — not in `fundTotal`. */
  held: FleetCustodyCountAmountDto & {
    memos: number;
    receipts: number;
    /**
     * Each of them («استعاضة معلّقة»), the oldest letter first: `length` = `count`, Σ `amount` =
     * `amount`, Σ `receipts` = `receipts`, Σ `memos.length` = `memos`.
     */
    letters: FleetCustodyHeldLetterDto[];
  };
  /** Cancelled replenishments — never in `fundTotal`. */
  cancelled: FleetCustodyCountAmountDto;
  settled: FleetCustodyCountAmountDto & { parts: number };
  /**
   * `charged.count + replenished.count + held.count + cancelled.count + settled.count` — the
   * ledger's operation rows.
   */
  operations: number;
  /** `pending` / `pendingTotal`: the memos no replenishment has taken — held ones are in `held`. */
  memos: { count: number; pending: number; pendingTotal: number };
  outside: FleetCustodyOutsideKindDto[];
  /** Operations in «العمليات المحذوفة» — the toolbar pill. */
  deleted: { count: number };
}
/** One replenishment waiting for its transfer, with the memos it took. */
export interface FleetCustodyHeldLetterDto {
  /** The operation's id («فتح» → the custody register at that operation). */
  id: string;
  /** The letter's day, YYYY-MM-DD («في انتظار التحويل منذ …»). */
  date: string;
  /** The letter's period, YYYY-MM-DD; `null` when none was written. */
  from: string | null;
  to: string | null;
  /** The operation's own amount, to the piastre. */
  amount: number;
  /** Σ of its memos' live receipts. */
  receipts: number;
  /** Its memos, `no` ascending — each as the memos list gives it (live receipts and total). */
  memos: Pick<
    FleetCustodyMemoRowDto,
    'id' | 'no' | 'kind' | 'name' | 'date' | 'receipts' | 'total'
  >[];
}
export interface FleetCustodyReplenishCandidatesDto {
  /** The memos no replenishment has taken yet (neither held nor transferred), oldest `no` first. */
  memos: FleetCustodyMemoRowDto[];
  outside: FleetCustodyOutsideKindDto[];
  fundTotal: number;
  chargedTotal: number;
}
export interface FleetCustodySettleCandidateDto {
  expenseId: string;
  part: FleetLicenseExpenseKind;
  /** The licensing record's day, YYYY-MM-DD. */
  date: string;
  cars: number;
  codes: string[];
  visaTotal: number;
  cashTotal: number;
  total: number;
  /** The whole record, so the eye preview needs no licensing grant. */
  expense: FleetLicenseExpenseDto;
}
export interface FleetCustodySettleCandidatesDto {
  /** The licensing memos not settled yet — day ascending, renewal before extension. */
  parts: FleetCustodySettleCandidateDto[];
  fundTotal: number;
}
