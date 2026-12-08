// The ATM people of a branch — whom «القادة والأخصائيون» lists and the ATM crew board names —
// written ONCE here, read by both (docs/12-planning/atm-crew-board.md §5.5, §8.6 step 8, R-5, X-9,
// DA-14, DA-19, §20).
//
// A4 «القادة والاخصائيين اللى متعينين من الhr انهم ATM». Who is ATM in HR has ONE answer in this
// system: the leader list's (`atmLeadersService.source()`), over the existing setting
// `atm.maintenanceLeaderDepartmentIds` ticked on /atm/settings «موظفو الصراف الآلي — قائمة القائد» —
// "who staffs the ATM department is one fact about the company" (atm.settings.ts). Ticked → exactly
// the ticked units, RAW: a ticked unit is one branch's copy, so a branch whose copy is not ticked has
// no ATM crew (DA-19, K-10). None ticked → every active department named for ATM, which covers every
// branch. So these are the people the leader pickers offer, each in their branch. Of them, the
// board's pools and slot lists offer only those whose role is recorded on «القادة والأخصائيون»
// (§20, RM-5), and its save refuses anybody else newly placed (`NO_ROLE`): D7's specialist
// (`atmCrewRoleOf`) holds only on a seat already held.
//
// "Of the branch" = HR's branch filed as the board's (`branchesFiledAs`, X-9): a linked source's
// people are its target's, as everywhere on /atm. Nobody who has left. A person seated on the day
// who is no longer of the crew is still NAMED — `inCrew: false` — so his seat shows who holds it,
// and is never offered (DA-14).
import {
  atmCrewRoleOf,
  type AtmCrewPersonDto,
  type AtmLeaderDepartmentsSource,
} from '@ecms/contracts';
import {
  getDirectoryEmployees,
  listDirectoryEmployeesByDepartment,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { jobTitleRepository } from '../../../platform/organization';
import { atmCrewRoleRepository } from '../crew-roles/crew-role.repository';
import { atmLeadersService } from '../leaders/leaders.service';
import { branchesFiledAs, loadAtmBranchLinks } from '../shared/atm-context';
import { type AtmBranchLinks } from './crew-branch';

/** One person as both screens know him — the board adds the day's availability. */
export type AtmCrewPersonFacts = Omit<AtmCrewPersonDto, 'availability'>;

export interface AtmCrewPeople {
  /** The branch's ATM crew and the seated outsiders, leaders first, then Arabic name, then code. */
  people: AtmCrewPersonFacts[];
  /** Where the leader list draws from: 'configured' | 'byName' | 'none'. */
  source: AtmLeaderDepartmentsSource;
}

/** Leaders first, then the Arabic name, then the code — the same order on every client. */
const byRoleThenName = (a: AtmCrewPersonFacts, b: AtmCrewPersonFacts): number =>
  Number(b.role === 'leader') - Number(a.role === 'leader') ||
  a.fullNameAr.localeCompare(b.fullNameAr, 'ar') ||
  a.code.localeCompare(b.code);

/**
 * The people of the board of `branchId` (already resolved through the links): the leader list's
 * employees whose HR branch is filed as it, not exited (`inCrew: true`), and every one of
 * `seatedIds` who is not among them (`inCrew: false`), read once together. `links`: the ones the
 * request already read, else the stored ones.
 */
export const atmCrewPeople = async (
  branchId: string,
  seatedIds: readonly string[],
  links?: AtmBranchLinks,
): Promise<AtmCrewPeople> => {
  const filedAs = new Set(branchesFiledAs(links ?? (await loadAtmBranchLinks()), branchId));
  const { effectiveIds, source } = await atmLeadersService.source();

  const crew = new Map<string, DirectoryEmployee>();
  for (const employee of await listDirectoryEmployeesByDepartment(effectiveIds)) {
    if (employee.status === 'exited' || employee.branchId === null) continue;
    if (!filedAs.has(employee.branchId.toLowerCase())) continue;
    if (!crew.has(employee.employeeId)) crew.set(employee.employeeId, employee);
  }
  const outsiderIds = [...new Set(seatedIds)].filter((id) => !crew.has(id));
  const outsiders =
    outsiderIds.length === 0 ? [] : [...(await getDirectoryEmployees(outsiderIds)).values()];

  const everyone = [...crew.values(), ...outsiders];
  const ids = everyone.map((employee) => employee.employeeId);
  const [roles, titles] = await Promise.all([
    atmCrewRoleRepository.findByEmployees(ids),
    jobTitleRepository.findByIdsSystem([
      ...new Set(
        everyone
          .map((employee) => employee.jobTitleId ?? null)
          .filter((id): id is string => id !== null),
      ),
    ]),
  ]);
  const roleOf = new Map(roles.map((row) => [String(row.employeeId), row.role]));
  const titleOf = new Map(
    titles.map((title) => [String(title._id), { ar: title.name.ar, en: title.name.en }]),
  );

  const toFacts = (employee: DirectoryEmployee, inCrew: boolean): AtmCrewPersonFacts => {
    const recorded = roleOf.get(employee.employeeId);
    const titleId = employee.jobTitleId ?? null;
    const title = titleId === null ? undefined : titleOf.get(titleId);
    return {
      employeeId: employee.employeeId,
      code: employee.code,
      fullNameAr: employee.fullNameAr,
      status: employee.status,
      jobTitle: titleId === null || title === undefined ? null : { id: titleId, name: title },
      phone: employee.phone,
      branchId: employee.branchId,
      role: atmCrewRoleOf(recorded),
      roleRecorded: recorded !== undefined,
      inCrew,
    };
  };

  return {
    people: [
      ...[...crew.values()].map((employee) => toFacts(employee, true)),
      ...outsiders.map((employee) => toFacts(employee, false)),
    ].sort(byRoleThenName),
    source,
  };
};
