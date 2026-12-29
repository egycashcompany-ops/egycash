// The rule of who answers to whom (design §4.2, §4.3), on synthetic companies.
import { describe, expect, it } from 'vitest';
import { type ReportingLine } from '@ecms/contracts';
import { resolveReporting, type ReportingBox, type ReportingPerson } from './reporting-tree';

const IT = 'dept-it';
const TOP = 'dept-top';
const SUPPORT = 'sec-support';
const NETWORK = 'sec-network';
const CAIRO = 'cairo';
const ALEX = 'alex';
const TANTA = 'tanta';

const to = (
  above: string | string[],
  exceptions: ReportingLine['exceptions'] = [],
): ReportingLine => ({ toPlaceIds: [above].flat(), isTop: false, exceptions });
const top: ReportingLine = { toPlaceIds: [], isTop: true, exceptions: [] };

const box = (
  id: string,
  jobTitleId: string,
  sectionCatalogId: string | null,
  line: ReportingLine | null = null,
  departmentCatalogId = IT,
): ReportingBox => ({
  id,
  jobTitleId,
  structure: 'branches',
  departmentCatalogId,
  sectionCatalogId,
  line,
});

let seq = 0;
const person = (
  id: string,
  jobTitleId: string,
  sectionCatalogId: string | null,
  extra: Partial<ReportingPerson> = {},
): ReportingPerson => {
  seq += 1;
  return {
    id,
    code: String(seq).padStart(4, '0'),
    jobTitleId,
    departmentCatalogId: IT,
    sectionCatalogId,
    hasSection: sectionCatalogId !== null,
    branchId: CAIRO,
    canAct: true,
    personalManagerId: null,
    fileManagerId: null,
    ...extra,
  };
};

/** General manager ← IT manager ← support head ← support technician, and a network technician. */
const boxes = (lines: Partial<Record<string, ReportingLine | null>> = {}): ReportingBox[] => [
  box('b-gm', 'gm', null, lines['b-gm'] ?? top, TOP),
  box('b-itm', 'itm', null, lines['b-itm'] ?? to('b-gm')),
  box('b-head', 'head', SUPPORT, lines['b-head'] ?? to('b-itm')),
  box('b-tech', 'tech', SUPPORT, 'b-tech' in lines ? (lines['b-tech'] ?? null) : to('b-head')),
  box('b-tech-net', 'tech', NETWORK, lines['b-tech-net'] ?? to('b-itm')),
];
const gm = () => person('gm1', 'gm', null, { departmentCatalogId: TOP });
const itm = (extra: Partial<ReportingPerson> = {}) => person('itm1', 'itm', null, extra);
const head = (id = 'head1', extra: Partial<ReportingPerson> = {}) =>
  person(id, 'head', SUPPORT, extra);
const tech = (id = 'tech1', extra: Partial<ReportingPerson> = {}) =>
  person(id, 'tech', SUPPORT, extra);

describe('an employee’s own box', () => {
  const own = (people: ReportingPerson[], list = boxes()) => {
    const tree = resolveReporting({ headOfficeBranchId: null, boxes: list, people });
    const found = tree.boxOf(people[0]?.id ?? '');
    return found === null ? null : 'box' in found ? found.box.id : found.gap;
  };

  it('is the one in their section, where the title is in two', () => {
    expect(own([tech()])).toBe('b-tech');
    expect(own([person('t', 'tech', NETWORK)])).toBe('b-tech-net');
  });

  it('is the title’s only box in the department for somebody with no section', () => {
    expect(own([person('h', 'head', null)])).toBe('b-head');
  });

  it('is never another section’s: that would also hand them the people under it', () => {
    expect(own([person('h', 'head', NETWORK)])).toBe('notOnChart');
    expect(own([person('m', 'itm', SUPPORT)])).toBe('notOnChart');
  });

  it('is unknown when the title is in several sections and none is theirs', () => {
    expect(own([person('t', 'tech', null)])).toBe('ambiguous');
  });

  it('is never guessed for a section the company list does not know: they are in one all the same', () => {
    const unknown = { hasSection: true };
    expect(own([person('h', 'head', null, unknown)])).toBe('notOnChart');
    expect(own([person('t', 'tech', null, unknown)])).toBe('notOnChart');
    // Such a section counts as directly under the department, where the title may have a box.
    expect(own([person('m', 'itm', null, unknown)])).toBe('b-itm');
    // …and so they manage nobody through a box that is not theirs.
    const tree = resolveReporting({
      headOfficeBranchId: null,
      boxes: boxes(),
      people: [person('h', 'head', null, unknown), tech()],
    });
    expect(tree.directReportsOf('h')).toEqual([]);
  });

  it('is off the chart when the title, or the department, is not on it', () => {
    expect(own([person('x', 'driver', SUPPORT)])).toBe('notOnChart');
    expect(own([tech('t', { departmentCatalogId: null })])).toBe('notOnChart');
    expect(own([tech('t', { jobTitleId: null })])).toBe('notOnChart');
    // The same title placed in another department is not theirs.
    expect(own([tech('t', { departmentCatalogId: TOP })])).toBe('notOnChart');
  });
});

