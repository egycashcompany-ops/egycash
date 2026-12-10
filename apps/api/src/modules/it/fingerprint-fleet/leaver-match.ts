// Who on a fingerprint machine no longer works here — the rules, as pure functions.
//
// The owner's request (2026-12-08): «a page where I run the leavers check myself any time, review
// the people it finds, remove them from the fingerprint machines with one click». Deleting the
// wrong person off a machine locks a working employee out of the door they come through every
// morning, so every rule that decides a row lives here, apart from any database, and is tested on
// its own.
//
// TWO WAYS TO NAME THE PERSON ON A MACHINE, in this order and never the other way round.
//
//   1. THE ENROLMENT, when HR › Attendance has one. `{deviceId, enrollmentNo} → employee` is a
//      STORED FACT somebody asserted, and `hr-attendance.ts` is emphatic about why it is not
//      derived: the K40 Pro's own export shows enrolment ids and ECMS numbers are different
//      namespaces, and guessing across them «could resolve the WRONG PERSON». Where an enrolment
//      exists it decides, full stop, and a code that disagrees with it is reported rather than
//      silently preferred.
//
//   2. THE CODE RULE, only where no enrolment exists: the machine's id is the employee code with
//      its leading zero dropped, because the terminal stores the id as a number (its own rule:
//      digits, never a leading zero). So `102815` is `0102815`. It is a GUESS, labelled as one on
//      every row — and it was checked against the real data before being trusted this far: all
//      1,430 stored enrolments on the fleet agree with it, with no disagreement anywhere.
//
//   3. Neither → unknown. An unknown person is never a leaver and the automatic mode never touches
//      one: nobody has said who they are, and a machine holds cleaners, guards and test entries
//      that were never employees at all. A NAME may be offered as a lead (`nameLeads`), and a lead
//      makes nothing removable.
//
// AND A LEAVER IS NOT SIMPLY «status === exited». Four separate things can be true of a row the
// file calls a leaver, and each one of them means «do not delete this person»:
//
//   · they are an admin of the machine — the branch server refuses it, and the role is a decision;
//   · they scanned in the last fourteen days — whatever the file says, they are walking in;
//   · their status is no longer `exited` — the exit was undone or corrected while the list was up;
//   · the same national id holds a record that is not `exited` — rehired, or moved on a new code.
//
// The last one is the one that has actually happened: employee 100313 was rehired at 13:07 on the
// day the owner reviewed the list, and was on it. Where the national id is unknown that test
// cannot be made at all, and the row says so rather than pretending it passed.
import {
  EMPLOYEE_CODE_PATTERN,
  IT_FP_LEAVER_QUIET_DAYS,
  IT_FP_LEAVER_RECENT_EXIT_DAYS,
  type ItFpLeaverBlockerDto,
  type ItFpLeaverGroup,
  type ItFpLeaverTagDto,
  type ItFpMatchedByDto,
} from '@ecms/contracts';
import { normalizeArabic } from '../../hr/shared/arabic';

/** How a machine person was matched to an employee. */
export type ItFpMatchedBy = ItFpMatchedByDto;
export type ItFpLeaverBlocker = ItFpLeaverBlockerDto;

/** The employee statuses that mean «works here» — everything but `exited`. */
export const EMPLOYED_STATUSES: readonly string[] = ['probation', 'active', 'onLeave', 'suspended'];

/** What a machine says about one of its people. */
export interface ItFpMachinePersonFacts {
  id: string;
  name: string | null;
  admin: boolean;
}

/** The little an employee record has to say for this decision. Deliberately not the whole DTO. */
export interface ItFpEmployeeFacts {
  id: string;
  code: string;
  /** `probation | active | onLeave | suspended | exited` — only `exited` is «no longer here». */
  status: string;
  /** Used to find the same person's other records. Null = that test cannot be made. */
  nationalId: string | null;
  exit: { type: string | null; effectiveDate: Date | null } | null;
}

/** What the caller must tell the rules about the machine the person sits on. */
export interface ItFpMachineFacts {
  serverOnline: boolean;
  enabled: boolean;
  /** When this machine's people list was last READ by ECMS. Null = never, so the list is a guess. */
  peopleAt: Date | null;
}

/** The scans ECMS has seen from this id — the only evidence about today rather than about the file. */
export interface ItFpScanFacts {
  /** The last scan anywhere. What the quiet-window rule is judged on. */
  lastScanAt: Date | null;
  /** The last scan on THIS machine, for the row's own column. */
  lastScanOnMachineAt: Date | null;
}

