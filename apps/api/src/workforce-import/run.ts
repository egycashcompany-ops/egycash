// The import run: read → plan → resolve the org → write, and a report of everything either way.
//
// Separated from the CLI so the sequence is testable and so the CLI stays argument parsing. The one
// rule that shapes the whole file: a dry run and a real run take the SAME path and differ only in
// whether writes happen, because a dry run that walked a different path would be reassuring about
// something nobody is going to do.
import {
  employeeService,
  employeeRepository,
  applyImportedHistory,
  applyImportedExit,
  applyImportedPastPeriods,
  applyImportedUpdate,
  type EmployeeDoc,
  type ImportedPeriod,
} from '../modules/hr/employee-management/employees';
import { punchRepository } from '../modules/hr/attendance/punches';
import { applicantService } from '../modules/hr/recruitment/applicants';
import { normalizeArabic } from '../modules/hr/shared/arabic';
import {
  addDays,
  cairoCalendarDate,
  dateOnlyIso,
  toDateOnly,
} from '../modules/hr/shared/business-date';
import { raiseEmployeeSequenceTo } from '../modules/hr/employee-management/employees/employee-sequence';
import { logger } from '../infrastructure/logging/logger';
import { inBatches } from '../platform/approvals';
import { auditService } from '../platform/audit';
import { Types } from 'mongoose';
import { type AuthContext } from '../shared/types';
import { readWorkbook, type WorkbookSource } from './read-workbook';
import {
  buildPlan,
  type DisagreeingCopies,
  type PersonPlan,
  type Rejection,
  type SourceRow,
} from './plan';
import { inTurn } from './in-turn';
import {
  endedOnRecord,
  hiredAgainAfter,
  leaverStanding,
  missingPeriods,
  servingSince,
} from './past-employment';
import { onDay, personReasons, refusalReasons } from './reasons';
import { fileWeaponLicences, type WeaponLicenceOutcome } from './weapon-licences';
import { OrgResolver, deriveBranchCodes, type OrgProblem, type OrgResolution } from './org';
import { maritalStatus } from './vocabulary';
import {
  diffPerson,
  setFrom,
  OBJECT_ID_PATHS,
  type ExistingEmployee,
  type FieldChange,
  type RefusedChange,
  readPath,
} from './sync';
import {
  parseNationalId,
  type EmployeeExitType,
  type LocalizedString,
  type MaritalStatus,
} from '@ecms/contracts';

/**
 * The kinds of write an upload can make, each of which the operator agrees to separately.
 *
 * Separate because they are different decisions with different weight. Adding somebody the file
 * names and the registry does not is nearly always right. Recording that a leaver has left is
 * nearly always right. Rewriting the personal data of two thousand people already on file is not
 * obviously right at all — it depends on whether this export is more current than the registry —
 * so it is offered rather than assumed.
 *
 * Adding is TWO decisions, not one. `added` is somebody new on the Master sheet — a colleague on
 * duty. `addedExited` is somebody new on the Resignation sheet — a person who joined and left
 * before anybody entered them, created here already exited. «73 + (اللى تم إخلاء طرفهم ومش موجود
 * ليهم بيانات عشان يتسجلوا وبعدين يتم إخلاء طرفهم) بس أكتبهم فى رقمين مختلفين»: one number for
 * both read as 81 new employees against a Master sheet of 76, and one switch for both meant the
 * leavers could not be left out without leaving out the new colleagues too.
 *
 * `fromRecruitment` is a third: somebody new and on duty whose recruitment file is still open. The
 * company has hired them — its own workbook says so, with a code and a start date — and nobody closed
 * the file. «منهم ناس أصلاً فى دورة التوظيف .. عايزك تعديهم وتعينهم ببياناتهم»: adding them is a hire,
 * linked to that file and closing it, so it is counted and agreed to under its own name.
 *
 * `history` is somebody already in the registry with an earlier employment it has no record of: they
 * left, and most of them came back. «ولو كانوا رجعوا طبعاً مش هينهي خدمتهم .. هيتضاف بس فى الـ History بتاعهم»:
 * the old employment is added to their history and nothing else about them is touched.
 */
export type ImportAction =
  'added' | 'fromRecruitment' | 'addedExited' | 'updated' | 'exited' | 'history';

export const ALL_IMPORT_ACTIONS: readonly ImportAction[] = [
  'added',
  'fromRecruitment',
  'addedExited',
  'updated',
  'exited',
  'history',
];

/** One person the file would change, and how — what the preview shows and the result confirms. */
export interface PersonUpdate {
  code: string;
  name: string;
  /**
   * The write, plus the value it replaces. `from`/`to` are the diff's own strings and are kept for
   * the CLI; the screen is given `stored` and `value` instead and shows them through `present.ts`,
   * because a write's shape is not a readable one — see that file.
   */
  changes: { path: string; from: string; to: string; value: unknown; stored: unknown }[];
}

/** Somebody the file says has left, who the registry still has on the books. */
export interface PersonExit {
  code: string;
  name: string;
  /** The last day of service, as the Resignation sheet records it. */
  effectiveDate: string;
  reason: string | null;
}

/** Somebody already in the registry whose earlier employment the file adds to their history. */
export interface PastEmployment {
  /** Their code in the registry, which is not the file's when they came back under a new one. */
  code: string;
  name: string;
  /** On duty today: their service goes on. */
  serving: boolean;
  periods: { from: string; to: string }[];
}

