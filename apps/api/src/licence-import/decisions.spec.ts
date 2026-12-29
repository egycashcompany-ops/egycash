// The two places a person's judgement enters the import, and the places it is refused entry.
//
// Every name here is synthetic and every code is outside the live range, per the header of
// `scripts/check-secrets.mjs`.
import { describe, expect, it } from 'vitest';
import {
  applyDecisions,
  indexByCode,
  readDecisions,
  repeatedRows,
  type OwnerDecision,
  type RowIdentity,
} from './decisions';
import { indexDirectory, matchName, type DirectoryPerson, type NameMatch } from './match';
import { readNameCell } from './names';

const person = (over: Partial<DirectoryPerson> & { folded: string }): DirectoryPerson => ({
  id: '65b000000000000000000001',
  code: '9900001',
  branchId: '65b000000000000000000011',
  branchFolded: 'طنطا',
  nameAr: over.folded,
  branchAr: 'طنطا',
  ...over,
});

const SHORT = person({ folded: 'حامل تجريبي اول', code: '9900001' });
const LONG = person({
  folded: 'حامل تجريبي اول عبد الرحمن',
  code: '9900002',
  id: '65b000000000000000000002',
});
const TWIN_A = person({ folded: 'حامل تجريبي تاني', code: '9900003' });
const TWIN_B = person({
  folded: 'حامل تجريبي تاني',
  code: '9900004',
  id: '65b000000000000000000004',
});

const DIRECTORY = indexDirectory([SHORT, LONG, TWIN_A, TWIN_B]);
const BY_CODE = indexByCode(DIRECTORY);

/** The matcher's own verdict for a name, so no test has to assert against a hand-built one. */
const verdict = (name: string, branch: string | null = null): NameMatch =>
  matchName(readNameCell(name), branch, DIRECTORY);

const matches = (entries: readonly (readonly [number, NameMatch])[]): Map<number, NameMatch> =>
  new Map(entries);

describe('readDecisions', () => {
  it('reads the smallest thing a person can write beside a report', () => {
    const read = readDecisions([
      { at: 420, code: '9900013' },
      { at: 554, code: ' 9900024 ' },
    ]);
    expect(read).toEqual([
      { at: 420, code: '9900013' },
      { at: 554, code: '9900024' },
    ]);
  });

  it('carries the reason through without acting on it', () => {
    const read = readDecisions([{ at: 1, code: '9900013', because: 'فرق حرف: ذكي / زكي' }]);
    expect(read[0]).toEqual({ at: 1, code: '9900013', because: 'فرق حرف: ذكي / زكي' });
  });

  it.each([
    ['not an array', { at: 1, code: '9900013' }],
    ['a row that is not a number', [{ at: 'first', code: '9900013' }]],
    ['a negative row', [{ at: -1, code: '9900013' }]],
    ['a fractional row', [{ at: 1.5, code: '9900013' }]],
    ['a blank code', [{ at: 1, code: '   ' }]],
    ['no code at all', [{ at: 1 }]],
  ])('throws on %s rather than skipping it silently', (_label, json) => {
    // A decisions file the run ignored would look exactly like one it honoured.
    expect(() => readDecisions(json)).toThrow();
  });
});