export type ItFpLeaverVerdict =
  /** Matched an employee who still works here (or is only suspended / on leave). */
  | { kind: 'employed'; employee: ItFpEmployeeFacts; matchedBy: ItFpMatchedBy }
  /** Matched an `exited` employee, but the same person holds a live record elsewhere. */
  | { kind: 'rehired'; employee: ItFpEmployeeFacts; matchedBy: ItFpMatchedBy; liveCode: string }
  /** Matched an `exited` employee and no live record anywhere: a leaver. */
  | { kind: 'leaver'; employee: ItFpEmployeeFacts; matchedBy: ItFpMatchedBy; nationalIdKnown: boolean }
  /** Nobody claimed this id. Shown for information; never removed automatically. */
  | { kind: 'unknown' };

/**
 * The employee code a machine id would be, or null when it could not be one.
 *
 * The terminal's ids are digits with no leading zero (`^[1-9][0-9]{0,8}$`), and an ECMS code is
 * 3 branch digits + 4–9 more (`EMPLOYEE_CODE_PATTERN`), so 7 to 12 digits in all. Padding to 7 is
 * therefore the inverse of the terminal dropping a leading zero — and it is right ONLY up to 7
 * digits. An id of 8 or more digits is already code-width and is taken as it is; anything that
 * cannot be a code at all (not digits, too long, or padding to something no code could be) is null,
 * because a wrong guess here is a wrong person.
 */
export const machineIdAsEmployeeCode = (machineId: string): string | null => {
  const id = machineId.trim();
  if (!/^[0-9]+$/.test(id)) return null;
  const padded = id.length < 7 ? id.padStart(7, '0') : id;
  return EMPLOYEE_CODE_PATTERN.test(padded) ? padded : null;
};

/**
 * Decide one machine person.
 *
 * `byEnrollment` is the employee HR › Attendance has enrolled against this machine and id — it
 * wins whenever it exists. `byCode` is the employee whose code equals `machineIdAsEmployeeCode`,
 * looked up by the caller. `liveElsewhere` is a record that is NOT exited and belongs to the same
 * national id as the matched employee; the caller resolves it, this function only reads it.
 */
export const judgeMachinePerson = (input: {
  byEnrollment: ItFpEmployeeFacts | null;
  byCode: ItFpEmployeeFacts | null;
  liveElsewhere: ItFpEmployeeFacts | null;
}): ItFpLeaverVerdict => {
  const matchedBy: ItFpMatchedBy | null =
    input.byEnrollment !== null ? 'enrollment' : input.byCode !== null ? 'code' : null;
  const employee = input.byEnrollment ?? input.byCode;
  if (employee === null || matchedBy === null) return { kind: 'unknown' };
  if (employee.status !== 'exited') return { kind: 'employed', employee, matchedBy };
  if (input.liveElsewhere !== null) {
    return { kind: 'rehired', employee, matchedBy, liveCode: input.liveElsewhere.code };
  }
  return { kind: 'leaver', employee, matchedBy, nationalIdKnown: employee.nationalId !== null };
};

// ── Names: a lead on an unknown person ────────────────────────────────────────────────────────

/** A name folded and split into its parts, with the empties dropped. */
const nameParts = (name: string): string[] => normalizeArabic(name).split(' ').filter(Boolean);

/**
 * The first three parts of a name, folded and run together — what two spellings of one person
 * agree on.
 *
 * Folded by HR's own `normalizeArabic`, so hamza, ta-marbuta and the alef variants are one letter
 * here exactly as they are in HR's search («أحمد» and «احمد» are one name). Three parts because a
 * terminal keeps 24 bytes — about three Arabic names — so the machine's copy is the file's name cut
 * short, and comparing what the machine could not hold would fail every row. Spaces inside the
 * compared part are dropped on top of that: «عبد الفتاح» and «عبدالفتاح» are the same man, and the
 * difference carries no meaning.
 */
export const nameKey = (name: string): string => nameParts(name).slice(0, 3).join('');

