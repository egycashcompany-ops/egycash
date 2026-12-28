// Reading the «الإسم» cell off the owner's licence sheets.
//
// THE FOLDING IS NOT HERE. `modules/hr/shared/arabic.ts` already folds an Arabic name to its
// search-stable form — أ إ آ → ا, ى → ي, ة → ه, diacritics and tatweel stripped — and HR's own
// register searches on it. This file calls it, so the import and HR can never disagree about
// whether «مصطفى» and «مصطفي» are the same person.
//
// WHAT IT ADDS is the thing those sheets do that no other source does: they write MORE THAN A NAME
// in the name cell. 68 of the 1 025 rows carry one of
//
//   · a unit — ««حامل تجريبي atm»» — the team the guard works on, written beside his name;
//   · a branch — «حامل تجريبي / اسكندريه» — 11 rows, which is where the owner's
//     own rule comes from: «اي حد جمبو اسم فرع حطو فالفرع دا سواء جمب الاسم او في الملاحظات»
//     (2026-12-24). The branch is KEPT, not merely stripped: it is how those rows find their branch.
//   · a stray fragment — a date that ran into the column.
//
// Left in, none of those rows would match anybody, because HR holds the name alone.
//
// AND AN AMBIGUOUS NAME RESOLVES TO NOTHING. `modules/it/fingerprint-fleet/leaver-match.ts` is
// emphatic about this for the same reason, in its own words: matching across namespaces «could
// resolve the WRONG PERSON». A licence filed against the wrong guard is worse than a licence left
// unfiled — one is a quiet error on a legal document, the other is a line in a report. So this file
// only ever says what a cell contains; deciding whether exactly one employee answers to it is
// `match.ts`, and where more than one does, nothing is written.
import { normalizeArabic } from '../modules/hr/shared/arabic';

/** What the name cell turned out to hold. */
export interface NameCell {
  /** The folded name to match on — the cell with the extras taken off. */
  readonly folded: string;
  /**
   * The same name with a TRAILING BRANCH WORD removed, where the cell ended in one —
   * «حامل تجريبي الشروق» → «حامل تجريبي». Null when it did not.
   *
   * A second form rather than a replacement, because a branch word is not always a branch: a man
   * may be surnamed for a place. `matchName` tries `folded` first and only falls back to this, so
   * stripping can never cost a match that the full name would have made.
   */
  readonly foldedWithoutBranch: string | null;
  /** The branch the cell named, if it named one. Folded, as the matcher compares it. */
  readonly branch: string | null;
  /** The unit written beside the name, e.g. «atm». Kept for the report, nothing is keyed on it. */
  readonly unit: string | null;
  /** True when the cell holds no name at all — a section heading that landed in the column. */
  readonly empty: boolean;
}

/** The units the sheets write beside a name. Latin, lower-cased by the folding. */
const UNITS = ['atm'] as const;

/**
 * The branches the sheets name, folded.
 *
 * Written two ways in the name cell: after a slash — «حامل تجريبي / اسكندريه», 10 rows — and as the
 * last word of the name with nothing between, «حامل تجريبي الشروق», 20 rows. Both are the owner's rule
 * at work: «اي حد جمبو اسم فرع حطو فالفرع دا» (2026-12-24).
 */
const BRANCHES = [
  'المهندسين',
  'طنطا',
  'اسيوط',
  'اسكندريه',
  'اكتوبر',
  'بورسعيد',
  'الشروق',
] as const;

/**
 * Read one «الإسم» cell.
 *
 * Everything is folded first, so the patterns below are matched against one spelling rather than
 * the four the sheets use.
 */
export const readNameCell = (raw: string | null | undefined): NameCell => {
  const folded = normalizeArabic(raw ?? '');
  if (folded === '') {
    return { folded: '', foldedWithoutBranch: null, branch: null, unit: null, empty: true };
  }

  // «الاسم / البلد» — the slash and everything after it. A fragment that is not a branch (a date
  // that ran into the column) is dropped the same way and reported as no branch.
  const slash = folded.indexOf('/');
  const tail = slash === -1 ? '' : folded.slice(slash + 1).trim();
  let name = slash === -1 ? folded : folded.slice(0, slash).trim();

  let unit: string | null = null;
  for (const candidate of UNITS) {
    const withUnit = new RegExp(`(^|\\s)${candidate}(\\s|$)`, 'u');
    if (withUnit.test(name)) {
      unit = candidate;
      name = name.replace(withUnit, ' ').trim();
    }
  }

  // Digits are never part of a name: a serial or a date fragment that ran into the cell.
  name = name.replace(/[0-9]+/gu, ' ').replace(/\s+/gu, ' ').trim();

  // A branch is a word, not a date: «/ 5/2025» names no branch.
  const afterSlash = tail !== '' && !/\d/u.test(tail) ? tail : null;

  // A branch written as the last word of the name, with nothing between. Kept as a SECOND form so
  // the full name is still tried first — a man may be surnamed for a place.
  let trailing: string | null = null;
  let withoutBranch: string | null = null;
  for (const candidate of BRANCHES) {
    if (name === candidate || name.endsWith(` ${candidate}`)) {
      const shorter = name.slice(0, name.length - candidate.length).trim();
      // Two words at least, or what is left is not a name any more.
      if (shorter.includes(' ')) {
        trailing = candidate;
        withoutBranch = shorter;
      }
      break;
    }
  }

  // One word is a heading, not a person: «اعتبارا من» folds to two words and is caught by `match`,
  // but a single token never names anybody on these sheets.
  return {
    folded: name,
    foldedWithoutBranch: withoutBranch,
    branch: afterSlash ?? trailing,
    unit,
    empty: name === '' || !name.includes(' '),
  };
};
