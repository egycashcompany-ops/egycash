// The import itself: read the file, resolve every row, and — only when told to — write.
//
// DRY RUN IS THE DEFAULT, as it is for `import:workforce`, and for the same reason: the harmless
// invocation should also be the shortest one to type. Everything below runs identically either way;
// `write` decides only whether the plans are carried out, so a preview can never be reassuring
// about something a real run would do differently.
//
// WHAT IT WRITES THROUGH. The repositories, with `{ by: actorId }`, which is what
// `workforce-import/weapon-licences.ts` does — the services enforce a reader's branch scope and an
// import has no reader. The rules the services would apply are not skipped, they are applied here:
// `plan.ts` holds the halves rule and the fill-never-overwrite rule, and its spec pins both.
//
// THE STATUS OF A PRACTICE LICENCE IS NOT TOUCHED. The contract is emphatic that only the
// transition map may move a licence along its chain, and a filled `notStarted` cycle is a true
// statement: the packet exists and has not been filed. Moving 774 cycles to «صادرة» is a decision
// about the owner's paperwork rather than about his data, and it is left for him to make.
//
// THE REPORT NAMES NOBODY. A row that needs a person's eye is identified by its POSITION in the
// file and, where it helps, by employee code — never by name. The file this runs on holds personal
// data and the report is a thing people pass around.
import { readFile, writeFile } from 'node:fs/promises';
import { Types } from 'mongoose';
import { logger } from '../infrastructure/logging/logger';
import { employeeRepository } from '../modules/hr/employee-management/employees';
import { BranchModel } from '../platform/organization/branches/branch.model';
import { securityWeaponLicenseRepository } from '../modules/security/weapon-licenses';
import { securityProfessionalLicenceRepository } from '../modules/security/professional-licences';
import { normalizeArabic } from '../modules/hr/shared/arabic';
import { readNameCell, type NameCell } from './names';
import { readRow, type RowReading } from './reading';
import { indexDirectory, matchName, type DirectoryPerson, type NameMatch } from './match';
import { suggestPeople } from './suggest';
import {
  applyDecisions,
  indexByCode,
  readDecisions,
  repeatedRows,
  type DecisionProblem,
  type OwnerDecision,
  type RepeatedRow,
  type RowIdentity,
} from './decisions';
import {
  planPracticeRow,
  mergeReadings,
  planWeaponRow,
  type Conflict,
  type ExistingPracticeLicence,
  type ExistingWeaponLicence,
  type RowPlan,
} from './plan';

/** One row of the file the operator hands in — the eleven sheets, converted and nothing more. */
export interface SourceRow {
  readonly register: 'weapon' | 'practice';
  readonly name: string;
  /** The branch the row belongs to, as the sheet or its «ملاحظات» named it. */
  readonly branch: string | null;
  readonly job?: string | null;
  readonly licenceNumber?: string | null;
  readonly issued?: string | null;
  readonly expiry?: string | null;
  readonly note?: string | null;
  readonly leaver?: boolean;
}

/** One employee a holding row might be about, as a person reads them. */
export interface HoldingCandidate {
  readonly code: string;
  readonly nameAr: string;
  readonly branchAr: string | null;
}

/** A row the import will not write until somebody says who it is about. */
export interface HoldingRow {
  readonly at: number;
  /** Nobody answered to the name, or several did and the branch did not settle it. */
  readonly hold: 'unmatched' | 'ambiguous';
  readonly register: string;
  /** The name exactly as the sheet wrote it — elongations, branch word and all. */
  readonly sheetName: string;
  /** The branch the row belongs to, as the sheet or its file name said. */
  readonly sheetBranchAr: string | null;
  readonly licenceNumber: string | null;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
  /** What the directory offers. A SUGGESTION: the row is written only if a person ticks one. */
  readonly candidates: readonly HoldingCandidate[];
}

