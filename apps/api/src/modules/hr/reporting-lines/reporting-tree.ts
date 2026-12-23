// Who each employee answers to, worked out from the org chart's lines (P-ORG-4, ADR-047) — the one
// place that knows the rule. PURE: a snapshot in, answers out; `reporting-snapshot.ts` loads it.
//
// THE RULE (design §4.3), for an employee E who works in branch b:
//
//   1. a PERSONAL line — «تبعية خاصة», one named manager — while that person is employed;
//   2. the CHART: the box above E's own box, for b. Its holders working in b; with none there, all
//      its holders when they work in ONE branch — a head at headquarters serves everybody — and
//      nobody when they work in several: another branch's manager is not Maadi's;
//   3. the FILE: the manager typed on E's own record, while there is no box above E's. What the
//      system did before the chart had lines, and nothing else reads it;
//   4. nobody: HR.
//
// TWO ANSWERS, NOT ONE. `direct` is who stands above E — the name the profile shows, account or not.
// `deciders` is who can act on E's requests today: the direct managers who can sign in and are at
// work, or the nearest level above that has somebody who can. A vacant job, a manager with no
// account and a suspended manager all pass a request up the same way, and an empty list means HR.
//
// Nobody is ever their own manager or decider, at any level, and a loop two simultaneous saves could
// leave in the lines ends the walk instead of hanging it.

/** A box's line, as the walk needs it. */
export interface BoxLine {
  toPlaceId: string | null;
  isTop: boolean;
  exceptions: readonly { branchId: string; toPlaceId: string }[];
}

/** One job in one place of the chart (`job_title_places`), by catalog entry. */
export interface ReportingBox {
  id: string;
  jobTitleId: string;
  departmentCatalogId: string;
  /** null: directly under the department. */
  sectionCatalogId: string | null;
  line: BoxLine | null;
}

export interface ReportingPerson {
  id: string;
  code: string;
  jobTitleId: string | null;
  /** The company department and section their own rows stand for; null when none does. */
  departmentCatalogId: string | null;
  sectionCatalogId: string | null;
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
  boxes: readonly ReportingBox[];
  /** Every EMPLOYED person, whatever branch. */
  people: readonly ReportingPerson[];
}

export type ReportingSource = 'personal' | 'chart' | 'file' | 'none';

/** Why the chart names nobody; null when it does, or when a personal line speaks instead. */
export type ReportingGap = 'notOnChart' | 'ambiguous' | 'noLine' | 'top' | 'vacant';

export interface ReportingAnswer {
  source: ReportingSource;
  gap: ReportingGap | null;
  /** The box above the person's own, for their branch; null when they have none. */
  superiorBoxId: string | null;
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

/** The box a line names for one branch: that branch's exception, else the line's own. */
export const superiorOf = (line: BoxLine | null, branchId: string): string | null => {
  if (line === null || line.isTop) return null;
  const exception = line.exceptions.find((entry) => entry.branchId === branchId);
  return exception?.toPlaceId ?? line.toPlaceId;
};

const NOBODY = { direct: [], deciders: [] } as const;

export const resolveReporting = (snapshot: ReportingSnapshot): ReportingTree => {
  const people = [...snapshot.people].sort((a, b) => a.code.localeCompare(b.code));
  const personById = new Map(people.map((person) => [person.id, person]));
  const boxById = new Map(snapshot.boxes.map((box) => [box.id, box]));

  const placeKey = (jobTitleId: string, departmentCatalogId: string): string =>
    `${jobTitleId}|${departmentCatalogId}`;
  const boxesByPlace = new Map<string, ReportingBox[]>();
  for (const box of snapshot.boxes) {
    const key = placeKey(box.jobTitleId, box.departmentCatalogId);
    const list = boxesByPlace.get(key);
    if (list === undefined) boxesByPlace.set(key, [box]);
    else list.push(box);
  }

  /**
   * Design §4.2: the box in their own section; with no section, the title's only box in the
   * department. A title that sits elsewhere in the department is not theirs: taking it would also
   * make them the manager of the people under it.
   */
  const ownBox = (person: ReportingPerson): OwnBox => {
    if (person.jobTitleId === null || person.departmentCatalogId === null) {
      return { gap: 'notOnChart' };
    }
    const boxes = boxesByPlace.get(placeKey(person.jobTitleId, person.departmentCatalogId)) ?? [];
    const exact = boxes.find((box) => box.sectionCatalogId === person.sectionCatalogId);
    const [only] = boxes;
    if (exact !== undefined) return { box: exact };
    if (only === undefined || person.sectionCatalogId !== null) return { gap: 'notOnChart' };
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

  /** Who holds a box for somebody working in a branch (rule 2). */
  const holdersFor = (boxId: string, person: ReportingPerson): ReportingPerson[] => {
    const holders = (holdersByBox.get(boxId) ?? []).filter((holder) => holder.id !== person.id);
    const here = holders.filter((holder) => holder.branchId === person.branchId);
    if (here.length > 0) return here;
    return new Set(holders.map((holder) => holder.branchId)).size === 1 ? holders : [];
  };

  const ids = (list: readonly ReportingPerson[]): string[] => list.map((person) => person.id);
  const able = (list: readonly ReportingPerson[]): ReportingPerson[] =>
    list.filter((person) => person.canAct);

  /** The nearest level, from `boxId` up, with somebody who can act for `person`. */
  const climb = (boxId: string | null, person: ReportingPerson): string[] => {
    const seen = new Set<string>();
    let at = boxId;
    while (at !== null && !seen.has(at)) {
      seen.add(at);
      const canDecide = able(holdersFor(at, person));
      if (canDecide.length > 0) return ids(canDecide);
      at = superiorOf(boxById.get(at)?.line ?? null, person.branchId);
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
    const target = superiorOf(line, person.branchId);
    // A line to a box that is gone reads as no line.
    const superiorBoxId = target !== null && boxById.has(target) ? target : null;

    const personal =
      person.personalManagerId === null || person.personalManagerId === person.id
        ? undefined
        : personById.get(person.personalManagerId);
    if (personal !== undefined) {
      return {
        source: 'personal',
        gap: null,
        superiorBoxId,
        direct: [personal.id],
        deciders: decidersThrough(personal, person),
      };
    }

    if (superiorBoxId !== null) {
      const direct = ids(holdersFor(superiorBoxId, person));
      return {
        source: 'chart',
        gap: direct.length === 0 ? 'vacant' : null,
        superiorBoxId,
        direct,
        deciders: climb(superiorBoxId, person),
      };
    }

    const gap = 'gap' in own ? own.gap : 'noLine';
    if (line?.isTop === true) {
      return { source: 'none', gap: 'top', superiorBoxId: null, ...NOBODY };
    }
    const named =
      person.fileManagerId === null || person.fileManagerId === person.id
        ? undefined
        : personById.get(person.fileManagerId);
    if (named !== undefined) {
      return {
        source: 'file',
        gap,
        superiorBoxId: null,
        direct: [named.id],
        deciders: decidersThrough(named, person),
      };
    }
    return { source: 'none', gap, superiorBoxId: null, ...NOBODY };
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