export interface ImportReport {
  /** Which kinds of write actually happened. Empty is a preview: nothing was touched. */
  applied: ImportAction[];
  mode: 'dry-run' | 'write';
  fingerprints: { sheet: string; fingerprint: string }[];
  branchCodes: Record<string, string>;
  counts: {
    rowsRead: number;
    people: number;
    serving: number;
    exited: number;
    /** Everybody new to the registry — on duty and already exited alike. */
    imported: number;
    /** The part of `imported` that comes from the Resignation sheet: created already exited. */
    importedExited: number;
    /** New, on duty, and still in recruitment — hired by the upload. Not part of `imported`. */
    fromRecruitment: number;
    /** Leavers whose exit the registry already holds — nothing to record for them. */
    alreadyExited: number;
    /** Already in the registry, with an earlier employment to add to their history. */
    history: number;
    /** Already in the registry AND identical to the file — read, compared, left alone. */
    unchanged: number;
    /** Already in the registry and differing — updated, or listed by a dry run. */
    updated: number;
    /** On the Resignation sheet, and still on the books here — their exit is waiting to be recorded. */
    exits: number;
    failed: number;
    branchesCreated: number;
    departmentsCreated: number;
    sectionsCreated: number;
    jobTitlesCreated: number;
  };
  /** Rows that were not imported, each with the reason and the row a human can go and open. */
  rejected: (
    | Rejection
    | {
        sheet: 'master' | 'resignation';
        rowNumber: number;
        code: string | null;
        reason: LocalizedString;
      }
  )[];
  /** Who would change and how. Capped for the report; `counts.updated` is the real total. */
  updates: PersonUpdate[];
  /**
   * People the file is newly adding, so a preview can be read before it is agreed to.
   *
   * `serving` is here because most of them are NOT. Two thirds of the workbook is the Resignation
   * sheet, and somebody it names is added to the registry already exited — a record of a person who
   * worked here, not a colleague starting on Monday. Calling that "a new employee" with nothing
   * beside it sends the reader to look for them on a list that filters exited people out by default.
   */
  additions: { code: string; name: string; serving: boolean }[];
  /** People still in recruitment whom the file would hire, and the file each hire closes. */
  recruitmentHires: RecruitmentHire[];
  /** Leavers whose exit the file would record. */
  exits: PersonExit[];
  /** People whose earlier employment the file would add to their history. */
  history: PastEmployment[];
  /** Changes the file asks for that this importer will not make, each with its reason. */
  refused: { code: string; path: string; from: string; to: string; reason: LocalizedString }[];
  orgProblems: OrgProblem[];
  ambiguousSites: { site: string; counts: Record<string, number> }[];
  /** Repeated rows that did not agree — one was kept, and the preview names which. */
  disagreeing: DisagreeingCopies[];
  /**
   * «رخص السلاح» — what the file's two licence columns did in the SECURITY register (SEC-3b).
   *
   * Reported separately from `counts.updated` because it is a different collection, and a reader
   * agreeing to an employee import should see what it writes outside the employee records.
   */
  weaponLicences: WeaponLicenceOutcome;
}

/**
 * How many changed people the report names one by one.
 *
 * A preview of 2,600 updates is not a preview — nobody reads it, and shipping it to a browser turns
 * a confirmation dialog into a several-megabyte download. The count above is always the whole truth;
 * this is how much of the detail travels with it, and the UI says when it is showing a sample.
 */
export const UPDATE_SAMPLE = 200;

