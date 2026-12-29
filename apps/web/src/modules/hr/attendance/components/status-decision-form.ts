// The status officer's dialog rules («تحديد الموقف», attendance-status-officers-design.md §4.5,
// §4.9), kept apart from the dialog because they are the part with a rule in it and the part a node
// test can reach (`regularization-form.ts` is the precedent).
//
// WHAT THE DIALOG SENDS. One outcome, and only the fields that outcome takes: times on «حاضر»
// alone, the replaced day on «بدل» alone, the leave type on «إجازة» alone. Never `source`: the
// server stamps an officer's decision itself. The body is checked here with the very schema the
// server validates it with, so the dialog cannot offer a Save the server would answer with a 400.
//
// THE DEPARTURE. The officer types two Cairo clock times. A departure at or before the arrival is
// on the NEXT day — a night shift ends the morning after — and no later than 12:00 that day, which
// is the bound the server holds this path to.
import {
  RecordStatusOfficerOutcomeSchema,
  STATUS_OFFICER_OUTCOMES,
  type Locale,
  type RecordStatusOfficerOutcome,
  type StatusOfficerDayDto,
  type StatusOfficerOutcome,
} from '@ecms/contracts';
import { errorMessage } from '../../../../shared/lib/errors';
import { leaveRuleWords } from '../../leave-management/lib/leave-refusal';
import { cairoInstant } from './cairo-instant';
import { addDays } from './period';

/** What the dialog holds while it is filled. */
export interface StatusDecisionForm {
  /** None at first: the officer chooses, the dialog never guesses. */
  outcome: StatusOfficerOutcome | null;
  /** `HH:mm`, the Cairo clock — «حاضر» only. */
  inTime: string;
  /** `HH:mm`, or empty for no departure — «حاضر» only. */
  outTime: string;
  /** `YYYY-MM-DD`, the day a «بدل» replaces. */
  substituteFor: string;
  leaveTypeId: string;
  reason: string;
}

/** The form the dialog opens on: nothing chosen, nothing typed. */
export const EMPTY_STATUS_DECISION_FORM: StatusDecisionForm = {
  outcome: null,
  inTime: '',
  outTime: '',
  substituteFor: '',
  leaveTypeId: '',
  reason: '',
};

/** The part of a listed day the rules read. */
export type StatusDecisionRow = Pick<StatusOfficerDayDto, 'employeeId' | 'date' | 'landsPendingHr'>;

/**
 * The outcomes a row offers, in the contracts' order. «إجازة» only inside the direct window (E-5):
 * on an older day the server refuses it, and HR or the employee files that leave on the leave form.
 */
export const outcomesFor = (
  row: Pick<StatusOfficerDayDto, 'landsPendingHr'>,
): readonly StatusOfficerOutcome[] =>
  row.landsPendingHr
    ? STATUS_OFFICER_OUTCOMES.filter((o) => o !== 'leave')
    : STATUS_OFFICER_OUTCOMES;

/**
 * What the dialog says of HR before anything is sent; null when the outcome takes effect at once. An
 * older day waits whatever the outcome; a «إجازة» recorded by the employee's manager waits on any day,
 * where a group's officer finishes it alone (reporting lines design, Q-RL-2).
 */
export const hrNoteOf = (
  outcome: StatusOfficerOutcome | null,
  row: Pick<StatusOfficerDayDto, 'landsPendingHr' | 'leaveNeedsHr'>,
): string | null => {
  if (row.landsPendingHr) return 'attendance.statusDecisions.oldDay';
  return outcome === 'leave' && row.leaveNeedsHr ? 'attendance.statusDecisions.leaveForHr' : null;
};

/** A field the dialog shows beside the reason, which every outcome needs. */
export type StatusDecisionField = 'inTime' | 'outTime' | 'substituteFor' | 'leaveTypeId';

const FIELDS: Record<StatusOfficerOutcome, readonly StatusDecisionField[]> = {
  present: ['inTime', 'outTime'],
  absent: [],
  rest: [],
  substitute: ['substituteFor'],
  mission: [],
  leave: ['leaveTypeId'],
  other: [],
};

/** The fields an outcome needs: the others decide the day rather than describe it. */
export const fieldsFor = (outcome: StatusOfficerOutcome | null): readonly StatusDecisionField[] =>
  outcome === null ? [] : FIELDS[outcome];

/** The latest Cairo clock a departure on the next day may read (§4.5). */
export const LATEST_NEXT_DAY_DEPARTURE = '12:00';

/**
 * The Cairo day a departure falls on: the work date, or the day after it when the departure is at
 * or before the arrival. `HH:mm` strings compare as the clock does.
 */
export const departureDay = (workDate: string, inTime: string, outTime: string): string =>
  outTime <= inTime ? addDays(workDate, 1) : workDate;

