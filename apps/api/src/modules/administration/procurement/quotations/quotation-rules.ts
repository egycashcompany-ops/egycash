// A quotation's pure rules (P3 plan §4.4, §6.2): what a recording or an edit offers, what is wrong
// with it beside its RFQ, when a withdrawal needs its reason, and what each quotation offers a
// reader. No database and no clock: the RFQ feature hands in the RFQ it loaded, the state it read of
// the file and the reader's grants, and these decide.
import {
  ErrorCodes,
  RFQ_QUOTATION_WITHDRAWABLE,
  RFQ_TAKES_QUOTATIONS,
  quotationTotals,
  toMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationQuotationAction,
  type AdministrationQuotationActionReason,
  type AdministrationQuotationFileProblem,
  type AdministrationQuotationProblem,
  type AdministrationQuotationStatus,
  type AdministrationRfqStatus,
  type CreateAdministrationQuotation,
  type ScanStatus,
  type UpdateAdministrationQuotation,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { AppError } from '../../../../shared/errors';
import { availableActions } from '../../shared/lifecycle';
import { QUOTATION_ACTS, QUOTATION_ACT_KEYS } from './quotation-lifecycle';
import type { AdministrationQuotationDoc, AdministrationQuotationLineSub } from './quotation.model';

/** What a quotation is judged beside: whom its RFQ invites, and how much of each line it asks for. */
export interface QuotedRfq {
  invitedSuppliers: readonly { supplierId: Types.ObjectId }[];
  lines: readonly { _id: Types.ObjectId; qty: number }[];
}

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the quotation's status — an
 * edit of one withdrawn. The detail's code is that status, which no RFQ shares, so it also says that
 * the quotation refused and not its RFQ.
 */
export const quotationInvalidTransition = (status: AdministrationQuotationStatus): AppError => {
  const message = `a quotation in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** One failed rule, typed by the contract's vocabulary: a code the web cannot read does not compile. */
interface Problem {
  field: string;
  code: AdministrationQuotationProblem;
}

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed rule. */
const blocked = (message: string, problems: readonly Problem[]): AppError =>
  new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: problems.map((problem) => ({ ...problem, message })),
  });

// ── What is offered ─────────────────────────────────────────────────────────

/** One line as it is offered: the stored line without what the server gives it, its id and total. */
type OfferedLine = Omit<AdministrationQuotationLineSub, '_id' | 'rfqLineId' | 'lineTotalMinor'> & {
  rfqLineId: string;
};

/** The part of a quotation its rules judge, in piasters: what it offers, and the note beside it. */
export type QuotationOffer = Pick<
  AdministrationQuotationDoc,
  'adjustmentMinor' | 'taxMinor' | 'totalMinor' | 'notes'
> & { lines: OfferedLine[] };

/** The lines a body sends. */
const linesSent = (lines: CreateAdministrationQuotation['lines']): OfferedLine[] =>
  lines.map((line) => ({
    // As the database spells it: the contract takes A-F too, and ids compare as strings.
    rfqLineId: line.rfqLineId.toLowerCase(),
    offeredQty: line.offeredQty,
    unitPriceMinor: toMinorUnits(line.unitPrice),
    leadTimeDays: line.leadTimeDays ?? null,
    notes: line.notes ?? null,
  }));

/** What a recording offers. */
export const offerOf = (input: CreateAdministrationQuotation): QuotationOffer => ({
  lines: linesSent(input.lines),
  adjustmentMinor: toMinorUnits(input.adjustment ?? 0),
  taxMinor: toMinorUnits(input.tax),
  totalMinor: toMinorUnits(input.total),
  notes: input.notes ?? null,
});

/** What the quotation offers as an edit leaves it: what the body sends, over what is stored. */
export const offerAfter = (
  before: AdministrationQuotationDoc,
  input: UpdateAdministrationQuotation,
): QuotationOffer => ({
  lines:
    input.lines === undefined
      ? before.lines.map((line) => ({ ...line, rfqLineId: String(line.rfqLineId) }))
      : linesSent(input.lines),
  adjustmentMinor:
    input.adjustment === undefined ? before.adjustmentMinor : toMinorUnits(input.adjustment ?? 0),
  taxMinor: input.tax === undefined ? before.taxMinor : toMinorUnits(input.tax),
  totalMinor: input.total === undefined ? before.totalMinor : toMinorUnits(input.total),
  notes: input.notes === undefined ? before.notes : input.notes,
});

/**
 * What is wrong with an offer beside its RFQ's lines (P3 plan §4.4), one problem per failed rule. A
 * line cites one line of the RFQ, once, for no more than was asked; offering less, or not at all, is
 * a partial offer and allowed. The paper's total is the lines, the adjustment and the tax. A figure
 * above the largest amount is named where it is: the line's, or, when every line is within it, the
 * sum's. An adjustment says in the notes what it is, since a typing mistake would look the same.
 */
const offerProblems = (offer: QuotationOffer, asked: QuotedRfq['lines']): Problem[] => {
  const problems: Problem[] = [];
  const askedQty = new Map(asked.map((line) => [String(line._id), line.qty]));
  const { lineTotalsMinor, sumMinor } = quotationTotals(offer);
  const offered = new Set<string>();
  offer.lines.forEach(({ rfqLineId, offeredQty }, i) => {
    const line = `lines.${String(i)}`;
    const qty = askedQty.get(rfqLineId);
    if (qty === undefined) problems.push({ field: `${line}.rfqLineId`, code: 'unknownLine' });
    else if (offered.has(rfqLineId)) {
      problems.push({ field: `${line}.rfqLineId`, code: 'duplicateLine' });
    } else if (offeredQty > qty) {
      problems.push({ field: `${line}.offeredQty`, code: 'qtyTooLarge' });
    }
    offered.add(rfqLineId);
    if (lineTotalsMinor[i] === null) {
      problems.push({ field: `${line}.unitPrice`, code: 'tooLarge' });
    }
  });
  if (!lineTotalsMinor.includes(null)) {
    if (sumMinor === null) problems.push({ field: 'total', code: 'tooLarge' });
    else if (sumMinor !== offer.totalMinor) problems.push({ field: 'total', code: 'mismatch' });
  }
  if (offer.adjustmentMinor !== 0 && (offer.notes ?? '') === '') {
    problems.push({ field: 'notes', code: 'required' });
  }
  return problems;
};

/**
 * Why a recording is refused, or null: every failed rule at once, the supplier first — one the RFQ
 * invites — then the offer, then the file's own `file` problem, which the RFQ feature read.
 */
export const recordingRefusal = (
  rfq: QuotedRfq,
  input: CreateAdministrationQuotation,
  file: AdministrationQuotationFileProblem | null,
): AppError | null => {
  const supplierId = input.supplierId.toLowerCase();
  const problems: Problem[] = [];
  if (!rfq.invitedSuppliers.some((one) => String(one.supplierId) === supplierId)) {
    problems.push({ field: 'supplierId', code: 'notInvited' });
  }
  problems.push(...offerProblems(offerOf(input), rfq.lines));
  if (file !== null) problems.push({ field: 'fileId', code: file });
  if (problems.length === 0) return null;
  return blocked(
    'a quotation answers what its RFQ asked an invited supplier, adds up, and names a file of its own',
    problems,
  );
};

/** Why an edit is refused, or null: the quotation is judged whole, as the edit leaves it. */
export const editRefusal = (
  rfq: QuotedRfq,
  before: AdministrationQuotationDoc,
  input: UpdateAdministrationQuotation,
): AppError | null => {
  const problems = offerProblems(offerAfter(before, input), rfq.lines);
  if (problems.length === 0) return null;
  return blocked('a quotation answers what its RFQ asked, and adds up', problems);
};

/** Why a quotation's file is not replaced now. */
export type FileReplaceProblem = Extract<
  AdministrationQuotationProblem,
  'frozen' | 'fileUnavailable'
>;

/**
 * Why a quotation's file may not be replaced now, or null, its RFQ being in `status` and the file in
 * `scan`, null for one archived or deleted (P3 plan §4.2, §4.3). `frozen`: bidding is closed, and the
 * offers in hand are what is compared; one found infected is the exception, since nobody can open it
 * to compare. `fileUnavailable`: Files gives no new version to a file that is archived or deleted.
 */
export const fileReplaceProblem = (
  status: AdministrationRfqStatus,
  scan: ScanStatus | null,
): FileReplaceProblem | null => {
  const open =
    RFQ_TAKES_QUOTATIONS[status] || (RFQ_QUOTATION_WITHDRAWABLE[status] && scan === 'blocked');
  if (!open) return 'frozen';
  return scan === null ? 'fileUnavailable' : null;
};

/** 422 `quotationFile` with that problem. */
export const fileReplaceRefusal = (problem: FileReplaceProblem): AppError =>
  blocked('a quotation’s file is replaced while bidding is open and Files still holds it', [
    { field: 'quotationFile', code: problem },
  ]);

/** 422 `ADMINISTRATION_REASON_REQUIRED`, `reason` · `required`, or null: a withdrawal says why. */
export const withdrawReasonRefusal = (reason: string | undefined): AppError | null => {
  if (reason !== undefined) return null;
  const message = 'a quotation is withdrawn with its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'reason', code: 'required', message }],
  });
};

// ── What a quotation offers a reader ────────────────────────────────────────

/**
 * The acts a quotation offers this reader now (P3 plan §4.4): each one its own status and its RFQ's
 * both allow and whose key they hold. One is disabled with `outOfReach` when that key does not write
 * to the RFQ's branch, and the file's replacement with `fileUnavailable` when Files no longer holds
 * the file.
 */
export const quotationActions = (facts: {
  status: AdministrationQuotationStatus;
  rfqStatus: AdministrationRfqStatus;
  /** Its file's scan state: null for one archived or deleted. */
  scanStatus: ScanStatus | null;
  holds: (key: string) => boolean;
  reaches: (key: string) => boolean;
}): AdministrationAvailableActionDto[] => {
  const fileProblem = fileReplaceProblem(facts.rfqStatus, facts.scanStatus);
  const open: Readonly<Record<AdministrationQuotationAction, boolean>> = {
    edit: RFQ_TAKES_QUOTATIONS[facts.rfqStatus],
    replaceFile: fileProblem !== 'frozen',
    withdraw: RFQ_QUOTATION_WITHDRAWABLE[facts.rfqStatus],
  };
  const disabledBy = (
    act: AdministrationQuotationAction,
  ): AdministrationQuotationActionReason | null => {
    if (!facts.reaches(QUOTATION_ACT_KEYS[act])) return 'outOfReach';
    return act === 'replaceFile' && fileProblem === 'fileUnavailable' ? fileProblem : null;
  };
  return availableActions(QUOTATION_ACTS, facts.status, (act) => {
    const key = QUOTATION_ACT_KEYS[act];
    if (!open[act] || !facts.holds(key)) return null;
    const reason = disabledBy(act);
    return { permission: key, enabled: reason === null, reason };
  });
};
