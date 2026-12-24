// What a manager's move does to the people under them (P-ORG-4 §4.5). PURE.
//
// «لو الشخص اللى بيحل مسمي وظيفي وله تبعيه .. تم تغيير مسماه أو نقله أو ترقيته أو حتى إخلاء طرفه يجب أن تظهر
// رساله». The answers name people, and the chart names jobs, so an answer is written as a PERSONAL
// line on each report — but only where the chart does not already give exactly that manager: a line
// written then would outlive its reason and hide the next change on the chart.
//
// ONLY THEIR SOLE REPORTS (E-3). Somebody a colleague shares stays with the colleague: one of two
// supervisors being promoted must not take the other's team.
import {
  resolveReporting,
  type ReportingPerson,
  type ReportingSnapshot,
  type ReportingTree,
} from './reporting-tree';

/** «تنتقل معه», «لشاغل آخر / لموظف آخر», «تبقى للمسمى شاغرًا». */
export type ReportsChoice =
  { kind: 'follow' } | { kind: 'employee'; employeeId: string } | { kind: 'vacant' };

/** One report's new line. `fileManagerId` is undefined where the file's manager stays as it is. */
export interface SettledReport {
  employeeId: string;
  personalManagerId: string | null;
  fileManagerId?: string | null;
}

export interface ManagerReports {
  /** Those with no other direct manager, in code order. */
  sole: string[];
  /** How many a colleague shares. */
  sharedCount: number;
}

export const managerReports = (tree: ReportingTree, managerId: string): ManagerReports => {
  const all = tree.directReportsOf(managerId);
  const sole = all.filter((id) => tree.answerFor(id)?.direct.length === 1);
  return { sole, sharedCount: all.length - sole.length };
};

/**
 * Where somebody stands, as one value: their box and the branch they work in. With no box, the job,
 * department and section say it: a title changed off the chart is a title changed.
 */
export const standingOf = (
  snapshot: ReportingSnapshot,
  tree: ReportingTree,
  employeeId: string,
): string | null => {
  const person = snapshot.people.find((entry) => entry.id === employeeId);
  const own = tree.boxOf(employeeId);
  if (person === undefined || own === null) return null;
  const place =
    'box' in own
      ? [own.box.id]
      : [person.jobTitleId, person.departmentCatalogId, person.sectionCatalogId];
  return JSON.stringify([...place, person.branchId]);
};

const isOnly = (ids: readonly string[] | undefined, id: string): boolean =>
  ids?.length === 1 && ids[0] === id;

/** Does somebody the manager answers to, at any level, answer to the manager? */
export const answersInACircle = (snapshot: ReportingSnapshot, managerId: string): boolean => {
  const tree = resolveReporting(snapshot);
  const seen = new Set<string>();
  const next = [...(tree.answerFor(managerId)?.direct ?? [])];
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (id === managerId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(...(tree.answerFor(id)?.direct ?? []));
  }
  return false;
};

/**
 * The lines that give `reportIds` the manager chosen, worked out on the company as it is AFTER the
 * move; `loop` when that manager would then answer to somebody who answers to them.
 *
 * The one chosen may be one of the reports themselves — the senior who takes the job over. The
 * others answer to them, and they go back to the chart.
 */
export const settleReports = (
  after: ReportingSnapshot,
  moverId: string,
  reportIds: readonly string[],
  choice: ReportsChoice,
): SettledReport[] | 'loop' => {
  const target =
    choice.kind === 'follow' ? moverId : choice.kind === 'employee' ? choice.employeeId : null;
  const theirs = new Set(reportIds);
  const change = (
    of: (person: ReportingPerson) => Partial<ReportingPerson>,
  ): ReportingSnapshot => ({
    ...after,
    people: after.people.map((person) =>
      theirs.has(person.id) ? { ...person, ...of(person) } : person,
    ),
  });
  const namesMover = (person: ReportingPerson): boolean =>
    person.fileManagerId === moverId && target !== moverId;

  // What the chart, and a file naming somebody else, say by themselves.
  const alone = resolveReporting(
    change((person) => ({
      personalManagerId: null,
      ...(namesMover(person) ? { fileManagerId: null } : {}),
    })),
  );
  const settled = after.people
    .filter((person) => theirs.has(person.id))
    .map((person): SettledReport => {
      const manager = person.id === target ? null : target;
      return {
        employeeId: person.id,
        personalManagerId:
          manager === null || isOnly(alone.answerFor(person.id)?.direct, manager) ? null : manager,
        ...(namesMover(person) ? { fileManagerId: manager } : {}),
      };
    });
  if (target === null) return settled;

  const byId = new Map(settled.map((line) => [line.employeeId, line]));
  const result = change((person) => {
    const line = byId.get(person.id);
    return line === undefined
      ? {}
      : {
          personalManagerId: line.personalManagerId,
          ...(line.fileManagerId === undefined ? {} : { fileManagerId: line.fileManagerId }),
        };
  });
  return answersInACircle(result, target) ? 'loop' : settled;
};
