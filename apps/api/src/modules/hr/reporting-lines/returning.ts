// Who comes back when a job is filled again (P-ORG-4 §4.5, Q-RL-3). PURE.
//
// «كان {n} موظفًا يتبعون هذه الوظيفة. هل يعودون إليها؟». When a manager moved or left, their people may have
// been given to somebody else by name. That line outlives the vacancy it was written for, so it carries
// the job it came from, and whoever holds that job again, in that branch, is asked about it.
//
// Only those the chart would give to the new holder: the lines may have changed since, and «يعودون» must
// mean that they do.
import { resolveReporting, type ReportingSnapshot } from './reporting-tree';

/** Somebody given away, and the job they were under then. */
export interface GivenAway {
  employeeId: string;
  placeId: string;
  branchId: string;
}

/** The people who would answer to this employee again, in code order, were their lines ended. */
export const returningTo = (
  snapshot: ReportingSnapshot,
  given: readonly GivenAway[],
  employeeId: string,
): string[] => {
  if (given.length === 0) return [];
  const holder = snapshot.people.find((person) => person.id === employeeId);
  const own = resolveReporting(snapshot).boxOf(employeeId);
  if (holder === undefined || own === null || !('box' in own)) return [];
  const theirs = new Set(
    given
      .filter(({ placeId, branchId }) => placeId === own.box.id && branchId === holder.branchId)
      .map((entry) => entry.employeeId),
  );
  // Given to the very person who then took the job: they answer to them already.
  const asked = snapshot.people.filter(
    (person) => theirs.has(person.id) && person.personalManagerId !== employeeId,
  );
  if (asked.length === 0) return [];
  const ending = new Set(asked.map((person) => person.id));
  const back = resolveReporting({
    ...snapshot,
    people: snapshot.people.map((person) =>
      ending.has(person.id) ? { ...person, personalManagerId: null } : person,
    ),
  });
  return back.directReportsOf(employeeId).filter((id) => ending.has(id));
};