/**
 * Which of these employees an unknown person's NAME could mean — in both languages.
 *
 * THE MACHINE'S NAME IS A PREFIX, not an equal. Driving the first build of this against real data
 * is what showed why: a terminal holding «عامل نظافة» and a file holding «عامل نظافة محمود» are
 * plainly the same lead, and comparing the two three-part keys as equals found nothing at all. So
 * the machine's name — up to its own first three parts — has to START the employee's, which is
 * also how HR's own by-name lookup admits a book that wrote two of somebody's four names
 * (`employee-name-match.ts`).
 *
 * Two parts at least: a single «محمد» starts half the company and means nobody in particular.
 *
 * A lead, never a match: the answer goes on the row so a person can recognise it, it never clears
 * a blocker, and the automatic mode cannot see it. Several answers are an ambiguity the page shows
 * as it is; crediting the row to whichever came first would put a deletion on the wrong person.
 */
export const nameLeads = <T extends { nameAr: string; nameEn: string | null }>(
  personName: string | null,
  employees: readonly T[],
): T[] => {
  const asked = nameParts(personName ?? '');
  if (asked.length < 2) return [];
  const key = asked.slice(0, 3).join('');
  const starts = (full: string): boolean => key !== '' && nameKey(full).startsWith(key);
  return employees.filter((e) => starts(e.nameAr) || (e.nameEn !== null && starts(e.nameEn)));
};

/**
 * Whether a machine entry reads as a test rather than a person.
 *
 * A RULE, not the list of ids the owner happened to name: the machines hold «Test Admin» on 99999
 * and «test» on 111111 today, and the next one will be on a different id. Two tells, both of which
 * a real entry would have to go out of its way to produce — the name says so in either language, or
 * the id is one digit repeated five times or more (99999, 111111; 12337 is NOT one of these and is
 * tagged only if its name says so).
 *
 * The tag decides nothing: a test entry is still blocked or not by the same rules as everybody
 * else, and the automatic mode refuses it outright because «test» is a guess about intent.
 */
export const isTestEntry = (person: ItFpMachinePersonFacts): boolean => {
  const name = normalizeArabic(person.name ?? '');
  if (name !== '' && /\btest\b|\btesting\b|تجربه|تجريبي|اختبار|^demo\b/u.test(name)) return true;
  return /^(\d)\1{4,}$/.test(person.id);
};

// ── Time ──────────────────────────────────────────────────────────────────────────────────────

/** Whole days between two moments, floored — «37 days since the exit». */
export const daysBetween = (from: Date, to: Date): number =>
  Math.floor((to.getTime() - from.getTime()) / 86_400_000);

/** A scan inside the quiet window: this person is still walking in, whatever the file says. */
export const scannedRecently = (scans: ItFpScanFacts, now: Date, quietDays = IT_FP_LEAVER_QUIET_DAYS): boolean =>
  scans.lastScanAt !== null && scans.lastScanAt.getTime() > now.getTime() - quietDays * 86_400_000;

/** The exit is inside the recent window: shown apart, with a warning, never in «select all». */
export const exitedRecently = (
  exitDate: Date | null,
  now: Date,
  recentDays = IT_FP_LEAVER_RECENT_EXIT_DAYS,
): boolean => exitDate !== null && daysBetween(exitDate, now) < recentDays;

/**
 * Whether the automatic mode's grace period has passed.
 *
 * The owner's reason for having one at all: «so a fast rehire or a wrong exit date doesn't lock
 * anyone out». An exit with NO date cannot be graced — there is nothing to count from — so it is
 * never automatic and waits for a person.
 */
export const graceOver = (exitDate: Date | null, graceDays: number, now: Date): boolean =>
  exitDate !== null && daysBetween(exitDate, now) >= graceDays;

/** The day the grace period ends, for «will be removed on …». Null when there is no exit date. */
export const graceEndsAt = (exitDate: Date | null, graceDays: number): Date | null =>
  exitDate === null ? null : new Date(exitDate.getTime() + graceDays * 86_400_000);

// ── What a row is, and what stops it ──────────────────────────────────────────────────────────

/**
 * Which section a row belongs to. `null` means it is not listed at all: an employee who works here
 * is not a leaver, and a rehire is the system working rather than something to look at.
 */
export const leaverGroup = (verdict: ItFpLeaverVerdict, now: Date): ItFpLeaverGroup | null => {
  if (verdict.kind === 'unknown') return 'unknown';
  if (verdict.kind !== 'leaver') return null;
  return exitedRecently(verdict.employee.exit?.effectiveDate ?? null, now) ? 'recentExit' : 'leaver';
};