export const runImport = async (opts: {
  file: string | WorkbookSource;
  /**
   * What to actually write. An EMPTY set is the preview: every person is read and compared and the
   * report says exactly what would happen, and nothing is written — the same path, so a preview can
   * never be reassuring about something a run would do differently.
   */
  apply: ReadonlySet<ImportAction>;
  actorId: string;
}): Promise<ImportReport> => {
  const writes = opts.apply.size > 0;
  const read = await readWorkbook(opts.file);
  if ('errors' in read) {
    throw new Error(
      `the workbook does not have the expected layout:\n  ${read.errors
        .map((e) => `${e.sheet}: ${e.problem}`)
        .join('\n  ')}`,
    );
  }

  const plan = buildPlan(read.rows);
  const { codes, ambiguous } = deriveBranchCodes(read.rows);
  // The org structure is only created for real for somebody this run writes. Everybody is placed by a
  // resolver that creates nothing, and `real` places again whoever was agreed to: one resolver for
  // the whole run either created departments for people left out, or gave a leaver in a new section
  // an id that could not be written.
  const adding =
    opts.apply.has('added') || opts.apply.has('fromRecruitment') || opts.apply.has('addedExited');
  const preview = new OrgResolver(codes, opts.actorId, true);
  const real = new OrgResolver(codes, opts.actorId, false);
  const { created } = opts.apply.size === 0 ? preview : real;

  const rejected: ImportReport['rejected'] = [...plan.rejected];
  const updates: PersonUpdate[] = [];
  const additions: ImportReport['additions'] = [];
  const recruitmentHires: ImportReport['recruitmentHires'] = [];
  const exits: PersonExit[] = [];
  const history: PastEmployment[] = [];
  /** The Resignation rows that say where somebody stands today: the last of each leaver's, if it was used. */
  const leaversRows = new Set<SourceRow>();
  const refusedChanges: ImportReport['refused'] = [];
  let imported = 0;
  let importedExited = 0;
  let fromRecruitment = 0;
  let alreadyExited = 0;
  let historyCount = 0;
  let unchanged = 0;
  let updated = 0;
  let exitCount = 0;
  let failed = 0;

  const named = (person: PersonPlan) => ({
    code: person.code,
    name: person.current.fullNameAr ?? person.code,
  });
  const namedWithState = (person: PersonPlan) => ({ ...named(person), serving: person.serving });

  const together: Together = { newcomers: new Map(), hireInTurn: inTurn() };
  const outcomes = await outcomeOfEach(plan.people, (person) =>
    importPerson(person, { preview, real }, opts, together),
  );
  for (const { person, outcome, error } of outcomes) {
    if (outcome !== null) {
      for (const r of outcome.refused ?? []) refusedChanges.push({ code: person.code, ...r });
      if (!person.serving && outcome.pastOnly !== true) leaversRows.add(person.current);

      switch (outcome.kind) {
        case 'added':
          imported += 1;
          if (!person.serving) importedExited += 1;
          if (additions.length < UPDATE_SAMPLE) additions.push(namedWithState(person));
          break;
        case 'fromRecruitment':
          fromRecruitment += 1;
          if (recruitmentHires.length < UPDATE_SAMPLE) {
            const { code, name } = outcome.applicant;
            const same = normalizeArabic(name) === normalizeArabic(person.current.fullNameAr ?? '');
            recruitmentHires.push({
              ...named(person),
              applicantCode: code,
              applicantName: same ? null : name,
            });
          }
          break;
        case 'unchanged':
          unchanged += 1;
          if (!person.serving) alreadyExited += 1;
          break;
        case 'updated':
          updated += 1;
          if (!person.serving) alreadyExited += 1;
          if (updates.length < UPDATE_SAMPLE) {
            updates.push({
              ...named(person),
              changes: outcome.changes.map((c) => ({
                path: c.path,
                from: c.from,
                to: c.to,
                value: c.value,
                stored: readPath(outcome.existing, c.path),
              })),
            });
          }
          break;
        case 'history':
          historyCount += 1;
          if (history.length < UPDATE_SAMPLE) {
            history.push({
              code: outcome.employee.code,
              name: outcome.employee.personal.fullNameAr,
              serving: outcome.employee.status !== 'exited',
              periods: outcome.periods.map((p) => ({
                from: dateOnlyIso(p.hiredAt),
                to: dateOnlyIso(p.exitedAt),
              })),
            });
          }
          break;
        case 'exited':
          exitCount += 1;
          if (exits.length < UPDATE_SAMPLE) {
            exits.push({
              ...named(person),
              effectiveDate: outcome.exit.effectiveDate.toISOString().slice(0, 10),
              reason: outcome.exit.reason,
            });
          }
          break;
        default:
          failed += 1;
          rejected.push({
            sheet: person.current.sheet,
            rowNumber: person.current.rowNumber,
            code: person.code,
            reason: outcome.reason,
          });
      }
    } else {
      // One bad person must not end the run: 2,638 imported plus a named failure beats an
      // exception with 2,639 unknown outcomes behind it.
      failed += 1;
      const reason = personReasons.unexpected(
        error instanceof Error ? error.message : String(error),
      );
      rejected.push({
        sheet: person.current.sheet,
        rowNumber: person.current.rowNumber,
        code: person.code,
        reason,
      });
      logger.warn({ code: person.code, err: error }, 'workforce import: person failed');
    }
  }

  // Only after somebody was actually added: the counter guards against a future hire colliding with
  // an imported code, and nothing was imported unless one of the kinds of adding was agreed to.
  if (adding) await advanceSequencePast(plan.people);

  // «رخص السلاح» last, after every person the file names has been written: the pass resolves them
  // by code, so a person who was not created has no licence filed against them (SEC-3b, ADR-042).
  // A licence is what somebody carries today, so a Resignation row files one only when it is the last of
  // theirs and was used: not one that was refused, nor one about an employment before that.
  const weaponLicences = await fileWeaponLicences(
    read.rows.filter((row) => row.sheet === 'master' || leaversRows.has(row)),
    {
      write: writes,
      actorId: opts.actorId,
    },
  );

  return {
    applied: [...opts.apply],
    mode: writes ? 'write' : 'dry-run',
    fingerprints: read.fingerprints,
    branchCodes: Object.fromEntries(codes),
    counts: {
      rowsRead: read.rows.length,
      people: plan.people.length,
      serving: plan.people.filter((p) => p.serving).length,
      exited: plan.people.filter((p) => !p.serving).length,
      imported,
      importedExited,
      fromRecruitment,
      alreadyExited,
      history: historyCount,
      unchanged,
      updated,
      exits: exitCount,
      failed,
      branchesCreated: created.branches,
      departmentsCreated: created.departments,
      sectionsCreated: created.sections,
      jobTitlesCreated: created.jobTitles,
    },
    rejected,
    updates,
    additions,
    recruitmentHires,
    exits,
    history,
    refused: refusedChanges,
    orgProblems: preview.problems,
    ambiguousSites: ambiguous,
    disagreeing: plan.disagreeing,
    weaponLicences,
  };
};

