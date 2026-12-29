// Who each employee answers to, worked out from the org chart's lines (P-ORG-4, ADR-047) — the one
// place that knows the rule. PURE: a snapshot in, answers out; `reporting-snapshot.ts` loads it.
//
// THE RULE (design §4.3), for an employee E who works in branch b:
//
//   1. a PERSONAL line — «تبعية خاصة», one named manager — while that person is employed;
//   2. the CHART: the box above E's own box, for b. Its holders working in b; with none there, all
//      its holders when they work in ONE branch — a head at headquarters serves everybody — and
//      nobody when they work in several: another branch's manager is not Maadi's. A job that the head
//      office has too is in several, though its box there is another one (§4.2). With several boxes
//      above, each is asked this by itself and the holders of all of them are E's managers;
//   3. the FILE: the manager typed on E's own record, while there is no box above E's. What the
//      system did before the chart had lines, and nothing else reads it;
//   4. nobody: HR.
//
// TWO ANSWERS, NOT ONE. `direct` is who stands above E — the names the profile shows, account or not.
// `deciders` is who can act on E's requests today, and any one of them is enough: the direct managers
// who can sign in and are at work, or the nearest level above that has somebody who can. A vacant job,
// a manager with no account and a suspended manager all pass a request up the same way, and an empty
// list means HR. A request goes up only when NO box of its level has anybody who can act: with the
// section's head away and the branch's manager at work, both above E, the branch's manager decides.
//
// Nobody is ever their own manager or decider, at any level, and a loop two simultaneous saves could
// leave in the lines ends the walk instead of hanging it.

import {
  structureOfBranch,
  superiorPlacesOf,
  type OrgStructure,
  type ReportingGap,
  type ReportingLine,
  type ReportingSource,
} from '@ecms/contracts';

/** One job in one place of the chart (`job_title_places`), by catalog entry. */
export interface ReportingBox {
  id: string;
  jobTitleId: string;
  /** The head office's structure, or the one the other branches share. */
  structure: OrgStructure;
  departmentCatalogId: string;
  /** null: directly under the department. */
  sectionCatalogId: string | null;
  line: ReportingLine | null;
}

export interface ReportingPerson {
  id: string;
  code: string;
  jobTitleId: string | null;
  /** The company department and section their own rows stand for; null when none does. */
  departmentCatalogId: string | null;
  sectionCatalogId: string | null;
  /**
   * Whether they are in a section at all. One the company list does not know has no
   * `sectionCatalogId` either, and is still not somebody without a section.
   */
  hasSection: boolean;
  /** Where they work: the operating branch, else the appointment branch. */
  branchId: string;
  /** At work, on probation or on leave, with an active login of their own. */
  canAct: boolean;
  /** One employee named as this person's manager, whatever the chart says. */
  personalManagerId: string | null;
  /** The employee whose login the person's own record names as manager. */
  fileManagerId: string | null;
}

export interface ReportingSnapshot {
  /** The branch whose people stand in the head office's structure; null while there is one for all. */
  headOfficeBranchId: string | null;
  boxes: readonly ReportingBox[];
  /** Every EMPLOYED person, whatever branch. */
  people: readonly ReportingPerson[];
}

export interface ReportingAnswer {
  source: ReportingSource;
  gap: ReportingGap | null;
  /** The boxes above the person's own, for their branch; empty when they have none. */
  superiorBoxIds: readonly string[];
  /** Employee ids, in code order. */
  direct: readonly string[];
  deciders: readonly string[];
}

/** The box a person sits in, or why there is none. */
export type OwnBox = { box: ReportingBox } | { gap: 'notOnChart' | 'ambiguous' };

export interface ReportingTree {
  /** The answer for one employed person; null for an id the snapshot does not hold. */
  answerFor(employeeId: string): ReportingAnswer | null;
  boxOf(employeeId: string): OwnBox | null;
  /** The people whose direct managers include this employee, in code order. */
  directReportsOf(employeeId: string): string[];
  /** The people whose requests this employee decides now, in code order. */
  decidedBy(employeeId: string): string[];
  /** The people sitting in a box, in code order. */
  holdersOf(boxId: string): string[];
}

