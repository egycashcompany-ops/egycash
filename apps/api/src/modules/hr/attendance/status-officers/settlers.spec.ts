// Who settles an employee's days (P-ORG-4 §4.7), on an invented company of two branches.
import { describe, expect, it } from 'vitest';
import { resolveSettlers, type OfficerGroup, type SettlerPerson } from './settlers';

const person = (id: string, over: Partial<SettlerPerson> = {}): SettlerPerson => ({
  id,
  jobTitleId: 'tech',
  branchId: 'cairo',
  canAct: true,
  ...over,
});
const head = (id: string, over: Partial<SettlerPerson> = {}): SettlerPerson =>
  person(id, { jobTitleId: 'head', ...over });
const group = (over: Partial<OfficerGroup> = {}): OfficerGroup => ({
  id: 'g',
  officerEmployeeIds: [],
  officerJobTitleIds: [],
  ...over,
});
const settle = (
  people: SettlerPerson[],
  groups: OfficerGroup[] = [],
  members: Record<string, string[]> = { g: ['t'] },
  deciders: Record<string, string[]> = {},
) =>
  resolveSettlers({
    groups,
    membersOf: new Map(Object.entries(members)),
    people,
    deciders: (id) => deciders[id] ?? [],
  });

describe('who settles a day', () => {
  it('is an able officer of a group that covers the employee, and not their manager', () => {
    const rule = settle(
      [person('t'), head('h'), person('m')],
      [group({ officerJobTitleIds: ['head'] })],
      undefined,
      { t: ['m'] },
    );
    expect(rule.of('t')).toEqual({ by: 'group', officers: ['h'] });
  });

  it('is any able officer of any of their groups, each once', () => {
    const rule = settle(
      [person('t'), head('h'), person('n')],
      [
        group({ id: 'a', officerJobTitleIds: ['head'] }),
        group({ id: 'b', officerEmployeeIds: ['n', 'h'] }),
      ],
      { a: ['t'], b: ['t'] },
    );
    expect(rule.of('t').officers).toEqual(['h', 'n']);
    expect(rule.settledBy('h')).toEqual([{ employeeId: 't', by: 'group', groupIds: ['a', 'b'] }]);
  });

  it('is whoever decides by the lines when no group covers them, and nobody without lines', () => {
    const people = [person('t'), person('u'), head('h')];
    expect(settle(people, [], {}, { t: ['h'] }).of('t')).toEqual({ by: 'line', officers: ['h'] });
    expect(settle(people, [], {}, { t: ['h'] }).of('u').by).toBe('nobody');
  });

  it('is the lines’ when the group has nobody who can: vacant, suspended, or the employee alone', () => {
    const lines = { t: ['m'] };
    const manager = person('m');
    const titled = [group({ officerJobTitleIds: ['head'] })];
    expect(settle([person('t'), manager], titled, undefined, lines).of('t').by).toBe('line');
    expect(
      settle([person('t'), head('h', { canAct: false }), manager], titled, undefined, lines).of(
        't',
      ),
    ).toEqual({ by: 'line', officers: ['m'] });
    expect(
      settle(
        [head('t'), manager],
        [group({ officerEmployeeIds: ['t'], officerJobTitleIds: ['head'] })],
        undefined,
        lines,
      ).of('t'),
    ).toEqual({ by: 'line', officers: ['m'] });
  });

  it('is never the employee, by either way', () => {
    const rule = settle([head('t'), head('h')], [group({ officerJobTitleIds: ['head'] })], {
      g: ['t', 'h'],
    });
    expect(rule.of('t').officers).toEqual(['h']);
    expect(rule.of('h').officers).toEqual(['t']);
    expect(settle([person('t')], [], {}, { t: ['t'] }).of('t').by).toBe('nobody');
  });
});

describe('a title, for a member', () => {
  const titled = [group({ officerJobTitleIds: ['head'] })];
  const giza = { branchId: 'giza' };

  it('is its holders in the member’s branch', () => {
    const people = [person('t'), person('u', giza), head('here'), head('there', giza)];
    const rule = settle(people, titled, { g: ['t', 'u'] });
    expect(rule.of('t').officers).toEqual(['here']);
    expect(rule.of('u').officers).toEqual(['there']);
    // Each sees the group with the members they are taken for, and no other.
    expect(rule.groupsOf('here')).toEqual(new Map([['g', ['t']]]));
  });

  it('is all of them when the branch has none and they work in one branch, else nobody', () => {
    const member = person('t', { branchId: 'maadi' });
    expect(settle([member, head('a'), head('b')], titled).of('t').officers).toEqual(['a', 'b']);
    expect(settle([member, head('a'), head('b', giza)], titled).of('t').by).toBe('nobody');
  });
});

describe('who the page is for', () => {
  it('is whoever answers for somebody, and every able person a group names', () => {
    const people = [
      person('t'),
      person('m'),
      person('n'),
      person('off', { canAct: false }),
      head('h', { branchId: 'giza' }),
      head('z', { branchId: 'alex' }),
    ];
    const rule = settle(
      people,
      [
        group({ officerEmployeeIds: ['n', 'off'] }),
        group({ id: 'e', officerJobTitleIds: ['head'] }),
      ],
      { g: [], e: ['t'] },
      { t: ['m'] },
    );
    // The title's holders work in two other branches: taken for nobody, so the page is not theirs.
    expect(rule.everybody()).toEqual(new Set(['m', 'n']));
    expect(rule.groupsOf('n')).toEqual(new Map([['g', []]]));
    expect(rule.groupsOf('h').size).toBe(0);
  });
});
