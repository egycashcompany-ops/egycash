// Who a status-officer group selects — design §4.1.
//
//   members = (filter ∪ include) − exclude, employed people only.
//
// The filter is an AND across criteria of ORs within one, the announcement filter's rule, so "the drivers, in Maadi and Giza" is two criteria of two values each. AN
// EMPTY FILTER SELECTS NOBODY: the contract refuses a group with neither a criterion nor a named
// employee, and this file never reads an empty filter as "everybody".
//
// Read at ORGANIZATION scope, deliberately: membership is the group's rule, not the reader's grant.
// The bound is applied where the rule is written and read — every settings route refuses a grant
// narrower than the organization — as notification rules do.
//
// A department or section id stands for the same company department or section in every branch
// (`expandOrgUnitSelection`, as the crew departments read theirs), so a branch that adds the
// department tomorrow is covered without anybody editing the group.
import { EMPLOYED_STATUSES, expandOrgUnitSelection, type OrgUnitOptionDto } from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import { departmentService, sectionService } from '../../../../platform/organization';
import { type ScopeSelector } from '../../../../shared/types';
import { employeeRepository } from '../../employee-management/employees';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { loadReportingRoutes, type ReportingRoutes } from '../../reporting-lines';
import { type StatusOfficerGroupDoc } from './group.model';

