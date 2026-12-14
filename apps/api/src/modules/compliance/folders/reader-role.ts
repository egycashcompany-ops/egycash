// The reader's grant follows the folders' lists (design §4.2).
//
// A person sees «الملفات» in their sidebar when, and only when, at least one live folder is shared
// with the EMPLOYEE their login belongs to. The sidebar is the set of applications whose key the
// caller holds, so the module keeps `complianceFile.view` in step with the lists: given — as the
// managed reader role, at `own` scope — to the employee's login the moment they are first named,
// taken back the moment they are on no list.
//
// A folder names employees, some with no login yet. The grant lands on a login, so it is also
// re-checked when HR links a login to an employee (`hr.employee.loginLinked`, created or adopted),
// and when HR unlinks one (`hr.employee.loginUnlinked`: the role it held as theirs goes):
// the owner's «ولما الشخص يفعل حسابه أو يتم إنشاء حساب ليه يبقى يظهرله عادى». A login linked before it
// is activated holds the grant already, and sees the page from its first sign-in.
//
// Only the module's own grant is ever taken back: one of the same role an administrator made at
// another scope is theirs and stays (`rbacService.removeAssignment` matches the scope).
//
// What a reader may open is never decided here: every read asks the folder's list. A grant left
// behind (a sync that failed) costs a sidebar row and opens nothing; a grant MISSING closes the page to a listed person (its routes take the key) — which is
// why a removal is re-checked (`syncOne`) and the boot reconciles every grant.
import { logger } from '../../../infrastructure/logging/logger';
import { rbacService } from '../../../platform/rbac';
import { COMPLIANCE_READER_ROLE } from '../compliance-roles';
import { compliancePeopleService } from '../people/people.service';
import { complianceFolderRepository } from './folder.repository';

const READER_SCOPE = 'own' as const;

let readerRoleId: string | null = null;

/** The reader role's id, ensured once per process. */
const roleId = async (): Promise<string> => {
  if (readerRoleId !== null) return readerRoleId;
  const role = await rbacService.ensureManagedRole(
    COMPLIANCE_READER_ROLE.key,
    COMPLIANCE_READER_ROLE.name,
    [...COMPLIANCE_READER_ROLE.permissionKeys],
  );
  readerRoleId = String(role._id);
  return readerRoleId;
};

/** Does this login's employee appear on any live folder's list? */
const isReader = async (employeeId: string | undefined): Promise<boolean> =>
  employeeId !== undefined && (await complianceFolderRepository.isViewerAnywhere(employeeId));

/**
 * Bring one login's grant in line with the lists as they are now. A removal is checked again after
 * it lands: two writes naming the same person at the same moment can interleave — one reads «on no
 * list», the other adds them and finds the grant still there, then the first takes it away — and
 * the second look puts the grant back, so the two converge on the lists' last word.
 */
const syncOne = async (
  userId: string,
  employeeId: string | undefined,
  id: string,
): Promise<void> => {
  if (await isReader(employeeId)) {
    await rbacService.ensureAssignment(userId, id, READER_SCOPE);
    return;
  }
  const removed = await rbacService.removeAssignment(userId, id, READER_SCOPE);
  if (removed && (await isReader(employeeId))) {
    await rbacService.ensureAssignment(userId, id, READER_SCOPE);
  }
};

/**
 * Bring each of `userIds` (logins) in line. Never throws — the act it follows has happened; a login
 * whose grant could not be changed is a line in the log and is put right at the next boot
 * (`reconcileReaderGrants`).
 */
export const syncReaderLogins = async (userIds: Iterable<string>): Promise<void> => {
  const logins = [...new Set([...userIds].map((id) => id.toLowerCase()))];
  if (logins.length === 0) return;
  let id: string;
  let employees: Map<string, string>;
  try {
    id = await roleId();
    employees = await compliancePeopleService.employeesOfLogins(logins);
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the readers’ grants could not be brought in line');
    return;
  }
  for (const userId of logins) {
    try {
      await syncOne(userId, employees.get(userId), id);
    } catch (err) {
      logger.warn({ module: 'compliance', err, userId }, 'a reader grant was not brought in line');
    }
  }
};

/**
 * After a write that changed who is on a list: the login of each employee named is brought in line.
 * An employee with no login yet has nothing to grant; their login is brought in line when HR links
 * one (`syncReaderLogins` on `hr.employee.loginLinked`). Never throws.
 */
export const syncReaderGrants = async (employeeIds: Iterable<string>): Promise<void> => {
  const people = [...new Set(employeeIds)];
  if (people.length === 0) return;
  let logins: string[];
  try {
    logins = [...(await compliancePeopleService.loginsOf(people)).values()].map((user) =>
      String(user._id),
    );
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the readers’ logins could not be read');
    return;
  }
  await syncReaderLogins(logins);
};

/**
 * At boot: the login of everyone on a list holds the grant, and everyone holding the module's grant
 * is the login of someone on a list. What a failed sync left behind — a link or an unlink whose
 * event this process missed, too — is put right here.
 */
export const reconcileReaderGrants = async (): Promise<void> => {
  const id = await roleId();
  const [viewers, holders] = await Promise.all([
    complianceFolderRepository.allViewerIds(),
    rbacService.userIdsWithRoleAtScope(id, READER_SCOPE),
  ]);
  const logins = [...(await compliancePeopleService.loginsOf(viewers)).values()].map((user) =>
    String(user._id),
  );
  await syncReaderLogins([...logins, ...holders]);
};

/** Test-only: forget the cached role id, as a fresh process would. */
export const resetReaderRoleCache = (): void => {
  readerRoleId = null;
};
