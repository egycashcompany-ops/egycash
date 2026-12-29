// What a manager's move does to their people (P-ORG-4 §4.5), on a synthetic company:
// a general manager ← an IT manager ← a support head ← three technicians.
import { type ReportingLine } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  resolveReporting,
  type ReportingBox,
  type ReportingPerson,
  type ReportingSnapshot,
} from './reporting-tree';
import {
  answersInACircle,
  boxIdOf,
  lostElsewhere,
  managerReports,
  movedAway,
  settleReports,
  standingOf,
  withSettled,
  type ReportsChoice,
} from './reports-decision';

const to = (...toPlaceIds: string[]): ReportingLine => ({
  toPlaceIds,
  isTop: false,
  exceptions: [],
});
const box = (jobTitleId: string, line: ReportingLine | null): ReportingBox => ({
  id: `b-${jobTitleId}`,
  jobTitleId,
  structure: 'branches',
  departmentCatalogId: 'it',
  sectionCatalogId: null,
  line,
});
const boxes = [
  box('gm', { toPlaceIds: [], isTop: true, exceptions: [] }),
  box('itm', to('b-gm')),
  box('head', to('b-itm')),
  box('lead', to('b-itm')),
  box('tech', to('b-head')),
];
const person = (
  id: string,
  jobTitleId: string,
  over: Partial<ReportingPerson> = {},
): ReportingPerson => ({
  id,
  code: id,
  jobTitleId,
  departmentCatalogId: 'it',
  sectionCatalogId: null,
  hasSection: false,
  branchId: 'cairo',
  canAct: true,
  personalManagerId: null,
  fileManagerId: null,
  ...over,
});
const company = (
  over: Record<string, Partial<ReportingPerson>> = {},
  extra: ReportingPerson[] = [],
): ReportingSnapshot => ({
  headOfficeBranchId: null,
  boxes,
  people: [
    person('gm', 'gm'),
    person('itm', 'itm'),
    person('head', 'head'),
    person('t1', 'tech'),
    person('t2', 'tech'),
    person('t3', 'tech'),
    ...extra,
  ].map((entry) => ({ ...entry, ...over[entry.id] })),
});
const without = (snapshot: ReportingSnapshot, id: string): ReportingSnapshot => ({
  ...snapshot,
  people: snapshot.people.filter((entry) => entry.id !== id),
});

/** The direct managers after the answer is written, by employee. */
const managersAfter = (
  after: ReportingSnapshot,
  mover: string,
  reports: string[],
  choice: ReportsChoice,
): Record<string, readonly string[]> | 'loop' => {
  const lines = settleReports(after, mover, reports, choice);
  if (lines === 'loop') return 'loop';
  const tree = resolveReporting(withSettled(after, lines));
  return Object.fromEntries(reports.map((id) => [id, tree.answerFor(id)?.direct ?? []]));
};
const TEAM = ['t1', 't2', 't3'];

describe('whom a manager’s move concerns', () => {
  it('is the people with no other direct manager; a colleague keeps the ones they share', () => {
    const alone = resolveReporting(company());
    expect(managerReports(alone, 'head')).toEqual({ sole: TEAM, shared: [] });
    const shared = resolveReporting(
      company({ t3: { personalManagerId: 'head' } }, [person('head2', 'head')]),
    );
    expect(managerReports(shared, 'head')).toEqual({ sole: ['t3'], shared: ['t1', 't2'] });
    expect(managerReports(alone, 't1')).toEqual({ sole: [], shared: [] });
  });

  it('counts the holder of another job they answer to as a colleague', () => {
    const both = {
      ...company(),
      boxes: boxes.map((entry) =>
        entry.id === 'b-tech' ? { ...entry, line: to('b-head', 'b-itm') } : entry,
      ),
    };
    expect(managerReports(resolveReporting(both), 'head')).toEqual({ sole: [], shared: TEAM });
    // With the head gone they answer to the IT manager alone.
    const left = resolveReporting(without(both, 'head'));
    expect(managerReports(left, 'itm')).toEqual({ sole: TEAM, shared: [] });
  });
});

