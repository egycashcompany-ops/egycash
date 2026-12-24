// What a document on an approval chain keeps of it, and how it is written and read back, whichever
// module's document it is: a rung's entry with its two snapshots, the rounds that ended in a draft,
// the engine's subject, the trail once nothing waits, and the conditional writes of a decision and of
// a round's end. Administrative Affairs wrote it for the purchase request and the purchase order;
// Marketing's contracts and annexes are the third and the fourth.
//
// What stays with each module: the types it registers and the Unit it decides at, its refusals, who
// may not decide its documents, and how a round of its own may end.
//
// A folder of its own beside `platform/approvals`, the engine: a spec that replaces the engine's barrel
// still reaches these, and these reach what it put there.
import {
  type ApprovalEntryDto,
  type ApprovalOutcome,
  type ApprovalTrailDto,
  type LocalizedString,
} from '@ecms/contracts';
import { Schema, Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import { type BaseDocFields } from '../../shared/base/base.model';
import { BaseRepository } from '../../shared/base/base.repository';
import { type AuthContext, type ScopeSelector } from '../../shared/types';
import { readApprovalPin, type ApprovalSubject, type DecidedEntry, type Unit } from '../approvals';

// ── As the document stores it ───────────────────────────────────────────────

/**
 * One rung's fate in a round: the engine's entry, its decider's id stored as an ObjectId, plus the
 * two snapshots the engine does not keep — the rung's caption from the pin and the decider's name —
 * so an archived round, which the engine no longer reads, still names both.
 */
export interface ApprovalEntrySub {
  stepIndex: number;
  outcome: Exclude<ApprovalOutcome, 'pending'>;
  deciderUserId: Types.ObjectId | null;
  decidedAt: Date;
  comment: string | null;
  overriddenWith: string | null;
  stepLabel: LocalizedString | null;
  deciderName: string | null;
}

/** A round that ended with the document a draft again; `round` is its position plus one. */
export interface ApprovalRoundSub<Ending extends string = string> {
  round: number;
  endedBy: Ending;
  at: Date;
  steps: ApprovalEntrySub[];
}

export const approvalEntrySchema = new Schema<ApprovalEntrySub>(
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

/** The rounds of one kind of document, which names the ways its rounds may end. */
export const approvalRoundSchemaOf = (endings: readonly string[]): Schema<ApprovalRoundSub> =>
  new Schema<ApprovalRoundSub>(
    {
      round: { type: Number, required: true, min: 1 },
      endedBy: { type: String, required: true, enum: [...endings] },
      at: { type: Date, required: true },
      steps: { type: [approvalEntrySchema], required: true, default: [] },
    },
    { _id: false },
  );

// ── A decision, as it is appended ───────────────────────────────────────────

/**
 * The decider's name as the record keeps it beside their entry: the caller's display name at the
 * decision, Arabic first, as the engine names a decider.
 */
export const deciderNameOf = (ctx: AuthContext): string | null => {
  const name = ctx.identity?.displayName;
  if (name === undefined) return null;
  return name.ar.trim() || name.en.trim() || null;
};

/**
 * The engine's entries as the document stores them: the decider's id back as an ObjectId, and the
 * two snapshots the engine does not keep — the rung's caption from the pin, and the decider's name,
 * null on a rung nobody stood on.
 */
export const storedEntriesOf = (
  doc: { approvalChainShape: readonly { label?: LocalizedString | null | undefined }[] },
  decision: { entries: readonly DecidedEntry[] },
  deciderName: string | null,
): ApprovalEntrySub[] =>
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

export const toApprovalEntryDto = (entry: ApprovalEntrySub): ApprovalEntryDto => ({
  stepIndex: entry.stepIndex,
  outcome: entry.outcome,
  deciderUserId: entry.deciderUserId === null ? null : String(entry.deciderUserId),
  deciderName: entry.deciderName,
  decidedAt: entry.decidedAt.toISOString(),
  comment: entry.comment,
  overriddenWith: entry.overriddenWith,
  stepLabel: entry.stepLabel ?? null,
});

// ── As the engine reads it ──────────────────────────────────────────────────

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

// ── The conditional writes ──────────────────────────────────────────────────

// A decision's append and a round's archive are one conditional write, whose filter holds the version
// the act was judged at, the statuses that await a decision and the round as it was read. Each
// document's repository extends this, names its pending set, and words its own `set`: no status is
// named here. A session is optional: a decision that moves no other document opens no transaction.

/** What the chain's writes read and move of a document. */
export interface ApprovalHostDoc extends BaseDocFields {
  status: string;
  approvalSteps: ApprovalEntrySub[];
  approvalRounds: ApprovalRoundSub[];
}

/** What a decision or a return was judged on: the version read, and the round's entries then. */
export interface ChainRead {
  version: number;
  entries: number;
}

export abstract class ApprovalHostRepository<T extends ApprovalHostDoc> extends BaseRepository<T> {
  /** The statuses in which the document waits on its chain, from the contract's guard set. */
  protected abstract readonly awaitingDecision: readonly T['status'][];

  /**
   * A decision's append: the entries the engine returned, what the settling rung sets, and what the
   * document counts beside them (a request's cuts). Null when it matched nothing; the caller
   * re-reads to say why.
   */
  protected async appendToRound(
    id: string,
    read: ChainRead,
    change: {
      set: object;
      entries: readonly ApprovalEntrySub[];
      inc?: Record<string, number>;
      arrayFilters?: Record<string, unknown>[];
    },
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<T | null> {
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, updatedBy: new Types.ObjectId(by) },
        $push: { approvalSteps: { $each: [...change.entries] } },
        $inc: { ...change.inc, __v: 1 },
      } as UpdateQuery<T>,
      scope,
      change.arrayFilters ?? [],
      session,
    );
  }

  /**
   * A round's end: the round moved to `approvalRounds` and emptied, and what the service sets — the
   * draft status, the pin cleared, the stamp. Null when it matched nothing; the caller re-reads to
   * say why.
   */
  protected async archiveAndSet(
    id: string,
    read: ChainRead,
    change: { set: object; round: ApprovalRoundSub },
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<T | null> {
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, approvalSteps: [], updatedBy: new Types.ObjectId(by) },
        $push: { approvalRounds: change.round },
        $inc: { __v: 1 },
      } as UpdateQuery<T>,
      scope,
      [],
      session,
    );
  }

  /**
   * A write on a document waiting on its chain: its filter holds the version the act was judged at,
   * the pending set, and the round as it was read — no entry at the index the next one would take —
   * so a decision or a return that lands first makes this one miss, and two appends never both
   * land. The scope is the act's key's that found the document, so the filter reaches no row its
   * load could not.
   */
  private async chainWrite(
    id: string,
    read: ChainRead,
    change: UpdateQuery<T>,
    scope: ScopeSelector,
    arrayFilters: Record<string, unknown>[],
    session: ClientSession | undefined,
  ): Promise<T | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: read.version,
          status: { $in: [...this.awaitingDecision] },
          [`approvalSteps.${String(read.entries)}`]: { $exists: false },
        } as QueryFilter<T>),
        change,
        {
          returnDocument: 'after',
          session: session ?? null,
          ...(arrayFilters.length === 0 ? {} : { arrayFilters }),
        },
      )
      .lean<T>()
      .exec();
  }
}
