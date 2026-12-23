// An RFQ's pure rules (P3 plan §4.2, §4.4): whether its creator has a place to draft it from, what
// its lines may cite, which items and suppliers a draft may name, what its issue still lacks, when
// its bidding may close, which offers may be awarded and what an award stores, when its cancel needs
// a reason, which paper prints, and what its record offers each reader. No database and no clock:
// the service reads the facts — the caller's placement, the purchase-request lines the sources name,
// the items, the suppliers, the offers compared, the policy, the caller's grants, the instant of the
// act — and these decide.
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  ErrorCodes,
  QUOTATION_EDITABLE,
  sumMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationRfqAction,
  type AdministrationRfqActionReason,
  type AdministrationRfqAwardProblem,
  type AdministrationRfqCloseProblem,
  type AdministrationRfqIssueProblem,
  type AdministrationRfqPrintProblem,
  type AdministrationRfqSourceProblem,
  type AdministrationRfqStatus,
  type AwardAdministrationRfq,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import type { PlacementProblem } from '../../people/index';
import { availableActions, findTransition } from '../../shared/lifecycle';
import type { SourceableLine } from '../purchase-requests/index';
import { INVALIDITIES, type RfqComparison } from './rfq-comparison';
import { RFQ_ACTS, RFQ_ACT_KEYS, RFQ_TRANSITIONS } from './rfq-lifecycle';
import type { AdministrationRfqAwardSub, AdministrationRfqDoc } from './rfq.model';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the RFQ's status — a draft's
 * edit once it is cancelled. Ranked above a stale version (design §5.15): a retry with a fresh
 * version cannot help.
 */
