// «عهدة السلاح» — the company's weapons and who is holding each one (SEC-7).
//
// NOT A LICENCE, AND THAT IS THE WHOLE DISTINCTION. `security-weapon-license.ts` answers «is this
// MAN licensed to carry a weapon?»; this file answers «where is this WEAPON?». The owner's two
// sheets are different documents and key on different things: the licence sheet keys on a person,
// «كشف بالقادة المخصص لهم السلاح» keys on «رقم السلاح». A register that merged them would have to
// invent an answer for a weapon in the safe that nobody holds, and for a licensed guard who has
// been handed nothing.
//
// THE SERIAL IS THE IDENTITY. It is unique across the company and never changes; the model and the
// holder both may. The owner's sheet proves the key is sound — 38 weapons, 38 distinct serials,
// not one repeat — so the collection carries a unique index rather than hoping.
//
// CUSTODY IS A HISTORY, NOT A FIELD. A weapon moves between people over years, and «who has it»
// is only the latest answer. So each handover is its own entry with the day it happened, and the
// CURRENT holder is DERIVED — the one entry with no return. A stored `holderId` would be a second
// place for the truth to live, and the one that silently stops agreeing with the history beside
// it. The same reasoning ADR-025 applies to sweeps and `security-professional-licence.ts` applies
// to «منتهية»: a state that something has to run to keep true is a state that is wrong between
// runs.
import { z } from 'zod';
import { integer, utf16Max, utf16Min, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, listQuery, objectId } from '../common/index.js';
import { isYmd } from '../common/cairo-date.js';

const ymd = () => z.string().refine(isYmd, { message: "must be a real 'YYYY-MM-DD' date" });

/**
 * Whether the weapon is out with somebody or lying in the company's safe.
 *
 * DERIVED on read, never stored (see the header). `held` is «في العهدة», `free` «في الخزينة».
 */
export const WEAPON_CUSTODY_STATES = ['held', 'free'] as const;
export const WeaponCustodyStateSchema = z.enum(WEAPON_CUSTODY_STATES);
export type WeaponCustodyState = z.infer<typeof WeaponCustodyStateSchema>;

/**
 * «البيان» — what the weapon IS, as the armourer writes it («مسدس حلوان 9 مم طرز 910»).
 *
 * FREE TEXT, deliberately. The owner's sheet holds two models today and the next purchase will
 * hold a third; a fixed list would mean a weapon the company owns cannot be entered until
 * somebody ships code. The register folds the values it finds into its filter instead, the same
 * way SEC-1b's filters offer only what the data holds.
 */
const model = z.string().trim().check(utf16Min(2)).check(utf16Max(120));

/**
 * «رقم السلاح». Trimmed and compared exactly — a serial is stamped on the frame, so a register
 * that normalised it would merge two weapons the armourer can tell apart by looking.
 */
const serial = z.string().trim().min(1).check(utf16Max(60));

export const CreateSecurityWeaponSchema = z
  .object({
    serial,
    model,
    /** Where the weapon lives. Null while it has not been assigned to a branch. */
    branchId: objectId().nullish(),
    notes: z.string().trim().check(utf16Max(500)).nullish(),
  })
  .strict();
export type CreateSecurityWeapon = z.infer<typeof CreateSecurityWeaponSchema>;

/**
 * The SERIAL IS NOT HERE. Correcting one is not an edit of this weapon, it is the statement that
 * this row was always a different weapon — and the licences, handovers and reports already hanging
 * off it would silently follow the new number. A mistyped serial is deleted and re-entered.
 */
export const UpdateSecurityWeaponSchema = z
  .object({
    model: model.optional(),
    branchId: objectId().nullish(),
    notes: z.string().trim().check(utf16Max(500)).nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateSecurityWeapon = z.infer<typeof UpdateSecurityWeaponSchema>;

/**
 * Handing the weapon to somebody. `at` is the day it happened, not the day it was typed: the
 * owner's own sheet is dated 2021 and was entered in 2026, and a register that stamped «today»
 * would turn a five-year-old handover into this morning's.
 */
export const HandOverSecurityWeaponSchema = z
  .object({
    employeeId: objectId(),
    at: ymd(),
    note: z.string().trim().check(utf16Max(500)).nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type HandOverSecurityWeapon = z.infer<typeof HandOverSecurityWeaponSchema>;

/** Taking it back into the safe. Closes the open handover; the entry stays in the history. */
export const ReturnSecurityWeaponSchema = z
  .object({
    at: ymd(),
    note: z.string().trim().check(utf16Max(500)).nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type ReturnSecurityWeapon = z.infer<typeof ReturnSecurityWeaponSchema>;

export const ListSecurityWeaponsQuerySchema = PaginationQuerySchema.extend({
  /**
   * The SERIAL, as typed — partial, from anywhere in it. Not the holder's name: the name lives in
   * HR, and matching it here would mean either paging the directory first or keeping a copy that
   * goes stale, exactly as `security-weapon-license.ts` reasons about its own search.
   */
  search: z.string().trim().check(utf16Max(100)).optional(),
  /** Lists, ORed within each and ANDed between — the shape every filter on SEC-1b took. */
  model: listQuery(model),
  branchId: listQuery(objectId()),
  state: WeaponCustodyStateSchema.optional(),
  /** Everything this person is holding — «فلان ماسك إيه؟». */
  holderEmployeeId: objectId().optional(),
  sortBy: z.enum(['serial', 'model', 'since']).default('serial'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListSecurityWeaponsQuery = z.infer<typeof ListSecurityWeaponsQuerySchema>;

/** What the register's filters may be set to — only the values it actually holds (as SEC-1b). */
export interface SecurityWeaponFilterOptionsDto {
  models: string[];
  branchIds: string[];
}

export const SecurityWeaponIdParamSchema = z.object({ id: objectId() }).strict();

/** Who is holding the weapon, and since when. Null while it is in the safe. */
export interface SecurityWeaponHolderDto {
  employeeId: string;
  /** Denormalized at handover — what the register prints and sorts without a second read. */
  employeeCode: string;
  /**
   * RESOLVED through the directory per page, never stored — null when HR cannot answer for the
   * person. The same bargain the weapon-licence register takes for its own holder name.
   */
  employeeNameAr: string | null;
  /** The day the weapon was handed over, `YYYY-MM-DD`. */
  since: string;
  note: string | null;
}

/** One entry of the weapon's custody history, newest first on the detail read. */
export interface SecurityWeaponHandoverDto {
  employeeId: string;
  employeeCode: string;
  employeeNameAr: string | null;
  at: string;
  /** Null while this is the open handover — the person still has it. */
  returnedAt: string | null;
  note: string | null;
  returnNote: string | null;
}

export interface SecurityWeaponDto {
  id: string;
  /** رقم السلاح */
  serial: string;
  /** البيان */
  model: string;
  branchId: string | null;
  notes: string | null;
  /** DERIVED from the open handover, never stored. Null means the weapon is in the safe. */
  holder: SecurityWeaponHolderDto | null;
  /** `held` when `holder` is set, `free` otherwise — the same fact, named for the filter. */
  state: WeaponCustodyState;
  /** How many times it has changed hands, the open one included. */
  handoverCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** One weapon with its whole custody history — the detail read behind a row. */
export interface SecurityWeaponDetailDto extends SecurityWeaponDto {
  handovers: SecurityWeaponHandoverDto[];
}
