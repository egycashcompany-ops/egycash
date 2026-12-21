// What the group editor's lists offer once branches are chosen: what those branches have, and
// nothing from the others (design §4.9).
//
// «كل حاجه تكون موجوده للفرع المختار بس ولو حطيت اكتر من فرع تظهر اللي موجوده فالافرع دي بس مسجبش
// بقيت الافرع». A department or section is offered when a chosen branch has a copy of it. A job is
// offered when the structure places it in a department or section the chosen branches have
// (ADR-038), or when somebody there holds it: a job nobody has placed yet is still the job of the
// people who hold it. With no branch chosen, the lists are the whole company's, as before.
//
// The lists only OFFER. A department, section or job already picked stays on its list, ticked,
// wherever it is, so it can be unticked: a group is a saved rule whose lists AND together, and a
// pick dropped out of sight would quietly widen the group on save. What is STORED does not change
// either: a department or section picked here stores every copy of it in the company, as before.
//
// Pure, so a node test reaches every rule without rendering the editor.
import { type OrgUnitOptionDto, type StatusOfficerJobHoldingDto } from '@ecms/contracts';
import {
  departmentGroupsIn,
  groupKeyOf,
  jobTitlesIn,
  sectionGroupsIn,
  type PlacedJob,
  type UnitGroup,
} from '../../employee-management/employees/lib/placement-filters';

/** The editor's choices, departments and sections as the group keys their lists show. */
export interface BranchSelection {
  branchIds: readonly string[];
  departmentKeys: readonly string[];
  sectionKeys: readonly string[];
}

const inBranches = (unit: OrgUnitOptionDto, branchIds: ReadonlySet<string>): boolean =>
  unit.parentId !== null && branchIds.has(unit.parentId);

const sectionsUnder = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
): OrgUnitOptionDto[] => {
  const parents = new Set(departments.map((d) => d.id));
  return sections.filter((s) => s.parentId !== null && parents.has(s.parentId));
};

/** One choice per company unit among `units` — the folding every list here shows. */
const choicesOf = (units: readonly OrgUnitOptionDto[]): UnitGroup[] =>
  departmentGroupsIn(units, []);

/**
 * The department choices: one per company department a chosen branch has a copy of, and each one
 * already picked. Every department when no branch is chosen.
 */
export const departmentChoicesAt = (
  departments: readonly OrgUnitOptionDto[],
  branchIds: readonly string[],
  pickedKeys: readonly string[],
): UnitGroup[] => {
  if (branchIds.length === 0) return choicesOf(departments);
  const branches = new Set(branchIds);
  const picked = new Set(pickedKeys);
  return choicesOf(departments.filter((d) => inBranches(d, branches) || picked.has(groupKeyOf(d))));
};

/**
 * The section choices: the sections the chosen branches have under the chosen departments — under
 * any of their departments when none is chosen — and each one already picked. With no branch
 * chosen, the chosen departments' sections in every branch, as before.
 */
export const sectionChoicesAt = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  sel: Pick<BranchSelection, 'branchIds' | 'departmentKeys'>,
  pickedKeys: readonly string[],
): UnitGroup[] => {
  if (sel.branchIds.length === 0) {
    return sectionGroupsIn(sections, departments, {
      branchIds: [],
      departmentKeys: [...sel.departmentKeys],
    });
  }
  const branches = new Set(sel.branchIds);
  const chosen = new Set(sel.departmentKeys);
  const parents = departments.filter(
    (d) => inBranches(d, branches) && (chosen.size === 0 || chosen.has(groupKeyOf(d))),
  );
  const here = new Set(sectionsUnder(sections, parents).map((s) => s.id));
  const picked = new Set(pickedKeys);
  return choicesOf(sections.filter((s) => here.has(s.id) || picked.has(groupKeyOf(s))));
};

