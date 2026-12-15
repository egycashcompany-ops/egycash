// «مسؤولو المواقف» handed, once, to everyone who already clears the old-day attendance queue —
// the owner's decision of 13 December (design D-SO-6): editing the status officers is a new
// permission, given to HR's attendance managers. «ok start with your recommendation».
//
// THE PAIR. `attendance.decideApprove` is the key held by the people who already govern other
// people's attendance decisions: it clears the decisions managers make about days older than the
// window, and it is deliberately separate from `attendance.decide` so that the deciding manager is
// not also the one approving. Naming who settles whose day is the same governance, so the new key
// travels beside it. Deliberately NOT `attendance.decide` (a manager deciding his own people's days
// is not the one who decides who else may), not `attendance.view` (reading is not governing), and
// not `attendance.manageWorkingHours` (setting the hours is not judging anybody's day).
//
// THIS WIDENS, by the owner's decision, where the copies before it split an old power: a holder of
// `decideApprove` cannot record a decision, and with this key can name others who do. It cannot name
// itself — the group service refuses a holder naming themselves an officer (design §4.2) — so the
// separation the two attendance keys keep survives.
//
// WHAT IT DOES NOT TOUCH (ADR-026 §4, enforced by `roleTakesGrantsAlongside`): `super-admin`, which
// holds the whole catalog already — the registry sync keeps it equal — and `platform-admin`, which
// holds the platform's keys and no module's. The «الموارد البشرية فقط» derivatives ARE written
// (`includeDerivedHrRoles`), for the reason `applicant-return-grants.ts` gives: an account confined
// before this deploy never passes through the derivation again.
//
// ONCE. A versioned run key: after the run row, a key an administrator REMOVES stays removed, and a
// role made later is an administrator's to fill. Without the row this would re-grant on every
// deploy and the owner could never take the tab away from anyone.
//
// ONE TRANSACTION: the copied keys and the run row commit together or not at all. The audit rows,
// the dropped permission snapshots and the role-changed events follow the commit.
//
// THE API ONLY, for the reason `working-hours-grants.ts` gives: the worker boots the new build
// first, and a copy made from there would land minutes before the new roles screen is served.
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
export const HR_STATUS_OFFICER_GRANTS_MARK = 'go-live:hr-status-officer-grants:v1';

/** The one pair: whoever clears the old-day decision queue may name who settles whose day. */
export const HR_STATUS_OFFICER_GRANT_PAIRS: readonly GrantAlongsidePair[] = [
  { from: 'attendance.decideApprove', add: ['attendance.manageStatusOfficers'] },
];

/** What the run row keeps: how many changed, and the roles BY NAME (administration data). */
export type StatusOfficerGrantsRunOutcome = {
  rolesChanged: number;
  delegatedGrantsChanged: number;
  roles: { id: string; name: { ar: string; en: string }; added: string[] }[];
  delegatedGrants: { id: string; added: string[] }[];
};

export type StatusOfficerGrantsOutcome =
  { status: 'alreadyDone' } | ({ status: 'done' } & StatusOfficerGrantsRunOutcome);

/** The run row's outcome for what the copy changed. Pure. */
export const statusOfficerGrantsOutcome = (
  result: GrantsAlongsideResult,
): StatusOfficerGrantsRunOutcome => ({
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
export const copyHrStatusOfficerGrants = async (): Promise<StatusOfficerGrantsOutcome> => {
  if (await isHrGoLiveRunDone(HR_STATUS_OFFICER_GRANTS_MARK)) return { status: 'alreadyDone' };
  await ensureHrGoLiveRunIndexes();

  const run = await unitOfWork(async (session) => {
    if (await isHrGoLiveRunDone(HR_STATUS_OFFICER_GRANTS_MARK, session)) {
      return { kind: 'alreadyDone' as const };
    }
    const result = await rbacService.grantAlongside(HR_STATUS_OFFICER_GRANT_PAIRS, session, {
      includeDerivedHrRoles: true,
    });
    const outcome = statusOfficerGrantsOutcome(result);
    await recordHrGoLiveRun(HR_STATUS_OFFICER_GRANTS_MARK, outcome, session);
    return { kind: 'done' as const, result, outcome };
  });

  if (run.kind === 'alreadyDone') return { status: 'alreadyDone' };

  // After the commit: the trail, every holder's snapshot dropped so the key is in force at their
  // next request rather than at the snapshot's TTL, and the roles screen told.
  await rbacService.afterGrantsAlongside(run.result);
  return { status: 'done', ...run.outcome };
};

/** Run it once and say what happened. Exported so a test can await it. */
export const runHrStatusOfficerGrantsGoLive = async (): Promise<void> => {
  const outcome = await copyHrStatusOfficerGrants();
  if (outcome.status === 'done') {
    logger.warn(
      outcome,
      'hr go-live: «مسؤولو المواقف» was given to every role that approves old-day attendance decisions — done, and never again',
    );
  }
};

/** What the api calls: start the step and carry on. Not awaited, cannot reject, skipped in tests. */
export const startHrStatusOfficerGrantsGoLive = (): void => {
  if (isTest) return;
  runHrStatusOfficerGrantsGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'hr go-live: giving out the status-officers grant failed — no boot was harmed',
    );
  });
};
