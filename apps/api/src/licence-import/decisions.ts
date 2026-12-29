// Two things the matcher cannot settle on its own, and a person can.
//
// WHY THIS FILE EXISTS. `match.ts` resolves a row by four forms of the name and then stops: exactly
// one employee, or nothing is written. That rule is the safety of the whole import and it is NOT
// loosened here. But it leaves 189 of the owner's 1 025 rows unresolved, and read beside the
// directory most of those are plain to a person: the sheet wrote «محمود صبري محمود» for the man HR
// holds as «محمود صبري محمود عبد الحميد بلتاجي», and «احمد شعبان محمد ذكي» for «… زكي». A machine
// that guesses this is a machine filing a legal document against whoever is nearest. A person
// saying it, row by row, is a person deciding — so a decision is an INPUT to the run, recorded
// under the operator's hand, and never a rule this code applies on its own.
//
// The owner reviewed 173 such rows on 2026-12-29 and approved them («قسم 1 و 2 تمام», «الـ 17
// تمام»). This is how that approval reaches the run.
//
// A DECISION ONLY EVER FILLS A GAP. It applies to a row the matcher left `unmatched` or
// `ambiguous`, and to nothing else. A decision aimed at a row the matcher already resolved is
// REPORTED AND IGNORED — even one that agrees with it, because a decision written against a
// reading of the file that has since changed is the one mistake nobody would catch afterwards. A
// decision naming an employee code the directory does not hold is reported too, and its row stays
// unresolved: a typo in the decisions file must never become a licence on a stranger.
//
// THE SECOND THING: ROWS THE SHEET REPEATS. The owner's sheets hold 16 licences written more than
// once — ten of them three times — and the copies say the same thing in every field. `run.ts` reads
// the registers ONCE and plans every row against that one snapshot, so a licence written three
// times is planned three times against a register that did not change in between: either three
// identical rows are created, or the second and third updates are refused by the version check and
// the run stops partway. Neither is what the file says. It says the licence once, three times over.
//
// So a repeat — the same holder, the same register and the same reading of every cell — is reported
// and skipped after its first copy, on the owner's instruction: «اللي متكرر و متاكد انو نفس الشخص
// فلترو» (2026-12-29). A row that differs anywhere, in a date or a note or an ownership, is NOT a
// repeat and is kept: two licences that merely share a holder and a number may be a renewal, and
// that is the planner's question, not this file's.
import { type DirectoryIndex, type DirectoryPerson, type NameMatch } from './match';

/**
 * One row the operator resolved by hand.
 *
 * `at` is the row's POSITION in the file the run is given — the same number the report prints, so
 * decisions can be written straight off a report without anybody counting names.
 */
export interface OwnerDecision {
  readonly at: number;
  /** The employee code the operator says the row is about. */
  readonly code: string;
  /** Why, in whoever reviewed it's words. Carried into the report; never acted on. */
  readonly because?: string;
}

/** A decision that could not be used, and why. Reported, never guessed around. */
export interface DecisionProblem {
  readonly at: number;
  readonly code: string;
  readonly reason: 'unknown-code' | 'row-already-matched' | 'no-such-row' | 'repeated-decision';
}

/** A row that says the same thing an earlier row said, and which row that was. */
export interface RepeatedRow {
  readonly at: number;
  readonly repeats: number;
}

/** What a repeat is judged on: the holder, the register, and the reading of every cell. */
export interface RowIdentity {
  readonly register: string;
  /** The holder, as the row resolved — an employee id, so two spellings of one man are one holder. */
  readonly holder: string;
  /** Every cell the reading produced, in a fixed order. */
  readonly cells: readonly (string | boolean | null)[];
}

/**
 * Read the decisions file.
 *
 * The shape is deliberately the smallest thing a person can write beside a report:
 * `[{ "at": 420, "code": "0100013" }, …]`. A malformed file throws rather than being skipped,
 * because a decisions file the run ignored would look exactly like one it honoured.
 */
export const readDecisions = (json: unknown): readonly OwnerDecision[] => {
  if (!Array.isArray(json)) throw new Error('decisions: expected a JSON array of { at, code }');
  return json.map((entry, index): OwnerDecision => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`decisions[${index}]: expected an object`);
    }
    const { at, code, because } = entry as Record<string, unknown>;
    if (typeof at !== 'number' || !Number.isInteger(at) || at < 0) {
      throw new Error(`decisions[${index}]: "at" must be a row number`);
    }
    if (typeof code !== 'string' || code.trim() === '') {
      throw new Error(`decisions[${index}]: "code" must be an employee code`);
    }
    return because === undefined
      ? { at, code: code.trim() }
      : { at, code: code.trim(), because: String(because) };
  });
};

/** The directory keyed by employee code, for looking a decision's code up. Built once per run. */
export const indexByCode = (directory: DirectoryIndex): ReadonlyMap<string, DirectoryPerson> => {
  const byCode = new Map<string, DirectoryPerson>();
  for (const bucket of directory.byName.values()) {
    for (const person of bucket) byCode.set(person.code, person);
  }
  return byCode;
};

/**
 * What the operator's decisions amount to, checked against the directory and against what the
 * matcher already found. Every rejection is RETURNED, not thrown: one bad line should not stop the
 * other 172 from landing, and the report is where a person goes looking for it.
 */
export const applyDecisions = (opts: {
  readonly decisions: readonly OwnerDecision[];
  readonly matches: ReadonlyMap<number, NameMatch>;
  readonly byCode: ReadonlyMap<string, DirectoryPerson>;
}): {
  readonly resolved: ReadonlyMap<number, DirectoryPerson>;
  readonly problems: readonly DecisionProblem[];
} => {
  const resolved = new Map<number, DirectoryPerson>();
  const problems: DecisionProblem[] = [];
  const seen = new Set<number>();

  for (const { at, code } of opts.decisions) {
    if (seen.has(at)) {
      problems.push({ at, code, reason: 'repeated-decision' });
      continue;
    }
    seen.add(at);

    const match = opts.matches.get(at);
    if (match === undefined) {
      problems.push({ at, code, reason: 'no-such-row' });
      continue;
    }
    if (match.kind === 'matched') {
      problems.push({ at, code, reason: 'row-already-matched' });
      continue;
    }
    const person = opts.byCode.get(code);
    if (person === undefined) {
      problems.push({ at, code, reason: 'unknown-code' });
      continue;
    }
    resolved.set(at, person);
  }

  return { resolved, problems };
};

/**
 * The rows that repeat an earlier row, by position.
 *
 * THE FIRST COPY IS NEVER IN HERE: it is the row, and it is planned and written as any other. Only
 * the copies after it are, so the register ends up saying what the file says — once.
 *
 * Identity is the HOLDER and the READING, not the text: two rows that spell one man's name
 * differently but resolve to the same employee and read to the same cells are one licence written
 * twice, and that is the case the owner's sheets actually contain.
 */
export const repeatedRows = (rows: readonly (RowIdentity | null)[]): readonly RepeatedRow[] => {
  const firstAt = new Map<string, number>();
  const repeats: RepeatedRow[] = [];
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at];
    // A row with no holder is not compared: it is already going nowhere, and two unresolved rows
    // are not known to be about one man.
    if (row === null || row === undefined) continue;
    const key = JSON.stringify([row.register, row.holder, ...row.cells]);
    const first = firstAt.get(key);
    if (first === undefined) firstAt.set(key, at);
    else repeats.push({ at, repeats: first });
  }
  return repeats;
};
