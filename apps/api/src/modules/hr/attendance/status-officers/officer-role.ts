// The officer's grant follows the groups (design §4.2) — Compliance's reader pattern
// (`compliance/folders/reader-role.ts`), applied to «مسؤولو المواقف».
//
// The owner: «وطبعاً لما يتضاف شخص كمسئول مجموعة هو بس اللى يظهرله صفحة تحديد موقف موظفين». The sidebar
// is the set of applications whose key the caller holds, so the module keeps
// `attendance.decideAsStatusOfficer` in step with the groups: given — as the managed role
// `hr-status-officer`, at `own` scope — to a person who is an OFFICER (§0: named on a live, active
// group, and a serving employee login), taken back from anybody who is not.
//
// Both halves of that rule change outside a group save, so both are asked on every sync: a
// suspension that keeps the login stops a person serving without touching any group, and the two
// event subscriptions in `hr.module.ts` re-sync one person when it happens.
//
// Only the module's own grant is ever taken back: the same role given by an administrator at
// another scope is theirs and stays (`rbacService.removeAssignment` matches the scope).
//
// What an officer may see or settle is never decided here: every officer read and write asks the
// groups and the serving check again. A grant left behind costs an empty page; a grant MISSING
// hides the page from an officer — which is why a removal is re-checked (`syncOne`) and the boot
// reconciles every grant.
import { logger } from '../../../../infrastructure/logging/logger';
import { rbacService } from '../../../../platform/rbac';
import { employeeRepository } from '../../employee-management/employees';
import { statusOfficerGroupRepository } from './group.repository';
import { isServingEmployeeLogin, servingUserIds } from './people';

/** The managed role the module hands out. Its one key opens the officer's API and nothing else. */
export const STATUS_OFFICER_ROLE = {
  /** Found by this key at every boot — renaming it would seed a second role. */
  key: 'hr-status-officer',
  name: { ar: 'مسؤول مواقف الحضور', en: 'Attendance status officer' },
  permissionKeys: ['attendance.decideAsStatusOfficer'],
} as const;

const OFFICER_SCOPE = 'own' as const;

let officerRoleId: string | null = null;

/**
 * The officer role's id, ensured once per process. Ensuring it also puts its single key back: a
 * managed role's keys are re-asserted, so a key an administrator added on the roles screen goes.
 */
const roleId = async (): Promise<string> => {
  if (officerRoleId !== null) return officerRoleId;
  const role = await rbacService.ensureManagedRole(
    STATUS_OFFICER_ROLE.key,
    STATUS_OFFICER_ROLE.name,
    [...STATUS_OFFICER_ROLE.permissionKeys],
  );
  officerRoleId = String(role._id);
  return officerRoleId;
};

/** Is this person an officer right now (§0)? Both halves read fresh. */
const isOfficerNow = async (userId: string): Promise<boolean> =>
  (await statusOfficerGroupRepository.isOfficerAnywhere(userId)) &&
  (await isServingEmployeeLogin(userId));

/**
 * Bring one person's grant in line with the groups and their employee file as they are now.
 * `serving` is the batch answer read for the whole sync. A removal is checked again after it
 * lands: two saves naming the same person at the same moment can interleave — one reads «on no
 * group», the other adds them and finds the grant still there, then the first takes it away — and
 * the second look puts the grant back, so the two converge on the groups' last word.
 */
const syncOne = async (userId: string, id: string, serving: boolean): Promise<void> => {
  if (serving && (await statusOfficerGroupRepository.isOfficerAnywhere(userId))) {
    await rbacService.ensureAssignment(userId, id, OFFICER_SCOPE);
    return;
  }
  const removed = await rbacService.removeAssignment(userId, id, OFFICER_SCOPE);
  if (removed && (await isOfficerNow(userId))) {
    await rbacService.ensureAssignment(userId, id, OFFICER_SCOPE);
  }
};

/**
 * After anything that may have changed who is an officer — a group save (each person named before
 * it and after it), a suspension, a reinstatement, a rehire, an account switched off or on: each
 * person is brought in line. Never throws: what it follows has happened, and a person whose grant
 * could not be changed is a line in the log, put right at the next boot (`reconcileOfficerGrants`).
 */
export const syncOfficerGrants = async (userIds: Iterable<string>): Promise<void> => {
  const people = [...new Set([...userIds].map((userId) => userId.toLowerCase()))];
  if (people.length === 0) return;
  let id: string;
  let serving: Set<string>;
  try {
    id = await roleId();
    serving = await servingUserIds(people);
  } catch (err) {
    logger.warn({ module: 'hr', err }, 'the status-officer grants could not be brought in line');
    return;
  }
  for (const userId of people) {
    try {
      await syncOne(userId, id, serving.has(userId));
    } catch (err) {
      logger.warn({ module: 'hr', err, userId }, 'a status-officer grant was not brought in line');
    }
  }
};

/**
 * A suspension, a reinstatement or a rehire changed whether this employee serves: re-sync their
 * login's grant. Never throws, like `syncOfficerGrants`; an employee with no login has nothing to sync.
 */
export const syncOfficerGrantOfEmployee = async (employeeId: string): Promise<void> => {
  try {
    const [employee] = await employeeRepository.findByIdsSystem([employeeId]);
    if (employee === undefined || employee.userId == null) return;
    await syncOfficerGrants([String(employee.userId)]);
  } catch (err) {
    logger.warn({ module: 'hr', err, employeeId }, 'a status-officer grant was not re-synced');
  }
};

/**
 * At boot: everyone an active group names holds the grant if they serve, and everyone holding the
 * module's grant is an officer. What a failed `syncOfficerGrants` left behind is put right here,
 * and the role's single key is restored on the way (`roleId`).
 */
export const reconcileOfficerGrants = async (): Promise<void> => {
  const id = await roleId();
  const [officers, holders] = await Promise.all([
    statusOfficerGroupRepository.allOfficerIds(),
    rbacService.userIdsWithRoleAtScope(id, OFFICER_SCOPE),
  ]);
  await syncOfficerGrants([...officers, ...holders]);
};

/** Test-only: forget the cached role id, as a fresh process would. */
export const resetOfficerRoleCache = (): void => {
  officerRoleId = null;
};
