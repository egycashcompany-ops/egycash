// The licence expiry sweep (SEC-6, design §5.3).
//
// «A scheduled sweep, the same shape as IT's `expirySweep`: licences inside the warning window
// raise a notification and appear on the module dashboard. Nothing auto-renews.» — §5.3, and this
// is it. Both registers in one pass.
//
// A PURE ANNOUNCER. It changes no business state, derives everything at run time, and writes
// nothing but its own marks (ADR-025) — the IT and Fleet shape, and the reason there is no audit
// row here: nothing was decided, and nobody decided it. A renewal is recorded on the register's
// own screen, by a person.
//
// IDEMPOTENCY COMES FROM THE MARK KEY, which embeds the DAY being announced. A renewal is a new
// expiry, so it re-arms the announcement by itself and nobody has to remember to clear a flag.
//
// A WARN WINDOW OF 0 DISABLES THE EARLY WARNING ONLY. «This licence has run out» is not a courtesy
// notice — a guard standing a post on a lapsed weapon licence is the thing this module exists to
// prevent — so that announcement always fires.
//
// CAIRO DAYS THROUGHOUT, not instants. A licence expires on a date; one that runs out today is
// still valid today, which is the same rule the dashboard's live counts use
// (`licence.repository.ts`). Comparing `Date.now()` against a midnight would have made a licence
// «expired» at one minute past midnight Cairo on its own last valid day.
import {
  cairoYmd,
  daysBetweenYmd,
  SecurityLicenceEvents,
  SecuritySettingKeys,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { emit } from '../../../platform/kernel/event-bus';
import { securityProfessionalLicenceRepository } from '../professional-licences';
import { markSecuritySweepOnce } from '../shared/sweep-mark.model';
import { securityWeaponLicenseRepository } from '../weapon-licenses';
import { warnDays, warnWindowEnd } from './warn-window';

/** A bound per run: a sweep is a heartbeat, not a migration. Anything left is taken next tick. */
const BATCH = 500;

/** What both registers have in common, which is everything this file needs. */
interface SweptLicence {
  _id: Types.ObjectId;
  employeeId: Types.ObjectId;
  employeeCode: string;
  branchId: Types.ObjectId | null;
  expiresAt: Date | null;
}

export interface LicenceAnnouncement {
  expired: boolean;
  /** The expiry as a Cairo day — also the identity of the fact being announced. */
  expiry: string;
  /** Cairo days from today to the expiry; negative once it has passed. */
  daysLeft: number;
}

/**
 * WHICH of the two facts a licence is to be announced as, or null for «say nothing».
 *
 * The whole decision, and no I/O: this is the part worth testing, and the part a reader has to be
 * able to check against §5.3 without a database in front of them.
 *
 * Null in two cases, which are different in kind. No date on file: the register cannot say the
 * licence is expiring, so it says nothing — announcing every dateless personal licence every night
 * for ever would train the department to ignore the notification. Window of 0 and not yet lapsed:
 * the EARLY warning is switched off, deliberately, by whoever set the setting to zero. A lapsed
 * licence is never silenced by that setting.
 */
export const licenceAnnouncement = (
  expiresAt: Date | null,
  today: string,
  window: number,
): LicenceAnnouncement | null => {
  if (expiresAt === null) return null;
  const expiry = cairoYmd(expiresAt);
  const daysLeft = daysBetweenYmd(today, expiry);
  const expired = daysLeft < 0;
  if (!expired && window === 0) return null;
  return { expired, expiry, daysLeft };
};

/**
 * The same decision, with the mark TAKEN — a caller that receives one has claimed the announcement
 * and must emit it.
 *
 * Null also when this exact fact has been announced before, which is the mark's own answer and the
 * one part of the decision that cannot be a pure function.
 */
const claim = async (
  prefix: string,
  row: SweptLicence,
  today: string,
  window: number,
): Promise<LicenceAnnouncement | null> => {
  const next = licenceAnnouncement(row.expiresAt, today, window);
  if (next === null) return null;
  const which = next.expired ? 'expired' : 'expiring';
  const marked = await markSecuritySweepOnce(
    `${prefix}:${which}:${String(row._id)}:${next.expiry}`,
  );
  return marked ? next : null;
};

/** «رخص السلاح» — lapsed, or inside the window. */
const weaponSweep = async (today: string): Promise<number> => {
  const window = await warnDays(SecuritySettingKeys.WeaponLicenceWarnDays);
  const rows = await securityWeaponLicenseRepository.findExpiringSystem(
    warnWindowEnd(today, window),
    BATCH,
  );

  let announced = 0;
  for (const row of rows) {
    const pending = await claim('weapon', row, today, window);
    if (pending === null) continue;
    await emit(
      pending.expired
        ? SecurityLicenceEvents.WeaponLicenceExpired
        : SecurityLicenceEvents.WeaponLicenceExpiring,
      {
        licenceId: String(row._id),
        employeeId: String(row.employeeId),
        employeeCode: row.employeeCode,
        branchId: row.branchId === null ? null : String(row.branchId),
        expiresAt: pending.expiry,
        daysLeft: pending.daysLeft,
      },
    );
    announced += 1;
  }
  return announced;
};

/** «رخص مزاولة المهنة» — the same, over issued cycles only (the repository says why). */
const practisingSweep = async (today: string): Promise<number> => {
  const window = await warnDays(SecuritySettingKeys.PractisingLicenceWarnDays);
  const rows = await securityProfessionalLicenceRepository.findExpiringSystem(
    warnWindowEnd(today, window),
    BATCH,
  );

  let announced = 0;
  for (const row of rows) {
    const pending = await claim('practising', row, today, window);
    if (pending === null) continue;
    await emit(
      pending.expired
        ? SecurityLicenceEvents.PractisingLicenceExpired
        : SecurityLicenceEvents.PractisingLicenceExpiring,
      {
        licenceId: String(row._id),
        employeeId: String(row.employeeId),
        employeeCode: row.employeeCode,
        branchId: row.branchId === null ? null : String(row.branchId),
        expiresAt: pending.expiry,
        daysLeft: pending.daysLeft,
      },
    );
    announced += 1;
  }
  return announced;
};

/** §5.3 — one daily pass over both registers. */
export const sweepExpiringSecurityLicences = async (
  now: Date = new Date(),
): Promise<{ weapon: number; practising: number }> => {
  const today = cairoYmd(now);
  const weapon = await weaponSweep(today);
  const practising = await practisingSweep(today);
  if (weapon > 0 || practising > 0) {
    logger.info({ weapon, practising }, 'security: licence expiry announcements emitted');
  }
  return { weapon, practising };
};
