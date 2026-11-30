// «سلاح» on the crew board — read from the Security register, not recorded by hand (SEC-4b).
//
// Operations carried `hasWeapon` as a checkbox on every crew member, inherited from the legacy
// system's `selah`. The Security module owns the weapon-licence register (ADR-042), so the same
// fact lived in two places — and in the live data it lived badly: 2 ticked rows against 254 real
// licences. The board still shows the flag and still filters by it; it just stopped being
// somebody's job to keep it true.
//
// The seam is read, not the collection: Operations may not import Security (ADR-003), and does
// not. `getWeaponLicenceFactsBatch` is the platform's door, and it answers an empty map when no
// register is registered — so a deployment without the Security module shows nobody as armed,
// which is the fail-closed direction for a flag about weapons.
import { cairoYmd, type WeaponLicenceFacts } from '@ecms/contracts';
import { getWeaponLicenceFactsBatch } from '../../../platform/directory';

/**
 * Does this licence make its holder ARMED today?
 *
 * A licence past its expiry does not: that is the whole point of reading the register rather than
 * a checkbox — a guard whose licence lapsed yesterday loses the tick without anybody remembering.
 *
 * A licence with NO expiry on file does. The register cannot say it lapsed, and «he holds one, no
 * date recorded» is a truer answer than «he holds none» — 69 of the 192 personal licences in the
 * live data are exactly that. Pure, and pinned by its spec, because it is the one line here that
 * could be read either way.
 */
export const licenceIsLive = (facts: WeaponLicenceFacts, today: string): boolean =>
  facts.expiresAt === null || facts.expiresAt >= today;

/**
 * Of these employees, the ones holding a live weapon licence.
 *
 * One read for the whole roster, whatever its length — the posture every batch read in this
 * codebase takes. An empty set for an empty roster, without asking.
 */
export const armedEmployeeIds = async (
  employeeIds: readonly string[],
  now: Date = new Date(),
): Promise<Set<string>> => {
  if (employeeIds.length === 0) return new Set();
  const facts = await getWeaponLicenceFactsBatch(employeeIds);
  // The Cairo calendar, like every other business date here: between midnight and 2am the server's
  // UTC clock is still on yesterday, and a licence expiring today would read as lapsed.
  const today = cairoYmd(now);
  const armed = new Set<string>();
  for (const [employeeId, licence] of facts) {
    if (licenceIsLive(licence, today)) armed.add(employeeId);
  }
  return armed;
};