describe('whom a move leaves without their manager', () => {
  /** The move of one person, everything else as it was. */
  const moving = (
    before: ReportingSnapshot,
    moverId: string,
    to: Partial<ReportingPerson> | null,
  ) => {
    const tree = resolveReporting(before);
    const after =
      to === null
        ? without(before, moverId)
        : {
            ...before,
            people: before.people.map((entry) =>
              entry.id === moverId ? { ...entry, ...to } : entry,
            ),
          };
    return {
      ...movedAway(after, moverId, managerReports(tree, moverId), boxIdOf(tree, moverId)),
      elsewhere: lostElsewhere(tree, after, moverId),
    };
  };
  const alexTech = person('t4', 'tech', { branchId: 'alex' });

  it('is all of them when the manager leaves or takes another job', () => {
    const gone = { asked: TEAM, kept: [], elsewhere: [] };
    expect(moving(company(), 'head', null)).toEqual(gone);
    expect(moving(company(), 'head', { jobTitleId: 'lead' })).toEqual(gone);
  });

  it('is not those who answer to them again in the new branch', () => {
    // One head serves both branches; after the transfer the people in Alexandria have their own.
    expect(moving(company({}, [alexTech]), 'head', { branchId: 'alex' })).toEqual({
      asked: TEAM,
      kept: ['t4'],
      elsewhere: [],
    });
  });

  it('is no new job to move between the head office and a branch in the same title', () => {
    // Each structure has its own box for the title. The head goes from the head office to Tanta: only
    // Tanta’s people are plainly theirs there, as in a move between two branches.
    const inBoth = (branchId: string): ReportingSnapshot => {
      const base = company({ head: { branchId }, t2: { branchId: 'tanta' } });
      return {
        ...base,
        headOfficeBranchId: 'cairo',
        boxes: [
          ...boxes.map((entry): ReportingBox => ({
            ...entry,
            id: `hq-${entry.id}`,
            structure: 'headOffice',
            line: entry.line && {
              ...entry.line,
              toPlaceIds: entry.line.toPlaceIds.map((id) => `hq-${id}`),
            },
          })),
          ...boxes,
        ],
        people: base.people.map((entry) =>
          ['t1', 't3'].includes(entry.id) ? { ...entry, branchId: 'alex' } : entry,
        ),
      };
    };
    const after = inBoth('tanta');
    const moved = movedAway(after, 'head', { sole: TEAM, shared: [] }, 'hq-b-head');
    expect(moved).toEqual({ asked: ['t1', 't3'], kept: ['t2'] });
  });

  it('is not a team given by name to whoever then takes its job', () => {
    // The deputy had the head's people by name and two of their own; then the head's job.
    const deputy = company(
      {
        head: { jobTitleId: 'lead' },
        t1: { personalManagerId: 'head' },
        t2: { personalManagerId: 'head' },
      },
      [person('own', 'gm', { personalManagerId: 'head' })],
    );
    expect(moving(deputy, 'head', { jobTitleId: 'head' })).toEqual({
      asked: ['own'],
      kept: ['t1', 't2'],
      elsewhere: [],
    });
  });

  it('is also those a colleague answered for only while one branch held the job', () => {
    const twoHeads = company({}, [person('head2', 'head'), alexTech]);
    // Both in Cairo, for everybody. One goes to Tanta: Cairo keeps its own, Alexandria has nobody.
    expect(moving(twoHeads, 'head', { branchId: 'tanta' })).toEqual({
      asked: ['t4'],
      kept: [],
      elsewhere: [],
    });
    expect(moving(twoHeads, 'head', null)).toEqual({ asked: [], kept: [], elsewhere: [] });
  });

  it('counts the people other managers lose when the job comes to a second branch', () => {
    const tanta = company({}, [alexTech, person('t5', 'tech', { branchId: 'tanta' })]);
    // Somebody in Tanta becomes a head there: Alexandria no longer has the one in Cairo.
    expect(moving(tanta, 't5', { jobTitleId: 'head' })).toEqual({
      asked: [],
      kept: [],
      elsewhere: ['t4'],
    });
  });
});

describe('where somebody stands', () => {
  const at = (snapshot: ReportingSnapshot) =>
    standingOf(snapshot, resolveReporting(snapshot), 'head');

  it('changes with the box and with the branch, and with nothing else', () => {
    const now = at(company());
    expect(at(company({ head: { jobTitleId: 'lead' } }))).not.toBe(now);
    expect(at(company({ head: { branchId: 'alex' } }))).not.toBe(now);
    expect(at(company({ head: { canAct: false, personalManagerId: 'gm' } }))).toBe(now);
    expect(at(without(company(), 'head'))).toBeNull();
  });
});