/** The group's own rule is the bound — see the header. */
const EVERYWHERE: ScopeSelector = {
  scope: 'organization',
  userId: '',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

/**
 * What a group's rule is read against: the two unit lists the widening needs — every unit (the
 * population) and the active ones — and who answers to a manager (`hr/reporting-lines`).
 */
export interface UnitCatalog {
  departments: { all: OrgUnitOptionDto[]; active: OrgUnitOptionDto[] };
  sections: { all: OrgUnitOptionDto[]; active: OrgUnitOptionDto[] };
  managedBy: ReportingRoutes['managedBy'];
}

/** Read once per request and handed to every group resolved in it. */
export const loadUnitCatalog = async (): Promise<UnitCatalog> => {
  const [departmentsAll, departmentsActive, sectionsAll, sectionsActive, routes] =
    await Promise.all([
      departmentService.options({ includeInactive: true }),
      departmentService.options(),
      sectionService.options({ includeInactive: true }),
      sectionService.options(),
      loadReportingRoutes(),
    ]);
  return {
    departments: { all: departmentsAll, active: departmentsActive },
    sections: { all: sectionsAll, active: sectionsActive },
    managedBy: routes.managedBy,
  };
};

/** The shape `membersOf` reads — a stored group, or a draft on its way to being one. */
export interface GroupSelection {
  filter: {
    branchIds: readonly (Types.ObjectId | string)[];
    departmentIds: readonly (Types.ObjectId | string)[];
    sectionIds: readonly (Types.ObjectId | string)[];
    jobTitleIds: readonly (Types.ObjectId | string)[];
    managerIds: readonly (Types.ObjectId | string)[];
  };
  includeEmployeeIds: readonly (Types.ObjectId | string)[];
  excludeEmployeeIds: readonly (Types.ObjectId | string)[];
}

const strings = (ids: readonly (Types.ObjectId | string)[]): string[] =>
  ids.map((id) => String(id).toLowerCase());

const oids = (ids: readonly string[]): Types.ObjectId[] => ids.map((id) => new Types.ObjectId(id));

/** True when the filter names at least one criterion value. */
const hasCriteria = (filter: GroupSelection['filter']): boolean =>
  filter.branchIds.length > 0 ||
  filter.departmentIds.length > 0 ||
  filter.sectionIds.length > 0 ||
  filter.jobTitleIds.length > 0 ||
  filter.managerIds.length > 0;

/**
 * The query the filter half selects with, or null when the filter names nothing (it then selects
 * nobody). PURE given the unit catalog, so the widening and the AND/OR are testable on their own.
 */
export const filterQuery = (
  filter: GroupSelection['filter'],
  units: UnitCatalog,
): QueryFilter<EmployeeDoc> | null => {
  if (!hasCriteria(filter)) return null;
  const clauses: QueryFilter<EmployeeDoc>[] = [{ status: { $in: [...EMPLOYED_STATUSES] } }];
  const departmentIds = expandOrgUnitSelection(
    strings(filter.departmentIds),
    units.departments.all,
    units.departments.active,
  );
  const sectionIds = expandOrgUnitSelection(
    strings(filter.sectionIds),
    units.sections.all,
    units.sections.active,
  );
  const add = (field: string, ids: readonly string[]): void => {
    if (ids.length > 0) clauses.push({ [field]: { $in: oids(ids) } } as QueryFilter<EmployeeDoc>);
  };
  add('branchId', strings(filter.branchIds));
  add('departmentId', departmentIds);
  add('sectionId', sectionIds);
  add('employment.jobTitleId', strings(filter.jobTitleIds));
  if (filter.managerIds.length > 0) clauses.push(units.managedBy(strings(filter.managerIds)));
  return { $and: clauses };
};

/**
 * The query that selects a group's members, or null when it selects nobody. `onlyEmployeeId`
 * narrows it to one person — "is this employee a member?" in one indexed read.
 *
 * The include list is read with the same employed-only rule as the filter: naming somebody who has
 * since left does not make them a member. The exclude list wins over both.
 */
export const memberQuery = (
  group: GroupSelection,
  units: UnitCatalog,
  onlyEmployeeId?: string,
): QueryFilter<EmployeeDoc> | null => {
  const excluded = strings(group.excludeEmployeeIds);
  const included = strings(group.includeEmployeeIds).filter((id) => !excluded.includes(id));
  const query = filterQuery(group.filter, units);

  const either: QueryFilter<EmployeeDoc>[] = [];
  if (query !== null) either.push(query);
  if (included.length > 0) {
    either.push({ _id: { $in: oids(included) }, status: { $in: [...EMPLOYED_STATUSES] } });
  }
  if (either.length === 0) return null;

  const clauses: QueryFilter<EmployeeDoc>[] = [
    either.length === 1 ? (either[0] as QueryFilter<EmployeeDoc>) : { $or: either },
  ];
  if (excluded.length > 0) clauses.push({ _id: { $nin: oids(excluded) } });
  if (onlyEmployeeId !== undefined) clauses.push({ _id: new Types.ObjectId(onlyEmployeeId) });
  return clauses.length === 1 ? (clauses[0] as QueryFilter<EmployeeDoc>) : { $and: clauses };
};

/** The members, as the employee rows themselves, in code order — the first `limit` when given. */
export const membersOf = async (
  group: GroupSelection,
  units: UnitCatalog,
  limit?: number,
): Promise<EmployeeDoc[]> => {
  const query = memberQuery(group, units);
  if (query === null) return [];
  return employeeRepository.listForAudience(query, EVERYWHERE, limit);
};

/** How many members a group has, counted by the database rather than read. */
export const countMembers = async (group: GroupSelection, units: UnitCatalog): Promise<number> => {
  const query = memberQuery(group, units);
  if (query === null) return 0;
  return employeeRepository.countForAudience(query, EVERYWHERE);
};

/** The union of several groups' members, each person once, in code order. */
export const membersOfAll = async (
  groups: readonly StatusOfficerGroupDoc[],
  units: UnitCatalog,
): Promise<{ members: EmployeeDoc[]; groupIdsByEmployee: Map<string, string[]> }> => {
  const byId = new Map<string, EmployeeDoc>();
  const groupIdsByEmployee = new Map<string, string[]>();
  for (const group of groups) {
    for (const member of await membersOf(group, units)) {
      const id = String(member._id);
      byId.set(id, member);
      groupIdsByEmployee.set(id, [...(groupIdsByEmployee.get(id) ?? []), String(group._id)]);
    }
  }
  const members = [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));
  return { members, groupIdsByEmployee };
};

/**
 * Which of these groups cover one employee, in the order given — one narrowed read per group.
 * Groups are tens, so a per-employee index is not worth the second definition of membership it
 * would be.
 */
export const groupsCovering = async (
  employeeId: string,
  groups: readonly StatusOfficerGroupDoc[],
  units: UnitCatalog,
): Promise<StatusOfficerGroupDoc[]> => {
  if (!Types.ObjectId.isValid(employeeId)) return [];
  const out: StatusOfficerGroupDoc[] = [];
  for (const group of groups) {
    const query = memberQuery(group, units, employeeId);
    if (query === null) continue;
    if ((await employeeRepository.countForAudience(query, EVERYWHERE)) > 0) out.push(group);
  }
  return out;
};