/** What stands between the form and Save, each said where the officer is looking. */
export type StatusDecisionProblem =
  | 'outcome'
  | 'inTime'
  | 'outTime'
  | 'outTooLate'
  | 'substituteFor'
  | 'substituteSameDay'
  | 'leaveType'
  | 'reason'
  /** Anything else the server's schema refuses — the row itself, which the officer cannot edit. */
  | 'invalid';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The body the server takes, from the form — only the fields of the chosen outcome. Null while no
 * outcome is chosen.
 */
export const outcomeBody = (
  form: StatusDecisionForm,
  row: StatusDecisionRow,
): RecordStatusOfficerOutcome | null => {
  const { outcome } = form;
  if (outcome === null) return null;
  const fields = fieldsFor(outcome);
  const departs = fields.includes('outTime') && form.outTime !== '';
  return {
    employeeId: row.employeeId,
    // 'YYYY-MM-DD' parses to UTC midnight, which IS the date-only convention everything in HR uses.
    workDate: new Date(row.date),
    outcome,
    ...(fields.includes('inTime') ? { inAt: cairoInstant(row.date, form.inTime) } : {}),
    ...(departs
      ? { outAt: cairoInstant(departureDay(row.date, form.inTime, form.outTime), form.outTime) }
      : {}),
    // A calendar day, like the work date: 'YYYY-MM-DD' at UTC midnight.
    ...(fields.includes('substituteFor') ? { substituteFor: new Date(form.substituteFor) } : {}),
    ...(fields.includes('leaveTypeId') ? { leaveTypeId: form.leaveTypeId } : {}),
    reason: form.reason.trim(),
  };
};

/** The server schema's refusal at a body field, as the dialog field it comes from. */
const PROBLEM_AT: Record<string, StatusDecisionProblem> = {
  outcome: 'outcome',
  inAt: 'inTime',
  // A departure at or before the arrival is already the next day, so only the noon bound remains.
  outAt: 'outTooLate',
  substituteFor: 'substituteFor',
  leaveTypeId: 'leaveType',
  reason: 'reason',
};

/**
 * Everything that keeps the form from being saved, in the order the dialog draws the fields; empty
 * when Save may be pressed. The checks that need a word of their own come first; the rest — the
 * reason's 3–500 characters among them — are the server schema's own.
 */
export const formProblems = (
  form: StatusDecisionForm,
  row: StatusDecisionRow,
): StatusDecisionProblem[] => {
  const found = new Set<StatusDecisionProblem>();
  const { outcome } = form;
  if (outcome === null || !outcomesFor(row).includes(outcome)) found.add('outcome');
  const fields = fieldsFor(outcome);
  if (fields.includes('inTime') && !TIME.test(form.inTime)) found.add('inTime');
  if (fields.includes('outTime') && form.outTime !== '') {
    if (!TIME.test(form.outTime)) found.add('outTime');
    else if (
      TIME.test(form.inTime) &&
      departureDay(row.date, form.inTime, form.outTime) !== row.date &&
      form.outTime > LATEST_NEXT_DAY_DEPARTURE
    ) {
      found.add('outTooLate');
    }
  }
  if (fields.includes('substituteFor')) {
    if (!DAY.test(form.substituteFor)) found.add('substituteFor');
    else if (form.substituteFor === row.date) found.add('substituteSameDay');
  }
  if (fields.includes('leaveTypeId') && form.leaveTypeId === '') found.add('leaveType');

  // With no outcome chosen there is no body yet; the schema is still asked about the reason.
  const body = outcomeBody(form, row) ?? {
    employeeId: row.employeeId,
    workDate: new Date(row.date),
    reason: form.reason.trim(),
  };
  const parsed = RecordStatusOfficerOutcomeSchema.safeParse(body);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const at = PROBLEM_AT[String(issue.path[0] ?? '')] ?? 'invalid';
      // The two words a «بدل» date can earn are told apart above; the schema's is the same refusal.
      if (at === 'substituteFor' && found.has('substituteSameDay')) continue;
      found.add(at);
    }
  }
  const order: readonly StatusDecisionProblem[] = [
    'outcome',
    'inTime',
    'outTime',
    'outTooLate',
    'substituteFor',
    'substituteSameDay',
    'leaveType',
    'reason',
    'invalid',
  ];
  return order.filter((problem) => found.has(problem));
};

/**
 * A refusal in the officer's words.
 *
 *  · A leave rule broken (`BUSINESS_RULE_VIOLATION`) names each rule in its details, worded as the
 *    leave form words them (`leaveRuleWords`).
 *  · Every other refusal — the officer's own codes among them, `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED`
 *    whose details are reasons rather than leave rules — through the shared `errorMessage`.
 */
export const refusalText = (error: unknown, locale: Locale): string =>
  leaveRuleWords(error, locale) ?? errorMessage(error, locale);
