// Who settles an employee's days, and who stands in for their manager on leave (P-ORG-4 §4.7). PURE:
// the groups, their members, the people and the reporting lines in; the answers out.
// `settlers.load.ts` reads them.
//
// THE RULE:
//
//   1. an active GROUP that covers the employee, when it has an officer who can act other than the
//      employee themselves: its officers, and with several groups any able officer of any of them;
//   2. otherwise the LINES: whoever decides their requests on the org chart, while the lines are in use;
//   3. otherwise nobody.
//
// A group whose titles are all vacant, or whose only officer is the employee, is no answer: it would
// leave the day to nobody while somebody on the chart could settle it.
//
// A TITLE IS WHOEVER HOLDS IT, for the member in question: the holders who work in the member's
// branch; with none there, all of them when they work in one branch; else nobody. The lines' own rule
// (`reporting-tree.ts`), so one job means the same people on both screens.
//
// NOBODY SETTLES THEIR OWN DAY, by either way.

/** An active group, as the rule reads it. Ids are lower-case strings throughout. */
export interface OfficerGroup {
  id: string;
  officerEmployeeIds: readonly string[];
  officerJobTitleIds: readonly string[];
}

export interface SettlerPerson {
  id: string;
  jobTitleId: string | null;
  /** Where they work: the operating branch. */
  branchId: string;
  /** At work, on probation or on leave, with an active login. */
  canAct: boolean;
}

export interface SettlersInput {
  groups: readonly OfficerGroup[];
  /** Each group's members, by group id. */
  membersOf: ReadonlyMap<string, readonly string[]>;
  /** Every employed person. */
  people: readonly SettlerPerson[];
  /** Who decides an employee's requests by the lines; nobody while they are not in use. */
  deciders: (employeeId: string) => readonly string[];
}

/** Who answers for one employee, and by which way. */
export interface Settled {
  by: 'group' | 'line' | 'nobody';
  /** Employee ids, each of whom may act alone. */
  officers: readonly string[];
}

export interface Settlers {
  of: (employeeId: string) => Settled;
  /** The employees this person answers for, each with the way and the person's own groups they are in. */
  settledBy: (
    officerId: string,
  ) => { employeeId: string; by: 'group' | 'line'; groupIds: string[] }[];
  /** The groups this person is an officer of, by name or by title, with the members they are taken for. */
  groupsOf: (officerId: string) => Map<string, string[]>;
  /** Everybody the page is for: who answers for somebody, and every person a group names. */
  everybody: () => Set<string>;
}

const NOBODY: Settled = { by: 'nobody', officers: [] };

export const resolveSettlers = ({
  groups,
  membersOf,
  people,
  deciders,
}: SettlersInput): Settlers => {
  const personById = new Map(people.map((person) => [person.id, person]));
  const holdersByTitle = new Map<string, SettlerPerson[]>();
  for (const person of people) {
    if (person.jobTitleId === null) continue;
    const holders = holdersByTitle.get(person.jobTitleId);
    if (holders === undefined) holdersByTitle.set(person.jobTitleId, [person]);
    else holders.push(person);
  }

  const holdersFor = (jobTitleId: string, member: SettlerPerson): SettlerPerson[] => {
    const holders = (holdersByTitle.get(jobTitleId) ?? []).filter(({ id }) => id !== member.id);
    const here = holders.filter(({ branchId }) => branchId === member.branchId);
    if (here.length > 0) return here;
    return new Set(holders.map(({ branchId }) => branchId)).size === 1 ? holders : [];
  };

  /** A group's officers who can act for one of its members. */
  const officersIn = (group: OfficerGroup, member: SettlerPerson): string[] => {
    const named = group.officerEmployeeIds.flatMap((id) => personById.get(id) ?? []);
    const titled = group.officerJobTitleIds.flatMap((id) => holdersFor(id, member));
    return [
      ...new Set(
        [...named, ...titled].flatMap(({ id, canAct }) => (canAct && id !== member.id ? [id] : [])),
      ),
    ];
  };

  const groupsByMember = new Map<string, OfficerGroup[]>();
  for (const group of groups) {
    for (const id of membersOf.get(group.id) ?? []) {
      const list = groupsByMember.get(id);
      if (list === undefined) groupsByMember.set(id, [group]);
      else list.push(group);
    }
  }

  const work = (member: SettlerPerson): Settled => {
    const inGroups = [
      ...new Set(
        (groupsByMember.get(member.id) ?? []).flatMap((group) => officersIn(group, member)),
      ),
    ];
    if (inGroups.length > 0) return { by: 'group', officers: inGroups };
    const byLine = deciders(member.id).filter((id) => id !== member.id);
    return byLine.length > 0 ? { by: 'line', officers: byLine } : NOBODY;
  };
  const answers = new Map<string, Settled>();
  const of = (employeeId: string): Settled => {
    const known = answers.get(employeeId);
    if (known !== undefined) return known;
    const member = personById.get(employeeId);
    const answer = member === undefined ? NOBODY : work(member);
    answers.set(employeeId, answer);
    return answer;
  };

  const groupsOf = (officerId: string): Map<string, string[]> => {
    const officer = personById.get(officerId);
    const mine = new Map<string, string[]>();
    if (officer === undefined) return mine;
    for (const group of groups) {
      const isNamed = group.officerEmployeeIds.includes(officerId);
      const byTitle =
        officer.jobTitleId !== null && group.officerJobTitleIds.includes(officer.jobTitleId);
      if (!isNamed && !byTitle) continue;
      const taken = (membersOf.get(group.id) ?? []).filter((id) => {
        const member = personById.get(id);
        return member !== undefined && officersIn(group, member).includes(officerId);
      });
      // A title is held in every branch; the group is theirs only where they are taken for somebody.
      if (isNamed || taken.length > 0) mine.set(group.id, taken);
    }
    return mine;
  };

  return {
    of,
    groupsOf,
    settledBy: (officerId) => {
      const mine = groupsOf(officerId);
      return people.flatMap(({ id }) => {
        const { by, officers } = of(id);
        if (by === 'nobody' || !officers.includes(officerId)) return [];
        const groupIds = [...mine].flatMap(([groupId, ids]) => (ids.includes(id) ? [groupId] : []));
        return [{ employeeId: id, by, groupIds }];
      });
    },
    everybody: () =>
      new Set([
        ...people.flatMap(({ id }) => of(id).officers),
        ...groups
          .flatMap((group) => group.officerEmployeeIds)
          .filter((id) => personById.get(id)?.canAct === true),
      ]),
  };
};
