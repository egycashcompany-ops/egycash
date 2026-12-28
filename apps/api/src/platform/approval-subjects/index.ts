// A stored document as the approval engine reads it, and what is read of the engine's answer: its
// subject, who may still decide it, and its trail once nothing waits. Whichever module's it is; what the
// document keeps is `platform/approval-hosts`, apart from this so that a model does not load the engine.
import { type ApprovalTrailDto } from '@ecms/contracts';
import { readApprovalPin, type ApprovalSubject, type DecidedEntry, type Unit } from '../approvals';
import { type ApprovalEntrySub } from '../approval-hosts';

/** One entry as the engine needs it: its six facts, without the document's two snapshots. */
export type StoredApprovalEntry = Omit<ApprovalEntrySub, 'stepLabel' | 'deciderName'>;

/**
 * The stored entries as the engine reads them: its six fields and nothing else, the decider's id a
 * string. Passed raw, the engine would look up the deciders' names by an ObjectId and find none.
 */
export const decidedEntriesOf = (entries: readonly StoredApprovalEntry[]): DecidedEntry[] =>
  entries.map((entry) => ({
    stepIndex: entry.stepIndex,
    outcome: entry.outcome,
    deciderUserId: entry.deciderUserId === null ? null : String(entry.deciderUserId),
    decidedAt: entry.decidedAt,
    comment: entry.comment,
    overriddenWith: entry.overriddenWith,
  }));

/** What a document on a chain keeps of it: its current round, and the pin it was submitted on. */
export type ApprovalHost = Parameters<typeof readApprovalPin>[0] & {
  approvalSteps: readonly StoredApprovalEntry[];
};

/**
 * The engine's subject for one document — the one helper every call that hands the engine a subject
 * goes through, so a document is never decided on rungs its own trail does not show (leave's
 * `subjectOf`). A document always pins at submission, so its pin is null only before: the
 * submission itself, whose pin is stored by its own write, puts `pinOf`'s over it.
 */
export const approvalSubjectOf = (
  requestType: string,
  unit: Unit,
  doc: ApprovalHost,
): ApprovalSubject => ({
  requestType,
  unit,
  decisions: decidedEntriesOf(doc.approvalSteps),
  pin: readApprovalPin(doc),
});

/**
 * The live rung's eligible approvers: its holders as the engine names them, less those the
 * document's own rules bar and anybody who decided another rung of the current round, in the
 * engine's order and each once.
 */
export const eligibleAmong = (
  holders: readonly string[],
  decisions: readonly DecidedEntry[],
  barred: readonly string[],
): string[] => {
  const excluded = new Set([
    ...barred,
    ...decisions.flatMap((entry) => (entry.deciderUserId === null ? [] : [entry.deciderUserId])),
  ]);
  return [...new Set(holders)].filter((id) => !excluded.has(id));
};

/**
 * The trail of a document that no longer waits on its chain — approved, rejected or cancelled: the
 * rungs as decided, and nothing offered. The engine reads the chain alone, so a cancelled
 * document's chain still reads pending or unstaffed to it, and the panel would mark a rung "waiting
 * here" and offer its holders a decision.
 */
export const settledTrail = (trail: ApprovalTrailDto): ApprovalTrailDto => ({
  ...trail,
  currentStep: null,
  viewerMayDecide: false,
  viewerStep: null,
  viewerCovers: [],
  viewerMayOverride: false,
});

/**
 * The first rung the current round has not settled: one past the highest rung its entries name, as
 * the engine counts progress — a decision appends its own rung and every rung it passed below it,
 * so the entries are contiguous from rung 0.
 */
export const firstUnsettledRung = (entries: readonly { stepIndex: number }[]): number =>
  entries.reduce((max, entry) => Math.max(max, entry.stepIndex + 1), 0);