describe('the chart’s answer', () => {
  const answer = (people: ReportingPerson[], id: string, list = boxes()) =>
    resolveReporting({ headOfficeBranchId: null, boxes: list, people }).answerFor(id);

  it('is the holder of the box above, working in the same branch', () => {
    const people = [gm(), itm(), head('cairo-head'), head('alex-head', { branchId: ALEX }), tech()];
    expect(answer(people, 'tech1')).toEqual({
      source: 'chart',
      gap: null,
      superiorBoxIds: ['b-head'],
      direct: ['cairo-head'],
      deciders: ['cairo-head'],
    });
  });

  it('is the holders elsewhere when one branch has them all — any one of them decides', () => {
    const people = [
      head('head-b', { branchId: ALEX }),
      head('head-a', { branchId: ALEX }),
      tech('t', { branchId: TANTA }),
    ];
    expect(answer(people, 't')).toMatchObject({
      gap: null,
      direct: ['head-b', 'head-a'],
      deciders: ['head-b', 'head-a'],
    });
  });

  it('is vacant, and goes up, when several other branches each have their own', () => {
    const people = [
      itm(),
      head('alex', { branchId: ALEX }),
      head('cairo'),
      tech('t', { branchId: TANTA }),
    ];
    expect(answer(people, 't')).toMatchObject({ gap: 'vacant', direct: [], deciders: ['itm1'] });
  });

  it('follows the branch’s exception, at the first level and at the ones above', () => {
    const list = boxes({
      'b-tech': to('b-head', [{ branchId: ALEX, toPlaceIds: ['b-itm'] }]),
      'b-head': to('b-itm', [{ branchId: TANTA, toPlaceIds: ['b-gm'] }]),
    });
    const people = [gm(), itm(), head('h', { canAct: false }), tech('a', { branchId: ALEX })];
    expect(answer(people, 'a', list)?.direct).toEqual(['itm1']);
    const inTanta = [...people, tech('t', { branchId: TANTA })];
    expect(answer(inTanta, 't', list)).toMatchObject({ direct: ['h'], deciders: ['gm1'] });
  });

  it('passes a request up from a vacant job, and says it is vacant', () => {
    expect(answer([gm(), itm(), tech()], 'tech1')).toEqual({
      source: 'chart',
      gap: 'vacant',
      superiorBoxIds: ['b-head'],
      direct: [],
      deciders: ['itm1'],
    });
  });

  it('names a manager who cannot act, and passes the request above them', () => {
    const people = [gm(), itm(), head('h', { canAct: false }), tech()];
    expect(answer(people, 'tech1')).toMatchObject({ gap: null, direct: ['h'], deciders: ['itm1'] });
  });

  it('does not hand a request to another branch’s head when the branch has its own who cannot act', () => {
    const people = [itm(), head('h', { canAct: false }), head('alex', { branchId: ALEX }), tech()];
    expect(answer(people, 'tech1')?.deciders).toEqual(['itm1']);
  });

  it('ends with nobody — HR — at the top of the chart', () => {
    expect(answer([gm()], 'gm1')).toEqual({
      source: 'none',
      gap: 'top',
      superiorBoxIds: [],
      direct: [],
      deciders: [],
    });
    expect(answer([itm({ canAct: false }), tech()], 'tech1')?.deciders).toEqual([]);
  });

  it('says a box has no line yet, or is off the chart', () => {
    expect(answer([tech()], 'tech1', boxes({ 'b-tech': null }))).toMatchObject({
      source: 'none',
      gap: 'noLine',
    });
    expect(answer([person('d', 'driver', null)], 'd')).toMatchObject({ gap: 'notOnChart' });
  });

  it('reads a line to a box that is gone as no line', () => {
    expect(answer([tech()], 'tech1', boxes({ 'b-tech': to('removed') }))).toMatchObject({
      source: 'none',
      gap: 'noLine',
      superiorBoxIds: [],
    });
  });

  it('never makes anybody their own manager, and stops at a loop', () => {
    const loop = boxes({ 'b-itm': to('b-head') });
    const people = [itm({ canAct: false }), head('h', { canAct: false }), tech()];
    expect(answer(people, 'tech1', loop)?.deciders).toEqual([]);
    expect(answer([head('h')], 'h', boxes({ 'b-head': to('b-head') }))).toMatchObject({
      direct: [],
      deciders: [],
    });
  });

  it('answers null for somebody who is not employed', () => {
    expect(answer([gm()], 'nobody')).toBeNull();
  });
});

