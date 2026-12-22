// «رفع صورة رخصة السائق أو تغييرها» and «تعديل تاريخ انتهاء رخصة السائق» handed, once, to the branch
// users who read the odometer — the owner's decision of 22 December: «التحديث يديهم» (the update
// gives them to the branch users the owner named).
//
// WHAT IT DOES. It adds `fleetDriver.editLicenseExpiry` and `fleetDriver.uploadLicenseImage` to the
// role those branch users share — found by THE SAME rule as «حدد السائق» (Part B,
// `selectNameDriverRoles`): it grants `fleetOdometer.view`, at least one of its assignments in
// force is at BRANCH scope, and none in force is at organization scope or over every branch.
// Delegated grants, `super-admin`, `platform-admin` and the HR-only derivatives are never touched.
//
// WHY IT HOLDS. With more than one match it changes nothing and records `held` with the count; the
// keys are then given by hand on the roles screen. With no match it changes nothing and records
// that. Only an exact single match is written.
//
// ONCE. A versioned run mark on Fleet's lease: after the run row, a key an administrator removes
// stays removed. A held run is finished too; retrying it is a new mark.
//
// WHAT IT RECORDS. Counts and one yes-or-no only, never a name: how many roles matched, how many
// changed, how many people hold the role, and whether the role reads «السائقين» at all
// (`roleHoldsDriverView`: the two keys act only beside `fleetDriver.view`). The role change itself
// is audited under the seeding admin, like every Fleet go-live write that a person stands behind.
//
// THE API ONLY, like the other grant copies.
import { env, isTest } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { rbacService } from '../../../platform/rbac';
import { userService } from '../../../platform/users';
import {
  claimGoLiveRun,
  finishGoLiveRun,
  recordGoLiveFailure,
  recordGoLiveRefusal,
} from './go-live-run.model';
import { NAME_DRIVER_FROM_KEY, selectNameDriverRoles } from './violation-name-driver-grants';

/** The run key — versioned, so another grant is a decision and never a redeploy's accident. */
export const DRIVER_LICENCE_NARROW_GRANTS_MARK = 'go-live:driver-licence-narrow-grants:v1';

/** A few reads and one write; the lease is the other steps' «certainly dead». */
export const DRIVER_LICENCE_NARROW_GRANTS_LEASE_MS = 30 * 60 * 1000;

/** The key the branch users already read the odometer with — how their role is found. */
export const LICENCE_NARROW_FROM_KEY = NAME_DRIVER_FROM_KEY;

/** The two keys they are given. */
export const LICENCE_NARROW_KEYS: readonly string[] = [
  'fleetDriver.editLicenseExpiry',
  'fleetDriver.uploadLicenseImage',
];

/** The key «السائقين» opens with; without it the two keys reach no driver. */
const DRIVER_VIEW_KEY = 'fleetDriver.view';

/**
 * Run the step, once, and report. Exported so a test can drive it against a real database; the
 * boot uses `startDriverLicenceNarrowGrantsGoLive` below, which is this without the waiting.
 */
export const runDriverLicenceNarrowGrantsGoLive = async (): Promise<void> => {
  // The seeding admin authors the change. Looked up BEFORE the claim, so an unseeded database can
  // try again once seeded. The refusal records the reason, never the address.
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    logger.error(
      'fleet go-live: no seeded admin to author the driver licence grants — run the seed first; nothing was granted and the run is NOT claimed',
    );
    await recordGoLiveRefusal(DRIVER_LICENCE_NARROW_GRANTS_MARK, { reason: 'no-admin' });
    return;
  }

  if (
    !(await claimGoLiveRun(
      DRIVER_LICENCE_NARROW_GRANTS_MARK,
      DRIVER_LICENCE_NARROW_GRANTS_LEASE_MS,
    ))
  ) {
    return;
  }

  try {
    const candidates =
      await rbacService.rolesHoldingWithAssignmentsInForce(LICENCE_NARROW_FROM_KEY);
    const matched = selectNameDriverRoles(candidates, new Date());

    if (matched.length > 1) {
      await finishGoLiveRun(DRIVER_LICENCE_NARROW_GRANTS_MARK, {
        held: true,
        matchedRoles: matched.length,
        rolesChanged: 0,
      });
      logger.warn(
        { matchedRoles: matched.length },
        'fleet go-live: more than one branch role holds the odometer view; nothing was granted — give the driver licence keys by hand on the roles screen',
      );
      return;
    }
    if (matched.length === 0) {
      await finishGoLiveRun(DRIVER_LICENCE_NARROW_GRANTS_MARK, {
        matchedRoles: 0,
        rolesChanged: 0,
      });
      logger.warn(
        'fleet go-live: no branch role holds the odometer view; nothing was granted — give the driver licence keys by hand on the roles screen if they are needed',
      );
      return;
    }

    const roleHoldsDriverView = candidates.some(
      (role) => role.roleId === matched[0] && role.permissionKeys.includes(DRIVER_VIEW_KEY),
    );
    const result = await unitOfWork((session) =>
      rbacService.grantAlongside(
        [{ from: LICENCE_NARROW_FROM_KEY, add: [...LICENCE_NARROW_KEYS] }],
        session,
        {
          onlyRoleIds: matched,
          delegatedGrants: false,
        },
      ),
    );
    const holders = await rbacService.holderCountForRole(matched[0] ?? '');
    await finishGoLiveRun(DRIVER_LICENCE_NARROW_GRANTS_MARK, {
      matchedRoles: 1,
      rolesChanged: result.roles.length,
      holders,
      roleHoldsDriverView,
    });
    // After the commit: the trail under the seeding admin, every holder's snapshot dropped so the
    // keys are in force at their next request, and the roles screen told.
    await rbacService.afterGrantsAlongside(result, {
      actor: { userId: String(admin._id), ip: null, userAgent: null },
    });
    logger.warn(
      { matchedRoles: 1, rolesChanged: result.roles.length, holders, roleHoldsDriverView },
      'fleet go-live: the driver licence keys were given to the one branch role that reads the odometer — done, and never again',
    );
  } catch (error) {
    // The lease lapses and the next boot retries; the reason is on the row, never a name.
    await recordGoLiveFailure(DRIVER_LICENCE_NARROW_GRANTS_MARK, { reason: 'error' });
    throw error;
  }
};

/**
 * What the api calls: start the step and carry on. Not awaited, cannot reject, and skipped under
 * test — all for the reasons `startVehicleGoLive` gives.
 */
export const startDriverLicenceNarrowGrantsGoLive = (): void => {
  if (isTest) return;
  void runDriverLicenceNarrowGrantsGoLive().catch((error: unknown) => {
    logger.error(
      { err: error },
      'fleet go-live: giving out the driver licence keys failed — no boot was harmed',
    );
  });
};