/**
 * What happened, or would happen, to one person. Exactly one kind each — a person appears in one
 * card on the screen and is agreed to once.
 *
 * `exited` WINS over `updated` when both are true. Somebody the roster has moved to the Resignation
 * sheet has left, and that is the fact about them worth agreeing to; their field changes ride along
 * with it, because a record you are already writing should not be left half stale.
 */
type Outcome = {
  refused?: RefusedChange[];
  /** Nothing their row says about today was used: it is about the past, or was not acted on. */
  pastOnly?: true;
} & (
  | { kind: 'added' }
  | { kind: 'fromRecruitment'; applicant: { code: string; name: string } }
  | { kind: 'unchanged' }
  | { kind: 'updated'; changes: FieldChange[]; existing: ExistingEmployee }
  | {
      kind: 'exited';
      changes: FieldChange[];
      exit: { type: EmployeeExitType; effectiveDate: Date; reason: string | null };
    }
  | { kind: 'history'; employee: EmployeeDoc; periods: ImportedPeriod[] }
  | { kind: 'failed'; reason: LocalizedString }
);

/** What people handled at the same time have to know about each other. */
interface Together {
  /** Whoever this file adds, or would add, by the code they take: the next one with it is refused. */
  newcomers: Map<string, string>;
  /**
   * Hires from recruitment go one at a time. Each publishes every event still waiting to go out, so several
   * at once announced one hire several times.
   */
  hireInTurn: ReturnType<typeof inTurn>;
}

/**
 * How many people are read or written at the same time.
 *
 * One person is some forty round trips to the database, one after another. On the live site that was over
 * a second each: a list of eleven hundred leavers would have outlasted the browser waiting for it.
 */
const PEOPLE_AT_ONCE = 8;

/**
 * What came of everybody, in the file's order whoever finished first.
 *
 * Two people under ONE CODE are taken in turn: the first to be written holds it, and the second has to
 * find it held to be told whose it is.
 */
const outcomeOfEach = async (
  people: readonly PersonPlan[],
  importOne: (person: PersonPlan) => Promise<Outcome>,
): Promise<{ person: PersonPlan; outcome: Outcome | null; error?: unknown }[]> => {
  const lastWithCode = new Map<string, Promise<unknown>>();
  return inBatches(
    people,
    (person) => {
      const mine = (lastWithCode.get(person.code) ?? Promise.resolve())
        .then(() => importOne(person))
        .then(
          (outcome) => ({ person, outcome }),
          (error: unknown) => ({ person, outcome: null, error }),
        );
      lastWithCode.set(person.code, mine);
      return mine;
    },
    PEOPLE_AT_ONCE,
  );
};

/**
 * The context the import acts as — the seed admin, so every audited write is attributable to a
 * real account rather than to nobody. `sessionId: 'workforce-import'` is what the audit trail will
 * show, which is the honest answer to "who created these 2,600 employees".
 */
const importContext = (actorId: string): AuthContext => ({
  userId: actorId,
  sessionId: 'workforce-import',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {
    'employee.registerDirect': 'organization',
    'employee.manageInsurance': 'organization',
    'employee.manageOfficer': 'organization',
  },
  permissionVersion: 0,
  isPrivileged: true,
});

/**
 * `applicantName` only when it is not the workbook's name. The two are matched on the National ID
 * alone, and a hire closes the file for good, so a mistyped ID must show before it is agreed to.
 */
export interface RecruitmentHire {
  code: string;
  name: string;
  applicantCode: string;
  applicantName: string | null;
}

/** `applicant` — the open recruitment file adding them would close. `refused` — why they cannot be. */
interface NewcomerStanding {
  applicant: { id: string; code: string; name: string } | null;
  refused: LocalizedString | null;
}

/**
 * Whether somebody the registry does not hold under this code may be added, and as what.
 *
 * ASKED BEFORE THE PREVIEW ANSWERS, not only when writing. `registerDirect` refuses the same people,
 * but a preview that never asked counted them among the new ones, and the refusal came after the
 * apply, in English: «باجى أضيف الناس دى بيطلعلى مشاكل ليهم».
 */
const newcomerStanding = async (person: PersonPlan): Promise<NewcomerStanding> => {
  const free: NewcomerStanding = { applicant: null, refused: null };
  const refused = (reason: LocalizedString): NewcomerStanding => ({
    applicant: null,
    refused: reason,
  });

  const { nationalId } = person.current;
  if (nationalId === null) return free;
  if (parseNationalId(nationalId) === null) return refused(personReasons.nationalIdInvalid());

  const holder = await employeeRepository.findByNationalIdSystem(nationalId);
  if (holder !== null) {
    return refused(
      holder.status === 'exited'
        ? personReasons.exitedUnderAnotherCode(holder.code)
        : personReasons.employedUnderAnotherCode(holder.code),
    );
  }

  const applicant = await applicantService.findLiveByNationalIdSystem(nationalId);
  if (applicant === null) return free;
  // Somebody who left and has applied again is a candidate, not a hire: the workbook only says they
  // are gone, and closing their file as hired would be false.
  if (!person.serving) return refused(personReasons.leaverInRecruitment(applicant.code));
  return {
    applicant: { id: String(applicant._id), code: applicant.code, name: applicant.fullNameAr },
    refused: null,
  };
};