/**
 * What stops this row being removed, worst first, or an empty list when nothing does.
 *
 * These are exactly the conditions the server checks again at the press — the page reads them
 * BEFORE the button so it can disable the checkbox and say why, and the service reads them AFTER
 * so a list that went stale on screen cannot delete anybody. One function, both callers.
 *
 * A branch server being offline is deliberately absent: that removal is accepted and waits in the
 * queue until the branch comes back, which is the whole reason the queue exists.
 */
export const leaverBlockers = (input: {
  verdict: ItFpLeaverVerdict;
  person: ItFpMachinePersonFacts;
  machine: ItFpMachineFacts;
  scans: ItFpScanFacts;
  now: Date;
  quietDays?: number;
}): ItFpLeaverBlocker[] => {
  const out: ItFpLeaverBlocker[] = [];
  // First, because it is the one the person must undo themselves: `command()` refuses an admin's
  // deletion outright («Remove the admin role first»).
  if (input.person.admin) out.push('admin');
  if (input.verdict.kind === 'employed') out.push('employedNow');
  if (input.verdict.kind === 'rehired') out.push('liveRecord');
  if (scannedRecently(input.scans, input.now, input.quietDays)) out.push('recentScan');
  if (!input.machine.enabled) out.push('machineOff');
  if (input.machine.peopleAt === null) out.push('neverSynced');
  return out;
};

/** Everything else worth knowing about the row, for the person reading it. */
export const leaverTags = (input: {
  verdict: ItFpLeaverVerdict;
  person: ItFpMachinePersonFacts;
  scans: ItFpScanFacts;
  nameLeadCount: number;
  now: Date;
  quietDays?: number;
}): ItFpLeaverTagDto[] => {
  const out: ItFpLeaverTagDto[] = [];
  const exitDate = input.verdict.kind === 'leaver' ? (input.verdict.employee.exit?.effectiveDate ?? null) : null;
  if (exitedRecently(exitDate, input.now)) out.push('leftRecently');
  if (exitDate !== null && input.scans.lastScanAt !== null && input.scans.lastScanAt > exitDate) {
    out.push('scannedAfterExit');
  }
  if (input.verdict.kind === 'unknown' && scannedRecently(input.scans, input.now, input.quietDays)) {
    out.push('scanningNow');
  }
  if (isTestEntry(input.person)) out.push('testEntry');
  if (input.scans.lastScanAt === null) out.push('neverScanned');
  if (input.nameLeadCount > 0) out.push('possibleNameMatch');
  if (input.verdict.kind === 'leaver' && !input.verdict.nationalIdKnown) out.push('noNationalId');
  return out;
};

/**
 * Whether «select all» may tick this row.
 *
 * The owner drew this line himself: «Select all covers section (a) only, never the 30-day section
 * or the unknowns.» So a `recentExit` row and an unknown one are both reachable by hand, one at a
 * time, with the warning in front of the person — and neither is ever swept up by a single press.
 */
export const inSelectAll = (group: ItFpLeaverGroup | null, blockers: readonly ItFpLeaverBlocker[]): boolean =>
  group === 'leaver' && blockers.length === 0;

/**
 * Whether the automatic mode may remove this row without a person looking at it.
 *
 * Deliberately narrower than «anything the list calls a leaver», and narrower again than what a
 * person may tick by hand. Every exclusion is one the owner named: unknown people, test entries,
 * machine admins, a scan inside the quiet window, and anybody whose status is no longer `exited`.
 * On top of those it waits out the grace period, and it refuses a row with no exit date at all —
 * there is nothing to count the grace from, so there is no moment at which it becomes safe.
 *
 * The code rule is allowed here, with `requireEnrollment` to turn that off: it agreed with all
 * 1,430 stored enrolments on the real fleet, and the owner's instruction was to exclude it only
 * «if you find the code rule unreliable in the real data». It was not unreliable. The switch stays
 * so that finding can be revisited without a deployment.
 */
export const mayRemoveAutomatically = (input: {
  verdict: ItFpLeaverVerdict;
  person: ItFpMachinePersonFacts;
  machine: ItFpMachineFacts;
  scans: ItFpScanFacts;
  graceDays: number;
  now: Date;
  requireEnrollment?: boolean;
  quietDays?: number;
}): boolean => {
  if (input.verdict.kind !== 'leaver') return false;
  if (isTestEntry(input.person)) return false;
  if (leaverBlockers(input).length > 0) return false;
  if (!graceOver(input.verdict.employee.exit?.effectiveDate ?? null, input.graceDays, input.now)) return false;
  return input.requireEnrollment !== true || input.verdict.matchedBy === 'enrollment';
};
