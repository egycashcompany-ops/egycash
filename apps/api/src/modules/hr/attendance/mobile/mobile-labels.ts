// What HR's phone check-in screens print beside a row (D13): the person a phone or a refused
// attempt belongs to, and the HR user who last touched a row. One batch read per page, never one
// per row, and never a copy on the rows themselves — a name corrected in the employee file reads
// correctly here the next time the page loads.
import { type Locale, type LocalizedString, type MobileDeviceEmployeeRef } from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { departmentRepository } from '../../../../platform/organization';
import { employeeRepository } from '../../employee-management/employees';

/** What `employeeRefsOf` prints of a person: the code, both names and the department, no more. */
const MOBILE_REF_FIELDS = 'code personal.fullNameAr personal.fullNameEn departmentId';

const pick = (name: LocalizedString, locale: Locale): string =>
  locale === 'en' && name.en.trim() !== '' ? name.en : name.ar;

/**
 * A person this read could not resolve (a removed record): the row still renders, with its id,
 * rather than vanishing from HR's review.
 */
export const unknownEmployeeRef = (id: string): MobileDeviceEmployeeRef => ({
  id,
  code: '',
  fullNameAr: '',
  fullNameEn: null,
  department: null,
});

/** Code, names and department (in the reader's language) for every employee on the page. */
export const employeeRefsOf = async (
  employeeIds: readonly string[],
  locale: Locale,
): Promise<Map<string, MobileDeviceEmployeeRef>> => {
  const unique = [...new Set(employeeIds)];
  if (unique.length === 0) return new Map();
  const employees = await employeeRepository.findLabelsByIdsSystem(unique, MOBILE_REF_FIELDS);
  const departments = await departmentRepository.findByIdsSystem(
    employees.map((employee) => String(employee.departmentId)),
  );
  const departmentNames = new Map(
    departments.map((department) => [String(department._id), pick(department.name, locale)]),
  );
  return new Map(
    employees.map((employee) => [
      String(employee._id),
      {
        id: String(employee._id),
        code: employee.code,
        fullNameAr: employee.personal.fullNameAr,
        fullNameEn: employee.personal.fullNameEn ?? null,
        department: departmentNames.get(String(employee.departmentId)) ?? null,
      },
    ]),
  );
};

/** The display names of the users on the page — who removed a phone, who last edited an area. */
export const userNamesOf = async (
  userIds: readonly (string | null)[],
  locale: Locale,
): Promise<Map<string, string>> => {
  const ids = [...new Set(userIds.filter((id): id is string => id !== null))];
  if (ids.length === 0) return new Map();
  const profiles = await directoryProfileService.resolve(ids);
  return new Map(
    [...profiles.values()].flatMap((profile) => {
      const name = pick(profile.displayName, locale);
      return name.trim() === '' ? [] : [[profile.userId, name] as const];
    }),
  );
};
