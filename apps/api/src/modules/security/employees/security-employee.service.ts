// «بيانات الموظف الرئيسية» — the security department's read of an employee (SEC-1).
//
// The security department holds a file on every guard: the licences it extracts for them, the
// papers it keeps, the weapon they carry. All of that is this module's, and none of it exists yet.
// What exists on day one is the HEAD of that file — who the person is — and every fact on it is
// HR's. So this service stores nothing and owns nothing; it reads the platform directory and the
// identity-facts seam and prints what the owner's sheet prints.
//
// Two reads per page, never one per row: the roster through `searchDirectoryEmployees`, and the
// four identity facts through the BATCH lookup added for exactly this screen. A register that
// resolved the national ID a row at a time would issue twenty-five queries to draw one page.
//
// THE NATIONAL ID IS MASKED HERE, not on the screen. `securityEmployee.viewSensitive` is what
// unmasks it (Security Architecture §3), the controller reads the grant, and the raw value never
// leaves this function without one. A screen that had to remember to mask would be one refactor
// away from printing fourteen digits.
import {
  cairoYmd,
  maskNationalId,
  type ListSecurityEmployeesQuery,
  type Paginated,
  type SecurityEmployeeDto,
} from '@ecms/contracts';
import {
  getDirectoryIdentityFactsBatch,
  searchDirectoryEmployees,
  type DirectoryEmployeeListing,
  type DirectoryIdentityFacts,
} from '../../../platform/directory';
import { NotFoundError } from '../../../shared/errors';
import { type ScopeSelector } from '../../../shared/types';

/**
 * One row. `facts` absent means HR did not answer for this person — every identity column is
 * then null, which is what the screen shows. It is never an invented value: a blank line on a
 * police letter is a question somebody asks; a wrong national ID is not.
 */
const toSecurityEmployeeDto = (
  person: DirectoryEmployeeListing,
  facts: DirectoryIdentityFacts | undefined,
  unmasked: boolean,
): SecurityEmployeeDto => {
  const raw = facts?.nationalId ?? null;
  // Three cases, kept apart on purpose: nobody has one, somebody may read it, somebody may not.
  const nationalId = raw === null ? null : unmasked ? raw : maskNationalId(raw);
  return {
    employeeId: person.employeeId,
    code: person.code,
    fullNameAr: person.fullNameAr,
    status: person.status,
    branchId: person.branchId,
    departmentId: person.departmentId,
    jobTitleId: person.jobTitleId,
    address: person.address,
    nationalId,
    nationalIdUnmasked: unmasked && raw !== null,
    birthDate: facts?.birthDate == null ? null : cairoYmd(facts.birthDate),
    educationLevel: facts?.educationLevel ?? null,
    militaryStatus: facts?.militaryStatus ?? null,
  };
};

class SecurityEmployeeService {
  /** One page of the register, each row carrying its identity facts. */
  async list(
    query: ListSecurityEmployeesQuery,
    scope: ScopeSelector,
    unmasked: boolean,
  ): Promise<Paginated<SecurityEmployeeDto>> {
    const page = await searchDirectoryEmployees({
      search: query.search,
      status: query.status,
      branchId: query.branchId,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      scope,
      page: query.page,
      pageSize: query.pageSize,
    });
    const facts = await getDirectoryIdentityFactsBatch(
      page.items.map((person) => person.employeeId),
    );
    return {
      items: page.items.map((person) =>
        toSecurityEmployeeDto(person, facts.get(person.employeeId), unmasked),
      ),
      meta: page.meta,
    };
  }

  /**
   * One person — the head of their security file. Found through the same scoped read as the list,
   * so somebody the reader could not find by searching is a 404 here too, whoever typed the URL.
   */
  async get(
    employeeId: string,
    scope: ScopeSelector,
    unmasked: boolean,
  ): Promise<SecurityEmployeeDto> {
    const page = await searchDirectoryEmployees({
      employeeIds: [employeeId],
      status: 'all',
      scope,
      page: 1,
      pageSize: 1,
    });
    const person = page.items[0];
    if (person === undefined) throw new NotFoundError('employee not found');
    const facts = await getDirectoryIdentityFactsBatch([employeeId]);
    return toSecurityEmployeeDto(person, facts.get(employeeId), unmasked);
  }
}

export const securityEmployeeService = new SecurityEmployeeService();
