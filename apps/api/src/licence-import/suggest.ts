// Who the row MIGHT be about, when nobody answers to the name as written.
//
// `match.ts` resolves a row or refuses to, and refuses far more often than a reader expects: of the
// owner's 1,025 rows it settled 835, and left 189 where nobody in the directory folds to the name
// at all. Almost none of those is a stranger. They are the same men HR already holds, written a
// second way — a middle name the sheet dropped, «حسين» for «حسن», «عبد الله» joined where HR splits
// it, a surname the station left off. A person reading the sheet beside the register sees it at
// once. The screen cannot, unless something puts the near-misses in front of them.
//
// SO THIS FILE SUGGESTS AND NEVER DECIDES. Nothing here can make a row `matched`; every row it
// touches is already held, and stays held until a person ticks one of these names. That is not
// caution for its own sake — it is the same rule `match.ts` opens with, and the reason the looser
// forms live in this file instead of being added as more attempts to the matcher's ladder: a rule
// that may be wrong one time in fifty is worth a great deal as a suggestion and nothing at all as
// a match, and the only thing keeping the two apart is which file it is written in.
//
// THE LADDER, most exact first, stopping at the first rung that finds anybody:
//
//   1. the spaceless name is a PREFIX of the employee's, or the employee's is a prefix of it — a
//      name the station cut short, or one HR holds with a surname the sheet left off;
//   2. the spaceless names are within TWO LETTERS — a spelling, a dropped hamza, one typed letter;
//   3. WORD FOR WORD in the same position, each word within one letter, and the sheet's last word
//      on the employee's last;
//   4. the same, but the employee's name may carry extra words in the MIDDLE as well;
//   5. the same, and the employee's name may also CONTINUE past the sheet's last word — which is
//      the single most common real case: the station writes the first three or four names of a
//      chain HR holds five or six of;
//   6. the same, with ONE of the sheet's words allowed not to land at all, so long as three still
//      do — a family name the station wrote differently, or two names in the other order.
//
// Rungs 5 and 6 would be indefensible in `match.ts` and are the reason this file exists: each is
// wrong often enough that nothing may be written on it, and right often enough that a person
// reading the sheet recognises the man at a glance.
//
// Each rung is tried with the name as written and then, only if that found nobody, without the
// trailing branch word — the matcher's own order, for the matcher's own reason: a man may be
// surnamed for a place, so the shortened form must never displace the written one.
//
// Validated against the owner's answers, not against itself: these are the rungs that produced the
// 189 names he confirmed, and that is the whole evidence for them.
import { spaceless, type DirectoryIndex, type DirectoryPerson } from './match';
import { type NameCell } from './names';

/**
 * How many names the screen is given for one row.
 *
 * A loose rung can answer with a dozen people, and a dozen names beside one row is not a question
 * anybody answers — it is a list somebody scrolls past. Five is what fits beside a row while still
 * being read.
 */
export const SUGGESTIONS_PER_ROW = 5;

/** A name has to have this many words before any loose rung means anything. */
const FEWEST_WORDS = 3;

/**
 * The shortest name either side worth comparing loosely. Below it, anything looks like anything.
 *
 * Ten rather than twelve, and the two characters were learnt from a real row: a three-name row
 * joined to eleven characters and was a clean prefix of the five-name chain HR holds for the same
 * man, and a floor of twelve skipped the one person who was obviously him. Three Arabic names run
 * to about ten characters, which is the real floor — the two-name case this guards against is
 * shorter than that, and `FEWEST_WORDS` refuses it outright.
 */
const SHORTEST = 10;

/**
 * Words that are written joined to the one after them as often as apart.
 *
 * «عبد الله» and «عبدالله» are one word in every sense that matters here, and the sheets and HR
 * disagree about which it is constantly. Joining them back before comparing is what lets a name HR
 * splits line up word for word with the same name the sheet joined.
 */
const JOINERS = new Set(['عبد', 'ابو', 'ابن', 'ال']);