/**
 * One person: create them in the state they are in TODAY, then write the history behind them.
 *
 * Order matters and is the opposite of the obvious one. The employee is registered from their
 * CURRENT row — the job, site and personal data they have now — and the earlier spells are then
 * recorded as closed periods. Replaying spells forward through the actions engine would be the
 * intuitive shape and is wrong twice over: it synthesizes decisions nobody made, and each exit
 * notifies every holder of `employee.view` in the organization, 967 times.
 */
const importPerson = async (
  person: PersonPlan,
  resolvers: { preview: OrgResolver; real: OrgResolver },
  opts: { apply: ReadonlySet<ImportAction>; actorId: string },
  together: Together,
): Promise<Outcome> => {
  const refuse = (reason: LocalizedString): Outcome => ({ kind: 'failed', reason, pastOnly: true });

  // Asked before the registry: in a preview the first of the two is not there yet, and the answer would differ.
  const newcomer = together.newcomers.get(person.code);
  if (newcomer !== undefined) return refuse(personReasons.codeTwiceInFile(person.code, newcomer));

  // A notice period or a slip of the pen: they are at work until then.
  const leftAt = person.serving ? null : (person.current.exit?.effectiveDate ?? null);
  if (leftAt !== null && toDateOnly(leftAt) > cairoCalendarDate(new Date())) {
    return refuse(personReasons.exitNotYetDue(onDay(leftAt)));
  }

  // Idempotence: the code is the identity, and a re-run must not create a second copy of anybody.
  //
  // Asked of EVERY state, not just the live ones, because that is what `ux_code` enforces: a
  // soft-deleted employee still holds its code. Checking only live rows would report the code free
  // and then fail the insert on the index, which is an unreadable `Duplicate resource` where a
  // named reason belongs.
  const existing = await employeeRepository.findByCodeAnyState(person.code);
  if (!person.serving) {
    const record = await leaverOnRecord(person, existing);
    if (record !== null) return updateLeaver(record, person, resolvers, opts);
    if (existing !== null && existing.isDeleted !== true) {
      const { nationalId, fullNameAr } = existing.personal;
      return refuse(
        person.nationalId === null || nationalId == null
          ? personReasons.codeUnderAnotherName(person.code, fullNameAr)
          : personReasons.codeOfSomebodyElse(person.code),
      );
    }
  }
  if (existing !== null && existing.isDeleted === true) {
    return {
      kind: 'failed',
      reason: personReasons.codeHeldByDeleted(person.code),
    };
  }

  // Before the org structure is touched: a person who cannot be added has no department to create.
  const standing = existing === null ? await newcomerStanding(person) : null;
  if (standing !== null && standing.refused !== null) {
    return { kind: 'failed', reason: standing.refused };
  }

  const previewed = await resolvers.preview.resolve(person.current);
  if (previewed === null) {
    return {
      kind: 'failed',
      reason: personReasons.couldNotPlace(),
    };
  }

  // ALREADY HERE — so this is an update, not a second copy of somebody. What the file has nothing
  // to say about is not in the diff at all, so it cannot be touched; see `sync.ts`.
  if (existing !== null) {
    return updatePerson(
      existing as unknown as ExistingEmployee & { _id: unknown },
      person,
      previewed,
      resolvers.real,
      opts,
      null,
    );
  }

  // Counted either way; written only when adding THIS kind of person was agreed to.
  const applicant = standing?.applicant ?? null;
  const outcome: Outcome =
    applicant === null ? { kind: 'added' } : { kind: 'fromRecruitment', applicant };
  const kind = applicant !== null ? 'fromRecruitment' : person.serving ? 'added' : 'addedExited';
  const takesCode = (): Outcome => {
    together.newcomers.set(person.code, person.current.fullNameAr ?? person.code);
    return outcome;
  };
  if (!opts.apply.has(kind)) return takesCode();

  const row = person.current;
  const org = await resolvers.real.resolve(row);
  if (org === null) return { kind: 'failed', reason: personReasons.couldNotPlace() };
  const register = () =>
    employeeService.registerDirect(
      importContext(opts.actorId),
      {
        personal: personalOf(row),
        employment: {
          jobTitleId: org.jobTitleId,
          departmentId: org.departmentId,
          sectionId: org.sectionId,
          branchId: org.branchId,
          employmentType: 'fullTime',
          // Never from the insurance block: those figures are statutory brackets, not pay.
          salary: null,
          allowances:
            row.incentive === null
              ? []
              : [{ name: 'حافز', amount: row.incentive, currency: 'EGP' }],
          benefits: [],
          // Tenured staff are not on probation — they have been here for years.
          probationMonths: 0,
          startDate: row.hiredAt as Date,
        },
        hiringDate: row.hiredAt as Date,
        entryStatus: 'active',
        insurance: {
          insuranceNumber: row.insurance.insuranceNumber,
          occupation: row.insurance.occupation,
          occupationCode: row.insurance.occupationCode,
          grossWage: row.insurance.grossWage,
          contributionWage: row.insurance.contributionWage,
          basicWage: row.insurance.basicWage,
          employerShare: row.insurance.employerShare,
          employeeShare: row.insurance.employeeShare,
          status: row.insurance.status,
        },
        officer: {
          reserveOfficer: row.officer.reserveOfficer,
          rank: row.officer.rank,
          // The workbook's «رخصة السلاح» columns are still read — they are filed in the Security
          // register by `fileWeaponLicences`, after everybody is written (SEC-3b, ADR-042).
          professionPractice: row.officer.professionPractice,
          retirementDate: row.officer.retirementDate,
        },
      },
      {
        scope: 'organization',
        userId: opts.actorId,
        branchId: null,
        departmentId: null,
        sectionId: null,
      },
      {
        provisionLogin: false,
        identity: { code: person.code, employeeNumber: person.employeeNumber },
        ...(applicant === null ? {} : { applicantId: applicant.id }),
      },
    );
  const { doc } = await (applicant === null ? register() : together.hireInTurn(register));

  const closed = closedPeriodsOf(person);

  await applyImportedHistory(String(doc._id), {
    closed,
    current: person.serving ? { hiredAt: person.current.hiredAt as Date } : null,
  });

  return takesCode();
};

