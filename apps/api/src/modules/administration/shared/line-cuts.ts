// The lines of a document that asks for goods (design §5.4, §5.8; P6 plan §1.3 item 1): a purchase
// request's, which orders serve, and a material request's, which issues do. Each line carries what was
// asked, what was cancelled of it, and one counter of what was served, which each document names for
// itself. Here are the rules that read no more than that: an approver's cuts and their fold at a return
// (OD-17 (ii), OD-39 A; PRQ-1), what is left of a line and the cancel of it (OD-28 A), how far a request
// has come, and whether anything of it is left. Moved here from the purchase request before a second
// document needed them. PURE, and shared, so it imports no feature.
import {
  ErrorCodes,
  type AdministrationRequestCutProblem,
  type AdministrationRequestRemainderProblem,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** What every line of a request counts: what was asked, and what was cancelled of it. */
export interface RequestLineCounters {
  qty: number;
  cancelledQty: number;
}

/** A line as a cut reads it: its id and its counters. */
export interface RequestLine extends RequestLineCounters {
  _id: unknown;
}

/** One cut as the body sends it: a line's id, and the amount it removes (OD-17 (ii)). */
export interface Cut {
  lineId: string;
  qty: number;
}

/** What was served of a line: ordered of a purchase request's, issued of a material request's. */
export type ServedOf<L> = (line: L) => number;

/** What a line still asks for, once what was cut or cancelled of it is taken off. */
export const openQty = (line: RequestLineCounters): number => line.qty - line.cancelledQty;

/** What is left to serve of a line: what it still asks for, less what was served. */
export const leftOf = <L extends RequestLineCounters>(line: L, servedOf: ServedOf<L>): number =>
  openQty(line) - servedOf(line);

/** Whether nothing is left to serve of any line: each is served, or cancelled, in full. */
export const nothingLeft = <L extends RequestLineCounters>(
  lines: readonly L[],
  servedOf: ServedOf<L>,
): boolean => lines.every((line) => servedOf(line) >= openQty(line));

/**
 * How far a request has come (design §5.12), against qty − cancelled: nothing served, every line served
 * up to its open quantity, or between. A request with no line, or whose lines are all cut to nothing and
 * unserved, reads `none`.
 */
export const progressOf = <L extends RequestLineCounters>(
  lines: readonly L[],
  servedOf: ServedOf<L>,
): 'none' | 'some' | 'all' => {
  if (lines.reduce((sum, line) => sum + servedOf(line), 0) === 0) return 'none';
  return nothingLeft(lines, servedOf) ? 'all' : 'some';
};

// ── A decision's cuts (P2 plan §7.2, §7.3) ──────────────────────────────────

/** The lines as the cuts leave them: each cut added to its line's `cancelledQty`. */
export const linesAfterCuts = <L extends RequestLine>(
  lines: readonly L[],
  cuts: readonly Cut[],
): L[] => {
  const cutOf = new Map(cuts.map((cut) => [cut.lineId.toLowerCase(), cut.qty]));
  return lines.map((line) => {
    const cut = cutOf.get(String(line._id)) ?? 0;
    return cut === 0 ? line : { ...line, cancelledQty: line.cancelledQty + cut };
  });
};

/**
 * Why an approver's cuts are refused (P2 plan §7.3), or null: 422
 * `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed cut — `cuts.<i>.lineId` ·
 * `unknownLine`, a line the request does not have; `cuts.<i>.qty` · `cutTooLarge`, more than the
 * line's open quantity, so a cut only lowers a line — and, once every cut names a line it may
 * lower, `cuts` · `nothingLeft` when no line would keep any open quantity: such a request could
 * never be served, and would wait approved for ever, so the approver rejects it instead. The
 * contract has already bounded each amount, the list, and one cut per line.
 */
export const cutsRefusal = (
  lines: readonly RequestLine[],
  cuts: readonly Cut[],
): AppError | null => {
  if (cuts.length === 0) return null;
  const byId = new Map(lines.map((line) => [String(line._id), line]));
  const details: { field: string; code: AdministrationRequestCutProblem }[] = [];
  cuts.forEach((cut, i) => {
    const line = byId.get(cut.lineId.toLowerCase());
    if (line === undefined) {
      details.push({ field: `cuts.${String(i)}.lineId`, code: 'unknownLine' });
    } else if (cut.qty > openQty(line)) {
      details.push({ field: `cuts.${String(i)}.qty`, code: 'cutTooLarge' });
    }
  });
  if (details.length === 0 && linesAfterCuts(lines, cuts).every((line) => openQty(line) === 0)) {
    details.push({ field: 'cuts', code: 'nothingLeft' });
  }
  if (details.length === 0) return null;
  const message = 'an approver lowers a line by no more than it still asks for';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ ...detail, message })),
  });
};