/**
 * A word without its definite article, where one is on it and something is left.
 *
 * A family name written «الـ…» on one side and bare on the other is one family name, and the
 * sheets and HR disagree about the article as freely as they disagree about the space in «عبد
 * الله». Two letters is more than the word rungs forgive, so without this a name differing only by
 * the article answers to nobody. The three-letter floor is `sheets.ts`'s, for its reason: «الف» is
 * a word, not an article and a word.
 */
const bare = (word: string): string =>
  word.startsWith('ال') && word.length - 2 >= 3 ? word.slice(2) : word;

/** A folded name as words, with each joiner glued to the word it belongs to. */
const words = (folded: string): string[] => {
  const raw = folded.split(/\s+/u).filter((word) => word !== '');
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const word = raw[i] as string;
    const next = raw[i + 1];
    if (JOINERS.has(word) && next !== undefined) {
      out.push(word + next);
      i += 1;
    } else out.push(word);
  }
  return out;
};

/**
 * Levenshtein distance, giving up as soon as it cannot come in at or under `max`.
 *
 * The bail-out is not a micro-optimization. A run compares every held row against the whole
 * directory — 189 rows against 2,986 people is half a million pairs, and the word rungs do that
 * several times per pair. Without it the suggestions would cost more than reading the sheets did.
 */
const within = (a: string, b: string, max: number): number | null => {
  if (Math.abs(a.length - b.length) > max) return null;
  let previous = Array.from({ length: b.length + 1 }, (_unused, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const substitute =
        (previous[j - 1] as number) + ((a[i - 1] as string) === (b[j - 1] as string) ? 0 : 1);
      const cell = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        substitute,
      );
      current[j] = cell;
      if (cell < best) best = cell;
    }
    if (best > max) return null;
    previous = current;
  }
  const distance = previous[b.length] as number;
  return distance <= max ? distance : null;
};

/** How well one name fits another, on a rung. Lower is nearer; null is "this rung says nothing". */
type Fit = { readonly off: number; readonly extra: number } | null;

/**
 * Rung 1 and 2: the spaceless names, by prefix then by distance.
 *
 * `rowWordCount` is a floor and not a detail: two names are a prefix of half the directory. «محمد
 * احمد» begins the name of dozens of men here, and offering five of them beside a row is a list
 * somebody scrolls past rather than a question anybody answers — so the prefix has to be three
 * names long before it means anything, the same floor the word rungs keep.
 */
const asOneWord = (row: string, person: string, prefix: boolean, rowWordCount: number): Fit => {
  if (rowWordCount < FEWEST_WORDS) return null;
  if (row.length < SHORTEST || person.length < SHORTEST) return null;
  if (prefix) {
    return person.startsWith(row) || row.startsWith(person)
      ? { off: 0, extra: Math.abs(person.length - row.length) }
      : null;
  }
  const off = within(row, person, 2);
  return off === null ? null : { off, extra: 0 };
};

/** How much a word rung forgives. Each rung below loosens exactly one of these. */
interface Forgives {
  /** The employee's name may carry words the sheet skipped, between the ones it wrote. */
  readonly inserted: boolean;
  /** The employee's name may CONTINUE past the sheet's last word — more names in the chain. */
  readonly tail: boolean;
  /** One of the sheet's words need not land anywhere, so long as `FEWEST_WORDS` still do. */
  readonly mayDrop: boolean;
}

/**
 * Rungs 3 to 6: word for word.
 *
 * Every word the sheet wrote must answer to one of the employee's, IN ORDER, within one letter,
 * and the sheet's first word must land on the employee's first — a name that starts with somebody
 * else's name is somebody else. What the rung forgives after that is `Forgives`, and the two
 * strictest also demand the sheet's last word land on the employee's last.
 */