describe('a box that answers to several', () => {
  /** The support technicians answer to their head and to the IT manager alike. */
  const both = boxes({ 'b-tech': to(['b-head', 'b-itm']) });
  const answer = (people: ReportingPerson[], id: string, list = both) =>
    resolveReporting({ headOfficeBranchId: null, boxes: list, people }).answerFor(id);

  it('has the holders of all of them as managers, in code order, and any one decides', () => {
    const people = [gm(), itm(), head('h1'), head('h2'), tech()];
    expect(answer(people, 'tech1')).toEqual({
      source: 'chart',
      gap: null,
      superiorBoxIds: ['b-head', 'b-itm'],
      direct: ['itm1', 'h1', 'h2'],
      deciders: ['itm1', 'h1', 'h2'],
    });
    const tree = resolveReporting({ headOfficeBranchId: null, boxes: both, people });
    expect(tree.directReportsOf('itm1')).toEqual(['h1', 'h2', 'tech1']);
    expect(tree.decidedBy('h1')).toEqual(['tech1']);
  });

  it('asks each box by itself who holds it for the branch', () => {
    // Alexandria has a head of its own; the IT manager works in Cairo and serves everybody.
    const people = [
      itm(),
      head('cairo'),
      head('alex', { branchId: ALEX }),
      tech('a', { branchId: ALEX }),
      tech('t', { branchId: TANTA }),
    ];
    expect(answer(people, 'a')?.direct).toEqual(['itm1', 'alex']);
    // Two other branches have a head, so for Tanta that job is vacant. The other is not.
    expect(answer(people, 't')).toMatchObject({ gap: null, direct: ['itm1'], deciders: ['itm1'] });
  });

  it('does not go up while one of them can act', () => {
    const people = [gm(), itm(), head('h', { canAct: false }), tech()];
    expect(answer(people, 'tech1')).toMatchObject({ direct: ['itm1', 'h'], deciders: ['itm1'] });
    expect(answer([gm(), head('h'), tech()], 'tech1')).toMatchObject({
      gap: null,
      direct: ['h'],
      deciders: ['h'],
    });
  });

  it('goes up from all of them when none can, each level asked once', () => {
    // The head's own superior is the IT manager, who was asked at the first level already.
    const people = [gm(), itm({ canAct: false }), head('h', { canAct: false }), tech()];
    expect(answer(people, 'tech1')?.deciders).toEqual(['gm1']);
    expect(answer([gm(), tech()], 'tech1')).toMatchObject({
      gap: 'vacant',
      direct: [],
      deciders: ['gm1'],
    });
    expect(answer([tech()], 'tech1')?.deciders).toEqual([]);
    // Two ways up that part: whoever is nearest on either.
    const parted = boxes({ 'b-tech': to(['b-head', 'b-tech-net']), 'b-tech-net': to('b-gm') });
    expect(answer([gm(), itm(), tech()], 'tech1', parted)?.deciders).toEqual(['gm1', 'itm1']);
  });

  it('answers to several in one branch only, by its exception', () => {
    const list = boxes({
      'b-tech': to('b-head', [{ branchId: ALEX, toPlaceIds: ['b-gm', 'b-itm'] }]),
    });
    const people = [gm(), itm(), head('h'), tech('c'), tech('a', { branchId: ALEX })];
    expect(answer(people, 'c', list)?.direct).toEqual(['h']);
    expect(answer(people, 'a', list)?.direct).toEqual(['gm1', 'itm1']);
  });

  it('leaves out a box that is gone, and ends at a loop', () => {
    const gone = boxes({ 'b-tech': to(['removed', 'b-itm']) });
    expect(answer([itm(), tech()], 'tech1', gone)).toMatchObject({
      superiorBoxIds: ['b-itm'],
      direct: ['itm1'],
    });
    const loop = boxes({ 'b-tech': to(['b-head', 'b-itm']), 'b-itm': to(['b-head', 'b-tech']) });
    expect(answer([tech()], 'tech1', loop)).toMatchObject({ direct: [], deciders: [] });
  });
});