/** The closed spells behind somebody, oldest first — the same shape creation and exit both need. */
const closedPeriodsOf = (person: PersonPlan): ImportedPeriod[] =>
  person.spells
    .filter((s) => s.exit !== null && s.exit.effectiveDate !== null && s.exit.type !== null)
    .map((s) => ({
      hiredAt: s.hiredAt as Date,
      exitedAt: s.exit?.effectiveDate as Date,
      exitType: s.exit?.type as NonNullable<NonNullable<SourceRow['exit']>['type']>,
      // The exit note is kept where somebody will read it — `ملاحظات` is the only place the sheet
      // records why a departure went the way it did.
      reason:
        [s.exit?.reason, s.exit?.note].filter((v) => v != null && v !== '').join(' — ') || null,
    }));

/**
 * The record of somebody on the Resignation sheet, under whatever code: the National ID is the person, and
 * people who come back have come back under a new code. Where the record or the row has none, the code decides
 * only if the name is the same too: this can end somebody's service, and a code may be somebody else's now.
 */
const leaverOnRecord = async (
  person: PersonPlan,
  byCode: EmployeeDoc | null,
): Promise<EmployeeDoc | null> => {
  const holder = byCode === null || byCode.isDeleted === true ? null : byCode;
  const held = holder?.personal.nationalId ?? null;
  if (person.nationalId !== null) {
    if (held === person.nationalId) return holder;
    const byId = await employeeRepository.findByNationalIdSystem(person.nationalId);
    if (byId !== null) return byId;
    if (held !== null) return null;
  }
  const sameName =
    normalizeArabic(holder?.personal.fullNameAr ?? '') ===
    normalizeArabic(person.current.fullNameAr ?? '');
  return sameName ? holder : null;
};

/**
 * Somebody the registry holds, and the file says left.
 *
 * Their service ends only when the employment that ended is the one they are serving here. Whoever came
 * back keeps everything they have and gains the old employment in their history; whoever cannot be told
 * apart is named, and left as they are (`past-employment.ts`).
 */
const updateLeaver = async (
  record: EmployeeDoc,
  person: PersonPlan,
  resolvers: { preview: OrgResolver; real: OrgResolver },
  opts: { apply: ReadonlySet<ImportAction>; actorId: string },
): Promise<Outcome> => {
  const closed = closedPeriodsOf(person);
  // Never missing: a row of that sheet with no exit date or reason was refused by the plan.
  const last = closed.at(-1) as ImportedPeriod;
  const missing = missingPeriods(record, closed);
  const serving = record.status !== 'exited';
  const sameCode = record.code === person.code;

  if (serving) {
    const standing = leaverStanding(record, last);
    if (standing === 'cameBack') return addPastEmployment(record, missing, opts);

    const name = record.personal.fullNameAr;
    const since = onDay(servingSince(record));
    const leftAt = onDay(last.exitedAt);
    const leftAsTheyAre = (reason: LocalizedString): Outcome => ({
      kind: 'failed',
      reason,
      pastOnly: true,
    });
    if (!sameCode) {
      return leftAsTheyAre(personReasons.onDutyUnderAnotherCode(name, record.code, since, leftAt));
    }
    if (standing === 'unsettled') {
      return leftAsTheyAre(personReasons.onDutySinceEarlier(name, since, leftAt));
    }
    if (standing === 'alreadyEnded') {
      const endedAt = onDay(endedOnRecord(record, last) as Date);
      return leftAsTheyAre(personReasons.endedHereAlready(name, endedAt, since, leftAt));
    }
    const scannedAt = await scannedAfterLeaving(record, last.exitedAt);
    if (scannedAt !== null) {
      return leftAsTheyAre(
        personReasons.scannedAfterLeaving(name, leftAt, onDay(cairoCalendarDate(scannedAt))),
      );
    }
  } else {
    if (missing.length > 0) return addPastEmployment(record, missing, opts);
    // The row describes an employment before their last, or under a code they no longer have.
    if (!sameCode || hiredAgainAfter(record, last)) return { kind: 'unchanged', pastOnly: true };
  }

  const previewed = await resolvers.preview.resolve(person.current);
  if (previewed === null) return { kind: 'failed', reason: personReasons.couldNotPlace() };
  return updatePerson(
    record as unknown as ExistingEmployee & { _id: unknown },
    person,
    previewed,
    resolvers.real,
    opts,
    serving ? { ...last, record, before: missing } : null,
  );
};

