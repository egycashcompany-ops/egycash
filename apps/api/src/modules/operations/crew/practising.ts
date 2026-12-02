// «مزاولة المهنة» and «مزاولة مؤقتة» on the crew board — read from the Security register, not
// recorded by hand (SEC-4b, design §2.3/D5).
//
// The same story «سلاح» had next door in `armed.ts`, finished. Operations carried both as
// checkboxes inherited from the legacy's `mozawla` and `mozawla_mo`, and somebody had to keep them
// true. The Security module owns the practising-licence register from SEC-2, so the board reads it:
// a licence that lapsed last month takes its own tick off, and a licence the station has just
// issued puts it on without anybody being told.
//
// THE TWO FLAGS ARE TWO STAGES OF ONE LICENCE (§9 Q6), so at most one of them is ever true. «مؤقتة»
// is issued first and «مؤمنة» replaces it; the legacy carried them as two independent flags, which
// is how one person ended up ticked for both.
//
// The seam is read, not the collection: Operations may not import Security (ADR-003), and
// `getPractisingLicenceFactsBatch` answers an empty map when no register is registered — so a
// deployment without the Security module shows nobody as licensed, which is the fail-closed
// direction for a flag about who may legally guard money.
import { cairoYmd, type PractisingLicenceFacts } from '@ecms/contracts';
import { getPractisingLicenceFactsBatch } from '../../../platform/directory';

export interface PractisingFlags {
  hasLicense: boolean;
  hasTemporaryLicense: boolean;
}

export const NO_PRACTISING_LICENCE: PractisingFlags = {
  hasLicense: false,
  hasTemporaryLicense: false,
};

/**
 * What this cycle says the person holds TODAY.
 *
 * A cycle still being extracted holds nothing — «مقدَّمة للقسم» is a packet at a police station,
 * not a licence — and neither does a refused one or an issued one past its expiry. Only an issued
 * cycle that has not lapsed puts a tick on the board.
 *
 * AN ISSUED LICENCE WITH NO KIND RECORDED counts as the full one. It is the honest direction: the
 * station issued something, so «he is licensed» is true and «he holds nothing» is not — and the
 * register's own screen shows the gap («لم تُصدر بعد») for a clerk to fill. The alternative would
 * take both ticks off a guard who really is licensed because of a field nobody typed.
 *
 * A LICENCE WITH NO EXPIRY ON FILE is live, as the weapon register reads a dateless one: the
 * register cannot say it lapsed, and «he holds one, no date recorded» is the truer answer.
 */
export const practisingFlagsOf = (
  facts: PractisingLicenceFacts,
  today: string,
): PractisingFlags => {
  const live = facts.status === 'issued' && (facts.expiresAt === null || facts.expiresAt >= today);
  if (!live) return NO_PRACTISING_LICENCE;
  return {
    hasLicense: facts.kind !== 'temporary',
    hasTemporaryLicense: facts.kind === 'temporary',
  };
};

/**
 * The two flags for a whole roster, by employee id — people with nothing omitted.
 *
 * One read for the roster however long it is, the posture every batch read in this codebase takes.
 * An empty map for an empty roster, without asking.
 */
export const practisingFlagsFor = async (
  employeeIds: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, PractisingFlags>> => {
  if (employeeIds.length === 0) return new Map();
  const facts = await getPractisingLicenceFactsBatch(employeeIds);
  // The Cairo calendar, like every other business date here: between midnight and 2am the
  // server's UTC clock is still on yesterday, and a licence expiring today would read as lapsed.
  const today = cairoYmd(now);
  const flags = new Map<string, PractisingFlags>();
  for (const [employeeId, cycle] of facts) {
    flags.set(employeeId, practisingFlagsOf(cycle, today));
  }
  return flags;
};