const wordForWord = (
  rowWords: readonly string[],
  personWords: readonly string[],
  forgives: Forgives,
): Fit => {
  if (rowWords.length < FEWEST_WORDS) return null;
  if (personWords.length < FEWEST_WORDS) return null;
  if (!forgives.tail && personWords.length < rowWords.length) return null;
  if (!forgives.tail && personWords.length > rowWords.length + 2) return null;
  let from = 0;
  let off = 0;
  let dropped = 0;
  const landed: number[] = [];
  for (const word of rowWords) {
    let found = -1;
    const last = forgives.inserted ? personWords.length - 1 : from;
    for (let k = from; k <= last; k += 1) {
      // The article is not a difference, so it is taken off both sides before the letters are
      // counted — and only then, so «الف» is still compared whole.
      const apart = within(bare(word), bare(personWords[k] as string), 1);
      if (apart !== null) {
        found = k;
        off += apart;
        break;
      }
    }
    if (found === -1) {
      if (!forgives.mayDrop || dropped > 0) return null;
      dropped += 1;
      // A dropped word costs as much as a letter's difference in every other word, so a name that
      // fits whole is always offered ahead of one that fits with a name missing.
      off += 1;
      continue;
    }
    landed.push(found);
    from = found + 1;
  }
  if (landed.length < FEWEST_WORDS) return null;
  if (landed[0] !== 0) return null;
  if (!forgives.tail && landed[landed.length - 1] !== personWords.length - 1) return null;
  return { off, extra: personWords.length - rowWords.length + dropped };
};

/** The rungs, in the order they are tried — each one looser than the one above it. */
const RUNGS: readonly ((
  row: string,
  rowWords: readonly string[],
  person: DirectoryPerson,
) => Fit)[] = [
  (row, rowWords, person) => asOneWord(row, spaceless(person.folded), true, rowWords.length),
  (row, rowWords, person) => asOneWord(row, spaceless(person.folded), false, rowWords.length),
  (_row, rowWords, person) =>
    wordForWord(rowWords, words(person.folded), {
      inserted: false,
      tail: false,
      mayDrop: false,
    }),
  (_row, rowWords, person) =>
    wordForWord(rowWords, words(person.folded), { inserted: true, tail: false, mayDrop: false }),
  (_row, rowWords, person) =>
    wordForWord(rowWords, words(person.folded), { inserted: true, tail: true, mayDrop: false }),
  (_row, rowWords, person) =>
    wordForWord(rowWords, words(person.folded), { inserted: true, tail: true, mayDrop: true }),
];

/**
 * Who a row nobody matched might be about — nearest first, at most `SUGGESTIONS_PER_ROW`.
 *
 * `sheetBranch` only ORDERS the answer and never narrows it: a candidate in the branch the row
 * belongs to is the likelier of two equally near names, which is worth putting first and is not
 * worth hiding the other for. The sheets put men in branches they have since left.
 */
export const suggestPeople = (
  cell: NameCell,
  sheetBranch: string | null,
  directory: DirectoryIndex,
): readonly DirectoryPerson[] => {
  if (cell.empty) return [];
  // The name as written, then without its trailing branch word — and the second form is read only
  // where the first found nobody, so a shortened name can never displace the written one.
  const forms = [cell.folded, cell.foldedWithoutBranch].filter(
    (form): form is string => form !== null && form !== '',
  );
  const branch = cell.branch ?? sheetBranch;

  for (const form of forms) {
    const asWords = words(form);
    const asOne = spaceless(form);
    for (const rung of RUNGS) {
      const found: { person: DirectoryPerson; off: number; extra: number }[] = [];
      for (const person of directory.all) {
        const fit = rung(asOne, asWords, person);
        if (fit !== null) found.push({ person, off: fit.off, extra: fit.extra });
      }
      if (found.length === 0) continue;
      found.sort((a, b) => {
        if (a.off !== b.off) return a.off - b.off;
        if (a.extra !== b.extra) return a.extra - b.extra;
        // Equally near. The branch the row belongs to breaks it — as a hint to read first, not as
        // a filter: the one that loses here is still on the list.
        const aHere = branch !== null && branch !== '' && a.person.branchFolded === branch;
        const bHere = branch !== null && branch !== '' && b.person.branchFolded === branch;
        if (aHere !== bHere) return aHere ? -1 : 1;
        return a.person.code.localeCompare(b.person.code);
      });
      return found.slice(0, SUGGESTIONS_PER_ROW).map((entry) => entry.person);
    }
  }
  return [];
};
