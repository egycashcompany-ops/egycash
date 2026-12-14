// WHO A FOLDER MAY BE SHARED WITH (design §4.3): «مين من الشركة» — the company's EMPLOYEES, every
// one of them, whether or not they can sign in yet. The owner: «عايز كل الموظفين يظهروا .. واللى
// ملهوش حساب مفعل يظهر جنبه ليس لديه حساب مفعل … ولما الشخص يفعل حسابه أو يتم إنشاء حساب ليه يبقى
// يظهرله عادى». So a folder names employees, and reaches whichever login is linked to them now.
//
// The employees are read through the platform's directory (HR registers it; this module may not
// import HR) and the logins through the platform's user service. Published as exactly the facts of
// `CompliancePersonDto`; nothing about a person is stored here but their employee id.
//
//   • the PICKER — employed staff matching the text typed, each marked with whether they have an
//     active account: a new share names anybody employed, with or without a login;
//   • the NAMES — the people a page of folders lists, in one read, whatever their status now: a
//     person who has left since still shows, marked as such, until taken off;
//   • the LOGINS — the account linked to each employee, which is who the folder actually reaches.
//
// Each person carries their job title, named by the organization catalogue, so the picker can say
// who somebody is as well as what they are called — the owner: «عايز أزود المسمي الوظيفى لكل أسم
// بيظهر». The titles of a page are read in one query.
import {
  ListUsersQuerySchema,
  type CompliancePersonDto,
  type ListCompliancePeopleQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import {
  getDirectoryEmployees,
  searchDirectoryEmployees,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { jobTitleRepository } from '../../../platform/organization';
import { userService, type UserDoc } from '../../../platform/users';
import { type ScopeSelector } from '../../../shared/types';

/**
 * The people reads are company-wide: sharing is not limited to the responsible person's branch,
 * and the grant sync runs with nobody's request behind it. An organization-wide selector filters on
 * no unit, so the id it carries is only a label.
 */
const EVERYWHERE: ScopeSelector = {
  scope: 'organization',
  userId: 'compliance',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/** The user list takes at most this many ids a page; longer lists are read in pieces. */
const CHUNK = 100;

const chunks = <T>(values: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    out.push(values.slice(start, start + CHUNK));
  }
  return out;
};

/** Ids compared as the database spells them: lower-case hex. */
const canonical = (id: string): string => id.toLowerCase();

/**
 * The catalogue's name of each job title `employees` hold, by id (lower-case), in one read. A title
 * retired since is still named — it is still the one HR placed them in.
 */
const jobTitlesOf = async (
  employees: readonly Pick<DirectoryEmployee, 'jobTitleId'>[],
): Promise<Map<string, LocalizedString>> => {
  const ids = [
    ...new Set(
      employees.flatMap((employee) =>
        typeof employee.jobTitleId === 'string' ? [canonical(employee.jobTitleId)] : [],
      ),
    ),
  ];
  if (ids.length === 0) return new Map();
  const titles = await jobTitleRepository.findByIdsSystem(ids);
  return new Map(
    titles.map((title) => [canonical(String(title._id)), { ar: title.name.ar, en: title.name.en }]),
  );
};

export const toCompliancePerson = (
  employee: Pick<DirectoryEmployee, 'employeeId' | 'code' | 'fullNameAr' | 'status' | 'jobTitleId'>,
  login: Pick<UserDoc, 'status'> | undefined,
  jobTitles: ReadonlyMap<string, LocalizedString>,
): CompliancePersonDto => ({
  employeeId: canonical(employee.employeeId),
  code: employee.code,
  name: employee.fullNameAr,
  jobTitle:
    typeof employee.jobTitleId === 'string'
      ? (jobTitles.get(canonical(employee.jobTitleId)) ?? null)
      : null,
  hasActiveAccount: login?.status === 'active',
  isEmployed: employee.status !== 'exited',
});

class CompliancePeopleService {
  /**
   * The picker: one page of employed staff matching the text typed, by name, each with whether the
   * login linked to them is active.
   */
  async picker(query: ListCompliancePeopleQuery): Promise<Paginated<CompliancePersonDto>> {
    const page = await searchDirectoryEmployees({
      ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
      status: 'employed',
      sortBy: 'name',
      sortDir: 'asc',
      page: query.page,
      pageSize: query.pageSize,
    });
    const [logins, jobTitles] = await Promise.all([
      this.loginsOf(page.items.map((employee) => employee.employeeId)),
      jobTitlesOf(page.items),
    ]);
    return {
      items: page.items.map((employee) =>
        toCompliancePerson(employee, logins.get(canonical(employee.employeeId)), jobTitles),
      ),
      meta: page.meta,
    };
  }

  /**
   * The people `employeeIds` name, by id, whatever their status. An id that names no employee (a
   * record removed since) is absent, and the folder simply does not list it.
   */
  async byIds(employeeIds: readonly string[]): Promise<Map<string, CompliancePersonDto>> {
    const wanted = [...new Set(employeeIds.map(canonical))];
    if (wanted.length === 0) return new Map();
    const [employees, logins] = await Promise.all([
      getDirectoryEmployees(wanted),
      this.loginsOf(wanted),
    ]);
    const jobTitles = await jobTitlesOf([...employees.values()]);
    const found = new Map<string, CompliancePersonDto>();
    for (const employee of employees.values()) {
      const id = canonical(employee.employeeId);
      found.set(id, toCompliancePerson(employee, logins.get(id), jobTitles));
    }
    return found;
  }

  /** The login linked to each of `employeeIds` (ADR-017: `user.employeeId` is the link), by employee. */
  async loginsOf(employeeIds: readonly string[]): Promise<Map<string, UserDoc>> {
    const wanted = [...new Set(employeeIds.map(canonical))];
    const found = new Map<string, UserDoc>();
    for (const slice of chunks(wanted)) {
      const page = await userService.list(
        ListUsersQuerySchema.parse({ page: 1, pageSize: CHUNK }),
        EVERYWHERE,
        undefined,
        undefined,
        slice,
      );
      for (const user of page.items) {
        if (user.employeeId !== null) found.set(canonical(String(user.employeeId)), user);
      }
    }
    return found;
  }

  /** The employee each of `userIds` is the login of, by user; a login of nobody's is absent. */
  async employeesOfLogins(userIds: readonly string[]): Promise<Map<string, string>> {
    const wanted = [...new Set(userIds.map(canonical))];
    const found = new Map<string, string>();
    for (const slice of chunks(wanted)) {
      const page = await userService.list(
        ListUsersQuerySchema.parse({ page: 1, pageSize: CHUNK }),
        EVERYWHERE,
        slice,
      );
      for (const user of page.items) {
        if (user.employeeId !== null) {
          found.set(canonical(String(user._id)), canonical(String(user.employeeId)));
        }
      }
    }
    return found;
  }

  /** The employee the caller's login belongs to, or null for an account that is nobody's. */
  async employeeOfLogin(userId: string): Promise<string | null> {
    const user = await userService.findByIdSystem(userId);
    return user === null || user.employeeId === null ? null : canonical(String(user.employeeId));
  }

  /**
   * The same, while that employee works for the company: null too for a login whose employee has
   * left. A leaver stays on a folder's list, marked «ترك العمل», until the responsible person takes
   * them off (§4.3) — and their login, should an administrator switch it back on, does not reopen it.
   */
  async workingEmployeeOfLogin(userId: string): Promise<string | null> {
    const employeeId = await this.employeeOfLogin(userId);
    if (employeeId === null) return null;
    const employees = await getDirectoryEmployees([employeeId]);
    const employee = [...employees.values()].find((e) => canonical(e.employeeId) === employeeId);
    return employee !== undefined && employee.status !== 'exited' ? employeeId : null;
  }
}

export const compliancePeopleService = new CompliancePeopleService();
