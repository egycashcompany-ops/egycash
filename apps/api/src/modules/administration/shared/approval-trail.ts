// What a document on an approval chain stores of it, and what is read back (design §2.1, §5.2): a
// rung's entry with its two snapshots, the rounds a return archived, the entries a decision
// appends, the DTO a record sends, who hears of a document nobody can decide, and when its current
// wait began. Moved from the purchase request's files before a second document needed them (P4 plan
// §1.4 item 7). The engine itself is reached through `shared/approvals.ts` alone, and the writes are
// `shared/approval-host.repository.ts`'s.
import {
  type AdministrationApprovalEntryDto,
  type ApprovalLevel,
  type ApprovalOutcome,
  type LocalizedString,
} from '@ecms/contracts';
import { Schema, Types } from 'mongoose';
import { type AuthContext } from '../../../shared/types';
import { type ChainDecision } from './approvals';
import { cairoYmd } from './cairo-day';

// ── As the document stores it ───────────────────────────────────────────────

/**
 * One rung's fate in a round (design §2.1, `ApprovalEntry`): the engine's entry, its decider's id
 * stored as an ObjectId, plus the two snapshots the engine does not keep — the rung's caption from
 * the pin and the decider's name — so an archived round, which the engine no longer reads, still
 * names both.
 */
export interface AdministrationApprovalEntrySub {
  stepIndex: number;
  outcome: Exclude<ApprovalOutcome, 'pending'>;
  deciderUserId: Types.ObjectId | null;
  decidedAt: Date;
  comment: string | null;
  overriddenWith: string | null;
  stepLabel: LocalizedString | null;
  deciderName: string | null;
}

/** A round a return archived (design §5.2, Rounds); `round` is its position plus one. */
export interface AdministrationApprovalRoundSub {
  round: number;
  endedBy: 'returned';
  at: Date;
  steps: AdministrationApprovalEntrySub[];
}

export const approvalEntrySchema = new Schema<AdministrationApprovalEntrySub>(
  {
    stepIndex: { type: Number, required: true },
    outcome: { type: String, required: true },
    deciderUserId: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, required: true },
    comment: { type: String, default: null },
    overriddenWith: { type: String, default: null },
    stepLabel: { ar: { type: String }, en: { type: String } },
    deciderName: { type: String, default: null },
  },
  { _id: false },
);

export const approvalRoundSchema = new Schema<AdministrationApprovalRoundSub>(
  {
    round: { type: Number, required: true, min: 1 },
    endedBy: { type: String, required: true, enum: ['returned'] },
    at: { type: Date, required: true },
    steps: { type: [approvalEntrySchema], required: true, default: [] },
  },
  { _id: false },
);

// ── A decision, as it is appended ───────────────────────────────────────────

/**
 * The decider's name as the record keeps it beside their entry (design §2.1, `ApprovalEntry`): the
 * caller's display name at the decision, Arabic first (D-22), as the engine names a decider.
 */
export const deciderNameOf = (ctx: AuthContext): string | null => {
  const name = ctx.identity?.displayName;
  if (name === undefined) return null;
  return name.ar.trim() || name.en.trim() || null;
};

/**
 * The engine's entries as the document stores them (P2 plan §8.3 step 6): the decider's id back as
 * an ObjectId, and the two snapshots the engine does not keep — the rung's caption from the pin,
 * and the decider's name, null on a rung nobody stood on.
 */
export const storedEntriesOf = (
  doc: { approvalChainShape: readonly { label?: LocalizedString | null | undefined }[] },
  decision: Pick<ChainDecision, 'entries'>,
  deciderName: string | null,
): AdministrationApprovalEntrySub[] =>
  decision.entries.map((entry) => {
    const label = doc.approvalChainShape[entry.stepIndex]?.label;
    return {
      stepIndex: entry.stepIndex,
      outcome: entry.outcome,
      deciderUserId: entry.deciderUserId === null ? null : new Types.ObjectId(entry.deciderUserId),
      decidedAt: entry.decidedAt,
      comment: entry.comment,
      overriddenWith: entry.overriddenWith,
      stepLabel: label === null || label === undefined ? null : { ar: label.ar, en: label.en },
      deciderName: entry.deciderUserId === null ? null : deciderName,
    };
  });

// ── As a record sends it ────────────────────────────────────────────────────

export const toApprovalEntryDto = (
  entry: AdministrationApprovalEntrySub,
): AdministrationApprovalEntryDto => ({
  stepIndex: entry.stepIndex,
  outcome: entry.outcome,
  deciderUserId: entry.deciderUserId === null ? null : String(entry.deciderUserId),
  deciderName: entry.deciderName,
  decidedAt: entry.decidedAt.toISOString(),
  comment: entry.comment,
  overriddenWith: entry.overriddenWith,
  stepLabel: entry.stepLabel ?? null,
});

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
 */
export const stuckAudienceOf = (document: {
  branchId: unknown;
  chain: readonly { level: ApprovalLevel }[];
  firstUnsettled: number;
}): StuckAudience =>
  document.chain
    .slice(document.firstUnsettled)
    .every((rung) => rung.level === 'unit' || rung.level === 'branch')
    ? { scope: 'branch', branchId: String(document.branchId) }
    : { scope: 'organization' };

// ── How long it has waited (P2 plan §11.2) ──────────────────────────────────

/** What a sweep reads of a document to tell when its current wait began. */
export interface WaitFacts {
  submittedAt: Date | null;
  approvalSteps: readonly Pick<AdministrationApprovalEntrySub, 'decidedAt'>[];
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
