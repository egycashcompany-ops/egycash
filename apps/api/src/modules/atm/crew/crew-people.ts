// The ATM people of a branch — whom «القادة والأخصائيون» lists and the ATM crew board names —
// written ONCE here, read by both (docs/12-planning/atm-crew-board.md §5.5, §8.6 step 8, R-5, X-9,
// DA-14, DA-19, §20, §21).
//
// Who is ATM in HR has ONE answer in this system, on two paths (§21, RT-4; `atmCrewStaff`,
// `@ecms/contracts`). While job titles are ticked on /atm/settings «طاقم الصراف الآلي — الوظائف»
// (`atm.crewJobTitleIds`; the owner, 2026-12-08: «عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير
// القطاع يظهر فى شاشة») → every employed holder of one of them, whatever his department. While none
// is → A4 «القادة والاخصائيين اللى متعينين من الhr انهم ATM»: the leader list's departments
// (`atmLeadersService.source()`), over `atm.maintenanceLeaderDepartmentIds` ticked on «موظفو الصراف
// الآلي — قائمة القائد». Ticked → exactly the ticked units, RAW: a ticked unit is one branch's copy,
// so a branch whose copy is not ticked has no ATM crew (DA-19, K-10). None ticked → every active
// department named for ATM, which covers every branch. The leader pickers keep the departments
// whatever the titles say. Of these people, the board's pools and slot lists offer only those whose
// role is recorded on «القادة والأخصائيون» (§20, RM-5), and its save refuses anybody else newly
// placed (`NO_ROLE`): D7's specialist (`atmCrewRoleOf`) holds only on a seat already held.
//
// "Of the branch" = HR's branch is the board's, whatever ATM's branch links say (atm-crew-lists.md
// CL-1). Nobody who has left. A person seated on the day
// who is no longer of the crew is still NAMED — `inCrew: false` — so his seat shows who holds it,
// and is never offered (DA-14).
import {
  atmCrewRoleOf,
  atmCrewStaff,
  type AtmCrewPeopleSource,
  type AtmCrewPersonDto,
  type AtmCrewStaff,
} from '@ecms/contracts';
import {
  getDirectoryEmployees,
  listDirectoryEmployeesByDepartment,
  listDirectoryEmployeesByJobTitles,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { jobTitleRepository } from '../../../platform/organization';
import { crewJobTitlesService } from '../crew-roles/crew-job-titles.service';
import { atmCrewRoleRepository } from '../crew-roles/crew-role.repository';
import { atmLeadersService } from '../leaders/leaders.service';

/** One person as both screens know him — the board adds the day's availability. */
export type AtmCrewPersonFacts = Omit<AtmCrewPersonDto, 'availability'>;

export interface AtmCrewPeople {
  /** The branch's ATM crew and the seated outsiders, leaders first, then Arabic name, then code. */
  people: AtmCrewPersonFacts[];
  /** Where the crew is drawn from: 'jobTitles', or the leader list's 'configured' | 'byName' | 'none'. */
  source: AtmCrewPeopleSource;
}

/** Leaders first, then the Arabic name, then the code — the same order on every client. */
const byRoleThenName = (a: AtmCrewPersonFacts, b: AtmCrewPersonFacts): number =>
  Number(b.role === 'leader') - Number(a.role === 'leader') ||
  a.fullNameAr.localeCompare(b.fullNameAr, 'ar') ||
  a.code.localeCompare(b.code);

/** Who is ATM in HR now: the ticked job titles, or none ticked, the leader list's departments. */
const atmCrewStaffNow = async (): Promise<AtmCrewStaff> => {
  const [jobTitleIds, departments] = await Promise.all([
    crewJobTitlesService.configured(),
    atmLeadersService.source(),
  ]);
  return atmCrewStaff(jobTitleIds, departments);
};

/**
 * Is this employee of an ATM crew — the rule of `atmCrewPeople` for one person, with a role recorded?
 * The role alone does not say so: it outlives a move out of ATM, for the day they come back.
 */
export const isOfAtmCrew = async (employee: DirectoryEmployee): Promise<boolean> => {
  if (employee.status === 'exited' || employee.branchId === null) return false;
  if ((await atmCrewRoleRepository.findByEmployee(employee.employeeId)) === null) return false;
  const staff = await atmCrewStaffNow();
  return staff.source === 'jobTitles'
    ? employee.jobTitleId != null && staff.jobTitleIds.includes(employee.jobTitleId.toLowerCase())
    : employee.departmentId !== null && staff.departmentIds.includes(employee.departmentId);
};

/**
 * The people of the board of `branchId`: the ATM crew — the holders of the ticked job titles, or none
 * ticked, the leader list's employees — of that HR branch, not exited (`inCrew: true`), and every one
 * of `seatedIds` who is not among them (`inCrew: false`), read once together.
 */
export const atmCrewPeople = async (
  branchId: string,
  seatedIds: readonly string[],
): Promise<AtmCrewPeople> => {
  const staff = await atmCrewStaffNow();
  const population =
    staff.source === 'jobTitles'
      ? await listDirectoryEmployeesByJobTitles(staff.jobTitleIds)
      : await listDirectoryEmployeesByDepartment(staff.departmentIds);

  const crew = new Map<string, DirectoryEmployee>();
  for (const employee of population) {
    if (employee.status === 'exited' || employee.branchId === null) continue;
    if (employee.branchId.toLowerCase() !== branchId) continue;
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
    source: staff.source,
  };
};