const NOBODY = { superiorBoxIds: [], direct: [], deciders: [] } as const;

const byCode = (a: ReportingPerson, b: ReportingPerson): number => a.code.localeCompare(b.code);

export const resolveReporting = (snapshot: ReportingSnapshot): ReportingTree => {
  const people = [...snapshot.people].sort(byCode);
  const personById = new Map(people.map((person) => [person.id, person]));
  const boxById = new Map(snapshot.boxes.map((box) => [box.id, box]));

  const placeKey = (
    structure: OrgStructure,
    jobTitleId: string,
    departmentCatalogId: string,
  ): string => `${structure}|${jobTitleId}|${departmentCatalogId}`;
  const boxesByPlace = new Map<string, ReportingBox[]>();
  for (const box of snapshot.boxes) {
    const key = placeKey(box.structure, box.jobTitleId, box.departmentCatalogId);
    const list = boxesByPlace.get(key);
    if (list === undefined) boxesByPlace.set(key, [box]);
    else list.push(box);
  }

  /**
   * Design §4.2: in the structure of the branch they work in, the box in their own section (directly under the department, for a section the
   * company list does not know); with no section, the title's only box in the department. A title
   * that sits elsewhere in the department is not theirs: taking it would also make them the manager
   * of the people under it.
   */
  const ownBox = (person: ReportingPerson): OwnBox => {
    if (person.jobTitleId === null || person.departmentCatalogId === null) {
      return { gap: 'notOnChart' };
    }
    const structure = structureOfBranch(person.branchId, snapshot.headOfficeBranchId);
    const boxes =
      boxesByPlace.get(placeKey(structure, person.jobTitleId, person.departmentCatalogId)) ?? [];
    const exact = boxes.find((box) => box.sectionCatalogId === person.sectionCatalogId);
    const [only] = boxes;
    if (exact !== undefined) return { box: exact };
    if (only === undefined || person.hasSection) return { gap: 'notOnChart' };
    return boxes.length === 1 ? { box: only } : { gap: 'ambiguous' };
  };

  const boxOfPerson = new Map<string, OwnBox>();
  const holdersByBox = new Map<string, ReportingPerson[]>();
  for (const person of people) {
    const own = ownBox(person);
    boxOfPerson.set(person.id, own);
    if (!('box' in own)) continue;
    const list = holdersByBox.get(own.box.id);
    if (list === undefined) holdersByBox.set(own.box.id, [person]);
    else list.push(person);
  }

  /** Does the head office have this job as well, in its own structure, and somebody in it? */
  const isHeldAtHeadOffice = (boxId: string): boolean => {
    const box = boxById.get(boxId);
    if (box?.structure !== 'branches') return false;
    const there = boxesByPlace.get(placeKey('headOffice', box.jobTitleId, box.departmentCatalogId));
    const twin = there?.find((other) => other.sectionCatalogId === box.sectionCatalogId);
    return twin !== undefined && holdersByBox.has(twin.id);
  };

  /** Who holds a box for somebody working in a branch (rule 2). */
  const holdersFor = (boxId: string, person: ReportingPerson): ReportingPerson[] => {
    const holders = (holdersByBox.get(boxId) ?? []).filter((holder) => holder.id !== person.id);
    const here = holders.filter((holder) => holder.branchId === person.branchId);
    if (here.length > 0) return here;
    const isOneBranch = new Set(holders.map((holder) => holder.branchId)).size === 1;
    return isOneBranch && !isHeldAtHeadOffice(boxId) ? holders : [];
  };

  /** The same of several boxes. Nobody sits in two, so nobody is named twice. */
  const holdersForAll = (boxIds: readonly string[], person: ReportingPerson): ReportingPerson[] =>
    boxIds.flatMap((id) => holdersFor(id, person)).sort(byCode);

  const ids = (list: readonly ReportingPerson[]): string[] => list.map((person) => person.id);
  const able = (list: readonly ReportingPerson[]): ReportingPerson[] =>
    list.filter((person) => person.canAct);

  /** The nearest level, from these boxes up, with somebody who can act for `person`. */
  const climb = (boxIds: readonly string[], person: ReportingPerson): string[] => {
    const seen = new Set<string>();
    let level = boxIds;
    while (level.length > 0) {
      for (const id of level) seen.add(id);
      const canDecide = able(holdersForAll(level, person));
      if (canDecide.length > 0) return ids(canDecide);
      const above = level.flatMap((id) =>
        superiorPlacesOf(boxById.get(id)?.line ?? null, person.branchId),
      );
      level = [...new Set(above)].filter((id) => !seen.has(id));
    }
    return [];
  };

  const answers = new Map<string, ReportingAnswer>();
  // Whose answer is being worked out: a personal line can lead back to where it started.
  const open = new Set<string>();

  const answer = (person: ReportingPerson): ReportingAnswer => {
    const known = answers.get(person.id);
    if (known !== undefined) return known;
    open.add(person.id);
    const found = work(person);
    open.delete(person.id);
    answers.set(person.id, found);
    return found;
  };

  /** A named manager who cannot act passes the request to whoever they answer to themselves. */
  const decidersThrough = (named: ReportingPerson, person: ReportingPerson): readonly string[] => {
    if (named.canAct) return [named.id];
    if (open.has(named.id)) return [];
    return answer(named).deciders.filter((id) => id !== person.id);
  };

  const work = (person: ReportingPerson): ReportingAnswer => {
    const own = boxOfPerson.get(person.id) ?? { gap: 'notOnChart' as const };
    const line = 'box' in own ? own.box.line : null;
    // A line to a box that is gone reads as no line.
    const superiorBoxIds = superiorPlacesOf(line, person.branchId).filter((id) => boxById.has(id));

    const personal =
      person.personalManagerId === null || person.personalManagerId === person.id
        ? undefined
        : personById.get(person.personalManagerId);
    if (personal !== undefined) {
      return {
        source: 'personal',
        gap: null,
        superiorBoxIds,
        direct: [personal.id],
        deciders: decidersThrough(personal, person),
      };
    }

    if (superiorBoxIds.length > 0) {
      const direct = ids(holdersForAll(superiorBoxIds, person));
      return {
        source: 'chart',
        gap: direct.length === 0 ? 'vacant' : null,
        superiorBoxIds,
        direct,
        deciders: climb(superiorBoxIds, person),
      };
    }

    const gap = 'gap' in own ? own.gap : 'noLine';
    if (line?.isTop === true) {
      return { source: 'none', gap: 'top', ...NOBODY };
    }
    const named =
      person.fileManagerId === null || person.fileManagerId === person.id
        ? undefined
        : personById.get(person.fileManagerId);
    if (named !== undefined) {
      return {
        source: 'file',
        gap,
        superiorBoxIds: [],
        direct: [named.id],
        deciders: decidersThrough(named, person),
      };
    }
    return { source: 'none', gap, ...NOBODY };
  };

  const having = (employeeId: string, list: 'direct' | 'deciders'): string[] =>
    ids(people.filter((person) => answer(person)[list].includes(employeeId)));

  return {
    answerFor: (employeeId) => {
      const person = personById.get(employeeId);
      return person === undefined ? null : answer(person);
    },
    boxOf: (employeeId) => boxOfPerson.get(employeeId) ?? null,
    directReportsOf: (employeeId) => having(employeeId, 'direct'),
    decidedBy: (employeeId) => having(employeeId, 'deciders'),
    holdersOf: (boxId) => ids(holdersByBox.get(boxId) ?? []),
  };
};
