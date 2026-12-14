// The seven reports and the module dashboard (SEC-6, security-module-design §8, §5.3).
//
// THE OWNER'S SEVEN, and «all seven have a source» as of 2026-11-30 — §9's answers closed the last
// two, which is what made this slice possible at all. Each figure below names the collection it is
// counted from, because a report whose provenance is not written down is a number nobody can argue
// with.
//
// FOUR STANDING FIGURES AND THREE OVER A PERIOD, and the split is not cosmetic. «كم رخصة سلاح
// عندنا» is true today and answerable without a date; «كم زائر» is meaningless without one. Mixing
// them on one screen with one date picker would make the first four change when a reader moved the
// dates, which is the quickest way to make somebody distrust a dashboard.
//
// NOTHING HERE IS STORED. Every figure is counted at read time from the registers the other slices
// own, so the dashboard cannot disagree with the screens behind it — the mistake a nightly
// aggregate table would make, and the one «تحت الإصلاح» was deliberately kept out of (§9 Q5).
import { z } from 'zod';
import { integer, zod3Number } from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { objectId } from '../common/index.js';

/**
 * The period the three counted reports count over.
 *
 * Cairo days, and both ends optional: «this year» is a `from` with no `to`, and a reader who names
 * neither gets everything, which is the honest default for a log that starts empty.
 */
export const SecurityReportsQuerySchema = z
  .object({
    from: z.string().refine(isYmd, 'from must be a Cairo day, YYYY-MM-DD').optional(),
    to: z.string().refine(isYmd, 'to must be a Cairo day, YYYY-MM-DD').optional(),
    branchId: objectId().optional(),
  })
  .strict();
export type SecurityReportsQuery = z.infer<typeof SecurityReportsQuerySchema>;

/** «إجمالى موقف المعدات (دخول – خروج – تحت الإصلاح)» — the seventh report is three numbers. */
export interface SecurityEquipmentStandingDto {
  /** Arrivals in the period. */
  arrivals: number;
  /** Exits in the period. */
  exits: number;
  /**
   * «تحت الإصلاح» — out for repair and not back, counted NOW and not over the period (§9 Q5).
   *
   * Deliberately not period-bounded: a machine that left in March and is still in a workshop is
   * under repair today, and a figure that dropped it out of view because the reader was looking at
   * November would be the exact failure the owner's «not a state» answer was protecting against.
   */
  underRepair: number;
}

export interface SecurityReportsDto {
  /** Echoed back, so a printed sheet says which period it is of. */
  from: string | null;
  to: string | null;
  // ── The four standing figures ────────────────────────────────────────────────────────────────
  /** إجمالى عدد رخص السلاح (عهدة الشركة) — `security_weapon_licenses`, `ownership: 'company'`. */
  companyWeaponLicences: number;
  /** إجمالى عدد رخص السلاح الشخصى — the same register, `ownership: 'personal'`. */
  personalWeaponLicences: number;
  /** إجمالى عدد رخص مزاولة المهنة المؤقتة — issued and live, `kind: 'temporary'`. */
  temporaryPractisingLicences: number;
  /** إجمالى عدد رخص مزاولة المهنة المؤمنة — issued and live, `kind: 'secured'`. */
  securedPractisingLicences: number;
  // ── The three counted over the period ────────────────────────────────────────────────────────
  /** إجمالى عدد المواقف الأمنية — over the period, by when each HAPPENED. */
  incidents: number;
  /** إجمالى عدد الزائرين — over the period. */
  visitors: number;
  equipment: SecurityEquipmentStandingDto;
  // ── What the dashboard adds beyond the seven (§5.3) ──────────────────────────────────────────
  /**
   * Licences inside their warning window or already lapsed — the renewal queue.
   *
   * On the dashboard because §5.3 says so: the sweep raises a notification and the licence «appears
   * on the module dashboard». Counted at read time like everything else, so it is right the moment
   * somebody renews one.
   */
  expiringWeaponLicences: number;
  expiringPractisingLicences: number;
  /** «من بالداخل الآن» — not one of the seven, but the figure a guard's screen is judged on. */
  visitorsInside: number;
  /** Incidents nobody has settled — `open` or `underReview`. */
  unsettledIncidents: number;
}

export const SecuritySettingKeys = {
  /**
   * Days before a weapon licence expires that `security.weaponLicense.expiring` fires, and the
   * window the dashboard's renewal queue uses. 0 disables the EARLY warning only — «this licence
   * has run out» is not a courtesy notice and always fires (the IT precedent, §5.3).
   */
  WeaponLicenceWarnDays: 'security.weaponLicence.warnDays',
  /** The same, for «رخصة مزاولة المهنة». */
  PractisingLicenceWarnDays: 'security.practisingLicence.warnDays',
} as const;

/**
 * Sixty days, both of them.
 *
 * A police-station extraction is not a same-week errand: the packet is four letters, a criminal
 * record check and a wait, and the owner's own «موقف إستخراج الرخصة» column exists because it
 * takes long enough to need tracking. Two months is the smallest window that lets a clerk start
 * the next cycle before the current licence lapses — and it is a setting, so a department that
 * finds it wrong changes it rather than asking for a release.
 */
export const SECURITY_LICENCE_WARN_DAYS_DEFAULT = 60;

/**
 * The four names the licence sweep publishes (SEC-6, §5.3).
 *
 * TWO FACTS PER REGISTER, not one: a licence entering its warning window is a reminder, and one
 * that has run out is a different thing entirely — a guard standing a post on a lapsed weapon
 * licence is the failure this module exists to prevent. A single «expiring» name would have forced
 * every subscriber to work out which of the two it had been handed from a date.
 *
 * The IT and Fleet shape, and the names follow each register's own spelling — `weaponLicense` as
 * its collection and permission are spelled, `professionalLicence` as its own are.
 */
export const SecurityLicenceEvents = {
  WeaponLicenceExpiring: 'security.weaponLicense.expiring',
  WeaponLicenceExpired: 'security.weaponLicense.expired',
  PractisingLicenceExpiring: 'security.professionalLicence.expiring',
  PractisingLicenceExpired: 'security.professionalLicence.expired',
} as const;
export type SecurityLicenceEventName =
  (typeof SecurityLicenceEvents)[keyof typeof SecurityLicenceEvents];

/**
 * One payload for all four.
 *
 * The HOLDER travels with it — code and branch — so a subscriber rendering «رخصة فلان بتنتهى» does
 * not need the security module's read permissions to name the person. The same bargain IT's
 * licence events take with the product name.
 *
 * `daysLeft` is negative once the licence has lapsed, which is what lets one filter («daysLeft less
 * than 0») separate the two facts without parsing a date.
 */
export const SecurityLicenceExpiryPayloadV1 = z.object({
  licenceId: objectId(),
  employeeId: objectId(),
  employeeCode: z.string(),
  /** Null when HR places the holder in no branch — the notification is then organization-wide. */
  branchId: objectId().nullable(),
  /** The expiry as a Cairo day, not an instant: a licence expires on a date, not at a moment. */
  expiresAt: z.string().refine(isYmd, 'expiresAt must be a Cairo day, YYYY-MM-DD'),
  /** Cairo days from today to the expiry; negative once it has passed. */
  daysLeft: zod3Number().check(integer()),
});
