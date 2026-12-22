// An RFQ's pure rules (P3 plan §4.2, §4.4): whether its creator has a place to draft it from, what
// its lines may cite, which items and suppliers a draft may name, and what its record offers each
// reader. No database and no clock: the service reads the facts — the caller's placement, the
// purchase-request lines the sources name, the items, the suppliers, the caller's grants — and
// these decide.
import {
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationRfqActionReason,
  type AdministrationRfqSourceProblem,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import type { PlacementProblem } from '../../people/index';
import { availableActions } from '../../shared/lifecycle';
import type { SourceableLine } from '../purchase-requests/index';
import { RFQ_ACTS, RFQ_ACT_KEYS } from './rfq-lifecycle';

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

/** One source as a line sends it, beside the purchase-request line it names, or null for none. */
export interface SourceFacts {
  /** The purchase request and its line, as the database spells them: what cites a line twice. */
  key: string;
  qty: number;
  found: SourceableLine | null;
}

/**
 * Why the lines a draft sends are refused (P3 plan §4.4), or null: 422
 * `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed rule, every one at once. A source is
 * judged first by itself — a line the caller reaches and may buy, then no more of it than is still
 * to buy — and a line cited a second time anywhere in the RFQ is named once, at its second place.
 * A line's sources must share one item, asked only of those that were found.
 */
export const sourcesRefusal = (lines: readonly (readonly SourceFacts[])[]): AppError | null => {
  // Typed by the contract's vocabulary, so a code the web cannot read does not compile.
  const details: { field: string; code: AdministrationRfqSourceProblem }[] = [];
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
  if (details.length === 0) return null;
  const message = 'an RFQ line asks for one item, from lines that are still to buy';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ ...detail, message })),
  });
};

/**
 * 422 `ADMINISTRATION_REFERENCE_INACTIVE` for the retired items and suppliers a draft names, or
 * null, each by its index in the body: the lines whose sources name a retired item, then the
 * suppliers. A list the body sends is judged whole, kept entries included — a retired supplier is
 * asked for no price, so the officer drops it — and a list left out is not judged here: the issue
 * reads both again.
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

const OUT_OF_REACH: AdministrationRfqActionReason = 'outOfReach';

/**
 * What the record offers this reader now (P3 plan §4.4): each act its status allows and whose key
 * they hold, disabled with `outOfReach` when that key does not write to the RFQ's branch — a
 * department-scoped grant reads its branch's RFQs and changes none.
 */
export const rfqActions = (facts: {
  status: AdministrationRfqStatus;
  holds: (key: string) => boolean;
  reaches: (key: string) => boolean;
}): AdministrationAvailableActionDto[] =>
  availableActions(RFQ_ACTS, facts.status, (act) => {
    const key = RFQ_ACT_KEYS[act];
    if (!facts.holds(key)) return null;
    const enabled = facts.reaches(key);
    return { permission: key, enabled, reason: enabled ? null : OUT_OF_REACH };
  });
