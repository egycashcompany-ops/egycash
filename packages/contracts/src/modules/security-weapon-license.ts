// Weapon licences «رخص السلاح» — contracts (ADR-042, security-module-design §3.2, SEC-3).
//
// ONE shape with an `ownership` discriminator, not two collections: every report, every expiry
// sweep and the employee's security card ask about *this employee's weapon licence* without
// caring which kind it is.
//
// The two halves carry different fields, and the owner's sheet is where that comes from:
//   عهدة الشركة — مؤمنة/مؤقتة, تاريخ الإصدار, تاريخ التجديد
//   شخصى        — إعفاء ق م, تم التجديد
// A field belonging to the other half is refused rather than ignored, so a row never carries a
// value that means nothing — `halvesAreRespected` is where that is enforced.
//
// `expiresAt` IS SHARED, AND THAT CORRECTS THE SHEET. The owner's «رخص السلاح» prints the expiry
// under «عهدة الشركة» only, so the first draft of this file made it company-only — and then the
// live data refused that reading: of 192 personal licences on the employee records, 123 carry a
// recorded expiry date (83 of them already past). A personal weapon licence is a government
// licence that expires and is renewed like any other; the sheet's silence is about who CHASES the
// renewal — the employee, not the company — not about whether the date exists. Owner confirmed
// 2026-11-30. Keeping it company-only would have dropped 123 real dates in the ADR-042 backfill
// and left the expiry sweep blind to three quarters of the register.
//
// `issuedAt` IS SHARED FOR THE SAME REASON, and the owner's own sheets are what settled it. Of the
// 251 rows on his four «بيان كشف السلاح» sheets, 52 carry «إعفاء ق . م» (or «إعفاء شرطة») in the
// expiry column — and 33 of those 52 ALSO carry «تاريخ الاصدار». An exemption is a personal-half
// fact and an issue date was a company-half one, so those 33 rows could not be stored as written:
// one of the two had to be dropped. Asked which to lose, the owner refused the question — «انا
// عاوزها زي مهي كدا دي مش اخطاء» (2026-12-28). He is right, and the sheet is not wrong: a personal
// weapon licence is issued on a date just as surely as it expires on one, and «تاريخ الإصدار»
// sitting under «عهدة الشركة» says who FILED for it, not whether the date exists. So the register
// holds it for both halves, and nothing on the paper has to be thrown away to be recorded.
//
// `kind` AND `renewedAt` STAY COMPANY-ONLY, because nothing refuses them: not one of those 52 rows
// carries «مؤمنة»/«مؤقتة», and his sheets have no renewal column at all. The rule earns its keep
// where the data does not argue with it.
//
// `Security`-PREFIXED NAMES, as SEC-1's `SecurityEmployeeDto` is. HR's employee record still
// carries its own `WeaponLicenseDto` — the two fields this collection replaces — and will until
// SEC-3c removes it (ADR-042). Two interfaces of one name in one barrel is a clash the build
// refuses, and the prefix is also the truer name: this one is the security register's row.
// The VOCABULARY below stays unprefixed, because it names the things themselves.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import { isYmd } from '../common/cairo-date.js';

export const WEAPON_LICENSE_OWNERSHIPS = ['company', 'personal'] as const;
export const WeaponLicenseOwnershipSchema = z.enum(WEAPON_LICENSE_OWNERSHIPS);
export type WeaponLicenseOwnership = z.infer<typeof WeaponLicenseOwnershipSchema>;

/**
 * «مؤمنة» / «مؤقتة» — a company-held licence only (the owner's sheet puts the column there).
 *
 * TWO STAGES OF ONE LICENCE, not two kinds of it: «مؤقتة» is issued first and «مؤمنة» replaces it
 * when the full licence comes through (owner, 2026-11-30, answering §9 Q6 — his legacy system
 * carried `mozawla` and `mozawla_mo` as two separate flags on one person, which is the shape of a
 * progression rather than of a choice).
 *
 * So `kind` MOVES on a row — the same licence advancing — and the register is what shows somebody
 * who has been sitting on a temporary one for too long. It is not a second row.
 */
export const WEAPON_LICENSE_KINDS = ['secured', 'temporary'] as const;
export const WeaponLicenseKindSchema = z.enum(WEAPON_LICENSE_KINDS);
export type WeaponLicenseKind = z.infer<typeof WeaponLicenseKindSchema>;

const ymd = () => z.string().refine(isYmd, 'expected YYYY-MM-DD');