describe('a personal line, and the manager on the file', () => {
  const answer = (people: ReportingPerson[], id: string, list = boxes()) =>
    resolveReporting({ headOfficeBranchId: null, boxes: list, people }).answerFor(id);

  it('a personal line wins over the chart, and says so', () => {
    const people = [
      head('h'),
      head('k', { branchId: ALEX }),
      tech('t', { personalManagerId: 'k' }),
    ];
    expect(answer(people, 't')).toEqual({
      source: 'personal',
      gap: null,
      superiorBoxIds: ['b-head'],
      direct: ['k'],
      deciders: ['k'],
    });
  });

  it('a named manager who cannot act passes the request to whoever they answer to', () => {
    const people = [
      gm(),
      itm(),
      head('k', { canAct: false }),
      tech('t', { personalManagerId: 'k' }),
    ];
    expect(answer(people, 't')).toMatchObject({ direct: ['k'], deciders: ['itm1'] });
  });

  it('a personal line to somebody who left, or to oneself, is no line', () => {
    const people = [head('h'), tech('t', { personalManagerId: 'gone' })];
    expect(answer(people, 't')).toMatchObject({ source: 'chart', direct: ['h'] });
    const self = [head('h'), tech('t', { personalManagerId: 't' })];
    expect(answer(self, 't')).toMatchObject({ source: 'chart', direct: ['h'] });
  });

  it('two people named as each other’s manager do not hang, and decide nothing for themselves', () => {
    const people = [
      tech('a', { personalManagerId: 'b', canAct: false }),
      tech('b', { personalManagerId: 'a', canAct: false }),
    ];
    expect(answer(people, 'a')?.deciders).toEqual([]);
    expect(answer(people, 'b')?.deciders).toEqual([]);
  });

  it('the manager on the file answers only while the box has no line', () => {
    const people = [head('h'), itm(), tech('t', { fileManagerId: 'itm1' })];
    expect(answer(people, 't')).toMatchObject({ source: 'chart', direct: ['h'] });
    expect(answer(people, 't', boxes({ 'b-tech': null }))).toMatchObject({
      source: 'file',
      gap: 'noLine',
      direct: ['itm1'],
      deciders: ['itm1'],
    });
    // A line to a vacant job is still a line: the request goes up the chart.
    const vacant = [itm(), gm(), tech('t', { fileManagerId: 'gm1' })];
    expect(answer(vacant, 't')).toMatchObject({
      source: 'chart',
      gap: 'vacant',
      deciders: ['itm1'],
    });
  });
});

describe('the other way round', () => {
  it('lists the same people the answers name, over a whole company', () => {
    const people = [gm(), itm()];
    for (const branchId of [CAIRO, ALEX, TANTA]) {
      if (branchId !== TANTA)
        people.push(head(`head-${branchId}`, { branchId, canAct: branchId === CAIRO }));
      for (let i = 0; i < 5; i += 1) {
        people.push(
          tech(`tech-${branchId}-${String(i)}`, {
            branchId,
            sectionCatalogId: i === 4 ? NETWORK : SUPPORT,
            personalManagerId: i === 3 ? 'gm1' : null,
          }),
        );
      }
    }
    const tree = resolveReporting({ headOfficeBranchId: null, boxes: boxes(), people });
    for (const manager of people) {
      const named = (list: 'direct' | 'deciders') =>
        people.filter((p) => tree.answerFor(p.id)?.[list].includes(manager.id)).map((p) => p.id);
      expect(tree.directReportsOf(manager.id)).toEqual(named('direct'));
      expect(tree.decidedBy(manager.id)).toEqual(named('deciders'));
    }
    // Three technicians of the branch, not the one with a line of their own nor the network's.
    // Tanta has no head and two other branches do, so its people go up; Alexandria's head cannot
    // act, so theirs do too.
    expect(tree.directReportsOf('head-cairo')).toHaveLength(3);
    expect(tree.decidedBy('head-alex')).toEqual([]);
    expect(tree.decidedBy('itm1')).toEqual(
      expect.arrayContaining(['tech-alex-0', 'tech-tanta-0', 'tech-cairo-4']),
    );
    expect(tree.holdersOf('b-head')).toEqual(['head-cairo', 'head-alex']);
  });
});