/** What a run says about itself, written to a JSON file whichever mode it ran in. */
export interface ImportReport {
  readonly mode: 'dry-run' | 'write';
  readonly counts: {
    readonly rows: number;
    readonly matched: number;
    /** Of `matched`, the rows a person resolved because the matcher could not. */
    readonly byDecision: number;
    /** Rows the file says twice: reported, and skipped after the first copy. */
    readonly repeated: number;
    /**
     * Rows about a holder an earlier row already covered, FOLDED INTO IT rather than opening a
     * second licence. Not `repeated`: those say nothing new, these each carry something.
     */
    readonly merged: number;
    readonly filled: number;
    readonly created: number;
    readonly alreadyRight: number;
    readonly ambiguous: number;
    readonly unmatched: number;
    readonly noName: number;
    readonly conflicts: number;
    readonly unreadableCells: number;
  };
  /**
   * Every row waiting for a person to say who it is about, with what the directory offers.
   *
   * ONE LIST FOR BOTH KINDS, because the screen asks one question of all of them — «who is this?» —
   * and a reader does not care whether the matcher found nobody or found three. `hold` says which,
   * for whoever is counting.
   *
   * IT CARRIES NAMES, AND `writeReport` TAKES THEM OFF AGAIN. The screen cannot ask «is this the
   * same man?» without them; the report file is a thing people pass around and must not.
   */
  readonly holding: readonly HoldingRow[];
  readonly conflicts: readonly { readonly at: number; readonly conflict: Conflict }[];
  readonly unreadable: readonly { readonly at: number; readonly cells: readonly string[] }[];
  /** Decisions that could not be used, and why. Nothing was guessed in their place. */
  readonly decisionProblems: readonly DecisionProblem[];
  /** Each repeat and the row it repeats, by position in the file. */
  readonly repeated: readonly RepeatedRow[];
}

const ymdOf = (at: Date | null | undefined): string | null =>
  at === null || at === undefined
    ? null
    : `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}-${String(
        at.getUTCDate(),
      ).padStart(2, '0')}`;

const asDate = (ymd: string | boolean | null | undefined): Date | null =>
  typeof ymd === 'string' && ymd !== '' ? new Date(`${ymd}T00:00:00.000Z`) : null;

/** The fields a plan asked for, turned into what the collection stores. */
const storedFields = (
  set: Readonly<Record<string, string | boolean | null>>,
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(set)) {
    if (field === 'issuedAt' || field === 'expiresAt' || field === 'renewedAt') {
      out[field] = asDate(value);
    } else out[field] = value;
  }
  return out;
};