describe('the answers', () => {
  const promoted = company({ head: { jobTitleId: 'lead' } });

  it('«تنتقل معه»: they answer to the same person in the new job', () => {
    expect(managersAfter(promoted, 'head', TEAM, { kind: 'follow' })).toEqual({
      t1: ['head'],
      t2: ['head'],
      t3: ['head'],
    });
  });

  it('another employee: they answer to that one, wherever they work', () => {
    const elsewhere = company({ head: { jobTitleId: 'lead' } }, [
      person('other', 'head', { branchId: 'alex' }),
      person('another', 'head', { branchId: 'tanta' }),
    ]);
    expect(
      managersAfter(elsewhere, 'head', TEAM, { kind: 'employee', employeeId: 'other' }),
    ).toEqual({ t1: ['other'], t2: ['other'], t3: ['other'] });
  });

  it('writes no personal line where the chart already gives that manager', () => {
    const replaced = company({ head: { jobTitleId: 'lead' } }, [person('next', 'head')]);
    expect(
      settleReports(replaced, 'head', ['t1'], { kind: 'employee', employeeId: 'next' }),
    ).toEqual([{ employeeId: 't1', personalManagerId: null }]);
    // The head moved branch and is still the only one: the chart serves everybody with them.
    const moved = company({ head: { branchId: 'alex' } });
    expect(settleReports(moved, 'head', ['t1'], { kind: 'follow' })).toEqual([
      { employeeId: 't1', personalManagerId: null },
    ]);
  });

  it('«شاغرًا»: the chart answers, and the lines and files that named the manager end', () => {
    const named = company({
      head: { jobTitleId: 'lead' },
      t1: { personalManagerId: 'head' },
      t2: { fileManagerId: 'head' },
      t3: { fileManagerId: 'gm' },
    });
    expect(settleReports(named, 'head', TEAM, { kind: 'vacant' })).toEqual([
      { employeeId: 't1', personalManagerId: null },
      { employeeId: 't2', personalManagerId: null, fileManagerId: null },
      { employeeId: 't3', personalManagerId: null },
    ]);
  });

  it('moves the manager on the file with the line, so today’s readers keep up', () => {
    const named = company({ head: { jobTitleId: 'lead' }, t1: { fileManagerId: 'head' } });
    expect(settleReports(named, 'head', ['t1'], { kind: 'employee', employeeId: 'itm' })).toEqual([
      { employeeId: 't1', personalManagerId: 'itm', fileManagerId: 'itm' },
    ]);
    // Following keeps the file as it is: it already names them.
    expect(settleReports(named, 'head', ['t1'], { kind: 'follow' })).toEqual([
      { employeeId: 't1', personalManagerId: 'head' },
    ]);
  });

  it('settles the people of somebody who has left', () => {
    const left = without(company(), 'head');
    expect(managersAfter(left, 'head', TEAM, { kind: 'employee', employeeId: 'itm' })).toEqual({
      t1: ['itm'],
      t2: ['itm'],
      t3: ['itm'],
    });
    expect(managersAfter(left, 'head', TEAM, { kind: 'vacant' })).toEqual({
      t1: [],
      t2: [],
      t3: [],
    });
  });

  it('takes one of the reports as the new manager: the others answer to them, they to the chart', () => {
    const left = without(company({ t1: { personalManagerId: 'head' } }), 'head');
    expect(settleReports(left, 'head', TEAM, { kind: 'employee', employeeId: 't1' })).toEqual([
      { employeeId: 't1', personalManagerId: null },
      { employeeId: 't2', personalManagerId: 't1' },
      { employeeId: 't3', personalManagerId: 't1' },
    ]);
  });

  it('refuses a manager who would answer to one of them', () => {
    // The head goes under t1 by name, and t1 would still answer to the head.
    const under = company({ head: { jobTitleId: 'lead', personalManagerId: 't1' } });
    expect(managersAfter(under, 'head', TEAM, { kind: 'follow' })).toBe('loop');
    expect(managersAfter(under, 'head', ['t2', 't3'], { kind: 'follow' })).toEqual({
      t2: ['head'],
      t3: ['head'],
    });
  });
});

describe('a circle', () => {
  it('is found at any level, and an ordinary chain is not one', () => {
    expect(answersInACircle(company(), 't1')).toBe(false);
    const round = company({ itm: { personalManagerId: 't1' }, t1: { personalManagerId: 'head' } });
    expect(answersInACircle(round, 'head')).toBe(true);
    // Somebody above a circle they are not on is not in it.
    expect(answersInACircle(round, 'gm')).toBe(false);
  });
});
