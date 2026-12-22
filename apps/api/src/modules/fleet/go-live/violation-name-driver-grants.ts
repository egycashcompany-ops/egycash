// «حدد السائق» handed, once, to the branch users who read the odometer — the owner's decision of
// 14 December (B6): «أيوه اديها» (give it to the branch users the owner named).
//
// WHAT IT DOES. It adds `fleetViolation.nameDriver` to the role those branch users share. That role
// is found by what it is: it already grants `fleetOdometer.view`, and at least one of its
// assignments in force is at BRANCH scope over named branches. A role with an assignment in force
// at organization scope, or over every branch, is an organization-wide role and is never touched.
// Delegated grants are never touched either. `super-admin`, `platform-admin` and the
// «الموارد البشرية فقط» derivatives are left out, as in every copy (`roleTakesGrantsAlongside`).
//
// WHY IT HOLDS. Production cannot be inspected now, and the owner expects exactly ONE such role. So
// the step is conservative: with more than one match it changes nothing and records `held` with the
// count, and the key is given by hand on the roles screen. With no match it changes nothing and
// records that. Only an exact single match is written.
//
// ONCE. A versioned run mark on Fleet's lease (`go-live-run.model.ts`): after the run row, a key an
// administrator removes stays removed. A held run is finished too; retrying it is a new mark.
//
// WHAT IT RECORDS. Counts only, never a name: how many roles matched, how many changed, and how
// many people hold the role. The role change itself is audited under the seeding admin (B6), like
// every Fleet go-live write that a person stands behind.
//
// THE API ONLY, like the other grant copies: the copy must land as close as it can to the new code
// that serves «حدد السائق».
import { env, isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  rbacService,
  roleTakesGrantsAlongside,
  type RoleWithAssignments,
} from '../../../platform/rbac';
import { userService } from '../../../platform/users';
import {
  claimGoLiveRun,
  finishGoLiveRun,
  recordGoLiveFailure,
  recordGoLiveRefusal,
} from './go-live-run.model';

/** The run key — versioned, so another grant is a decision and never a redeploy's accident. */
export const VIOLATION_NAME_DRIVER_GRANTS_MARK = 'go-live:violation-name-driver-grants:v1';

/** A few reads and one write; the lease is the other steps' «certainly dead». */
export const VIOLATION_NAME_DRIVER_GRANTS_LEASE_MS = 30 * 60 * 1000;

/** The key the branch users already read the odometer with — how their role is found. */
export const NAME_DRIVER_FROM_KEY = 'fleetOdometer.view';

/** The key they are given. */
export const NAME_DRIVER_KEY = 'fleetViolation.nameDriver';

/** An assignment in force at `now`: not revoked, its validity window open. */
const inForce = (assignment: RoleWithAssignments['assignments'][number], now: Date): boolean =>
  !assignment.isDeleted &&
  (assignment.validFrom === null || assignment.validFrom <= now) &&
  (assignment.validTo === null || assignment.validTo > now);

/**
 * The roles that get the key (ids). Each holds `fleetOdometer.view`, takes grants alongside (never
 * super-admin, platform-admin or an HR-only derivative), has at least one assignment in force at
 * BRANCH scope over named branches, and none in force at organization scope or over every branch.
 * Counted whether or not it already holds the key, so a re-run after a crash finds the same role.
 * Pure.
 */
export const selectNameDriverRoles = (roles: readonly RoleWithAssignments[], now: Date): string[] =>
  roles
    .filter((role) => role.permissionKeys.includes(NAME_DRIVER_FROM_KEY))
    .filter((role) => roleTakesGrantsAlongside({ key: role.key }))
    .filter((role) => {
      const live = role.assignments.filter((assignment) => inForce(assignment, now));
      const orgWide = live.some(
        (assignment) => assignment.scope === 'organization' || assignment.allBranches,
      );
      return !orgWide && live.some((assignment) => assignment.scope === 'branch');
    })
    .map((role) => role.roleId)
    .sort();

/**
 * Run the step, once, and report. Exported so a test can drive it against a real database; the
 * boot uses `startViolationNameDriverGrantsGoLive` below, which is this without the waiting.
 */
export const runViolationNameDriverGrantsGoLive = async (): Promise<void> => {
  // The seeding admin authors the change (B6). Looked up BEFORE the claim, so an unseeded database
  // can try again once seeded. The refusal records the reason, never the address.
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    logger.error(
      'fleet go-live: no seeded admin to author the «حدد السائق» grant — run the seed first; nothing was granted and the run is NOT claimed',
    );
    await recordGoLiveRefusal(VIOLATION_NAME_DRIVER_GRANTS_MARK, { reason: 'no-admin' });
    return;
  }

  if (
    !(await claimGoLiveRun(
      VIOLATION_NAME_DRIVER_GRANTS_MARK,
      VIOLATION_NAME_DRIVER_GRANTS_LEASE_MS,
    ))
  ) {
    return;
  }

  try {
    const candidates = await rbacService.rolesHoldingWithAssignmentsInForce(NAME_DRIVER_FROM_KEY);
    const matched = selectNameDriverRoles(candidates, new Date());

    if (matched.length > 1) {
      await finishGoLiveRun(VIOLATION_NAME_DRIVER_GRANTS_MARK, {
        held: true,
        matchedRoles: matched.length,
        rolesChanged: 0,
      });
      logger.warn(
        { matchedRoles: matched.length },
        'fleet go-live: more than one branch role holds the odometer view; nothing was granted — give «حدد السائق» by hand on the roles screen',
      );
      return;
    }
    if (matched.length === 0) {
      await finishGoLiveRun(VIOLATION_NAME_DRIVER_GRANTS_MARK, {
        matchedRoles: 0,
        rolesChanged: 0,
      });
      logger.warn(
        'fleet go-live: no branch role holds the odometer view; nothing was granted — give «حدد السائق» by hand on the roles screen if it is needed',
      );
      return;
    }

    const result = await unitOfWork((session) =>
      rbacService.grantAlongside(
        [{ from: NAME_DRIVER_FROM_KEY, add: [NAME_DRIVER_KEY] }],
        session,
        {
          onlyRoleIds: matched,
          delegatedGrants: false,
        },
      ),
    );
    const holders = await rbacService.holderCountForRole(matched[0] ?? '');
    await finishGoLiveRun(VIOLATION_NAME_DRIVER_GRANTS_MARK, {
      matchedRoles: 1,
      rolesChanged: result.roles.length,
      holders,
    });
    // After the commit: the trail under the seeding admin, every holder's snapshot dropped so the
    // key is in force at their next request, and the roles screen told.
    await rbacService.afterGrantsAlongside(result, {
      actor: { userId: String(admin._id), ip: null, userAgent: null },
    });
    logger.warn(
      { matchedRoles: 1, rolesChanged: result.roles.length, holders },
      'fleet go-live: «حدد السائق» was given to the one branch role that reads the odometer — done, and never again',
    );
  } catch (error) {
    // The lease lapses and the next boot retries; the reason is on the row, never a name.
    await recordGoLiveFailure(VIOLATION_NAME_DRIVER_GRANTS_MARK, { reason: 'error' });
    throw error;
  }
};

/**
 * What the api calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — all for the reasons `startVehicleGoLive` gives.
 */
export const startViolationNameDriverGrantsGoLive = (): void => {
  if (isTest) return;
  void runViolationNameDriverGrantsGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'fleet go-live: giving out the «حدد السائق» grant failed — no boot was harmed',
    );
  });
};