/**
 * The last scan of somebody who should have been gone by then, or null. The day after they left does not
 * count: a night shift ends on it.
 */
const scannedAfterLeaving = async (record: EmployeeDoc, leftAt: Date): Promise<Date | null> =>
  punchRepository.lastPunchIn([record._id], addDays(toDateOnly(leftAt), 2), addDays(new Date(), 1));

/** Add the employments a record does not have to its history: nothing else of it is written. */
const addPastEmployment = async (
  record: EmployeeDoc,
  missing: ImportedPeriod[],
  opts: { apply: ReadonlySet<ImportAction>; actorId: string },
): Promise<Outcome> => {
  if (missing.length === 0) return { kind: 'unchanged', pastOnly: true };
  if (opts.apply.has('history'))
    await writePastEmployment(record, record.code, missing, opts.actorId);
  return { kind: 'history', employee: record, periods: missing, pastOnly: true };
};

const writePastEmployment = async (
  record: EmployeeDoc,
  code: string,
  missing: readonly ImportedPeriod[],
  actorId: string,
): Promise<void> => {
  const newest = missing.at(-1);
  if (newest === undefined) return;
  // Gone, and the file knows of a later employment than the record does: that is the one they left last.
  const latest = record.status === 'exited' && !hiredAgainAfter(record, newest) ? newest : null;
  const id = String(record._id);
  if (!(await applyImportedPastPeriods(id, missing, latest, actorId))) return;
  await auditImportedUpdate(
    id,
    code,
    missing.map((p) => ({
      path: 'employmentPeriods',
      from: '—',
      to: `${dateOnlyIso(p.hiredAt)} → ${dateOnlyIso(p.exitedAt)} (${p.exitType})`,
      value: p,
    })),
    actorId,
  );
};

/**
 * Bring somebody already in the registry into line with the file.
 *
 * The history is deliberately NOT rewritten here. A roster export names where a person is today; it
 * does not restate when they were hired or how a spell ended, and `applyImportedHistory` recomputes
 * the whole `employmentPeriods`/`exit`/`status` triple from the sheet. Running that over a record
 * HR has since corrected would overwrite the correction with the spreadsheet's version of the past.
 * Creation loads history once, from a registry that had none; an update leaves it alone.
 */
const updatePerson = async (
  existing: ExistingEmployee & { _id: unknown },
  person: PersonPlan,
  previewed: OrgResolution,
  real: OrgResolver,
  opts: { apply: ReadonlySet<ImportAction>; actorId: string },
  /** The end of the employment they are serving, when that is what the file records — and any before it. */
  leaving: (ImportedPeriod & { record: EmployeeDoc; before: readonly ImportedPeriod[] }) | null,
): Promise<Outcome> => {
  const diff = diffPerson(existing, person.current, previewed);
  /** The same changes with the real ids, once writing them was agreed to. */
  const toWrite = async (): Promise<FieldChange[]> => {
    if (diff.changes.length === 0) return [];
    const org = await real.resolve(person.current);
    return org === null ? [] : diffPerson(existing, person.current, org).changes;
  };

  // A REHIRE — exited here, serving in the file. Reported and not applied: bringing somebody back
  // is a decision with a start date, a job and a rehire eligibility check behind it, and the system
  // has a Rehire action that asks for all three. A spreadsheet row is not that decision.
  if (person.serving && existing.status === 'exited') {
    return {
      kind: 'unchanged',
      refused: [
        ...diff.refused,
        {
          path: 'status',
          from: 'exited',
          to: 'active',
          reason: refusalReasons.rehireNeedsDecision(),
        },
      ],
    };
  }

  if (leaving !== null) {
    const exit = {
      type: leaving.exitType,
      effectiveDate: leaving.exitedAt,
      reason: leaving.reason,
    };
    if (opts.apply.has('exited')) {
      const changes = await toWrite();
      await writeChanges(existing, person, changes, opts.actorId);
      await applyImportedExit(String(existing._id), exit, opts.actorId);
      await writePastEmployment(leaving.record, person.code, leaving.before, opts.actorId);
      await auditImportedUpdate(
        String(existing._id),
        person.code,
        [
          {
            path: 'status',
            from: String(existing.status ?? '—'),
            to: 'exited',
            value: 'exited',
          },
          ...changes,
        ],
        opts.actorId,
      );
    }
    return { kind: 'exited', changes: diff.changes, refused: diff.refused, exit };
  }

  if (diff.changes.length === 0) return { kind: 'unchanged', refused: diff.refused };
  if (!opts.apply.has('updated')) {
    return { kind: 'updated', changes: diff.changes, refused: diff.refused, existing };
  }
  const changes = await toWrite();
  await writeChanges(existing, person, changes, opts.actorId);
  await auditImportedUpdate(String(existing._id), person.code, changes, opts.actorId);
  return { kind: 'updated', changes, refused: diff.refused, existing };
};

