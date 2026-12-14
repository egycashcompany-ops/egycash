// The officer's grant follows the groups (design §4.2) — Compliance's reader pattern
// (`compliance/folders/reader-role.ts`), applied to «مسؤولو المواقف».
//
// The owner: «وطبعاً لما يتضاف شخص كمسئول مجموعة هو بس اللى يظهرله صفحة تحديد موقف موظفين». The sidebar
// is the set of applications whose key the caller holds, so the module keeps
// `attendance.decideAsStatusOfficer` in step with the groups: given — as the managed role
// `hr-status-officer`, at `own` scope — to the LOGIN of an officer (§0: an employee named on a live,
// active group, serving, through an active login linked to them), taken back from anybody else.
//
// A group names employees, some with no login yet; the grant lands on a login. So the rule changes
// outside a group save in four ways, and each is asked on every sync: a suspension that keeps the
// login stops a person serving without touching any group; an account switched off or on — and an
// invited login activated for the first time; a login LINKED to an employee — created for them or
// adopted; and a login UNLINKED, which acts for nobody after. An officer named before they had an
// account can act once a login linked to them is active: an active account adopted at once, a login
// HR creates when the person activates it («ولما الشخص يفعل حسابه أو يتم إنشاء حساب ليه يبقى يظهرله
// عادى»). The event subscriptions in `hr.module.ts` re-sync one person when each happens.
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
import { loginsOfEmployees, servingEmployeeOf, servingLogins } from './people';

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

/** Is this login an officer's right now (§0)? Both halves read fresh. */
const isOfficerNow = async (userId: string): Promise<boolean> => {
  const employeeId = await servingEmployeeOf(userId);
  return employeeId !== null && (await statusOfficerGroupRepository.isOfficerAnywhere(employeeId));
};

/**
 * Bring one login's grant in line with the groups and its employee file as they are now.
 * `employeeId` is the serving employee the batch read found behind it, or undefined when it may not
 * act. A removal is checked again after it lands: two saves naming the same person at the same
 * moment can interleave — one reads «on no group», the other adds them and finds the grant still
 * there, then the first takes it away — and the second look puts the grant back, so the two
 * converge on the groups' last word.
 */
const syncOne = async (
  userId: string,
  id: string,
  employeeId: string | undefined,
): Promise<void> => {
  if (
    employeeId !== undefined &&
    (await statusOfficerGroupRepository.isOfficerAnywhere(employeeId))
  ) {
    await rbacService.ensureAssignment(userId, id, OFFICER_SCOPE);
    return;
  }
  const removed = await rbacService.removeAssignment(userId, id, OFFICER_SCOPE);
  if (removed && (await isOfficerNow(userId))) {
    await rbacService.ensureAssignment(userId, id, OFFICER_SCOPE);
  }
};

/**
 * After anything that may have changed whose login acts as an officer — a suspension, a
 * reinstatement, a rehire, an account switched off or on, a login linked to an employee: each login
 * is brought in line. Never throws: what it follows has happened, and a login whose grant could not
 * be changed is a line in the log, put right at the next boot (`reconcileOfficerGrants`).
 */
export const syncOfficerGrants = async (userIds: Iterable<string>): Promise<void> => {
  const people = [...new Set([...userIds].map((userId) => userId.toLowerCase()))];
  if (people.length === 0) return;
  let id: string;
  let serving: Map<string, string>;
  try {
    id = await roleId();
    serving = await servingLogins(people);
  } catch (err) {
    logger.warn({ module: 'hr', err }, 'the status-officer grants could not be brought in line');
    return;
  }
  for (const userId of people) {
    try {
      await syncOne(userId, id, serving.get(userId));
    } catch (err) {
      logger.warn({ module: 'hr', err, userId }, 'a status-officer grant was not brought in line');
    }
  }
};

/**
 * After a group save: the logins of the employees it named before and after it. An employee with no
 * login has nothing to grant yet; their login is brought in line when one is linked. Never throws.
 */
export const syncOfficerGrantsOfEmployees = async (
  employeeIds: Iterable<string>,
): Promise<void> => {
  const employees = [...new Set(employeeIds)];
  if (employees.length === 0) return;
  let logins: string[];
  try {
    logins = [...(await loginsOfEmployees(employees)).values()].map((user) => String(user._id));
  } catch (err) {
    logger.warn({ module: 'hr', err }, 'the status officers’ logins could not be read');
    return;
  }
  await syncOfficerGrants(logins);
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
 * At boot: the login of everyone an active group names holds the grant if they serve, and everyone
 * holding the module's grant is an officer's login. What a failed sync left behind — a link or an
 * unlink whose event this process missed, too — is put right here, and the role's single key is
 * restored on the way (`roleId`).
 */
export const reconcileOfficerGrants = async (): Promise<void> => {
  const id = await roleId();
  const [officers, holders] = await Promise.all([
    statusOfficerGroupRepository.allOfficerIds(),
    rbacService.userIdsWithRoleAtScope(id, OFFICER_SCOPE),
  ]);
  const logins = [...(await loginsOfEmployees(officers)).values()].map((user) => String(user._id));
  await syncOfficerGrants([...logins, ...holders]);
};

/** Test-only: forget the cached role id, as a fresh process would. */
export const resetOfficerRoleCache = (): void => {
  officerRoleId = null;
};
