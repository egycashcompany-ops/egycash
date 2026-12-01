// Where Security ANSWERS about a weapon licence (ADR-042 §2, consequence 2).
//
// HR's contract template prints «تاريخ انتهاء رخصة السلاح» on a guard's contract. The data is no
// longer HR's, and HR may not import this module — so Security registers a closure on the platform
// directory seam and HR reads it there. The same inversion that lets Fleet validate a driver
// without importing HR, run in the opposite direction.
//
// What crosses the seam is `WeaponLicenceFacts` — ownership, kind, expiry — and nothing else. The
// weapon's serial, the notes a clerk typed and «إعفاء ق م» stay inside this module: no consumer
// outside Security has a reason for them, and a seam that handed over the row would be a seam that
// had to be audited every time the row grew a field.
import { ymdOf, type WeaponLicenceFacts } from '@ecms/contracts';
import { registerWeaponLicenceLookup } from '../../../platform/directory';
import { type SecurityWeaponLicenseDoc } from './weapon-license.model';
import { securityWeaponLicenseRepository } from './weapon-license.repository';

/**
 * WHICH LICENCE "THE" LICENCE IS, when somebody holds more than one.
 *
 * The consumer prints one line, so one row has to be chosen, and the choice is made HERE — once,
 * where licences are understood — rather than by each consumer guessing. The rule, in order:
 *
 *   1. the licence with the LATEST expiry, because that is the one still valid today;
 *   2. failing any expiry at all, the first row, so `ownership` is still answerable — a personal
 *      licence carries no expiry by design, and «this person holds a personal licence, no date on
 *      file» is a truer answer than «this person has no licence».
 *
 * Null only for somebody holding none. Pure, and `weapon-license.seam.spec.ts` pins every branch:
 * a rule that decides what a signed contract prints is not a rule to leave to a comment.
 */
export const liveWeaponLicence = (
  docs: readonly SecurityWeaponLicenseDoc[],
): WeaponLicenceFacts | null => {
  if (docs.length === 0) return null;
  const dated = docs.filter(
    (doc): doc is SecurityWeaponLicenseDoc & { expiresAt: Date } => doc.expiresAt !== null,
  );
  const chosen =
    dated.length === 0
      ? docs[0]
      : dated.reduce((best, doc) => (doc.expiresAt > best.expiresAt ? doc : best));
  if (chosen === undefined) return null;
  return {
    ownership: chosen.ownership,
    kind: chosen.kind,
    expiresAt: chosen.expiresAt === null ? null : ymdOf(chosen.expiresAt),
  };
};

/**
 * Register both shapes at module load, as HR registers its employee lookups.
 *
 * Unscoped reads on purpose (`listByEmployeesSystem`): the seam answers a FACT about a person the
 * caller already named, it does not open a register. A contract being generated for an employee the
 * generating clerk may see must print that employee's licence expiry, and making it depend on
 * whether the clerk also holds `weaponLicense.view` in that branch would put a blank line on a
 * signed document for an authorization reason nobody could see.
 */
export const registerWeaponLicenceSeam = (): void => {
  registerWeaponLicenceLookup(
    async (employeeId) => {
      const byEmployee = await securityWeaponLicenseRepository.listByEmployeesSystem([employeeId]);
      return liveWeaponLicence(byEmployee.get(employeeId) ?? []);
    },
    async (employeeIds) => {
      const byEmployee = await securityWeaponLicenseRepository.listByEmployeesSystem(employeeIds);
      const facts = new Map<string, WeaponLicenceFacts>();
      for (const [employeeId, docs] of byEmployee) {
        const live = liveWeaponLicence(docs);
        if (live !== null) facts.set(employeeId, live);
      }
      return facts;
    },
  );
};