/** Run the import. `write` false reads, resolves and plans, and writes nothing at all. */
export const runLicenceImport = async (opts: {
  /**
   * TWO WAYS IN, and the same run behind both. The command is handed a FILE of rows, because an
   * operator at a machine has one; the screen is handed ROWS, because `sheets.ts` has just read
   * them out of the Word documents somebody uploaded and writing them to disk to read them back
   * would leave a copy of the sheet lying around for no gain.
   */
  readonly file?: string;
  readonly rows?: readonly SourceRow[];
  readonly write: boolean;
  readonly actorId: string;
  /**
   * The operator's own answers for the rows the matcher could not settle — `decisions.ts` says what
   * one is and what it is refused. A file for the command, a list for the screen; omit both and the
   * run resolves by the name alone.
   */
  readonly decisionsFile?: string;
  readonly decisions?: readonly OwnerDecision[];
}): Promise<ImportReport> => {
  if (opts.rows === undefined && (opts.file === undefined || opts.file === '')) {
    throw new Error('licence import: give it rows or a file of them');
  }
  const rows =
    opts.rows ?? (JSON.parse(await readFile(opts.file as string, 'utf8')) as SourceRow[]);

  // THE BRANCHES, so the tiebreak can work at all. A person carries a `branchId` and the sheets
  // write a branch's NAME, so without this map every «محمد احمد محمد» of two branches would stay
  // ambiguous and nothing would be written for either of them.
  const branches = await BranchModel.find({ isDeleted: false })
    .select({ name: 1 })
    .lean<{ _id: unknown; name?: { ar?: string } }[]>()
    .exec();
  const branchNames = new Map(
    branches.map((branch) => [String(branch._id), normalizeArabic(branch.name?.ar ?? '')]),
  );
  // The same names UNFOLDED, for the screen: a candidate is only useful to a reader if the branch
  // beside it is the branch as the company writes it.
  const branchWritten = new Map(
    branches.map((branch) => [String(branch._id), branch.name?.ar ?? '']),
  );

  // ONE read of the directory, however many rows the file has — and LEAVERS ARE IN IT, which is the
  // whole reason this read and not `findForReportingSystem`: that one is employed-only, because a
  // reporting line is about who works here now, and 1 134 of the 2 985 people on file have left.
  // The owner was explicit (2026-12-24): «كل اللي ساب الشركه بردو هنحط معلوماتهه». A name that
  // matched nobody because the man resigned is a row lost, not a row handled.
  const people = await employeeRepository.listNamesForMatchSystem();
  const directory = indexDirectory(
    people.map((person): DirectoryPerson => {
      const branchId = person.branchId === null ? null : String(person.branchId);
      const folded = branchId === null ? null : (branchNames.get(branchId) ?? null);
      const written = branchId === null ? null : (branchWritten.get(branchId) ?? null);
      return {
        id: String(person._id),
        code: person.code,
        folded: normalizeArabic(person.personal.fullNameAr),
        branchId,
        branchFolded: folded === '' ? null : folded,
        nameAr: person.personal.fullNameAr,
        branchAr: written === '' ? null : written,
      };
    }),
  );

  const conflicts: { at: number; conflict: Conflict }[] = [];
  const unreadable: { at: number; cells: string[] }[] = [];

  // WHAT THE MATCHER MAKES OF EVERY ROW, kept by position — because a decision has to be checked
  // against the matcher's own answer before it is allowed to fill a gap, and `applyDecisions`
  // refuses one aimed at a row that matched.
  const matches = new Map<number, NameMatch>();
  /** The read name and folded branch of each row, kept so the suggestion pass reads neither twice. */
  const asked = new Map<number, { cell: NameCell; branch: string | null }>();
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at] as SourceRow;
    const cell = readNameCell(row.name);
    const branch = row.branch === null ? null : normalizeArabic(row.branch);
    asked.set(at, { cell, branch });
    matches.set(at, matchName(cell, branch, directory));
  }

  // THE OPERATOR'S DECISIONS. They fill gaps the matcher left and nothing else; the rule in
  // `match.ts` is not loosened by them. A decision that cannot be used is reported, never guessed
  // around, and the other decisions still land.
  const decisions =
    opts.decisions ??
    (opts.decisionsFile === undefined || opts.decisionsFile === ''
      ? []
      : readDecisions(JSON.parse(await readFile(opts.decisionsFile, 'utf8'))));
  const decided = applyDecisions({ decisions, matches, byCode: indexByCode(directory) });

  // Resolve every row, so the registers are read once for the people that matched.
  const resolved: {
    at: number;
    row: SourceRow;
    person: DirectoryPerson;
    by: 'match' | 'decision';
  }[] = [];
  const holding: HoldingRow[] = [];
  let noName = 0;

  for (let at = 0; at < rows.length; at++) {
    const row = rows[at] as SourceRow;
    const found = matches.get(at) as NameMatch;
    const operator = decided.resolved.get(at);
    if (found.kind === 'matched') {
      resolved.push({ at, row, person: found.person, by: 'match' });
      continue;
    }
    if (operator !== undefined) {
      resolved.push({ at, row, person: operator, by: 'decision' });
      continue;
    }
    if (found.kind === 'no-name') {
      noName += 1;
      continue;
    }
    // READ IT ANYWAY, though nothing will be written for it: the screen asks «who is this?» beside
    // the licence number and the dates, and a row stripped to its name is a question nobody can
    // answer. Reading costs nothing here and the reading is thrown away with the response.
    const read = readRow(row);
    const question = asked.get(at) as { cell: NameCell; branch: string | null };
    holding.push({
      at,
      hold: found.kind,
      register: row.register,
      sheetName: row.name,
      sheetBranchAr: row.branch,
      licenceNumber: read.licenceNumber,
      issuedAt: read.issuedAt,
      expiresAt: read.expiresAt,
      // WHERE THE NAMES BESIDE A HELD ROW COME FROM, and they come from two places because the two
      // holds are different questions. An ambiguous row's candidates are the matcher's OWN — the
      // people who really do answer to that name, and one of them is certainly the man. An
      // unmatched row has none, so `suggest.ts` goes looking for near-misses, and they are a guess
      // that may be wrong. Either way the row is written only if a person ticks one.
      candidates: (found.kind === 'ambiguous'
        ? found.candidates
        : suggestPeople(question.cell, question.branch, directory)
      ).map((person) => ({
        code: person.code,
        nameAr: person.nameAr,
        branchAr: person.branchAr,
      })),
    });
  }

  const ids = [...new Set(resolved.map((entry) => entry.person.id))];
  const weapons = await securityWeaponLicenseRepository.listByEmployeesSystem(ids);
  const practices = await securityProfessionalLicenceRepository.listByEmployeesSystem(ids);

  let filled = 0;
  let created = 0;
  let alreadyRight = 0;
  let unreadableCells = 0;
  const newWeapon: Record<string, unknown>[] = [];
  const newPractice: Record<string, unknown>[] = [];

  // EVERY RESOLVED ROW, READ, BEFORE ANY OF IT IS PLANNED. A repeat is judged on what a row SAYS
  // and not on how it was typed: two spellings of one man's name that resolve to the same employee
  // and read to the same cells are one licence written twice, which is what the sheets hold.
  const readings = resolved.map(({ at, row, person, by }) => {
    // A «ملاحظات» cell that holds ONLY a branch name has already said its piece: 54 rows name their
    // branch there and nowhere else, and the branch is on the row by the time it gets here. Left in,
    // it would be stored as a note that repeats a column.
    const noteNamesBranch =
      row.note !== null &&
      row.note !== undefined &&
      row.branch !== null &&
      normalizeArabic(row.note) === normalizeArabic(row.branch);
    const read = readRow(noteNamesBranch ? { ...row, note: null } : row);
    if (read.unreadable.length > 0) {
      unreadable.push({ at, cells: [...read.unreadable] });
      unreadableCells += read.unreadable.length;
    }
    return { at, row, person, by, read };
  });

  const identities: (RowIdentity | null)[] = rows.map(() => null);
  for (const { at, row, person, read } of readings) {
    identities[at] = {
      register: row.register,
      holder: person.id,
      cells: [
        read.licenceNumber,
        read.issuedAt,
        read.expiresAt,
        read.exemption,
        read.ownership,
        read.kind,
        read.notes,
      ],
    };
  }
  const repeated = repeatedRows(identities);
  const repeatedAt = new Set(repeated.map((entry) => entry.at));

  // ONE LICENCE PER HOLDER PER RUN, folded before the register is consulted.
  //
  // The sheets name a man twice and mean one licence — once with the licence and once with nothing
  // but his name, or once «مؤقتة» and once «مؤمنة», which are two stages of one licence and not two
  // of them. Planned a row at a time against the single snapshot read above, the second row of such
  // a pair sees a register from before the first was written and opens a second licence beside it.
  // That is what happened on the owner's first real import: 9 people ended with two rows (reported
  // 2026-12-30), and `mergeReadings` is why it cannot happen again.
  //
  // The key is the holder AND, for a weapon, the ownership: a man's company weapon and his own
  // personal licence are two licences by `planWeaponRow`'s own rule, so they must not fold together.
  const holderOf = (register: string, personId: string, read: RowReading): string =>
    register === 'weapon' ? `w:${personId}:${read.ownership}` : `p:${personId}`;
  const folded = new Map<
    string,
    { at: number; row: SourceRow; person: DirectoryPerson; read: RowReading }
  >();
  /** Rows folded into an earlier row of the same holder, by position — counted for the report. */
  const mergedAt: number[] = [];
  for (const entry of readings) {
    if (repeatedAt.has(entry.at)) continue;
    const key = holderOf(entry.row.register, entry.person.id, entry.read);
    const first = folded.get(key);
    if (first === undefined) {
      folded.set(key, entry);
      continue;
    }
    const { read, conflicts: clash } = mergeReadings(first.read, entry.read);
    for (const conflict of clash) conflicts.push({ at: entry.at, conflict });
    folded.set(key, { ...first, read });
    mergedAt.push(entry.at);
  }

  for (const { at, row, person, read } of folded.values()) {
    const plan: RowPlan =
      row.register === 'weapon'
        ? planWeaponRow(
            read,
            (weapons.get(person.id) ?? []).map((doc): ExistingWeaponLicence => ({
              id: String(doc._id),
              ownership: doc.ownership,
              licenseNumber: doc.licenseNumber,
              issuedAt: ymdOf(doc.issuedAt),
              expiresAt: ymdOf(doc.expiresAt),
              kind: doc.kind,
              militaryExemption: doc.militaryExemption,
              notes: doc.notes,
              // `__v`, which is what `updateById` checks: a row somebody edited between this
              // read and the write is refused rather than overwritten.
              version: (doc as { __v?: number }).__v ?? 0,
            })),
          )
        : planPracticeRow(
            read,
            (practices.get(person.id) ?? []).map((doc): ExistingPracticeLicence => ({
              id: String(doc._id),
              status: doc.status,
              licenceNumber: doc.licenceNumber,
              issuedAt: ymdOf(doc.issuedAt),
              expiresAt: ymdOf(doc.expiresAt),
              kind: doc.kind,
              notes: doc.notes,
              version: (doc as { __v?: number }).__v ?? 0,
            })),
          );

    for (const conflict of plan.conflicts) conflicts.push({ at, conflict });

    if (plan.kind === 'nothing') {
      alreadyRight++;
      continue;
    }
    if (plan.kind === 'fill') {
      filled++;
      if (opts.write) {
        const meta = { by: opts.actorId, version: plan.version };
        if (row.register === 'weapon') {
          await securityWeaponLicenseRepository.updateById(plan.id, storedFields(plan.set), meta);
        } else {
          await securityProfessionalLicenceRepository.updateById(
            plan.id,
            storedFields(plan.set),
            meta,
          );
        }
      }
      continue;
    }

    created++;
    const base = {
      employeeId: new Types.ObjectId(person.id),
      employeeCode: person.code,
      branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
      ...storedFields(plan.set),
    };
    if (row.register === 'weapon') newWeapon.push({ weaponRef: null, renewed: null, ...base });
    else newPractice.push({ status: 'notStarted', policeStation: null, documents: [], ...base });
  }

  if (opts.write) {
    if (newWeapon.length > 0) {
      await securityWeaponLicenseRepository.createManyUnordered(newWeapon as never, {
        by: opts.actorId,
      });
    }
    if (newPractice.length > 0) {
      await securityProfessionalLicenceRepository.createManyUnordered(newPractice as never, {
        by: opts.actorId,
      });
    }
  }

  const report: ImportReport = {
    mode: opts.write ? 'write' : 'dry-run',
    counts: {
      rows: rows.length,
      matched: resolved.length,
      byDecision: resolved.filter((entry) => entry.by === 'decision').length,
      repeated: repeated.length,
      merged: mergedAt.length,
      filled,
      created,
      alreadyRight,
      ambiguous: holding.filter((row) => row.hold === 'ambiguous').length,
      unmatched: holding.filter((row) => row.hold === 'unmatched').length,
      noName,
      conflicts: conflicts.length,
      unreadableCells,
    },
    holding,
    conflicts,
    unreadable,
    decisionProblems: decided.problems,
    repeated,
  };
  logger.info(
    report.counts,
    report.mode === 'write'
      ? 'licence import complete'
      : 'licence import dry run — nothing written',
  );
  return report;
};

/**
 * Write the report beside the run, as the workforce import does — WITHOUT THE NAMES.
 *
 * `holding` carries the sheet's own wording and the candidates' names because the screen cannot ask
 * «is this the same man?» without them. This file is the other thing: a report somebody attaches to
 * a message or leaves in a folder. A row keeps its position and a candidate keeps its employee
 * code, which is everything needed to act on it and nothing that names anybody.
 */
export const writeReport = async (report: ImportReport, path: string): Promise<void> => {
  const nameless = {
    ...report,
    holding: report.holding.map((row) => ({
      at: row.at,
      hold: row.hold,
      register: row.register,
      licenceNumber: row.licenceNumber,
      issuedAt: row.issuedAt,
      expiresAt: row.expiresAt,
      candidates: row.candidates.map((candidate) => candidate.code),
    })),
  };
  await writeFile(path, JSON.stringify(nameless, null, 2), 'utf8');
};