// «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف» (org-chart design §12).
describe('two structures: the head office’s, and the one the branches share', () => {
  const HQ = 'hq';
  const TANTA = 'tanta';
  const inHeadOffice = (one: ReportingBox): ReportingBox => ({ ...one, structure: 'headOffice' });
  // The support head is in both; the IT manager is at the head office alone.
  const list = [
    inHeadOffice(box('hq-itm', 'itm', null, top)),
    inHeadOffice(box('hq-head', 'head', SUPPORT, to('hq-itm'))),
    inHeadOffice(box('hq-tech', 'tech', SUPPORT, to('hq-head'))),
    box('br-head', 'head', SUPPORT, to('hq-itm')),
    box('br-tech', 'tech', SUPPORT, to('br-head')),
  ];
  const people = [
    person('manager', 'itm', null, { branchId: HQ }),
    person('hqHead', 'head', SUPPORT, { branchId: HQ }),
    person('hqTech', 'tech', SUPPORT, { branchId: HQ }),
    person('tantaHead', 'head', SUPPORT, { branchId: TANTA }),
    person('tantaTech', 'tech', SUPPORT, { branchId: TANTA }),
    person('alexTech', 'tech', SUPPORT, { branchId: 'alex' }),
  ];
  const tree = resolveReporting({ headOfficeBranchId: HQ, boxes: list, people });
  const boxOf = (id: string): string | null => {
    const own = tree.boxOf(id);
    return own !== null && 'box' in own ? own.box.id : null;
  };

  it('puts each person in the structure of the branch they work in', () => {
    expect(['hqTech', 'tantaTech', 'alexTech'].map(boxOf)).toEqual([
      'hq-tech',
      'br-tech',
      'br-tech',
    ]);
    expect(tree.answerFor('hqTech')?.direct).toEqual(['hqHead']);
    expect(tree.answerFor('tantaTech')?.direct).toEqual(['tantaHead']);
  });

  it('lets a branch’s job answer to one at the head office, whose holder serves every branch', () => {
    expect(tree.answerFor('tantaHead')?.direct).toEqual(['manager']);
  });

  const without = (...gone: string[]) =>
    resolveReporting({
      headOfficeBranchId: HQ,
      boxes: list,
      people: people.filter(({ id }) => !gone.includes(id)),
    });

  it('never takes the head office’s holder of a title for the branches’ one', () => {
    expect(without('tantaHead').answerFor('alexTech')).toMatchObject({
      gap: 'vacant',
      direct: [],
      deciders: ['manager'],
    });
  });

  it('never takes a branch’s holder for another branch’s while the head office has one too', () => {
    // Nobody in Alexandria heads support. Tanta’s head and the head office’s are two of one title, as
    // they were before the chart was divided: neither is Alexandria’s, and the level above decides.
    expect(tree.answerFor('alexTech')).toMatchObject({
      gap: 'vacant',
      direct: [],
      deciders: ['manager'],
    });
    // With Tanta’s the only one in the company, that one serves everybody.
    expect(without('hqHead').answerFor('alexTech')?.direct).toEqual(['tantaHead']);
  });

  it('has no box for a title that is only in the other structure', () => {
    const moved = resolveReporting({
      headOfficeBranchId: HQ,
      boxes: list,
      people: [person('itInTanta', 'itm', null, { branchId: TANTA })],
    });
    expect(moved.boxOf('itInTanta')).toEqual({ gap: 'notOnChart' });
  });
});
