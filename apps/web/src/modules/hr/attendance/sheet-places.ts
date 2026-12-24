// The branch, department and section filters above «الحضور اليومي», and what happens to a pick when the
// one above it changes. A department or a section is one record per branch; the copies of one are one
// choice here, as they are in the Employees filters.
import type { OrgUnitOptionDto } from '@ecms/contracts';
import {
  departmentGroupsIn,
  sectionGroupsIn,
  type UnitGroup,
} from '../employee-management/employees/lib/placement-filters';

/** What is picked; an empty list narrows nothing. */
export interface Places {
  branchIds: readonly string[];
  departmentIds: readonly string[];
  sectionIds: readonly string[];
}

export interface PlaceUnits {
  departments: readonly OrgUnitOptionDto[];
  sections: readonly OrgUnitOptionDto[];
  /** The branches this reader is being shown; `null` for every one. */
  reach: readonly string[] | null;
}

export const isPicked = (choice: UnitGroup, ids: readonly string[]): boolean =>
  choice.ids.some((id) => ids.includes(id));

/** The branches the other choices are made in: the picked ones, else all the reader sees. */
const branchesOf = (branchIds: readonly string[], { reach }: PlaceUnits): readonly string[] =>
  branchIds.length > 0 ? branchIds : (reach ?? []);

/** The departments of the picked branches, and the sections of the picked departments, by name. */
export const placeChoices = (
  { branchIds, departmentIds }: Pick<Places, 'branchIds' | 'departmentIds'>,
  units: PlaceUnits,
): { departments: UnitGroup[]; sections: UnitGroup[] } => {
  const branches = [...branchesOf(branchIds, units)];
  const departments = departmentGroupsIn(units.departments, branches);
  return {
    departments,
    sections: sectionGroupsIn(units.sections, units.departments, {
      branchIds: branches,
      departmentKeys: departments.filter((d) => isPicked(d, departmentIds)).map((d) => d.key),
    }),
  };
};

/** «الأمن» stays «الأمن», as the copies the new places have; what they do not have is dropped. */
const carried = (
  ids: readonly string[],
  before: readonly UnitGroup[],
  after: readonly UnitGroup[],
): string[] => {
  const keys = new Set(before.filter((g) => isPicked(g, ids)).map((g) => g.key));
  return after.filter((g) => keys.has(g.key)).flatMap((g) => g.ids);
};

/** The picks after one of them changed: those under it follow, rather than being left on to empty the page. */
export const pickPlaces = (before: Places, change: Partial<Places>, units: PlaceUnits): Places => {
  const was = placeChoices(before, units);
  const branchIds = change.branchIds ?? before.branchIds;
  const departmentIds =
    change.departmentIds ??
    carried(
      before.departmentIds,
      was.departments,
      placeChoices({ branchIds, departmentIds: [] }, units).departments,
    );
  return {
    branchIds,
    departmentIds,
    sectionIds:
      change.sectionIds ??
      carried(
        before.sectionIds,
        was.sections,
        placeChoices({ branchIds, departmentIds }, units).sections,
      ),
  };
};

/** A remembered or shared address's picks, without those of branches the page is not showing. */
export const placesWithin = (asked: Places, units: PlaceUnits): Places => {
  const branches = branchesOf(asked.branchIds, units);
  if (branches.length === 0) return asked;
  const branchOf = new Map(units.departments.map((d) => [d.id, d.parentId]));
  const departmentOf = new Map(units.sections.map((s) => [s.id, s.parentId]));
  const here = (departmentId: string | null | undefined): boolean => {
    const branch = branchOf.get(departmentId ?? '');
    // Kept while the lists are still loading: a unit not known yet is not one from elsewhere.
    return branch === undefined || (branch !== null && branches.includes(branch));
  };
  return {
    branchIds: asked.branchIds,
    departmentIds: asked.departmentIds.filter(here),
    sectionIds: asked.sectionIds.filter((id) => here(departmentOf.get(id))),
  };
};

/** What a report says it is of: its branches, then its departments and sections where some are picked. */
export const placeNames = (
  branchNames: readonly string[],
  { departmentIds, sectionIds }: Places,
  choices: { departments: readonly UnitGroup[]; sections: readonly UnitGroup[] },
  nameOf: (unit: UnitGroup) => string,
  all: { branches: string; departments: string },
): string[] => {
  const picked = (from: readonly UnitGroup[], ids: readonly string[]): string =>
    from
      .filter((one) => isPicked(one, ids))
      .map(nameOf)
      .join('، ');
  const departments = picked(choices.departments, departmentIds);
  const sections = picked(choices.sections, sectionIds);
  return [
    branchNames.length === 0 ? all.branches : branchNames.join('، '),
    departments === '' && sections === '' ? all.departments : departments,
    sections,
  ].filter((one) => one !== '');
};
