// Who may be named an officer, or a direct manager in a group's filter (design E-4).
//
// OFFICERS are EMPLOYEES — every serving employee, with a login or not. The owner: «عايز كل الموظفين
// يظهروا .. واللى ملهوش حساب مفعل يظهر جنبه ليس لديه حساب مفعل بالأحمر واللى ليه حساب مفعل جنبه لديه
// حساب مفعل بالأخضر … ولما الشخص يفعل حسابه أو يتم إنشاء حساب ليه يبقى يظهرله عادى». An officer acts
// through whichever login is linked to them (`user.employeeId`, ADR-017), from the day it is active.
//
// MANAGERS stay logins: the direct manager an employee's file names is a login
// (`employment.managerId`), so a filter can only name a login there.
//
//   • the OFFICERS PICKER — serving employees for the text typed, each marked with whether they
//     have an active account (`StatusOfficerOfficerDto`);
//   • the MANAGERS PICKER — active employee logins of serving employees (`StatusOfficerPersonDto`);
//   • the NAMES — the people a page of groups lists, in one read, whatever their status now;
//   • the SERVING CHECK (`servingLogins`, `servingEmployeeOf`) — who may act as an officer now: an
//     active login linked to a serving employee, asked again on every officer request (§4.2).
//
// Every person carries their job title, named by the organization catalogue, so the screen says who
// somebody is as well as what they are called — the owner: «عايز أزود المسمي الوظيفى لكل أسم
// بيظهر». A manager is a login: their title is the one on the employee file the login is linked
// to. The titles of a page are read in one query.
import {
  ListUsersQuerySchema,
  type EmployeeStatus,
  type ListStatusOfficerPeopleQuery,
  type LocalizedString,
  type Paginated,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { jobTitleRepository } from '../../../../platform/organization';
import { userService, type UserDoc } from '../../../../platform/users';
import { type ScopeSelector } from '../../../../shared/types';
import { employeeRepository } from '../../employee-management/employees';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';

/** The people reads are company-wide: an officer is not limited to the editor's branch. */
const everywhere = (userId: string): ScopeSelector => ({
  scope: 'organization',
  userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

const fullName = (first: string, last: string): string => `${first} ${last}`.trim();

export const toStatusOfficerPerson = (
  user: UserDoc,
  jobTitle: LocalizedString | null,
): StatusOfficerPersonDto => ({
  userId: String(user._id),
  name: {
    ar: fullName(user.profile.firstName.ar, user.profile.lastName.ar),
    en: fullName(user.profile.firstName.en, user.profile.lastName.en),
  },
  username: user.username,
  jobTitle,
  isActive: user.status === 'active',
});

/** The user list takes at most this many ids a page; longer lists are read in pieces. */
const CHUNK = 100;

/**
 * An employee at work, or on leave from it (design E-4). Not `EMPLOYED_STATUSES`, which counts a
 * suspended employee as employed: a suspension may keep the login, and the person still must not
 * settle anybody's days.
 */
const SERVING: ReadonlySet<EmployeeStatus> = new Set<EmployeeStatus>([
  'probation',
  'active',
  'onLeave',
]);

/** The employee file each of `users` is linked to, by employee id (lower-case), in one read. */
const linkedFiles = async (users: readonly UserDoc[]): Promise<Map<string, EmployeeDoc>> => {
  const linked = users.flatMap((user) =>
    user.employeeId === null ? [] : [String(user.employeeId)],
  );
  if (linked.length === 0) return new Map();
  const facts = await employeeRepository.findFactsByIdsSystem(linked);
  return new Map(facts.map((row) => [String(row._id).toLowerCase(), row]));
};

/** The file `user` is linked to, out of `files`; undefined for a login of nobody's. */
const fileOf = (user: UserDoc, files: ReadonlyMap<string, EmployeeDoc>): EmployeeDoc | undefined =>
  user.employeeId === null ? undefined : files.get(String(user.employeeId).toLowerCase());

/** Of `users`, those linked to an employee whose file says they are serving now. */
const serving = async (users: readonly UserDoc[]): Promise<UserDoc[]> => {
  const files = await linkedFiles(users);
  return users.filter((user) => {
    const file = fileOf(user, files);
    return file !== undefined && SERVING.has(file.status);
  });
};

const isServing = (status: EmployeeStatus): boolean => SERVING.has(status);

type OfficerFacts = Pick<EmployeeDoc, '_id' | 'code' | 'status' | 'personal'> & {
  /** Only the job title is read; a projection may carry nothing else of the employment. */
  employment?: { jobTitleId?: unknown } | null;
};

/** The job title an employee's file holds, as a lower-case id; null when there is none. */
const jobTitleIdOf = (employee: OfficerFacts): string | null => {
  const id = employee.employment?.jobTitleId;
  return id === null || id === undefined ? null : String(id).toLowerCase();
};

/**
 * The catalogue's name of each job title `employees` hold, by id (lower-case), in one read. A title
 * retired since is still named — it is still the one HR placed them in.
 */
export const jobTitlesOf = async (
  employees: readonly OfficerFacts[],
): Promise<Map<string, LocalizedString>> => {
  const ids = [...new Set(employees.map(jobTitleIdOf).filter((id): id is string => id !== null))];
  if (ids.length === 0) return new Map();
  const titles = await jobTitleRepository.findByIdsSystem(ids);
  return new Map(
    titles.map((title) => [
      String(title._id).toLowerCase(),
      { ar: title.name.ar, en: title.name.en },
    ]),
  );
};

/** The catalogue's name of the job title `employee`'s file holds, out of `jobTitles`; else null. */
export const jobTitleOf = (
  employee: OfficerFacts,
  jobTitles: ReadonlyMap<string, LocalizedString>,
): LocalizedString | null => {
  const id = jobTitleIdOf(employee);
  return id === null ? null : (jobTitles.get(id) ?? null);
};

/**
 * Logins as the managers picker and a group show them, each with the job title on the employee
 * file it is linked to — the files and their titles read once for all of them. With `servingOnly`
 * only the logins of serving employees are kept (the managers picker, a save's check).
 */
const toPeople = async (
  users: readonly UserDoc[],
  servingOnly: boolean,
): Promise<StatusOfficerPersonDto[]> => {
  const files = await linkedFiles(users);
  const kept = servingOnly
    ? users.filter((user) => {
        const file = fileOf(user, files);
        return file !== undefined && SERVING.has(file.status);
      })
    : users;
  const keptFiles = kept.flatMap((user) => {
    const file = fileOf(user, files);
    return file === undefined ? [] : [file];
  });
  const jobTitles = await jobTitlesOf(keptFiles);
  return kept.map((user) => {
    const file = fileOf(user, files);
    return toStatusOfficerPerson(user, file === undefined ? null : jobTitleOf(file, jobTitles));
  });
};

/**
 * An employee as an officer: their facts, their job title, and whether the login linked to them is
 * active.
 */
export const toStatusOfficerOfficer = (
  employee: OfficerFacts,
  login: Pick<UserDoc, 'status'> | undefined,
  jobTitles: ReadonlyMap<string, LocalizedString>,
): StatusOfficerOfficerDto => ({
  employeeId: String(employee._id).toLowerCase(),
  code: employee.code,
  name: {
    ar: employee.personal.fullNameAr,
    en: employee.personal.fullNameEn?.trim()
      ? employee.personal.fullNameEn
      : employee.personal.fullNameAr,
  },
  jobTitle: jobTitleOf(employee, jobTitles),
  hasActiveAccount: login?.status === 'active',
  isServing: isServing(employee.status),
});

/** The login linked to each of `employeeIds`, by employee id (lower-case). */
export const loginsOfEmployees = async (
  employeeIds: readonly string[],
): Promise<Map<string, UserDoc>> => {
  const wanted = [...new Set(employeeIds.map((id) => id.toLowerCase()))].filter((id) =>
    Types.ObjectId.isValid(id),
  );
  const found = new Map<string, UserDoc>();
  for (let start = 0; start < wanted.length; start += CHUNK) {
    const page = await userService.list(
      ListUsersQuerySchema.parse({ page: 1, pageSize: CHUNK }),
      everywhere('hr'),
      undefined,
      undefined,
      wanted.slice(start, start + CHUNK),
    );
    for (const user of page.items) {
      if (user.employeeId !== null) found.set(String(user.employeeId).toLowerCase(), user);
    }
  }
  return found;
};

class StatusOfficerPeopleService {
  /**
   * The officers picker: one page of serving employees matching the text typed, company-wide and by
   * name, each with whether the login linked to them is active. A suspended employee is left out by
   * the query itself, so a page is full and its count is right.
   */
  async officerCandidates(
    query: ListStatusOfficerPeopleQuery,
  ): Promise<Paginated<StatusOfficerOfficerDto>> {
    const page = await employeeRepository.searchDirectory({
      ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
      status: 'employed',
      statuses: [...SERVING],
      sortBy: 'name',
      sortDir: 'asc',
      page: query.page,
      pageSize: query.pageSize,
    });
    const rows = page.items;
    const [logins, jobTitles] = await Promise.all([
      loginsOfEmployees(rows.map((employee) => String(employee._id))),
      jobTitlesOf(rows),
    ]);
    return {
      items: rows.map((employee) =>
        toStatusOfficerOfficer(employee, logins.get(String(employee._id).toLowerCase()), jobTitles),
      ),
      meta: page.meta,
    };
  }

  /** The officers `employeeIds` name, by employee id (lower-case), whatever their status now. */
  async officersByIds(
    employeeIds: readonly string[],
  ): Promise<Map<string, StatusOfficerOfficerDto>> {
    const wanted = [...new Set(employeeIds.map((id) => id.toLowerCase()))];
    if (wanted.length === 0) return new Map();
    const [employees, logins] = await Promise.all([
      employeeRepository.findFactsByIdsSystem(wanted),
      loginsOfEmployees(wanted),
    ]);
    const jobTitles = await jobTitlesOf(employees);
    return new Map(
      employees.map((employee) => {
        const id = String(employee._id).toLowerCase();
        return [id, toStatusOfficerOfficer(employee, logins.get(id), jobTitles)];
      }),
    );
  }

  /**
   * The managers picker: one page of active employee logins matching the text typed, less those whose
   * employee is suspended or gone — so a page can hold fewer rows than its size.
   */
  async picker(
    query: ListStatusOfficerPeopleQuery,
    callerId: string,
  ): Promise<Paginated<StatusOfficerPersonDto>> {
    const page = await userService.list(
      ListUsersQuerySchema.parse({
        page: query.page,
        pageSize: query.pageSize,
        status: 'active',
        kind: 'employee',
        ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
      }),
      everywhere(callerId),
    );
    return { items: await toPeople(page.items, true), meta: page.meta };
  }

  /**
   * The people `userIds` name, by id. With `activeEmployeesOnly` the answer holds only the ids
   * that are active employee logins of serving employees NOW — what a save checks its officers
   * against.
   */
  async byIds(
    userIds: readonly string[],
    callerId: string,
    filters: { activeEmployeesOnly?: boolean } = {},
  ): Promise<Map<string, StatusOfficerPersonDto>> {
    const wanted = [...new Set(userIds.map((id) => id.toLowerCase()))];
    const found = new Map<string, StatusOfficerPersonDto>();
    for (let start = 0; start < wanted.length; start += CHUNK) {
      const slice = wanted.slice(start, start + CHUNK);
      const page = await userService.list(
        ListUsersQuerySchema.parse({
          page: 1,
          pageSize: CHUNK,
          ...(filters.activeEmployeesOnly === true ? { status: 'active', kind: 'employee' } : {}),
        }),
        everywhere(callerId),
        slice,
      );
      for (const person of await toPeople(page.items, filters.activeEmployeesOnly === true)) {
        found.set(person.userId.toLowerCase(), person);
      }
    }
    return found;
  }
}

export const statusOfficerPeopleService = new StatusOfficerPeopleService();

/**
 * Of `userIds`, the ones that are serving employee logins NOW (§0) — an active account linked to an
 * employee on probation, at work or on leave — each with the employee it belongs to. The one rule
 * the grant sync, every officer request and the morning reminder ask, so a suspended officer whose
 * login was kept is refused by all three alike. Ids come back lower-case.
 */
export const servingLogins = async (userIds: readonly string[]): Promise<Map<string, string>> => {
  const valid = [...new Set(userIds.map((id) => id.toLowerCase()))].filter((id) =>
    Types.ObjectId.isValid(id),
  );
  const found = new Map<string, string>();
  for (let start = 0; start < valid.length; start += CHUNK) {
    const page = await userService.list(
      ListUsersQuerySchema.parse({ page: 1, pageSize: CHUNK, status: 'active', kind: 'employee' }),
      everywhere('hr'),
      valid.slice(start, start + CHUNK),
    );
    for (const user of await serving(page.items)) {
      found.set(String(user._id).toLowerCase(), String(user.employeeId).toLowerCase());
    }
  }
  return found;
};

/** The set form of `servingLogins`. */
export const servingUserIds = async (userIds: readonly string[]): Promise<Set<string>> =>
  new Set((await servingLogins(userIds)).keys());

/**
 * The employee this login acts for as an officer — or null when it may not act now: not active,
 * nobody's employee, or the employee does not serve.
 */
export const servingEmployeeOf = async (userId: string): Promise<string | null> =>
  (await servingLogins([userId])).get(userId.toLowerCase()) ?? null;

/** The single form of `servingUserIds`: may this login act as an officer right now? */
export const isServingEmployeeLogin = async (userId: string): Promise<boolean> =>
  (await servingEmployeeOf(userId)) !== null;

/** The employee a login belongs to, whatever either's status — or null for a login of nobody's. */
export const employeeOfLogin = async (userId: string): Promise<string | null> => {
  const user = await userService.findByIdSystem(userId);
  return user === null || user.employeeId === null ? null : String(user.employeeId).toLowerCase();
};
