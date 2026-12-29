// Resolving a sheet row to the employee it is about.
//
// THE WHOLE IMPORT TURNS ON THIS, and it is the step most able to do quiet damage. The sheets name
// a person and nothing else — no employee code, no national id — so the only key is the name, and
// a name is not a key. `modules/it/fingerprint-fleet/leaver-match.ts` says why in its own words:
// resolving across namespaces «could resolve the WRONG PERSON». A practice licence filed against
// the wrong guard is a legal document attached to somebody who does not hold it, and nothing
// downstream would ever notice; a licence left unfiled is a line in a report that somebody reads.
//
// So the rule is: EXACTLY ONE employee, or nothing is written.
//
//   · one employee folds to that name          → matched
//   · several do, and the row names a branch
//     that exactly one of them is in            → matched, by the branch
//   · several do, and the branch does not
//     settle it                                → ambiguous; reported, never guessed
//   · none does                                → unmatched; reported
//
// THE BRANCH IS A TIEBREAK AND NEVER A MATCH. «محمد احمد محمد» in طنطا and the same name in أسيوط
// are two men, and the sheet's branch is what tells them apart — but a branch alone has never
// identified anybody, so a row whose name matches nobody stays unmatched whatever its branch says.
//
// A LEAVER IS STILL MATCHED. 215 of the practice rows are «مغادرة», and the owner was explicit
// (2026-12-24): «كل اللي ساب الشركه بردو هنحط معلوماتهه». Their licences are part of the record;
// whether HR still calls them employed is not this file's question.
import { type NameCell } from './names';

/** One employee, as the matcher needs them. */
export interface DirectoryPerson {
  readonly id: string;
  readonly code: string;
  /** `personal.fullNameAr` folded by `normalizeArabic`, the same folding `readNameCell` applies. */
  readonly folded: string;
  readonly branchId: string | null;
  /** The branch's own name, folded — what a sheet writes when it names one. */
  readonly branchFolded: string | null;
  /**
   * The name and the branch AS THEY ARE WRITTEN, beside the folded forms the matching uses.
   *
   * Nothing in this file reads them: folding is what matches, and a folded name is hard for a
   * person to read. They are carried because the import screen has to put a candidate in front of
   * somebody and ask «is this the same man?» — and that reader needs the name HR actually holds,
   * and the branch it holds him in, which is the strongest corroboration the screen can offer.
   */
  readonly nameAr: string;
  readonly branchAr: string | null;
}

/** What became of one row's name. */
export type NameMatch =
  | { kind: 'matched'; person: DirectoryPerson; by: 'name' | 'name-and-branch' }
  /** Several people answer to the name and nothing settles which. */
  | { kind: 'ambiguous'; folded: string; candidates: readonly DirectoryPerson[] }
  /** Nobody in the directory answers to the name. */
  | { kind: 'unmatched'; folded: string }
  /** The cell held no name — a heading that landed in the column. */
  | { kind: 'no-name' };

/**
 * An index built once for the whole run, however many rows it has.
 *
 * TWO MAPS, because an Arabic name is written with the spaces in different places. «عبد الله» written apart and
 * «عبدالله» written joined are one man, and the sheets and HR disagree about him often enough to matter: on a
 * 40-name sample of the owner's rows, matching on the name as written found 20, and matching with
 * the spaces ignored found 33 — with no name becoming ambiguous either way. `spaceless` is a
 * FALLBACK and not the key, so a name that matches as written is never passed over for it.
 */
export interface DirectoryIndex {
  readonly byName: ReadonlyMap<string, readonly DirectoryPerson[]>;
  readonly bySpaceless: ReadonlyMap<string, readonly DirectoryPerson[]>;
  /**
   * Everybody the two maps were built from, in the order they came.
   *
   * Nothing in this file reads it. `suggest.ts` does: a row nobody matched has no key to look up,
   * so the only way to find who it might be about is to walk the directory. Carried on the index
   * rather than passed beside it, so the thing that is walked is provably the thing that was
   * indexed — a suggestion against a different directory from the match would be worse than none.
   */
  readonly all: readonly DirectoryPerson[];
}

/**
 * Every space, including the ones a keyboard leaves doubled.
 *
 * Exported for `suggest.ts`, which must fold a name exactly as the matching did: a near-miss
 * measured against a differently-folded name is a near-miss against nothing.
 */
export const spaceless = (folded: string): string => folded.replace(/\s+/gu, '');

/** Group the directory by name and by spaceless name. Built once; every row reads it. */
export const indexDirectory = (people: readonly DirectoryPerson[]): DirectoryIndex => {
  const byName = new Map<string, DirectoryPerson[]>();
  const bySpaceless = new Map<string, DirectoryPerson[]>();
  const all: DirectoryPerson[] = [];
  const add = (map: Map<string, DirectoryPerson[]>, key: string, person: DirectoryPerson): void => {
    const bucket = map.get(key);
    if (bucket === undefined) map.set(key, [person]);
    else bucket.push(person);
  };
  for (const person of people) {
    if (person.folded === '') continue;
    add(byName, person.folded, person);
    add(bySpaceless, spaceless(person.folded), person);
    all.push(person);
  }
  return { byName, bySpaceless, all };
};

/**
 * Resolve one row.
 *
 * `sheetBranch` is the branch the ROW belongs to — the one the planner settled from the sheet it
 * came from, the branch written beside the name, or the branch written in «ملاحظات» — folded. It is
 * used only to break a tie.
 */
export const matchName = (
  cell: NameCell,
  sheetBranch: string | null,
  directory: DirectoryIndex,
): NameMatch => {
  if (cell.empty) return { kind: 'no-name' };

  // MOST EXACT FIRST, and each looser form only where the one before it answered nobody:
  //
  //   1. the name as the sheet wrote it;
  //   2. without a trailing branch word — 20 rows end in one, but a man may be surnamed for a
  //      place, so trying this first could match a different, shorter name while the right man sat
  //      in the directory under the longer one;
  //   3. and 4. the same two with the spaces ignored, for a «عبد …» the two sides join differently.
  //
  // Order is the whole safety of it: a looser form never displaces a stricter one that matched.
  const named = [cell.folded, cell.foldedWithoutBranch].filter(
    (form): form is string => form !== null && form !== '',
  );
  const attempts: readonly {
    key: string;
    from: ReadonlyMap<string, readonly DirectoryPerson[]>;
  }[] = [
    ...named.map((key) => ({ key, from: directory.byName })),
    ...named.map((key) => ({ key: spaceless(key), from: directory.bySpaceless })),
  ];

  const hit = attempts.find((attempt) => (attempt.from.get(attempt.key) ?? []).length > 0);
  const candidates = hit === undefined ? [] : (hit.from.get(hit.key) ?? []);
  const folded = hit?.key ?? cell.folded;
  if (candidates.length === 0) return { kind: 'unmatched', folded: cell.folded };
  if (candidates.length === 1) {
    const only = candidates[0] as DirectoryPerson;
    return { kind: 'matched', person: only, by: 'name' };
  }

  // Several men of one name. The branch the row names is the only thing that can tell them apart,
  // and it has to single out exactly one: two men of the same name in the same branch stay
  // ambiguous, because nothing on the paper says which.
  const branch = cell.branch === null ? sheetBranch : cell.branch;
  if (branch !== null && branch !== '') {
    const inBranch = candidates.filter((person) => person.branchFolded === branch);
    if (inBranch.length === 1) {
      const only = inBranch[0] as DirectoryPerson;
      return { kind: 'matched', person: only, by: 'name-and-branch' };
    }
  }
  return { kind: 'ambiguous', folded, candidates };
};