/**
 * The jobs a group can be narrowed to. With no branch chosen, the jobs placed under the chosen
 * departments and sections (`jobTitlesIn`), as before — and the same while the holdings are not
 * read yet (`null`: loading, or the read failed), rather than a branch's list missing the jobs only
 * its people hold.
 *
 * With branches chosen, the jobs those branches have at the level chosen: of the chosen sections;
 * else of the chosen departments; else of the branches themselves. A department's jobs are the ones
 * placed under its company entry, directly or in a section it has in that branch, and the ones
 * somebody in it holds; a section's, the ones placed in its entry and the ones somebody in it holds.
 * A chosen department or section with no job at all there — nothing placed, nobody holding one, or
 * not in the chosen branches — says nothing about its jobs, so the level above decides, as
 * `jobPlacedIn` has it. Every job already picked stays on the list.
 */
export const jobTitlesAt = <J extends PlacedJob>(
  jobs: readonly J[],
  units: { departments: readonly OrgUnitOptionDto[]; sections: readonly OrgUnitOptionDto[] },
  holdings: readonly StatusOfficerJobHoldingDto[] | null,
  sel: BranchSelection,
  picked: readonly string[],
): J[] => {
  if (sel.branchIds.length === 0 || holdings === null) {
    return jobTitlesIn(
      jobs,
      { departmentKeys: [...sel.departmentKeys], sectionKeys: [...sel.sectionKeys] },
      picked,
    );
  }
  const branches = new Set(sel.branchIds);
  const departments = units.departments.filter((d) => inBranches(d, branches));
  const sections = sectionsUnder(units.sections, departments);
  // A chosen section is looked for under the chosen departments only: two sections never linked to
  // the company list fold by name, and another department's «الصيانة» is not one the group reaches.
  const chosenDepartments = new Set(sel.departmentKeys);
  const chosenSections =
    chosenDepartments.size === 0
      ? sections
      : sectionsUnder(
          units.sections,
          departments.filter((d) => chosenDepartments.has(groupKeyOf(d))),
        );

  const heldIn = (field: 'departmentId' | 'sectionId', unitId: string): string[] =>
    holdings.filter((h) => h[field] === unitId).map((h) => h.jobTitleId);

  const jobsOfSection = (section: OrgUnitOptionDto): string[] => [
    ...heldIn('sectionId', section.id),
    ...(section.catalogId === null
      ? []
      : jobs
          .filter((job) => job.places.some((p) => p.sectionCatalogId === section.catalogId))
          .map((job) => job.id)),
  ];

  const jobsOfDepartment = (department: OrgUnitOptionDto): string[] => {
    const entry = department.catalogId;
    if (entry === null) return heldIn('departmentId', department.id);
    const own = new Set(
      sections
        .filter((s) => s.parentId === department.id)
        .flatMap((s) => (s.catalogId === null ? [] : [s.catalogId])),
    );
    return [
      ...heldIn('departmentId', department.id),
      ...jobs
        .filter((job) =>
          job.places.some(
            (p) =>
              p.departmentCatalogId === entry &&
              (p.sectionCatalogId === null || own.has(p.sectionCatalogId)),
          ),
        )
        .map((job) => job.id),
    ];
  };

  /** The jobs of every chosen key, or null when none chosen or one of them has none here. */
  const jobsOfKeys = (
    keys: readonly string[],
    here: readonly OrgUnitOptionDto[],
    jobsOf: (unit: OrgUnitOptionDto) => string[],
  ): Set<string> | null => {
    if (keys.length === 0) return null;
    const out = new Set<string>();
    for (const key of keys) {
      const ids = here.filter((unit) => groupKeyOf(unit) === key).flatMap(jobsOf);
      if (ids.length === 0) return null;
      for (const id of ids) out.add(id);
    }
    return out;
  };

  const allowed =
    jobsOfKeys(sel.sectionKeys, chosenSections, jobsOfSection) ??
    jobsOfKeys(sel.departmentKeys, departments, jobsOfDepartment) ??
    new Set([
      ...departments.flatMap(jobsOfDepartment),
      ...holdings.filter((h) => branches.has(h.branchId)).map((h) => h.jobTitleId),
    ]);
  const kept = new Set(picked);
  return jobs.filter((job) => allowed.has(job.id) || kept.has(job.id));
};
