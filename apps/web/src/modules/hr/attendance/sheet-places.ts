// The branch and section filters above «الحضور اليومي», and what happens to the picked sections when
// the branches change. A section is one record per branch; the copies of one section are one choice
// here, as they are in the Employees filters.
import type { OrgUnitOptionDto } from '@ecms/contracts';
import {
  sectionGroupsIn,
  type UnitGroup,
} from '../employee-management/employees/lib/placement-filters';

/** Every section of these branches (all of them when none is named), by name. */
export const sectionChoicesOf = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  branchIds: readonly string[],
): UnitGroup[] =>
  sectionGroupsIn(sections, departments, { branchIds: [...branchIds], departmentKeys: [] }).sort(
    (a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'),
  );

export const isPicked = (choice: UnitGroup, sectionIds: readonly string[]): boolean =>
  choice.ids.some((id) => sectionIds.includes(id));

/**
 * The picked sections carried over to other branches: «الأمن» stays «الأمن», as the copies those
 * branches have; one they do not have is dropped rather than left on to empty the page.
 */
export const carrySections = (
  sectionIds: readonly string[],
  before: readonly UnitGroup[],
  after: readonly UnitGroup[],
): string[] => {
  const keys = new Set(before.filter((g) => isPicked(g, sectionIds)).map((g) => g.key));
  return after.filter((g) => keys.has(g.key)).flatMap((g) => g.ids);
};

/** A remembered or shared address's sections, without those of branches the page is not showing. */
export const sectionsWithin = (
  sectionIds: readonly string[],
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  branchIds: readonly string[],
): string[] => {
  if (branchIds.length === 0) return [...sectionIds];
  const branchOfDepartment = new Map(departments.map((d) => [d.id, d.parentId]));
  const departmentOf = new Map(sections.map((s) => [s.id, s.parentId]));
  return sectionIds.filter((id) => {
    const branch = branchOfDepartment.get(departmentOf.get(id) ?? '');
    // Kept while the lists are still loading: a unit not known yet is not one from elsewhere.
    return branch === undefined || (branch !== null && branchIds.includes(branch));
  });
};
