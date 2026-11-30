// Weapon licences «رخص السلاح» — contracts (ADR-042, security-module-design §3.2, SEC-3).
//
// ONE shape with an `ownership` discriminator, not two collections: every report, every expiry
// sweep and the employee's security card ask about *this employee's weapon licence* without
// caring which kind it is.
//
// The two halves carry different fields, and the owner's sheet is where that comes from:
//   عهدة الشركة — مؤمنة/مؤقتة, تاريخ الإصدار, تاريخ التجديد, تاريخ الإنتهاء
//   شخصى        — إعفاء ق م, تم التجديد
// A field belonging to the other half is refused rather than ignored, so a row never carries a
// value that means nothing — `halvesAreRespected` is where that is enforced.
//
// `Security`-PREFIXED NAMES, as SEC-1's `SecurityEmployeeDto` is. HR's employee record still
// carries its own `WeaponLicenseDto` — the two fields this collection replaces — and will until
// SEC-3c removes it (ADR-042). Two interfaces of one name in one barrel is a clash the build
// refuses, and the prefix is also the truer name: this one is the security register's row.
// The VOCABULARY below stays unprefixed, because it names the things themselves.
import { z } from 'zod';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import { isYmd } from '../common/cairo-date.js';

export const WEAPON_LICENSE_OWNERSHIPS = ['company', 'personal'] as const;
export const WeaponLicenseOwnershipSchema = z.enum(WEAPON_LICENSE_OWNERSHIPS);
export type WeaponLicenseOwnership = z.infer<typeof WeaponLicenseOwnershipSchema>;

/**
 * «مؤمنة» / «مؤقتة» — a company-held licence only.
 *
 * The literal readings are "secured" and "temporary"; what exactly distinguishes them in the
 * company's practice is still open (security-module-design §9 Q6). The enum is two-valued either
 * way, so the answer changes the help text and not this file.
 */
export const WEAPON_LICENSE_KINDS = ['secured', 'temporary'] as const;
export const WeaponLicenseKindSchema = z.enum(WEAPON_LICENSE_KINDS);
export type WeaponLicenseKind = z.infer<typeof WeaponLicenseKindSchema>;

const ymd = () => z.string().refine(isYmd, 'expected YYYY-MM-DD');

const BaseInput = z.object({
  employeeId: objectId(),
  ownership: WeaponLicenseOwnershipSchema,
  /** Serial, or the company asset reference for a weapon held in custody. */
  weaponRef: z.string().trim().min(1).max(80).nullish(),
  notes: z.string().trim().max(500).nullish(),
  // ── عهدة الشركة ──
  kind: WeaponLicenseKindSchema.nullish(),
  issuedAt: ymd().nullish(),
  renewedAt: ymd().nullish(),
  expiresAt: ymd().nullish(),
  // ── شخصى ──
  /** «إعفاء ق م» — exempted from the relevant article. */
  militaryExemption: z.boolean().nullish(),
  /** «تم التجديد» — the personal licence has been renewed. */
  renewed: z.boolean().nullish(),
});

/** The fields that belong to exactly one half, by the half that owns them. */
const COMPANY_ONLY = ['kind', 'issuedAt', 'renewedAt', 'expiresAt'] as const;
const PERSONAL_ONLY = ['militaryExemption', 'renewed'] as const;

/** Only the fields the rule reads, so the SAME rule guards the update shape (no `employeeId`). */
type HalvedInput = Pick<
  z.infer<typeof BaseInput>,
  'ownership' | (typeof COMPANY_ONLY)[number] | (typeof PERSONAL_ONLY)[number]
>;

/**
 * Refused, not ignored: a personal licence carrying an expiry date, or a company one carrying
 * «إعفاء ق م», is a mistake somebody should see. Silently dropping it would store a half-truth
 * and print it on a register.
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
  .extend({ version: z.number().int().min(0) })
  .strict()
  .superRefine(halvesAreRespected);
export type UpdateSecurityWeaponLicense = z.infer<typeof UpdateSecurityWeaponLicenseSchema>;

export const ListSecurityWeaponLicensesQuerySchema = PaginationQuerySchema.extend({
  /**
   * The holder's EMPLOYEE CODE or the weapon reference — this collection's own fields.
   *
   * Not the holder's name: the name lives in HR, and matching it here would mean either paging the
   * directory first (and silently keeping the first page of «محمد») or storing a copy that goes
   * stale. The register prints the name on every row — resolved per page through the directory —
   * and finds a person by the code they are known by, which is what the owner's sheet keys on.
   */
  search: z.string().trim().max(100).optional(),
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
