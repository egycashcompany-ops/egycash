// The key to «مهمات الموظفين» follows whoever has a use for the page (design §15) — the pattern of
// HR's status officers (`hr/attendance/status-officers/officer-role.ts`).
//
// The owner, 2026-12-29: «عايز أشيل دا عرض مهمات الموظفين من الخدمة الذاتية للموظفين». Every employee held
// `itEmployeeTask.view` through Employee Self-Service, and so had an IT section with an empty page:
// since 2026-12-08 only IT staff can be given a task (§13.1). The key left the role. The people below
// hold it through a managed role instead, at `own`:
//
//   • IT STAFF — the current employees of the departments in «فنيو الدعم الفني», who can be given a task;
//   • whoever holds `itEmployeeTask.assign`, at any scope — the page and its sidebar row are guarded on
//     the view key, and an assigner had it from self-service;
//   • whoever is on an OPEN task, as an assignee or its creator — a task given before §13.1, or to
//     somebody who has left IT since, is still theirs to finish.
//
// ONLY AMONG THE HOLDERS OF EMPLOYEE SELF-SERVICE IN FORCE, so this gives nobody a key they did not
// have: an account confined to HR, whose self-service was replaced by its HR half, still cannot open
// the page or be given a task (§5.2, step 5).
//
// THE WHOLE SET, EVERY TIME, and runs COALESCED — one at a time, at most one waiting — for the
// officers' reasons: a department ticked in the settings or one roster changes it for people no event
// names. Asked for at boot, after what usually changes it — a personnel action, a roster, a login
// linked, a change to the IT departments, a role or an assignment changed — and every ten minutes
// (`it.module.ts`), for what no event tells: a delegated grant, a grant whose window opens or closes
// or is renewed, a task that closed.
//
// Only the module's own grant is ever taken back: the same role given by an administrator at another
// scope is theirs and stays. What a person may open is never decided here: every read asks the read
// rule (§5.1). A grant left behind costs an empty page; one missing hides the page from somebody with
// a task — so a removal is checked again against a fresh reading.
import { IT_EMPLOYEE_TASK_ASSIGN, IT_EMPLOYEE_TASK_VIEW } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { rbacService } from '../../../platform/rbac';
import { itStaffLogins } from './employee-task-people';
import { itEmployeeTaskRepository } from './employee-task.repository';

/** The managed role the module hands out. Its one key opens one's own tasks and nothing else. */
export const EMPLOYEE_TASK_MEMBER_ROLE = {
  /** Found by this key at every boot — renaming it would seed a second role. */
  key: 'it-employee-task-member',
  name: { ar: 'مهمات تقنية المعلومات', en: 'IT employee tasks' },
  permissionKeys: [IT_EMPLOYEE_TASK_VIEW],
} as const;

const MEMBER_SCOPE = 'own' as const;

let memberRoleId: string | null = null;

/** The role's id, ensured once per process — which also puts its single key back. */
const roleId = async (): Promise<string> => {
  if (memberRoleId !== null) return memberRoleId;
  const role = await rbacService.ensureManagedRole(
    EMPLOYEE_TASK_MEMBER_ROLE.key,
    EMPLOYEE_TASK_MEMBER_ROLE.name,
    [...EMPLOYEE_TASK_MEMBER_ROLE.permissionKeys],
  );
  memberRoleId = String(role._id);
  return memberRoleId;
};

/** The logins that have a use for the page now, among those holding self-service. */
const loginsWithTasks = async (): Promise<Set<string>> => {
  const [employees, staff, assigners, onOpenTasks] = await Promise.all([
    rbacService.userIdsWithSystemRoleInForce('employee-self-service'),
    itStaffLogins(),
    rbacService.userIdsHoldingAtAnyScope(IT_EMPLOYEE_TASK_ASSIGN),
    itEmployeeTaskRepository.peopleOnOpenTasks(),
  ]);
  const wanted = new Set([...staff, ...assigners, ...onOpenTasks]);
  return new Set(employees.filter((userId) => wanted.has(userId)));
};

/** Change one grant; a failure is a line in the log, put right by the next run. */
const change = async (userId: string, write: () => Promise<unknown>): Promise<boolean> => {
  try {
    await write();
    return true;
  } catch (err) {
    logger.warn({ module: 'it', err, userId }, 'an employee-tasks grant was not brought in line');
    return false;
  }
};

const run = async (): Promise<boolean> => {
  try {
    const id = await roleId();
    const [wanted, holders] = await Promise.all([
      loginsWithTasks(),
      rbacService.userIdsWithRoleAtScope(id, MEMBER_SCOPE),
    ]);
    const held = new Set(holders);
    const missing = [...wanted].filter((userId) => !held.has(userId));
    const extra = holders.filter((userId) => !wanted.has(userId));
    const give = (userId: string): Promise<boolean> =>
      change(userId, () => rbacService.ensureAssignment(userId, id, MEMBER_SCOPE));
    let inLine = true;
    for (const userId of missing) inLine = (await give(userId)) && inLine;
    for (const userId of extra) {
      const taken = await change(userId, () =>
        rbacService.removeAssignment(userId, id, MEMBER_SCOPE),
      );
      inLine = taken && inLine;
    }
    // Another process may have given one of them a task, or a place in IT, between the reading and the
    // removal, and have found the grant still there. A second look puts it back.
    if (extra.length > 0) {
      const now = await loginsWithTasks();
      for (const userId of extra) if (now.has(userId)) inLine = (await give(userId)) && inLine;
    }
    return inLine;
  } catch (err) {
    logger.warn({ module: 'it', err }, 'the employee-tasks grants could not be brought in line');
    return false;
  }
};

let running: Promise<boolean> | null = null;
let waiting: Promise<boolean> | null = null;

/**
 * Bring every grant in line, and say whether the whole set is. Never throws: what it follows has
 * happened. The promise resolves after a run that began once the caller had asked.
 */
export const syncEmployeeTaskGrants = (): Promise<boolean> => {
  if (running === null) {
    running = run().finally(() => {
      running = null;
    });
    return running;
  }
  waiting ??= running.then(() => {
    waiting = null;
    return syncEmployeeTaskGrants();
  });
  return waiting;
};

/** Test-only: forget the cached role id, as a fresh process would. */
export const resetEmployeeTaskRoleCache = (): void => {
  memberRoleId = null;
};
