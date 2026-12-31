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
//
// «ليس ضمن التشغيلة» (§26, the owner, 2026-12-24) is said of a person on «القادة والأخصائيون», and is
// the same thing: HR's holder of an ATM title who is not of the crew. So it is read here and nowhere
// else — `inCrew: false`, named only where seated — and every rule that asks the crew already holds:
// the pools, the save (`NOT_CREW`), the standing crew on a day, «تشغيلتي». Only the roles page, where
// it is set and taken back, still lists them (`atmCrewRolePeople`). A seat they hold is theirs until a
// desk frees it: on a day that goes out they are told of it and read it as anybody on it does.
//
// «اسم الشهرة» (§27, the owner, 2026-12-30) is read here for both screens too, whoever the person is:
// the searches find it beside the name and the code, and it decides nothing.
import {
  atmCrewRoleOf,
  atmCrewStaff,
  type AtmCrewPeopleSource,
  type AtmCrewPersonDto,
  type AtmCrewRoleChoice,
  type AtmCrewRolePersonDto,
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
import { atmCrewNicknameRepository } from '../crew-roles/crew-nickname.repository';
import { atmCrewRoleRepository } from '../crew-roles/crew-role.repository';
import { atmLeadersService } from '../leaders/leaders.service';

/** One person as both screens know him — the board adds the day's availability. */
export type AtmCrewPersonFacts = Omit<AtmCrewPersonDto, 'availability'>;

export interface AtmCrewPeople {
  /** The branch's ATM crew and the seated outsiders, leaders first, then Arabic name, then code. */
  people: AtmCrewPersonFacts[];
  /** Where the crew is drawn from: 'jobTitles', or the leader list's 'configured' | 'byName' | 'none'. */
  source: AtmCrewPeopleSource;
  /** How many of HR's ATM people of the branch are «ليس ضمن التشغيلة» — why a crew may be empty. */
  notInCrew: number;
}

type Ordered = Pick<AtmCrewRolePersonDto, 'role' | 'fullNameAr' | 'code'>;
/** Leaders first, then the Arabic name, then the code — the same order on every client. */
const byRoleThenName = (a: Ordered, b: Ordered): number =>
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
  const recorded = await atmCrewRoleRepository.findByEmployee(employee.employeeId);
  if (recorded === null || recorded.role === 'notInCrew') return false;
  const staff = await atmCrewStaffNow();
  return staff.source === 'jobTitles'
    ? employee.jobTitleId != null && staff.jobTitleIds.includes(employee.jobTitleId.toLowerCase())
    : employee.departmentId !== null && staff.departmentIds.includes(employee.departmentId);
};

/** HR's ATM people of a branch and the seated others, with what is recorded of each. */
interface AtmStaffRead {
  /** The holders of the ticked job titles, or none ticked, the leader list's employees; none exited. */
  staff: DirectoryEmployee[];
  /** Everybody else of the ids asked. */
  outsiders: DirectoryEmployee[];
  choiceOf: ReadonlyMap<string, AtmCrewRoleChoice>;
  nicknameOf: ReadonlyMap<string, string>;
  titleOf: (employee: DirectoryEmployee) => AtmCrewPersonDto['jobTitle'];
  source: AtmCrewPeopleSource;
}

const readAtmStaff = async (
  branchId: string,
  seatedIds: readonly string[],
): Promise<AtmStaffRead> => {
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
  const [roles, nicknames, titles] = await Promise.all([
    atmCrewRoleRepository.findByEmployees(ids),
    atmCrewNicknameRepository.namesOf(ids),
    jobTitleRepository.findByIdsSystem([
      ...new Set(
        everyone
          .map((employee) => employee.jobTitleId ?? null)
          .filter((id): id is string => id !== null),
      ),
    ]),
  ]);
  const names = new Map(
    titles.map((title) => [String(title._id), { ar: title.name.ar, en: title.name.en }]),
  );
  return {
    staff: [...crew.values()],
    outsiders,
    choiceOf: new Map(roles.map((row) => [String(row.employeeId), row.role])),
    nicknameOf: nicknames,
    titleOf: (employee) => {
      const id = employee.jobTitleId ?? null;
      const name = id === null ? undefined : names.get(id);
      return id === null || name === undefined ? null : { id, name };
    },
    source: staff.source,
  };
};

/**
 * The people of the board of `branchId`: the ATM crew — HR's ATM people of that branch but those
 * recorded «ليس ضمن التشغيلة» (`inCrew: true`) — and every one of `seatedIds` who is not among them
 * (`inCrew: false`), read once together.
 */
export const atmCrewPeople = async (
  branchId: string,
  seatedIds: readonly string[],
): Promise<AtmCrewPeople> => {
  const { staff, outsiders, choiceOf, nicknameOf, titleOf, source } = await readAtmStaff(
    branchId,
    seatedIds,
  );
  const seated = new Set(seatedIds);
  const leftOut = ({ employeeId }: DirectoryEmployee): boolean =>
    choiceOf.get(employeeId) === 'notInCrew';
  const toFacts = (employee: DirectoryEmployee, inCrew: boolean): AtmCrewPersonFacts => {
    const recorded = choiceOf.get(employee.employeeId);
    return {
      employeeId: employee.employeeId,
      code: employee.code,
      fullNameAr: employee.fullNameAr,
      nickname: nicknameOf.get(employee.employeeId) ?? null,
      status: employee.status,
      jobTitle: titleOf(employee),
      phone: employee.phone,
      branchId: employee.branchId,
      role: atmCrewRoleOf(recorded === 'notInCrew' ? null : recorded),
      roleRecorded: recorded !== undefined,
      inCrew,
    };
  };

  return {
    people: [
      ...staff.filter((one) => !leftOut(one)).map((one) => toFacts(one, true)),
      ...[...staff.filter((one) => leftOut(one) && seated.has(one.employeeId)), ...outsiders].map(
        (one) => toFacts(one, false),
      ),
    ].sort(byRoleThenName),
    source,
    notInCrew: staff.filter(leftOut).length,
  };
};

/**
 * Who «القادة والأخصائيون» lists: HR's ATM people of the branch, each with what is recorded of them —
 * those «ليس ضمن التشغيلة» too, or nobody could be brought back.
 */
export const atmCrewRolePeople = async (
  branchId: string,
): Promise<{ people: AtmCrewRolePersonDto[]; source: AtmCrewPeopleSource }> => {
  const { staff, choiceOf, nicknameOf, titleOf, source } = await readAtmStaff(branchId, []);
  return {
    people: staff
      .map((employee): AtmCrewRolePersonDto => {
        const recorded = choiceOf.get(employee.employeeId);
        return {
          employeeId: employee.employeeId,
          code: employee.code,
          fullNameAr: employee.fullNameAr,
          nickname: nicknameOf.get(employee.employeeId) ?? null,
          jobTitle: titleOf(employee),
          role: recorded ?? atmCrewRoleOf(null),
          roleRecorded: recorded !== undefined,
        };
      })
      .sort(byRoleThenName),
    source,
  };
};
