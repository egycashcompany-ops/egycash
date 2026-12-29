// What a manager's move does to the people under them (P-ORG-4 §4.5). PURE.
//
// «لو الشخص اللى بيحل مسمي وظيفي وله تبعيه .. تم تغيير مسماه أو نقله أو ترقيته أو حتى إخلاء طرفه يجب أن تظهر
// رساله». The answers name people, and the chart names jobs, so an answer is written as a PERSONAL
// line on each report — but only where the chart does not already give exactly that manager: a line
// written then would outlive its reason and hide the next change on the chart.
//
// WHOM THE QUESTION IS ABOUT (`movedAway`): the people the move would leave without their manager.
//
//   • Their SOLE reports (E-3). Somebody a colleague shares stays with the colleague: one of two
//     supervisors being promoted must not take the other's team. But a colleague in another branch
//     answers for them only while one branch holds the job, so when the move ends that, they are asked
//     about too.
//   • NOT those the chart gives the manager again, and nobody beside them, in the new place: a deputy given a team by name and
//     then promoted into its head's job goes on managing it. The name is dropped and the chart answers.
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
  /** Those a colleague manages too, in code order. */
  shared: string[];
}

export const managerReports = (tree: ReportingTree, managerId: string): ManagerReports => {
  const all = tree.directReportsOf(managerId);
  const isSole = (id: string): boolean => tree.answerFor(id)?.direct.length === 1;
  return { sole: all.filter(isSole), shared: all.filter((id) => !isSole(id)) };
};

export const boxIdOf = (tree: ReportingTree, employeeId: string): string | null => {
  const own = tree.boxOf(employeeId);
  return own !== null && 'box' in own ? own.box.id : null;
};

/** What a move does to the people under the one who moves. */
export interface MovedAway {
  /** Left without their manager: somebody must say what happens to them. */
  asked: string[];
  /** Theirs alone again from the new place, by the chart. */
  kept: string[];
}

/**
 * `after` is the company once the manager has moved or gone and nothing else has changed; `boxBefore`
 * is where they sat. In the same job in another branch the chart may still give them everybody, for
 * want of another holder: only the people of the new branch are plainly theirs there.
 */
export const movedAway = (
  after: ReportingSnapshot,
  moverId: string,
  { sole, shared }: ManagerReports,
  boxBefore: string | null,
): MovedAway => {
  const people = new Map(after.people.map((person) => [person.id, person]));
  const tree = resolveReporting(after);
  const mover = people.get(moverId);
  const newBox = boxIdOf(tree, moverId);
  // The head office and the branches each have a box for the same job: that is one job.
  const jobAt = (boxId: string | null): string | null => {
    const box = after.boxes.find(({ id }) => id === boxId);
    return box === undefined
      ? null
      : [box.jobTitleId, box.departmentCatalogId, box.sectionCatalogId ?? ''].join('|');
  };
  const isNewJob = newBox !== null && jobAt(newBox) !== jobAt(boxBefore);
  const byChart =
    mover === undefined || newBox === null
      ? null
      : resolveReporting({
          ...after,
          people: after.people.map((person) =>
            person.personalManagerId === moverId ? { ...person, personalManagerId: null } : person,
          ),
        });
  const keeps = (id: string): boolean => {
    const answer = byChart?.answerFor(id);
    return (
      answer?.source === 'chart' &&
      isOnly(answer.direct, moverId) &&
      (isNewJob || people.get(id)?.branchId === mover?.branchId)
    );
  };
  const theirs = sole.filter((id) => people.has(id));
  return {
    asked: [
      ...theirs.filter((id) => !keeps(id)),
      ...shared.filter((id) => tree.answerFor(id)?.direct.length === 0),
    ],
    kept: theirs.filter(keeps),
  };
};

/** The people other managers lose by it: they had one, and nobody is left for them. */
export const lostElsewhere = (
  before: ReportingTree,
  after: ReportingSnapshot,
  moverId: string,
): string[] => {
  const tree = resolveReporting(after);
  return after.people.flatMap(({ id }) => {
    const had = before.answerFor(id)?.direct ?? [];
    const isTheirs = id === moverId || had.length === 0 || had.includes(moverId);
    return !isTheirs && tree.answerFor(id)?.direct.length === 0 ? [id] : [];
  });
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

/** The company with these lines written. */
export const withSettled = (
  snapshot: ReportingSnapshot,
  lines: readonly SettledReport[],
): ReportingSnapshot => {
  const byId = new Map(lines.map((line) => [line.employeeId, line]));
  return {
    ...snapshot,
    people: snapshot.people.map((person) => {
      const line = byId.get(person.id);
      if (line === undefined) return person;
      const { personalManagerId, fileManagerId = person.fileManagerId } = line;
      return { ...person, personalManagerId, fileManagerId };
    }),
  };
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
  const namesMover = (person: ReportingPerson): boolean =>
    person.fileManagerId === moverId && target !== moverId;

  // What the chart, and a file naming somebody else, say by themselves.
  const alone = resolveReporting({
    ...after,
    people: after.people.map((person) =>
      theirs.has(person.id)
        ? {
            ...person,
            personalManagerId: null,
            ...(namesMover(person) ? { fileManagerId: null } : {}),
          }
        : person,
    ),
  });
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

  return answersInACircle(withSettled(after, settled), target) ? 'loop' : settled;
};
