// Who the leader pickers offer — the PURE half of `leaders.service.ts`.
//
// The legacy list was every working employee of the department NAMED «الصراف الالى»
// (contad_app.js:1110-1112). ECMS's org chart owns department names, so the constant became the
// `atm.maintenanceLeaderDepartmentIds` setting — which shipped empty, and an empty list offered
// nobody: the owner's «تظهر أسماء الموظفين اللى فى ATM في Drop Down القائد … وخصوصاً عند تقفيل
// ماكينات الصيانة» (2026-11-01). While nothing is ticked on /atm/settings, the list is drawn from
// every active department whose name IS the ATM department's — the legacy rule itself, read the way
// an Arabic typist writes it: «الصراف الآلي», «الصراف الالى», «الصرافات الآلية», «إدارة الصراف
// الآلي», or ATM in English.
//
// The name test itself, `isAtmDepartmentName`, lives in `@ecms/contracts` (atm-departments.ts) since
// the CIT crew board's fallback asks it too (docs/12-planning/atm-crew-board.md §5.5); it is
// re-exported here unchanged, so this module's callers read it where they always did.
import { type AtmLeaderOptionDto } from '@ecms/contracts';
import { type DirectoryEmployee } from '../../../platform/directory';

export { isAtmDepartmentName } from '@ecms/contracts';

/**
 * The pickers' names: working employees only (an exited one is excluded the way operations
 * excludes them), each person once, in Arabic alphabetical order — the code breaks a tie, so two
 * people of one name keep one order. `nicknameOf` — «اسم الشهرة» by employee (docs/12-planning/
 * atm-crew-board.md §27) — is carried beside the name for the searches to find, and orders nothing.
 */
export const toLeaderOptions = (
  employees: readonly DirectoryEmployee[],
  nicknameOf: ReadonlyMap<string, string>,
): AtmLeaderOptionDto[] => {
  const byId = new Map<string, AtmLeaderOptionDto>();
  for (const employee of employees) {
    if (employee.status === 'exited' || byId.has(employee.employeeId)) continue;
    byId.set(employee.employeeId, {
      employeeId: employee.employeeId,
      name: employee.fullNameAr,
      code: employee.code,
      nickname: nicknameOf.get(employee.employeeId) ?? null,
    });
  }
  return [...byId.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'ar') || a.code.localeCompare(b.code),
  );
};
