// Where Security ANSWERS about a practising licence (SEC-4b).
//
// Operations' crew board carries «مزاولة المهنة» and «مزاولة مؤقتة» as flags somebody had to keep
// true — the same shape «سلاح» had before SEC-4b, and the same problem. The register is here now,
// so the board reads it: Security registers a closure on the platform directory seam and
// Operations reads it there, without importing this module (ADR-003).
//
// What crosses the seam is `PractisingLicenceFacts` — the stage, the kind, the expiry — and
// nothing else. The station the packet was filed at, the notes a clerk typed and the letters on the
// cycle stay inside this module: no consumer outside Security has a reason for them.
import { ymdOf, type PractisingLicenceFacts } from '@ecms/contracts';
import { registerPractisingLicenceLookup } from '../../../platform/directory';
import { type SecurityProfessionalLicenceDoc } from './licence.model';
import { securityProfessionalLicenceRepository } from './licence.repository';

/**
 * WHICH CYCLE "THE" CYCLE IS, when somebody has had more than one.
 *
 * A person collects a row per extraction: a refusal, then the attempt that replaced it. The
 * consumer asks one question — does this person hold a practising licence today — so one row has
 * to be chosen, and the choice is made HERE rather than by each consumer guessing.
 *
 * THE NEWEST CYCLE, which is what the repository's reads return first. Not "the issued one": a guard
 * whose licence lapsed and whose fresh packet is at the station holds no licence today, and
 * answering with last year's issued row would say he does. The consumer then reads the stage and
 * the expiry and decides, which is the division this seam is built on.
 */
export const currentCycle = (
  docs: readonly SecurityProfessionalLicenceDoc[],
): PractisingLicenceFacts | null => {
  const [newest] = docs;
  if (newest === undefined) return null;
  return {
    status: newest.status,
    kind: newest.kind,
    expiresAt: newest.expiresAt === null ? null : ymdOf(newest.expiresAt),
  };
};

/**
 * Register both shapes at module load, as the weapon seam does.
 *
 * Unscoped reads on purpose: the seam answers a FACT about a person the caller already named, it
 * does not open a register. A crew board showing who may legally guard money must not depend on
 * whether the planner also holds `professionalLicence.view` in that branch — the flag would read
 * false for an authorization reason nobody could see, which is the direction that gets somebody
 * put on a run they should not be on.
 */
export const registerPractisingLicenceSeam = (): void => {
  registerPractisingLicenceLookup(
    async (employeeId) => {
      // Through the batch read with one id, as the weapon seam does, rather than `listByEmployee`:
      // that one builds an ObjectId without checking, so a consumer passing something that is not
      // an id would get a thrown BSONError where this seam promises «nothing to say».
      const byEmployee = await securityProfessionalLicenceRepository.listByEmployeesSystem([
        employeeId,
      ]);
      return currentCycle(byEmployee.get(employeeId) ?? []);
    },
    async (employeeIds) => {
      const byEmployee =
        await securityProfessionalLicenceRepository.listByEmployeesSystem(employeeIds);
      const facts = new Map<string, PractisingLicenceFacts>();
      for (const [employeeId, docs] of byEmployee) {
        const current = currentCycle(docs);
        if (current !== null) facts.set(employeeId, current);
      }
      return facts;
    },
  );
};
