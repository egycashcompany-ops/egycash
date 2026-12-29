// The step that can file a legal document against the wrong man. Every case here is about the
// line between «one person answers to this» and «more than one might».
import { describe, expect, it } from 'vitest';
import { indexDirectory, matchName, type DirectoryPerson } from './match';
import { readNameCell } from './names';

const person = (over: Partial<DirectoryPerson> & { folded: string }): DirectoryPerson => ({
  id: '65b000000000000000000001',
  code: '9900001',
  branchId: '65b000000000000000000011',
  branchFolded: 'طنطا',
  // Carried for the import screen and never read by the matching; a case here that cared about
  // them would be testing the wrong file.
  nameAr: over.folded,
  branchAr: 'طنطا',
  ...over,
});

const ONE = person({ folded: 'محمود محمد محمود', code: '9900001', branchFolded: 'طنطا' });
const TWIN_TANTA = person({
  folded: 'محمد احمد محمد',
  code: '9900002',
  id: '65b000000000000000000002',
  branchFolded: 'طنطا',
});
const TWIN_ASYUT = person({
  folded: 'محمد احمد محمد',
  code: '9900003',
  id: '65b000000000000000000003',
  branchFolded: 'اسيوط',
  branchId: '65b000000000000000000012',
});
const SAME_BRANCH_TWIN = person({
  folded: 'محمد احمد محمد',
  code: '9900004',
  id: '65b000000000000000000004',
  branchFolded: 'طنطا',
});

describe('matchName', () => {
  it('matches a name exactly one person answers to', () => {
    const directory = indexDirectory([ONE, TWIN_TANTA]);
    const result = matchName(readNameCell('محمود محمد محمود'), 'المهندسين', directory);
    expect(result).toMatchObject({ kind: 'matched', by: 'name' });
    expect(result.kind === 'matched' && result.person.code).toBe('9900001');
  });

  it('matches the twin the row’s branch names, and says the branch is what did it', () => {
    // «محمد احمد محمد» in طنطا and the same name in أسيوط are two men. The sheet's branch is the
    // only thing on the paper that tells them apart.
    const directory = indexDirectory([TWIN_TANTA, TWIN_ASYUT]);
    const result = matchName(readNameCell('محمد أحمد محمد'), 'اسيوط', directory);
    expect(result).toMatchObject({ kind: 'matched', by: 'name-and-branch' });
    expect(result.kind === 'matched' && result.person.code).toBe('9900003');
  });

  it('prefers the branch written beside the name over the sheet’s own', () => {
    // «… / اسيوط» on a row in the October sheet: the owner's rule is that the branch beside the
    // name wins (2026-12-24).
    const directory = indexDirectory([TWIN_TANTA, TWIN_ASYUT]);
    const result = matchName(readNameCell('محمد أحمد محمد / اسيوط'), 'طنطا', directory);
    expect(result.kind === 'matched' && result.person.code).toBe('9900003');
  });

  it('stays ambiguous when two men of one name are in the same branch', () => {
    // Nothing on the paper says which, so nothing is written. Filing it against either would be a
    // coin toss on a legal document.
    const directory = indexDirectory([TWIN_TANTA, SAME_BRANCH_TWIN]);
    const result = matchName(readNameCell('محمد أحمد محمد'), 'طنطا', directory);
    expect(result).toMatchObject({ kind: 'ambiguous' });
    expect(result.kind === 'ambiguous' && result.candidates).toHaveLength(2);
  });

  it('stays ambiguous when the branch matches nobody of that name', () => {
    const directory = indexDirectory([TWIN_TANTA, TWIN_ASYUT]);
    expect(matchName(readNameCell('محمد أحمد محمد'), 'بورسعيد', directory)).toMatchObject({
      kind: 'ambiguous',
    });
  });

  it('reports a name nobody answers to, whatever the branch says', () => {
    // A branch has never identified anybody. A row whose name matches nobody stays unmatched.
    const directory = indexDirectory([ONE]);
    expect(matchName(readNameCell('اسم غير موجود هنا'), 'طنطا', directory)).toMatchObject({
      kind: 'unmatched',
      folded: 'اسم غير موجود هنا',
    });
  });

  it('matches through the sheet’s spelling, the unit and the branch together', () => {
    // «مصطفى … atm / اسيوط» — a folded name, a unit and a branch in one cell, which is what the
    // sheets actually contain.
    const guard = person({ folded: 'مصطفي احمد محمد', code: '9900005', branchFolded: 'اسيوط' });
    const directory = indexDirectory([guard]);
    const result = matchName(readNameCell('مصطفى أحمد محمد atm / اسيوط'), 'المهندسين', directory);
    expect(result.kind === 'matched' && result.person.code).toBe('9900005');
  });

  it('falls back to the name without its trailing branch word', () => {
    // «حامل تجريبي الشروق» — HR holds the name alone, so the full form matches nobody and the shorter
    // one is tried next.
    const guard = person({ folded: 'حامل تجريبي سابع ثامن', code: '9900006' });
    const result = matchName(
      readNameCell('حامل تجريبي سابع ثامن الشروق'),
      'الشروق',
      indexDirectory([guard]),
    );
    expect(result.kind === 'matched' && result.person.code).toBe('9900006');
  });

  it('prefers the FULL name when somebody answers to it', () => {
    // The regression this fallback could cause: a man really surnamed for a place must not be
    // passed over for a different, shorter name that happens to sit in the directory.
    const surnamed = person({ folded: 'حامل تجريبي سابع ثامن الشروق', code: '9900007' });
    const shorter = person({
      folded: 'حامل تجريبي سابع ثامن',
      code: '9900008',
      id: '65b000000000000000000008',
    });
    const result = matchName(
      readNameCell('حامل تجريبي سابع ثامن الشروق'),
      'الشروق',
      indexDirectory([surnamed, shorter]),
    );
    expect(result.kind === 'matched' && result.person.code).toBe('9900007');
  });

  it('says nothing about a cell that holds no name', () => {
    expect(matchName(readNameCell(''), 'طنطا', indexDirectory([ONE]))).toEqual({ kind: 'no-name' });
  });

  it('leaves an employee with no folded name out of both maps', () => {
    const directory = indexDirectory([person({ folded: '' }), ONE]);
    expect(directory.byName.size).toBe(1);
    expect(directory.bySpaceless.size).toBe(1);
  });

  it('matches through a space the two sides put in different places', () => {
    // a «عبد …» split on the sheet and joined in HR — one man. On a 40-name sample of the
    // owner's rows this lifted the match from 20 to 33, with nothing becoming ambiguous.
    const guard = person({ folded: 'حامل تجريبي تاسع عبدالعاشر', code: '9900009' });
    const result = matchName(
      readNameCell('حامل تجريبي تاسع عبد العاشر'),
      'المهندسين',
      indexDirectory([guard]),
    );
    expect(result.kind === 'matched' && result.person.code).toBe('9900009');
  });

  it('still prefers the name as written over the spaceless form', () => {
    const asWritten = person({ folded: 'حامل تجريبي تاسع عبد العاشر', code: '9900010' });
    const joined = person({
      folded: 'حامل تجريبي تاسع عبدالعاشر',
      code: '9900011',
      id: '65b000000000000000000011',
    });
    const result = matchName(
      readNameCell('حامل تجريبي تاسع عبد العاشر'),
      'المهندسين',
      indexDirectory([asWritten, joined]),
    );
    expect(result.kind === 'matched' && result.person.code).toBe('9900010');
  });
});