const BaseInput = z.object({
  employeeId: objectId(),
  ownership: WeaponLicenseOwnershipSchema,
  /**
   * «رقم الرخصة» — what is written on the licence, as the owner's sheets carry it: `493/2`, `501`.
   * A STRING, never a number: the slash is part of it and a leading zero would be lost. Not
   * unique — the authority reuses numbers, and refusing a duplicate would refuse the paper.
   */
  licenseNumber: z.string().trim().min(1).check(utf16Max(40)).nullish(),
  /** Serial, or the company asset reference for a weapon held in custody. */
  weaponRef: z.string().trim().min(1).check(utf16Max(80)).nullish(),
  notes: z.string().trim().check(utf16Max(500)).nullish(),
  /** Both halves — every licence expires. See the header on why this is not company-only. */
  expiresAt: ymd().nullish(),
  /** Both halves — every licence is issued. See the header: 33 of the owner's rows need both. */
  issuedAt: ymd().nullish(),
  // ── عهدة الشركة ──
  kind: WeaponLicenseKindSchema.nullish(),
  renewedAt: ymd().nullish(),
  // ── شخصى ──
  /** «إعفاء ق م» — exempted from the relevant article. */
  militaryExemption: z.boolean().nullish(),
  /** «تم التجديد» — the personal licence has been renewed. */
  renewed: z.boolean().nullish(),
});

/** The fields that belong to exactly one half, by the half that owns them. */
const COMPANY_ONLY = ['kind', 'renewedAt'] as const;
const PERSONAL_ONLY = ['militaryExemption', 'renewed'] as const;

/** Only the fields the rule reads, so the SAME rule guards the update shape (no `employeeId`). */
type HalvedInput = Pick<
  z.infer<typeof BaseInput>,
  'ownership' | (typeof COMPANY_ONLY)[number] | (typeof PERSONAL_ONLY)[number]
>;

/**
 * Refused, not ignored: a personal licence carrying an issue date, or a company one carrying
 * «إعفاء ق م», is a mistake somebody should see. Silently dropping it would store a half-truth
 * and print it on a register. `expiresAt` is not on either list — both halves may carry it.
 */
const halvesAreRespected = (value: HalvedInput, ctx: z.RefinementCtx): void => {
  const wrong = value.ownership === 'company' ? PERSONAL_ONLY : COMPANY_ONLY;
  for (const field of wrong) {
    if (value[field] !== undefined && value[field] !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} does not apply to a ${value.ownership} weapon licence`,
      });
    }
  }
};

export const CreateSecurityWeaponLicenseSchema = BaseInput.strict().superRefine(halvesAreRespected);
export type CreateSecurityWeaponLicense = z.infer<typeof CreateSecurityWeaponLicenseSchema>;

/**
 * The employee never moves: a licence belongs to the person it was issued to.
 *
 * `ownership` MAY be corrected — a clerk who filed a personal licence as a company one should be
 * able to fix it — and when it is, the service clears the half that no longer applies rather than
 * leaving an orphaned expiry date behind.
 */
export const UpdateSecurityWeaponLicenseSchema = BaseInput.omit({ employeeId: true })
  .extend({ version: zod3Number().check(integer()).min(0) })
  .strict()
  .superRefine(halvesAreRespected);
export type UpdateSecurityWeaponLicense = z.infer<typeof UpdateSecurityWeaponLicenseSchema>;

export const ListSecurityWeaponLicensesQuerySchema = PaginationQuerySchema.extend({
  /**
   * The holder's EMPLOYEE CODE, the licence number or the weapon reference — this collection's
   * own fields.
   *
   * Not the holder's name: the name lives in HR, and matching it here would mean either paging the
   * directory first (and silently keeping the first page of «محمد») or storing a copy that goes
   * stale. The register prints the name on every row — resolved per page through the directory —
   * and finds a person by the code they are known by, which is what the owner's sheet keys on.
   */
  search: z.string().trim().check(utf16Max(100)).optional(),
  ownership: WeaponLicenseOwnershipSchema.optional(),
  kind: WeaponLicenseKindSchema.optional(),
  employeeId: objectId().optional(),
  branchId: objectId().optional(),
  /** Licences expiring on or before this day — the renewal queue. */
  expiringBefore: ymd().optional(),
  sortBy: z.enum(['expiresAt', 'createdAt']).default('expiresAt'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListSecurityWeaponLicensesQuery = z.infer<typeof ListSecurityWeaponLicensesQuerySchema>;

export const SecurityWeaponLicenseIdParamSchema = z.object({ id: objectId() }).strict();

export interface SecurityWeaponLicenseDto {
  id: string;
  employeeId: string;
  /** Denormalized at write time — what the register sorts and prints without a second read. */
  employeeCode: string;
  /** «رقم الرخصة» — null until the licence itself is in hand. Not an identifier, see the input. */
  licenseNumber: string | null;
  ownership: WeaponLicenseOwnership;
  weaponRef: string | null;
  notes: string | null;
  kind: WeaponLicenseKind | null;
  issuedAt: string | null;
  renewedAt: string | null;
  expiresAt: string | null;
  militaryExemption: boolean | null;
  renewed: boolean | null;
  branchId: string | null;
  /**
   * RESOLVED through the directory per page, never stored — null when HR cannot answer for the
   * person (an id whose employee was purged). `employeeCode` above is the denormalized one.
   */
  employeeNameAr: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * What the platform seam answers about one employee (ADR-042 §2) — the subset a consumer outside
 * this module needs, never the row. HR's contract template prints the expiry; nothing outside
 * Security needs to know about «إعفاء ق م».
 */
export interface WeaponLicenceFacts {
  ownership: WeaponLicenseOwnership;
  kind: WeaponLicenseKind | null;
  expiresAt: string | null;
}
