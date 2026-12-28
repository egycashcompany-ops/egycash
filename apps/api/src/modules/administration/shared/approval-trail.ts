// What a document on an approval chain stores of it, and what is read back (design §2.1, §5.2): a
// rung's entry with its two snapshots, the rounds a return archived, the entries a decision
// appends, the DTO a record sends, the approvals a paper names, who hears of a document nobody can
// decide, and when its current wait began. Moved from the purchase request's files before a second
// document needed them (P4 plan §1.4 item 7), and what is any module's from here to
// `platform/approval-hosts` before Marketing's contracts needed it. The engine itself is reached through
// `shared/approvals.ts` alone, and the writes are `shared/approval-host.ts`'s.
import {
  type AdministrationPurchaseOrderPaperApprovalDto,
  type ApprovalLevel,
} from '@ecms/contracts';
import {
  approvalRoundSchemaOf,
  type ApprovalEntrySub,
  type ApprovalRoundSub,
} from '../../../platform/approval-hosts';
import { cairoYmd } from './cairo-day';

// ── As the document stores it ───────────────────────────────────────────────

export {
  approvalEntrySchema,
  deciderNameOf,
  storedEntriesOf,
  toApprovalEntryDto,
  type ApprovalEntrySub as AdministrationApprovalEntrySub,
} from '../../../platform/approval-hosts';

/** A round a return archived (design §5.2, Rounds), the one way a round of this module ends. */
export type AdministrationApprovalRoundSub = ApprovalRoundSub<'returned'>;
export const approvalRoundSchema = approvalRoundSchemaOf(['returned']);

// ── As a paper prints it ────────────────────────────────────────────────────

/** The current round's approvals as a document's paper names them, in the chain's order. */
export const approvalsOnPaper = (
  steps: readonly Pick<ApprovalEntrySub, 'outcome' | 'stepLabel' | 'deciderName' | 'decidedAt'>[],
): AdministrationPurchaseOrderPaperApprovalDto[] =>
  // A rung nobody stood on, or that a higher one answered for, has no decider to name.
  steps.flatMap(({ outcome, stepLabel, deciderName, decidedAt }) =>
    outcome === 'approved'
      ? [{ stepLabel: stepLabel ?? null, deciderName, decidedAt: decidedAt.toISOString() }]
      : [],
  );

// ── Nobody to decide it (PRQ-2 (b); P2 plan §8.6, §11.1) ────────────────────

/** Where the stuck notice's readers are looked for: the document's branch, or the organization. */
export type StuckAudience = { scope: 'branch'; branchId: string } | { scope: 'organization' };

/**
 * Who hears of a document nobody can decide (PRQ-2 (b), the owner's answer of 2026-11-25): the
 * `approval.override` holders who reach every rung left, from the round's first unsettled rung to
 * the last pinned one. An override reaches a rung by its level (ADR-041 decision 6): held over a
 * branch it reaches that branch's `unit` and `branch` rungs, and a `department` or `organization`
 * rung needs the organization — a company department spans branches, which no branch audience
 * addresses. So the branch audience, which counts the organization's holders too, when every rung
 * left is a `unit` or `branch` rung, else the organization's. The daily sweep counts the same way
 * (P2.7), since it acts for nobody and cannot ask the trail where a document stopped.
 *
 * A `unit` rung of a document that names no department (`departmentId` null) is the organization's too:
 * no override held over less reaches it (`platform/approvals/override-reach.ts`). Only a stock
 * adjustment may name none, as its store may, so only its notice hands the field in (P5.11a).
 * An empty one below a live `branch` rung makes the readers the organization's too, though who holds
 * the override over the branch could decide there: the limit the P2 plan accepts (§1.2, item 24).
 */
export const stuckAudienceOf = (document: {
  branchId: unknown;
  departmentId?: unknown;
  chain: readonly { level: ApprovalLevel }[];
  firstUnsettled: number;
}): StuckAudience =>
  document.chain
    .slice(document.firstUnsettled)
    .every(
      ({ level }) => level === 'branch' || (level === 'unit' && document.departmentId !== null),
    )
    ? { scope: 'branch', branchId: String(document.branchId) }
    : { scope: 'organization' };

// ── How long it has waited (P2 plan §11.2) ──────────────────────────────────

/** What a sweep reads of a document to tell when its current wait began. */
export interface WaitFacts {
  submittedAt: Date | null;
  approvalSteps: readonly Pick<ApprovalEntrySub, 'decidedAt'>[];
}

/**
 * When the document began waiting on the rung it waits on now: its latest decision of the current
 * round, else its submission (P2 plan §11.2). Null for a document with neither on record.
 */
export const waitBeganAt = (doc: WaitFacts): Date | null =>
  doc.approvalSteps.reduce<Date | null>(
    (latest, entry) => (latest === null || entry.decidedAt > latest ? entry.decidedAt : latest),
    doc.submittedAt,
  );

/**
 * Whether the document's approvers are reminded on the Cairo day `today` ('YYYY-MM-DD'): only when
 * its wait began on an earlier Cairo date — a document submitted or moved on today is not reminded
 * of today, its awaiting-decision notice being that day's word.
 */
export const remindsOn = (doc: WaitFacts, today: string): boolean => {
  const began = waitBeganAt(doc);
  return began !== null && cairoYmd(began) < today;
};
