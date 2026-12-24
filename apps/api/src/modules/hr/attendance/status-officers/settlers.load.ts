// What `settlers.ts` decides on, read once per request or job: the active groups, each group's members
// by the one rule that defines them (`memberQuery`), the people and the reporting lines.
import { loadReporting, type ReportingReading } from '../../reporting-lines';
import { type StatusOfficerGroupDoc } from './group.model';
import { statusOfficerGroupRepository } from './group.repository';
import { loadUnitCatalog, memberIdsOf } from './members';
import { resolveSettlers, type OfficerGroup, type Settlers } from './settlers';

const lower = (ids: readonly unknown[] | undefined): string[] =>
  (ids ?? []).map((id) => String(id).toLowerCase());

/** A stored group as the rule reads it. A group from before titles, or from before employees, has none. */
export const officerGroupOf = (group: StatusOfficerGroupDoc): OfficerGroup => ({
  id: String(group._id),
  officerEmployeeIds: lower(group.officerEmployeeIds),
  officerJobTitleIds: lower(group.officerJobTitleIds),
});

export interface SettlersReading {
  /** The active groups read, by name. */
  groups: StatusOfficerGroupDoc[];
  settlers: Settlers;
  reporting: ReportingReading;
}

/**
 * `which` narrows the groups: leave asks only the ones that cover it. The lines answer the same either
 * way, for whoever none of those groups covers.
 */
export const loadSettlers = async (
  which: (group: StatusOfficerGroupDoc) => boolean = () => true,
): Promise<SettlersReading> => {
  const [active, reporting] = await Promise.all([
    statusOfficerGroupRepository.listActive(),
    loadReporting(),
  ]);
  const groups = active.filter(which);
  const membersOf = new Map<string, readonly string[]>();
  if (groups.length > 0) {
    const units = await loadUnitCatalog(reporting.routes);
    const lists = await Promise.all(groups.map((group) => memberIdsOf(group, units)));
    groups.forEach((group, index) => membersOf.set(String(group._id), lists[index] ?? []));
  }
  return {
    groups,
    reporting,
    settlers: resolveSettlers({
      groups: groups.map(officerGroupOf),
      membersOf,
      people: reporting.company.snapshot.people,
      deciders: reporting.decidersByLine,
    }),
  };
};
