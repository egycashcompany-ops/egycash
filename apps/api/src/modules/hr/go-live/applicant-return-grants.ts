// «إرجاع إلى مرحلة سابقة» handed to everyone who already edits a candidate — the owner's ruling
// of 6 December: "every HR user who works with applicants should be able to send an applicant back
// to an earlier stage."
//
// WHY IT IS SAFE TO HAND OUT NOW. The button was hidden because of WHERE it stood, not what it
// does: it sat beside «تعديل» and people pressed it while fixing a typo. It now lives on the stage
// bar, and the act still goes through a target picker, the server's own preview of the
// consequences, a written reason and «تأكيد الإرجاع». The accidental press is designed out, so the
// key no longer needs to be withheld to prevent one.
//
// THE PAIR. `applicant.edit` is the key that already says «this person changes candidates», so it
// is the one the new key travels beside — the same argument `working-hours-grants.ts` makes for the
// shift key. Deliberately NOT `applicant.view` (reading is not deciding), not `screening.decide` or
// `interview.decide` (deciding one stage is not undoing every stage after it), and not
// `applicant.reassign`.
//
// WHAT IT DOES NOT TOUCH (ADR-026 §4, enforced by `roleTakesGrantsAlongside`): `super-admin`, which
// holds the whole catalog already — the registry sync keeps it equal — and `platform-admin`, which
// holds the platform's keys and no module's.
//
// THE «الموارد البشرية فقط» ROLES ARE WRITTEN, and this is the one copy so far that asks for them
// (`includeDerivedHrRoles`). The owner's instruction was explicit — "accounts confined by
// `HR_ONLY_USER_IDENTIFIERS` keep it" — and the mechanism agrees with him: `hr-only-access.ts`
// derives a derivative from its source role through `ensureManagedRole`, which re-asserts the
// declared set, BUT its loop skips a derivative whose holder already carries one
// (`isDerivedHrRoleKey(role.key) → continue`). An account confined before this deploy therefore
// never passes through that derivation again, and granting only the source role would never reach
// it. So both are written: the source role, from which every LATER derivation carries the key, and
// the derivative, which is what the people already confined hold today. Writing only the derivative
// would have been the mistake — re-deriving a source role would drop it again.
//
// ONCE. A versioned run key: after the run row, a key an administrator REMOVES stays removed, and a
// role made later is an administrator's to fill from الإعدادات ← الأدوار ← HR ← المتقدمون. Without
// the row this would re-grant on every deploy and the owner could never take it away from anyone.
//
// ONE TRANSACTION: the copied keys and the run row commit together or not at all. The audit rows,
// the dropped permission snapshots and the role-changed events follow the commit.
//
// THE API ONLY, for the reason `working-hours-grants.ts` gives: the worker boots the new build
// first, and a copy made from there would land minutes before the new roles screen is being served.
import { isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  keysAdded,
  rbacService,
  type GrantAlongsidePair,
  type GrantsAlongsideResult,
} from '../../../platform/rbac';
import {
  ensureHrGoLiveRunIndexes,
  isHrGoLiveRunDone,
  recordHrGoLiveRun,
} from './go-live-run.model';

/** The run key — versioned, so another copy is a decision and never a redeploy's accident. */
export const HR_APPLICANT_RETURN_GRANTS_MARK = 'go-live:hr-applicant-return-grants:v1';

/** The one pair: whoever may edit a candidate may send that candidate back a stage. */
export const HR_APPLICANT_RETURN_GRANT_PAIRS: readonly GrantAlongsidePair[] = [
  { from: 'applicant.edit', add: ['applicantReturn.execute'] },
];

/** What the run row keeps: how many changed, and the roles BY NAME (administration data). */
export type ApplicantReturnGrantsRunOutcome = {
  rolesChanged: number;
  delegatedGrantsChanged: number;
  roles: { id: string; name: { ar: string; en: string }; added: string[] }[];
  delegatedGrants: { id: string; added: string[] }[];
};

export type ApplicantReturnGrantsOutcome =
  { status: 'alreadyDone' } | ({ status: 'done' } & ApplicantReturnGrantsRunOutcome);

/** The run row's outcome for what the copy changed. Pure. */
export const applicantReturnGrantsOutcome = (
  result: GrantsAlongsideResult,
): ApplicantReturnGrantsRunOutcome => ({
  rolesChanged: result.roles.length,
  delegatedGrantsChanged: result.delegatedGrants.length,
  roles: result.roles.map((role) => ({
    id: role.roleId,
    name: role.name,
    added: keysAdded(role.before, role.after),
  })),
  delegatedGrants: result.delegatedGrants.map((grant) => ({
    id: grant.grantId,
    added: keysAdded(grant.before, grant.after),
  })),
});

/** Run the copy. Exported so a test can drive it against a real database. */
export const copyHrApplicantReturnGrants = async (): Promise<ApplicantReturnGrantsOutcome> => {
  if (await isHrGoLiveRunDone(HR_APPLICANT_RETURN_GRANTS_MARK)) return { status: 'alreadyDone' };
  await ensureHrGoLiveRunIndexes();

  const run = await unitOfWork(async (session) => {
    if (await isHrGoLiveRunDone(HR_APPLICANT_RETURN_GRANTS_MARK, session)) {
      return { kind: 'alreadyDone' as const };
    }
    const result = await rbacService.grantAlongside(HR_APPLICANT_RETURN_GRANT_PAIRS, session, {
      includeDerivedHrRoles: true,
    });
    const outcome = applicantReturnGrantsOutcome(result);
    await recordHrGoLiveRun(HR_APPLICANT_RETURN_GRANTS_MARK, outcome, session);
    return { kind: 'done' as const, result, outcome };
  });

  if (run.kind === 'alreadyDone') return { status: 'alreadyDone' };

  // After the commit: the trail, every holder's snapshot dropped so the key is in force at their
  // next request rather than at the snapshot's TTL, and the roles screen told.
  await rbacService.afterGrantsAlongside(run.result);
  return { status: 'done', ...run.outcome };
};

/** Run it once and say what happened. Exported so a test can await it. */
export const runHrApplicantReturnGrantsGoLive = async (): Promise<void> => {
  const outcome = await copyHrApplicantReturnGrants();
  if (outcome.status === 'done') {
    logger.warn(
      outcome,
      'hr go-live: «إرجاع إلى مرحلة سابقة» was given to every role that edits a candidate — done, and never again',
    );
  }
};

/** What the api calls: start the step and carry on. Not awaited, cannot reject, skipped in tests. */
export const startHrApplicantReturnGrantsGoLive = (): void => {
  if (isTest) return;
  runHrApplicantReturnGrantsGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'hr go-live: giving out the return-to-stage grant failed — no boot was harmed',
    );
  });
};