/** Apply the field changes, casting the ids the document stores as ObjectIds. */
const writeChanges = async (
  existing: { _id: unknown },
  person: PersonPlan,
  changes: readonly FieldChange[],
  actorId: string,
): Promise<void> => {
  void person;
  if (changes.length === 0) return;
  const set = setFrom(changes);
  for (const path of Object.keys(set)) {
    // The document stores these as ObjectIds; the diff carries the string the resolver returned.
    if (OBJECT_ID_PATHS.has(path) && typeof set[path] === 'string') {
      set[path] = new Types.ObjectId(set[path] as string);
    }
  }
  await applyImportedUpdate(String(existing._id), set, actorId);
};

/** The trail that says a person uploaded a file and what it moved — one entry, not one per field. */
const auditImportedUpdate = async (
  employeeId: string,
  code: string,
  changes: readonly FieldChange[],
  actorId: string,
): Promise<void> => {
  await auditService.record({
    entityRef: { moduleId: 'hr', entityType: 'employee', entityId: employeeId },
    action: 'update',
    actor: { userId: actorId, ip: null, userAgent: null },
    // One entry naming every field that moved, rather than one entry per field: the reader wants
    // "this upload changed these six things about this person", not six disconnected rows.
    changes: [
      { field: 'source', old: null, new: `workforce-import (${code})` },
      ...changes.map((c) => ({ field: c.path, old: c.from, new: c.to })),
    ],
  });
};

/** The personal block, with the fields the sheet actually carries. */
const personalOf = (row: SourceRow) => ({
  identity: {
    fullNameAr: row.fullNameAr as string,
    ...(row.fullNameEn === null ? {} : { fullNameEn: row.fullNameEn }),
    // OMITTED, not nulled, when the company holds no national ID: the service keys every use of it
    // on `!== undefined` and stores `null`, so leaving the key out is what records "we do not have
    // one". Sending a placeholder would be worse than sending nothing — the service DERIVES birth
    // date, gender and place of birth from this number, so a made-up one would manufacture three
    // more facts about a real person and file them as if they were true.
    ...(row.nationalId === null ? {} : { nationalId: row.nationalId }),
    nationality: 'Egyptian',
    ...(maritalStatus(row.maritalStatus) === null
      ? {}
      : { maritalStatus: maritalStatus(row.maritalStatus) as MaritalStatus }),
    ...(row.religion === null ? {} : { religion: row.religion }),
    ...(row.nationalIdExpiry === null ? {} : { nationalIdExpiry: row.nationalIdExpiry }),
  },
  contact: {
    // The registry requires a primary phone. 3% of rows have none, and `N/A` is the placeholder the
    // existing employee migration already uses for exactly this — a person with no recorded phone.
    primaryPhone: row.primaryPhone ?? 'N/A',
    // The emergency contact has no home of its own; the second phone slot is where it can live
    // without being lost, and the import report says so.
    ...(row.emergencyPhone === null ? {} : { secondaryPhone: row.emergencyPhone }),
  },
  // The sheet carries one free-text address line plus a governorate. `city` has no column of its
  // own, so the governorate answers both rather than a city being invented for 2,600 people.
  ...(row.addressLine === null || row.governorate === null
    ? {}
    : {
        currentAddress: {
          line1: row.addressLine,
          city: row.governorate,
          governorate: row.governorate,
        },
      }),
  ...(row.military.status === null
    ? {}
    : {
        military: {
          status: row.military.status,
          ...(row.military.certificateRef === null
            ? {}
            : { certificateRef: row.military.certificateRef }),
          ...(row.military.completedAt === null ? {} : { completedAt: row.military.completedAt }),
        },
      }),
  ...(row.education.level === null
    ? {}
    : {
        education: {
          level: row.education.level,
          ...(row.education.institution === null ? {} : { institution: row.education.institution }),
          ...(row.education.specialization === null
            ? {}
            : { specialization: row.education.specialization }),
          ...(row.education.graduationYear === null
            ? {}
            : { graduationYear: row.education.graduationYear }),
        },
      }),
  experience: [],
  drivingLicenses:
    row.drivingLicenseExpiry === null
      ? []
      : // The sheet records an expiry but never a class. `—` says "a licence, class not recorded"
        // rather than inventing one the employee may not hold.
        [{ class: '—', expiry: row.drivingLicenseExpiry }],
  // `certifications` is the only list that can hold the SECOND qualification without losing it:
  // `education` is one object, so a person with a master's on top of a bachelor's would otherwise
  // keep whichever the importer chose. Both are kept, and the extra one says so in full.
  certifications: [
    ...(row.additionalQualification.qualification === null
      ? []
      : [
          [
            row.additionalQualification.qualification,
            row.additionalQualification.institution,
            row.additionalQualification.year === null
              ? null
              : String(row.additionalQualification.year),
          ]
            .filter((v) => v !== null && v !== '')
            .join(' — '),
        ]),
    ...(row.hasPriorExperience ? ['خبرة سابقة'] : []),
  ],
  references: [],
});

/**
 * Push the global counter past every number the import used.
 *
 * Without this the next real hire is allocated `0001` and collides with an imported employee on
 * `ux_code` — the import would look fine and hiring would break the following week.
 */
const advanceSequencePast = async (people: readonly PersonPlan[]): Promise<void> => {
  const highest = people.reduce((max, p) => Math.max(max, Number(p.employeeNumber)), 0);
  if (highest === 0) return;
  await raiseEmployeeSequenceTo(highest);
  logger.info({ highest }, 'employee sequence raised past the imported numbers');
};
