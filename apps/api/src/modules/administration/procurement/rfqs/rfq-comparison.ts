// The comparison of an RFQ's offers (P3 plan §7.6): its lines, each with what it was offered, and
// what may stop an offer from being awarded. PURE and never stored: the RFQ, its quotations, their
// files' states, the active suppliers and an instant go in. The comparison a reader sees, the award
// sheet and the award's own rules are all read from it, so a valid offer and a line's lowest are
// defined here and nowhere else.
//
// AN ENDED RFQ READS AS IT ENDED. No quotation changes any more. An award stored which quotations
// counted and why each other one did not, so nothing said of an awarded RFQ's offers moves after it.
// A cancel judges no offer and stores nothing: expiry is judged on the Cairo day it was cancelled, so
// its lowest offers do not move, and what Files and the register say of a file or a supplier is
// today's, as information.
import { QUOTATION_LIVE, type ScanStatus } from '@ecms/contracts';
import { cairoYmd } from '../../shared/cairo-day';
import {
  isExpired,
  type AdministrationQuotationDoc,
  type AdministrationQuotationLineSub,
} from '../quotations/index';
import type { AdministrationRfqDoc, AdministrationRfqLineSub } from './rfq.model';

/** Why an offer may not be awarded: each flag bears its refusal's own code (P3 plan §4.4). */
export const INVALIDITIES = [
  'expired',
  'fileUnavailable',
  'fileBlocked',
  'supplierInactive',
] as const;

export type RfqInvalidity = (typeof INVALIDITIES)[number];

type Invalidity = Record<RfqInvalidity, boolean>;

/** A live quotation as the RFQ's comparison judges it. */
export interface ComparedQuotation extends Invalidity {
  quotation: AdministrationQuotationDoc;
  /** None of those; as the award stored it, once awarded; null once cancelled. */
  valid: boolean | null;
}

/** One quotation's offer for one line of the RFQ. */
export interface ComparedOffer {
  by: ComparedQuotation;
  offer: AdministrationQuotationLineSub;
  /** Less than the line asks for. */
  partial: boolean;
  /**
   * The smallest unit price among the line's unexpired offers, VALID OR NOT: archiving a file or
   * retiring a supplier stops an offer from being chosen and never removes the price to beat. Equal
   * prices are all the lowest.
   */
  lowest: boolean;
  /** The award chose it. */
  awarded: boolean;
}

export interface ComparedLine {
  line: AdministrationRfqLineSub;
  offers: ComparedOffer[];
}

export interface RfqComparison {
  /** In the order they were recorded, withdrawn ones left out. */
  quotations: ComparedQuotation[];
  /** Every line of the RFQ, in its order, offered or not. */
  lines: ComparedLine[];
}

/** What the comparison is worked out from. */
export interface ComparisonFacts {
  quotations: readonly AdministrationQuotationDoc[];
  /** Each file's scan state, by file id; null for one archived or deleted. */
  scans: ReadonlyMap<string, ScanStatus | null>;
  /** The suppliers a new document may still name, by id. */
  activeSuppliers: ReadonlySet<string>;
  /** The instant an RFQ that has not ended is judged at. */
  now: Date;
}

const flagsOf = (reasons: readonly RfqInvalidity[]): Invalidity => ({
  expired: reasons.includes('expired'),
  fileUnavailable: reasons.includes('fileUnavailable'),
  fileBlocked: reasons.includes('fileBlocked'),
  supplierInactive: reasons.includes('supplierInactive'),
});

/**
 * What the award judged a quotation by, or null where nothing keeps it: the RFQ has no award, which
 * alone writes the two lists, or was awarded before the reasons were stored (P3.7) and this quotation
 * did not count.
 */
const judgedAtAward = (
  rfq: AdministrationRfqDoc,
  { _id }: AdministrationQuotationDoc,
): Invalidity | null => {
  if (rfq.validQuotationIds.some((id) => id.equals(_id))) return flagsOf([]);
  const kept = rfq.invalidQuotations?.find(({ quotationId }) => quotationId.equals(_id));
  return kept === undefined ? null : flagsOf(kept.reasons);
};

/** Whether a quotation is valid: judged now, read from the award once awarded, asked of no cancel. */
const validity = (
  rfq: AdministrationRfqDoc,
  quotation: AdministrationQuotationDoc,
  found: Invalidity,
): boolean | null => {
  if (rfq.status === 'cancelled') return null;
  if (rfq.status === 'awarded') return rfq.validQuotationIds.some((id) => id.equals(quotation._id));
  return INVALIDITIES.every((flag) => !found[flag]);
};

/** One line's offers. A quotation answers a line once (P3 plan §4.4, `duplicateLine`). */
const compareLine = (
  rfq: AdministrationRfqDoc,
  line: AdministrationRfqLineSub,
  quotations: readonly ComparedQuotation[],
): ComparedLine => {
  const offered = quotations.flatMap((by) =>
    by.quotation.lines
      .filter(({ rfqLineId }) => rfqLineId.equals(line._id))
      .map((offer) => ({ by, offer })),
  );
  const lowest = Math.min(
    ...offered.filter(({ by }) => !by.expired).map(({ offer }) => offer.unitPriceMinor),
  );
  const award = rfq.awards.find(({ rfqLineId }) => rfqLineId.equals(line._id));
  return {
    line,
    offers: offered.map(({ by, offer }) => ({
      by,
      offer,
      partial: offer.offeredQty < line.qty,
      lowest: !by.expired && offer.unitPriceMinor === lowest,
      awarded: award?.quotationLineId.equals(offer._id) === true,
    })),
  };
};

/** The comparison, in piasters: `administration.mappers.ts` answers it in pounds. */
export const compareOffers = (rfq: AdministrationRfqDoc, facts: ComparisonFacts): RfqComparison => {
  const day = cairoYmd(rfq.awardedAt ?? rfq.cancelledAt ?? facts.now);
  const quotations = facts.quotations
    .filter(({ status }) => QUOTATION_LIVE[status])
    .map((quotation): ComparedQuotation => {
      const scan = facts.scans.get(String(quotation.quotationFile.fileId)) ?? null;
      const found = judgedAtAward(rfq, quotation) ?? {
        expired: isExpired(quotation.validUntil, day),
        fileUnavailable: scan === null,
        fileBlocked: scan === 'blocked',
        supplierInactive: !facts.activeSuppliers.has(String(quotation.supplierId)),
      };
      return { quotation, ...found, valid: validity(rfq, quotation, found) };
    });
  return { quotations, lines: rfq.lines.map((line) => compareLine(rfq, line, quotations)) };
};
