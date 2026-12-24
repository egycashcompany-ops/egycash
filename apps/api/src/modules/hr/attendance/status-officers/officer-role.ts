// The key to «تحديد موقف الموظفين» follows whoever has days to settle (design §4.2, reporting lines
// §4.7) — Compliance's reader pattern (`compliance/folders/reader-role.ts`).
//
// The owner: «وطبعاً لما يتضاف شخص كمسئول مجموعة هو بس اللى يظهرله صفحة تحديد موقف موظفين». The sidebar
// is the set of applications whose key the caller holds, so the module keeps
// `attendance.decideAsStatusOfficer` in step: given — as the managed role `hr-status-officer`, at
// `own` scope — to the LOGIN of everybody the rule names (`settlers.ts` `everybody`: the officers of
// the active groups, by title or by name, and, while the reporting lines are in use, the managers
// the org chart gives), and taken back from anybody else.
//
// THE WHOLE SET, EVERY TIME. One line on the chart, one transfer or one hire changes who settles days
// for people it does not name, so there is no list of "the logins this touched" to bring in line.
// Each run reads the company once, compares who should hold the grant with who does, and writes the
// difference. Asked for after a group save, a line or a job moved on the chart, the switch, every
// applied personnel action, a hire, a roster, every login event and at boot.
//
// Runs are COALESCED: one at a time, and at most one waiting. A roster that activates five hundred
// logins asks five hundred times and is answered by two runs, and each caller's promise resolves
// after a run that began once they had asked.
//
// Only the module's own grant is ever taken back: the same role given by an administrator at
// another scope is theirs and stays (`rbacService.removeAssignment` matches the scope).
//
// What an officer may see or settle is never decided here: every officer read and write asks the
// rule again. A grant left behind costs an empty page; a grant MISSING hides the page from
// somebody with days to settle — which is why a removal is checked again against a fresh reading.
import { logger } from '../../../../infrastructure/logging/logger';
import { rbacService } from '../../../../platform/rbac';
import { loadSettlers } from './settlers.load';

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

/** The logins that may settle somebody's days now. */
const loginsWithDays = async (): Promise<Set<string>> => {
  const { settlers, reporting } = await loadSettlers();
  return new Set([...settlers.everybody()].flatMap((id) => reporting.company.loginOf(id) ?? []));
};

/** Change one grant; a failure is a line in the log, put right by the next run. */
const change = async (userId: string, write: () => Promise<unknown>): Promise<void> => {
  try {
    await write();
  } catch (err) {
    logger.warn({ module: 'hr', err, userId }, 'a status-officer grant was not brought in line');
  }
};

const run = async (): Promise<void> => {
  try {
    const id = await roleId();
    const [wanted, holders] = await Promise.all([
      loginsWithDays(),
      rbacService.userIdsWithRoleAtScope(id, OFFICER_SCOPE),
    ]);
    const held = new Set(holders);
    const missing = [...wanted].filter((userId) => !held.has(userId));
    const extra = holders.filter((userId) => !wanted.has(userId));
    const give = (userId: string): Promise<void> =>
      change(userId, () => rbacService.ensureAssignment(userId, id, OFFICER_SCOPE));
    for (const userId of missing) await give(userId);
    for (const userId of extra) {
      await change(userId, () => rbacService.removeAssignment(userId, id, OFFICER_SCOPE));
    }
    // Another process may have named one of them between the reading and the removal, and have found
    // the grant still there. A second look puts it back, so the two converge on the last word.
    if (extra.length > 0) {
      const now = await loginsWithDays();
      for (const userId of extra) if (now.has(userId)) await give(userId);
    }
  } catch (err) {
    logger.warn({ module: 'hr', err }, 'the status-officer grants could not be brought in line');
  }
};

let running: Promise<void> | null = null;
let waiting: Promise<void> | null = null;

/** Bring every grant in line. Never throws: what it follows has happened. */
export const syncOfficerGrants = (): Promise<void> => {
  if (running === null) {
    running = run().finally(() => {
      running = null;
    });
    return running;
  }
  waiting ??= running.then(() => {
    waiting = null;
    return syncOfficerGrants();
  });
  return waiting;
};

/** Test-only: forget the cached role id, as a fresh process would. */
export const resetOfficerRoleCache = (): void => {
  officerRoleId = null;
};