describe('applyDecisions', () => {
  const decisions = (...list: OwnerDecision[]): readonly OwnerDecision[] => list;

  it('resolves a row the matcher left unmatched', () => {
    const match = verdict('حامل تجريبي رابع');
    expect(match.kind).toBe('unmatched');
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 7, code: '9900001' }),
      matches: matches([[7, match]]),
      byCode: BY_CODE,
    });
    expect(problems).toEqual([]);
    expect(resolved.get(7)?.code).toBe('9900001');
  });

  it('resolves a row the matcher left ambiguous', () => {
    // Two people of one name in one branch: nothing on the paper tells them apart, so a person does.
    const match = verdict('حامل تجريبي تاني');
    expect(match.kind).toBe('ambiguous');
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 2, code: '9900004' }),
      matches: matches([[2, match]]),
      byCode: BY_CODE,
    });
    expect(problems).toEqual([]);
    expect(resolved.get(2)?.code).toBe('9900004');
  });

  it('never displaces a row the matcher resolved, even by a decision that agrees', () => {
    // A decision written against a reading of the file that has since changed is the one mistake
    // nobody would catch afterwards, so the matcher wins and the decision is reported.
    const match = verdict('حامل تجريبي اول');
    expect(match).toMatchObject({ kind: 'matched' });
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 3, code: '9900001' }),
      matches: matches([[3, match]]),
      byCode: BY_CODE,
    });
    expect(resolved.size).toBe(0);
    expect(problems).toEqual([{ at: 3, code: '9900001', reason: 'row-already-matched' }]);
  });

  it('refuses a code the directory does not hold, and leaves the row unresolved', () => {
    // A typo in the decisions file must never become a licence on a stranger.
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 4, code: '9909999' }),
      matches: matches([[4, verdict('حامل تجريبي رابع')]]),
      byCode: BY_CODE,
    });
    expect(resolved.size).toBe(0);
    expect(problems).toEqual([{ at: 4, code: '9909999', reason: 'unknown-code' }]);
  });

  it('refuses a decision for a row the file does not have', () => {
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 99, code: '9900001' }),
      matches: matches([[0, verdict('حامل تجريبي رابع')]]),
      byCode: BY_CODE,
    });
    expect(resolved.size).toBe(0);
    expect(problems).toEqual([{ at: 99, code: '9900001', reason: 'no-such-row' }]);
  });

  it('takes the first decision for a row and reports the second', () => {
    const { resolved, problems } = applyDecisions({
      decisions: decisions({ at: 5, code: '9900001' }, { at: 5, code: '9900002' }),
      matches: matches([[5, verdict('حامل تجريبي رابع')]]),
      byCode: BY_CODE,
    });
    expect(resolved.get(5)?.code).toBe('9900001');
    expect(problems).toEqual([{ at: 5, code: '9900002', reason: 'repeated-decision' }]);
  });

  it('lets the other decisions land when one is bad', () => {
    // One bad line should not stop the other 172 from landing.
    const { resolved, problems } = applyDecisions({
      decisions: decisions(
        { at: 0, code: '9909999' },
        { at: 1, code: '9900001' },
        { at: 2, code: '9900002' },
      ),
      matches: matches([
        [0, verdict('حامل تجريبي رابع')],
        [1, verdict('حامل تجريبي خامس')],
        [2, verdict('حامل تجريبي سادس')],
      ]),
      byCode: BY_CODE,
    });
    expect([...resolved.keys()]).toEqual([1, 2]);
    expect(problems).toHaveLength(1);
  });
});

describe('indexByCode', () => {
  it('finds every person in the directory by their code', () => {
    expect([...BY_CODE.keys()].sort()).toEqual(['9900001', '9900002', '9900003', '9900004']);
  });
});

describe('repeatedRows', () => {
  const row = (
    holder: string,
    cells: readonly (string | null)[],
    register = 'practice',
  ): RowIdentity => ({ register, holder, cells });

  it('reports the copies after the first and never the first itself', () => {
    const repeats = repeatedRows([
      row('A', ['100/1', '2025-03-15']),
      row('A', ['100/1', '2025-03-15']),
      row('A', ['100/1', '2025-03-15']),
    ]);
    expect(repeats).toEqual([
      { at: 1, repeats: 0 },
      { at: 2, repeats: 0 },
    ]);
  });

  it('keeps a row that differs anywhere — a renewal is not a repeat', () => {
    const repeats = repeatedRows([
      row('A', ['100/1', '2025-03-15']),
      row('A', ['100/1', '2027-03-15']),
    ]);
    expect(repeats).toEqual([]);
  });

  it('treats one holder in two registers as two rows', () => {
    const repeats = repeatedRows([
      row('A', ['100/1', '2025-03-15'], 'practice'),
      row('A', ['100/1', '2025-03-15'], 'weapon'),
    ]);
    expect(repeats).toEqual([]);
  });

  it('counts two spellings of one man as one holder', () => {
    // The sheets spell a name two ways and both resolve to the same employee: that is one licence
    // written twice, which is the case the owner's files actually hold.
    const repeats = repeatedRows([
      row('65b000000000000000000001', ['100/1', '2025-03-15']),
      row('65b000000000000000000001', ['100/1', '2025-03-15']),
    ]);
    expect(repeats).toEqual([{ at: 1, repeats: 0 }]);
  });

  it('never compares a row that has no holder', () => {
    // Two unresolved rows are not known to be about one man, and neither is going anywhere.
    expect(repeatedRows([null, null, null])).toEqual([]);
  });

  it('counts two rows whose every cell is empty as one', () => {
    expect(repeatedRows([row('A', ['100/1', null]), row('A', ['100/1', null])])).toEqual([
      { at: 1, repeats: 0 },
    ]);
  });
});