/** A line a return folded (design §10.2): its item's code, its quantity before and after. */
export interface FoldedLine {
  itemCode: string;
  from: number;
  to: number;
}

/**
 * A returned draft's lines (PRQ-1, option 1; P2 plan §7.3): each line's quantity becomes what the
 * approvers left of it and its cut 0, and a line cut to nothing is removed — a draft line asks for
 * 1 or more (design §2.1, Quantities), and `nothingLeft` has kept at least one. The requester
 * starts from what the approvers accepted, and asks for more only by raising a quantity on
 * purpose, which the whole chain then decides again. `folded` names each line that had a cut, `to`
 * 0 for one removed, for the return's audit row.
 */
export const foldCuts = <L extends RequestLineCounters & { itemCode: string }>(
  lines: readonly L[],
): { lines: L[]; folded: FoldedLine[] } => ({
  lines: lines.flatMap((line) =>
    line.cancelledQty === 0
      ? [line]
      : openQty(line) === 0
        ? []
        : [{ ...line, qty: openQty(line), cancelledQty: 0 }],
  ),
  folded: lines
    .filter((line) => line.cancelledQty > 0)
    .map((line) => ({ itemCode: line.itemCode, from: line.qty, to: openQty(line) })),
});

// ── The cancel of what is left (OD-28 A; P4 plan §4.4, §7.7) ─────────────────

/**
 * What a remainder's cancel takes, line by line: what the body names, or every line's whole
 * open quantity when it names none. A line with nothing open is not among the latter.
 */
export const remainderOf = <L extends RequestLine>(
  lines: readonly L[],
  sent: readonly Cut[] | undefined,
  servedOf: ServedOf<L>,
): Cut[] =>
  sent === undefined
    ? lines.flatMap((line) => {
        const qty = leftOf(line, servedOf);
        return qty > 0 ? [{ lineId: String(line._id), qty }] : [];
      })
    : sent.map((entry) => ({ lineId: entry.lineId.toLowerCase(), qty: entry.qty }));

/** One detail of a remainder's refusal; `Code` is the document's own list of problems. */
export interface RemainderDetail<Code extends string> {
  field: string;
  code: Code;
  message?: string;
}

/** What each document says of its own in a remainder's refusal. */
export interface RemainderRules<L extends RequestLine, Code extends string> {
  servedOf: ServedOf<L>;
  /** The detail code while nothing was served: the act is then the whole request's cancel. */
  nothingServed: Code;
  /** What is said where a detail names nothing of its own. */
  message: string;
  /** What else holds a line that would be cut, by the ids of the lines taken: the RFQs that cite it. */
  heldBy?: (lineIds: ReadonlySet<string>) => readonly RemainderDetail<Code>[];
}

/**
 * Why what is left may not be cancelled as sent (P4 plan §4.4), or null: 422
 * `ADMINISTRATION_TRANSITION_BLOCKED`. First the request as a whole — `lines` · `nothingServed`'s code
 * while nothing on it was served, for the act is then the cancel, and `lines` · `nothingOpen` once
 * every line is served or cancelled in full. Then, in one answer, every line sent that fails —
 * `lines.<i>.lineId` · `unknownLine` or `duplicateLine`, and `lines.<i>.qty` · `qtyTooLarge`,
 * `message` what is open — and whatever else holds a line it takes (`heldBy`).
 */
export const remainderRefusal = <L extends RequestLine, Code extends string>(
  lines: readonly L[],
  sent: readonly Cut[] | undefined,
  rules: RemainderRules<L, Code>,
): AppError | null => {
  const { servedOf } = rules;
  const details: RemainderDetail<Code | AdministrationRequestRemainderProblem>[] = [];
  if (lines.every((line) => servedOf(line) === 0)) {
    details.push({ field: 'lines', code: rules.nothingServed });
  } else if (nothingLeft(lines, servedOf)) {
    details.push({ field: 'lines', code: 'nothingOpen' });
  } else {
    const byId = new Map(lines.map((line) => [String(line._id), line]));
    const seen = new Set<string>();
    remainderOf(lines, sent, servedOf).forEach((entry, i) => {
      const line = byId.get(entry.lineId);
      const at = `lines.${String(i)}`;
      if (line === undefined) details.push({ field: `${at}.lineId`, code: 'unknownLine' });
      else if (seen.has(entry.lineId)) {
        details.push({ field: `${at}.lineId`, code: 'duplicateLine' });
      } else if (entry.qty > leftOf(line, servedOf)) {
        const message = String(leftOf(line, servedOf));
        details.push({ field: `${at}.qty`, code: 'qtyTooLarge', message });
      }
      seen.add(entry.lineId);
    });
    details.push(...(rules.heldBy?.(seen) ?? []));
  }
  if (details.length === 0) return null;
  const { message } = rules;
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ message, ...detail })),
  });
};
