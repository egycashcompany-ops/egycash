// The near-misses, and the line that keeps them near-misses.
//
// Every case here is about one of two things: a shape of disagreement between the sheet and HR that
// a person would see through at a glance (and must therefore be offered), or a looseness that would
// put a stranger's name beside a licence (and must therefore not be).
import { describe, expect, it } from 'vitest';
import { indexDirectory, type DirectoryPerson } from './match';
import { readNameCell } from './names';
import { suggestPeople, SUGGESTIONS_PER_ROW } from './suggest';

const person = (over: Partial<DirectoryPerson> & { folded: string }): DirectoryPerson => ({
  id: '65b000000000000000000001',
  code: '9900001',
  branchId: '65b000000000000000000011',
  branchFolded: 'طنطا',
  nameAr: over.folded,
  branchAr: 'طنطا',
  ...over,
});

const codes = (people: readonly DirectoryPerson[]): string[] => people.map((one) => one.code);

describe('suggestPeople — the shapes a person sees through', () => {
  it('offers the man whose name HR carries further than the sheet wrote it', () => {
    // THE COMMONEST CASE BY FAR. The station writes the first three or four names of a chain HR
    // holds five of, and `matchName` refuses it, correctly: «حامل تجريبي اول» is not the name
    // «حامل تجريبي اول سعيد» — it is the beginning of it.
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي اول سعيد مصطفي', code: '9900010' }),
      person({ folded: 'حامل تجريبي ثان عطيه فهمي', code: '9900011' }),
    ]);
    expect(codes(suggestPeople(readNameCell('حامل تجريبي اول'), null, directory))).toEqual([
      '9900010',
    ]);
  });

  it('offers the man whose family name differs by one letter', () => {
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي رابع كفراوي', code: '9900012' }),
      person({ folded: 'حامل تجريبي خامس عطيه', code: '9900013' }),
    ]);
    expect(codes(suggestPeople(readNameCell('حامل تجريبي رابع كفراوى'), null, directory))).toEqual([
      '9900012',
    ]);
  });

  it('offers the man whose name differs only by the definite article', () => {
    // A family name with the article on one side and bare on the other is one family name. Two
    // letters is more than the word rungs forgive, so without taking the article off both sides
    // this man answers to nobody.
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي سادس محمدي سعيد', code: '9900014' }),
    ]);
    expect(codes(suggestPeople(readNameCell('حامل تجريبي سادس المحمدي'), null, directory))).toEqual(
      ['9900014'],
    );
  });

  it('offers the man whose «عبد …» the two sides join differently', () => {
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي سابع عبد الله رزق', code: '9900015' }),
    ]);
    expect(codes(suggestPeople(readNameCell('حامل تجريبي سابع عبدالله'), null, directory))).toEqual(
      ['9900015'],
    );
  });

  it('offers the man when ONE of the sheet’s words lands nowhere and three still do', () => {
    // A family name the station wrote differently, or two of the names in the other order. The
    // loosest rung there is, and the reason nothing on it may be written without a person.
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي ثامن كمال سالم', code: '9900016' }),
    ]);
    expect(
      codes(suggestPeople(readNameCell('حامل تجريبي ثامن مرغني سالم'), null, directory)),
    ).toEqual(['9900016']);
  });

  it('puts the nearer fit first', () => {
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي تاسع عطيه فهمي رزق', code: '9900018' }),
      person({ folded: 'حامل تجريبي تاسع عطيه', code: '9900017' }),
    ]);
    // Both are this man's name carried further; the one carried least far is the nearer of the two.
    expect(codes(suggestPeople(readNameCell('حامل تجريبي تاسع عطيه'), null, directory))[0]).toBe(
      '9900017',
    );
  });

  it('reads the row’s branch first among names equally near, and hides neither', () => {
    const here = person({
      folded: 'حامل تجريبي عاشر فهمي سعيد',
      code: '9900020',
      branchFolded: 'اسيوط',
      branchAr: 'اسيوط',
      id: '65b000000000000000000020',
    });
    const elsewhere = person({
      folded: 'حامل تجريبي عاشر فهمي سعيد',
      code: '9900019',
      branchFolded: 'طنطا',
      id: '65b000000000000000000019',
    });
    const directory = indexDirectory([elsewhere, here]);
    const found = suggestPeople(readNameCell('حامل تجريبي عاشر فهمي'), 'اسيوط', directory);
    expect(codes(found)).toEqual(['9900020', '9900019']);
  });
});

describe('suggestPeople — the line it does not cross', () => {
  it('suggests nobody for a name that shares nothing', () => {
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي اول سعيد مصطفي', code: '9900010' }),
    ]);
    expect(suggestPeople(readNameCell('زائر تجريبي مختلف تماما'), null, directory)).toEqual([]);
  });

  it('suggests nobody for a name of two words, even one that begins somebody’s', () => {
    // «حامل تجريبي» BEGINS the name below, and that is exactly why it is refused: two names begin
    // the names of dozens of men here. A row this short stays a question for a person with the
    // paper in hand, and the screen says so rather than inventing a shortlist.
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي اول سعيد مصطفي', code: '9900010' }),
    ]);
    expect(suggestPeople(readNameCell('حامل تجريبي'), null, directory)).toEqual([]);
  });

  it('suggests nobody for an empty cell', () => {
    const directory = indexDirectory([
      person({ folded: 'حامل تجريبي اول سعيد مصطفي', code: '9900010' }),
    ]);
    expect(suggestPeople(readNameCell(''), 'طنطا', directory)).toEqual([]);
  });

  it('hands back at most SUGGESTIONS_PER_ROW names', () => {
    // A dozen names beside one row is a list somebody scrolls past, not a question anybody answers.
    const directory = indexDirectory(
      Array.from({ length: 9 }, (_unused, i) =>
        person({
          folded: `حامل تجريبي حادي عشر فهمي ${String(i)}`,
          code: `990003${String(i)}`,
          id: `65b00000000000000000003${String(i)}`,
        }),
      ),
    );
    const found = suggestPeople(readNameCell('حامل تجريبي حادي عشر'), null, directory);
    expect(found.length).toBe(SUGGESTIONS_PER_ROW);
  });

  it('reads the name written in full ahead of the one a branch word was taken off', () => {
    // A man may be surnamed for a place, so a row ending in «الشروق» may be about the man whose
    // name ends in it. Both are offered — neither can be ruled out from the paper — but the one
    // the sheet wrote in full is the one a reader should see first.
    const surnamed = person({ folded: 'حامل تجريبي ثاني عشر الشروق', code: '9900040' });
    const shorter = person({
      folded: 'حامل تجريبي ثاني عشر',
      code: '9900041',
      id: '65b000000000000000000041',
    });
    const directory = indexDirectory([shorter, surnamed]);
    expect(
      codes(suggestPeople(readNameCell('حامل تجريبي ثاني عشر الشروق'), null, directory)),
    ).toEqual(['9900040', '9900041']);
  });
});