export const invalidTransition = (status: AdministrationRfqStatus): AppError => {
  const message = `an RFQ in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/**
 * Why the caller may not draft an RFQ (P3 plan §4.2): it belongs to the branch its creator works in,
 * so what their placement lacks refuses it, under the codes a purchase request's create answers
 * with.
 */
export const creatorRefusal = (problem: PlacementProblem): AppError => {
  const message = 'an RFQ is drafted by a current employee placed in an open department';
  const details = [{ field: 'requester', code: problem, message }];
  return problem === 'exited'
    ? new AppError(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, 422, message, { details })
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });
};

/** One failed rule, typed by the contract's vocabulary: a code the web cannot read does not compile. */
interface Problem<C extends string> {
  field: string;
  code: C;
}

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed rule. */
const blocked = (message: string, problems: readonly Problem<string>[]): AppError =>
  new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: problems.map((problem) => ({ ...problem, message })),
  });

/** One source as a line holds it, beside the purchase-request line it names, or null for none. */
export interface SourceFacts {
  /** The purchase request and its line, as the database spells them: what cites a line twice. */
  key: string;
  qty: number;
  found: SourceableLine | null;
}

/**
 * What is wrong with an RFQ's lines (P3 plan §4.4), one problem per failed rule. A source is judged
 * first by itself — a line the caller reaches and may buy, then no more of it than is still to buy —
 * and a line cited a second time anywhere in the RFQ is named once, at its second place. A line's
 * sources must share one item, asked only of those that were found.
 */
const sourceProblems = (
  lines: readonly (readonly SourceFacts[])[],
): Problem<AdministrationRfqSourceProblem>[] => {
  const details: Problem<AdministrationRfqSourceProblem>[] = [];
  const cited = new Set<string>();
  lines.forEach((sources, i) => {
    const line = `lines.${String(i)}.sources`;
    sources.forEach((source, j) => {
      const field = `${line}.${String(j)}`;
      if (cited.has(source.key)) {
        details.push({ field, code: 'duplicateSource' });
        return;
      }
      cited.add(source.key);
      if (source.found === null || !source.found.sourceable) {
        details.push({ field, code: 'notSourceable' });
      } else if (source.qty > source.found.sourceableQty) {
        details.push({ field: `${field}.qty`, code: 'qtyTooLarge' });
      }
    });
    const items = sources.flatMap(({ found }) => (found === null ? [] : [found.itemId]));
    if (new Set(items).size > 1) details.push({ field: line, code: 'mixedItems' });
  });
  return details;
};

/** Why the lines a draft sends are refused, or null: every failed rule at once. */
export const sourcesRefusal = (lines: readonly (readonly SourceFacts[])[]): AppError | null => {
  const problems = sourceProblems(lines);
  if (problems.length === 0) return null;
  return blocked('an RFQ line asks for one item, from lines that are still to buy', problems);
};

/** Whether the response time has come: offers are due by it, and bidding may close from it. */
export const biddingDue = (rfq: { responseDueAt: Date | null }, at: Date): boolean =>
  rfq.responseDueAt !== null && rfq.responseDueAt.getTime() <= at.getTime();

/**
 * Why a draft may not be issued at `at` (P3 plan §4.4), or null: what it still lacks — a line, a
 * supplier, a subject, a response time to come — and what is wrong with its sources as they are
 * now, all in one answer, so the officer mends it once.
 */
export const issueRefusal = (
  draft: {
    lines: readonly (readonly SourceFacts[])[];
    supplierCount: number;
    subject: string | null;
    responseDueAt: Date | null;
  },
  at: Date,
): AppError | null => {
  const lacks: Problem<AdministrationRfqIssueProblem>[] = [];
  if (draft.lines.length === 0) lacks.push({ field: 'lines', code: 'noLines' });
  if (draft.supplierCount === 0) lacks.push({ field: 'supplierIds', code: 'noSuppliers' });
  if (draft.subject === null) lacks.push({ field: 'subject', code: 'missing' });
  if (draft.responseDueAt === null) lacks.push({ field: 'responseDueAt', code: 'missing' });
  else if (biddingDue(draft, at)) lacks.push({ field: 'responseDueAt', code: 'notFuture' });
  const problems = [...lacks, ...sourceProblems(draft.lines)];
  if (problems.length === 0) return null;
  return blocked(
    'an RFQ is issued with its subject, a response time to come, its suppliers and lines still to buy',
    problems,
  );
};

/** Why bidding may not close at `at`, or null: the suppliers were given until the response time. */
export const closeRefusal = (rfq: { responseDueAt: Date | null }, at: Date): AppError | null => {
  if (biddingDue(rfq, at)) return null;
  const problem: Problem<AdministrationRfqCloseProblem> = {
    field: 'responseDueAt',
    code: 'notReached',
  };
  return blocked('bidding closes once the response time has come', [problem]);
};

/** The policy's bands as they are stored: ascending, the last one open. */
type QuotationBands = readonly { upToMinor: number | null; minimumQuotations: number }[];

/** The minimum of the first band that reaches `totalMinor`, its limit included (OD-23 A). */
export const minimumFor = (bands: QuotationBands, totalMinor: number): number => {
  const band = bands.find(({ upToMinor }) => upToMinor === null || totalMinor <= upToMinor);
  if (band === undefined) throw new Error('the procurement policy has no open band');
  return band.minimumQuotations;
};

/** What an award writes on its RFQ beside its stamps (P3 plan §6.1): what it chose and why. */
export type RfqAward = Required<
  Pick<
    AdministrationRfqDoc,
    | 'awards'
    | 'awardedTotalMinor'
    | 'currency'
    | 'requiredQuotations'
    | 'validQuotationIds'
    | 'invalidQuotations'
    | 'shortfallReason'
  >
>;

/**
 * The award rules (P3 plan §7.5): why these choices are refused, every failed rule at once, or what
 * the award stores. A choice is judged by its line — one of the RFQ's, chosen once, whose sources may
 * all still be bought — and by its quotation, which must be in hand, offer that line and be valid. A
 * choice other than the line's lowest offer gives its justification; an expired offer is in no
 * ranking, so its expiry alone is said. The minimum is judged at the total of the chosen offers, so
 * only once each choice names one. A reason given where none is needed is kept as it was given.
 */
export const judgeAward = (
  input: AwardAdministrationRfq,
  facts: {
    comparison: RfqComparison;
    /** The RFQ's lines' sources as they are now, in the lines' order. */
    sources: readonly (readonly SourceFacts[])[];
    bands: QuotationBands;
  },
): { refusal: AppError; award: null } | { refusal: null; award: RfqAward } => {
  const problems: Problem<AdministrationRfqAwardProblem>[] = [];
  const chosen: { award: AdministrationRfqAwardSub; lineTotalMinor: number }[] = [];
  const { lines, quotations } = facts.comparison;
  if (input.selections.length === 0) problems.push({ field: 'selections', code: 'empty' });

  const taken = new Set<number>();
  input.selections.forEach(({ lineId, quotationId, justification }, i) => {
    const refuse = (field: string, code: AdministrationRfqAwardProblem): void => {
      problems.push({ field: `selections.${String(i)}.${field}`, code });
    };
    const at = lines.findIndex(({ line }) => line._id.equals(lineId));
    const repeated = taken.has(at);
    if (at === -1) refuse('lineId', 'unknownLine');
    else if (repeated) refuse('lineId', 'duplicateLine');
    else if (facts.sources[at]?.some(({ found }) => found?.sourceable !== true)) {
      refuse('lineId', 'notSourceable');
    }
    taken.add(at);

    const by = quotations.find(({ quotation }) => quotation._id.equals(quotationId));
    if (by === undefined || !QUOTATION_EDITABLE[by.quotation.status]) {
      refuse('quotationId', 'notReceived');
      return;
    }
    for (const code of INVALIDITIES) if (by[code]) refuse('quotationId', code);
    const line = lines[at];
    if (line === undefined || repeated) return;
    const offered = line.offers.find((one) => one.by === by);
    if (offered === undefined) {
      refuse('quotationId', 'noOffer');
      return;
    }
    if (!offered.lowest && !by.expired && justification === undefined) {
      refuse('justification', 'required');
    }
    chosen.push({
      award: {
        rfqLineId: line.line._id,
        quotationId: by.quotation._id,
        quotationLineId: offered.offer._id,
        supplierId: by.quotation.supplierId,
        justification: justification ?? null,
      },
      lineTotalMinor: offered.offer.lineTotalMinor,
    });
  });

  const valid = quotations.filter((one) => one.valid === true);
  const awardedTotalMinor = sumMinorUnits(chosen.map(({ lineTotalMinor }) => lineTotalMinor));
  const requiredQuotations = minimumFor(facts.bands, awardedTotalMinor);
  const whole = chosen.length > 0 && chosen.length === input.selections.length;
  if (whole && valid.length < requiredQuotations && input.shortfallReason === undefined) {
    problems.push({ field: 'shortfallReason', code: 'required' });
  }
  if (problems.length > 0) {
    const message =
      'an award chooses valid offers for lines still to buy, with a reason where one is needed';
    return { refusal: blocked(message, problems), award: null };
  }
  return {
    refusal: null,
    award: {
      awards: chosen.map(({ award }) => award),
      awardedTotalMinor,
      currency: ADMINISTRATION_QUOTATION_CURRENCY,
      requiredQuotations,
      validQuotationIds: valid.map(({ quotation }) => quotation._id),
      invalidQuotations: quotations
        .filter((one) => one.valid === false)
        .map((one) => ({
          quotationId: one.quotation._id,
          reasons: INVALIDITIES.filter((code) => one[code]),
        })),
      shortfallReason: input.shortfallReason ?? null,
    },
  };
};

/**
 * 422 `ADMINISTRATION_REASON_REQUIRED`, `reason` · `required`, or null: a cancel gives its reason
 * where its row of the table asks one (RF6, RF7), and a draft's needs none.
 */
export const cancelReasonRefusal = (
  status: AdministrationRfqStatus,
  reason: string | undefined,
): AppError | null => {
  const row = findTransition(RFQ_TRANSITIONS, status, 'cancelled');
  if (row?.requiresReason !== true || reason !== undefined) return null;
  const message = 'an RFQ its suppliers were sent is cancelled with its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'reason', code: 'required', message }],
  });
};

/** Why a paper does not print: the RFQ does not have it now, or the supplier was not invited. */
export const printRefusal = (code: AdministrationRfqPrintProblem): AppError =>
  code === 'notAvailable'
    ? blocked('the RFQ does not have this paper now', [{ field: 'kind', code }])
    : blocked('the request prints for a supplier the RFQ invites', [{ field: 'supplierId', code }]);

/**
 * 422 `ADMINISTRATION_REFERENCE_INACTIVE` for the retired items and suppliers a draft names, or
 * null, each by its index in the body: the lines whose sources name a retired item, then the
 * suppliers. A list the body sends is judged whole, kept entries included — a retired supplier is
 * asked for no price, so the officer drops it — and a list left out is not. The issue judges both,
 * each entry by its place in the RFQ.
 */
export const inactiveReferencesRefusal = (retired: {
  lines: readonly number[];
  suppliers: readonly number[];
}): AppError | null => {
  const fields = [
    ...retired.lines.map((i) => `lines.${String(i)}.itemId`),
    ...retired.suppliers.map((i) => `supplierIds.${String(i)}`),
  ];
  if (fields.length === 0) return null;
  const message = 'an RFQ names no retired item and no retired supplier';
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: fields.map((field) => ({ field, code: 'inactive', message })),
  });
};

/**
 * What the record offers this reader now (P3 plan §4.4): each act its status allows and whose key
 * they hold, disabled with `outOfReach` when that key does not write to the RFQ's branch — a
 * department-scoped grant reads its branch's RFQs and changes none — and the close of bidding with
 * `beforeDue` until the response time.
 */
export const rfqActions = (facts: {
  status: AdministrationRfqStatus;
  /** Whether the response time has come (`biddingDue`). */
  due: boolean;
  holds: (key: string) => boolean;
  reaches: (key: string) => boolean;
}): AdministrationAvailableActionDto[] => {
  const disabledBy = (act: AdministrationRfqAction): AdministrationRfqActionReason | null => {
    if (!facts.reaches(RFQ_ACT_KEYS[act])) return 'outOfReach';
    return act === 'closeBidding' && !facts.due ? 'beforeDue' : null;
  };
  return availableActions(RFQ_ACTS, facts.status, (act) => {
    const key = RFQ_ACT_KEYS[act];
    if (!facts.holds(key)) return null;
    const reason = disabledBy(act);
    return { permission: key, enabled: reason === null, reason };
  });
};
