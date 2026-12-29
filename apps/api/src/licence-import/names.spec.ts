// What the licence sheets write in the name column besides the name. Every case below is a shape
// that really occurs in the owner's eleven sheets; the names themselves are invented.
import { describe, expect, it } from 'vitest';
import { readNameCell } from './names';

describe('readNameCell', () => {
  it('reads a plain name, folded the way HR folds one', () => {
    // «مصطفى» and «مصطفي» are one person to HR's own search, so they must be one person here.
    expect(readNameCell('مصطفى أحمد إبراهيم محمود')).toMatchObject({
      folded: 'مصطفي احمد ابراهيم محمود',
      branch: null,
      unit: null,
      empty: false,
    });
  });

  it('takes the unit off the name and keeps it for the report', () => {
    // 57 of the 1 025 rows carry the team beside the name. Left in, the row matches nobody: HR
    // holds the name alone.
    expect(readNameCell('حامل تجريبي أول ثانٍ atm')).toMatchObject({
      folded: 'حامل تجريبي اول ثان',
      unit: 'atm',
      branch: null,
    });
  });

  it('takes the branch off the name AND keeps it, because that is where the row belongs', () => {
    // The owner's rule: «اي حد جمبو اسم فرع حطو فالفرع دا سواء جمب الاسم او في الملاحظات»
    // (2026-12-24). Nine rows name أسيوط this way and one names إسكندرية.
    expect(readNameCell('حامل تجريبي ثالث رابع / اسيوط')).toMatchObject({
      folded: 'حامل تجريبي ثالث رابع',
      branch: 'اسيوط',
    });
    expect(readNameCell('حامل تجريبي خامس / اسكندريه')).toMatchObject({
      folded: 'حامل تجريبي خامس',
      branch: 'اسكندريه',
    });
  });

  it('offers the name without a trailing branch word as a SECOND form', () => {
    // 20 rows end in a branch with nothing between — «حامل تجريبي الشروق», «… محمد علي اكتوبر». The
    // full name stays first, because a man may be surnamed for a place; `matchName` decides.
    expect(readNameCell('حامل تجريبي سابع ثامن الشروق')).toMatchObject({
      folded: 'حامل تجريبي سابع ثامن الشروق',
      foldedWithoutBranch: 'حامل تجريبي سابع ثامن',
      branch: 'الشروق',
    });
  });

  it('does not strip a branch word that would leave no name behind', () => {
    // «محمد اكتوبر» would become one word, which names nobody.
    expect(readNameCell('محمد اكتوبر')).toMatchObject({ foldedWithoutBranch: null });
  });

  it('keeps the branch after a slash ahead of a trailing word', () => {
    expect(readNameCell('حامل تجريبي سادس / اسيوط')).toMatchObject({ branch: 'اسيوط' });
  });

  it('does not mistake a date that ran into the column for a branch', () => {
    // One row ends «/ 5/2025». A branch is a word; this is a fragment, so the row keeps its
    // sheet's branch instead of being filed under a number.
    expect(readNameCell('حامل تجريبي حادي عشر / 5/2025')).toMatchObject({
      folded: 'حامل تجريبي حادي عشر',
      branch: null,
    });
  });

  it('strips digits from the name itself', () => {
    expect(readNameCell('حامل تجريبي ثاني عشر 12')).toMatchObject({
      folded: 'حامل تجريبي ثاني عشر',
    });
  });

  it('calls a blank cell, and a single word, no name at all', () => {
    // A one-word cell on these sheets is a heading or a serial that landed in the column; nobody
    // on the register is named by one word.
    expect(readNameCell('')).toMatchObject({ empty: true });
    expect(readNameCell(null)).toMatchObject({ empty: true });
    expect(readNameCell('   ')).toMatchObject({ empty: true });
    expect(readNameCell('ملاحظات')).toMatchObject({ empty: true });
  });

  it('keeps a unit-only cell from reading as a name', () => {
    expect(readNameCell('atm')).toMatchObject({ folded: '', empty: true, unit: 'atm' });
  });
});
