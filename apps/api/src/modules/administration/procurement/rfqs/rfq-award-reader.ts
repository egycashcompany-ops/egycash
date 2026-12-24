// What a purchase order reads of an RFQ's award, and the one write it makes on the RFQ (P4 plan §7.8).
// An awarded RFQ never changes again, nor do its quotations: their prices are the ones the award was
// judged on, so an order is written from them now or a month later.
import { type AdministrationRfqStatus, type LocalizedString } from '@ecms/contracts';
import { type ClientSession, type Types } from 'mongoose';
import { InternalError, NotFoundError } from '../../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../../shared/types';
import { administrationQuotationService as quotations } from '../quotations/index';
import { type AdministrationSupplierPartySnap } from '../suppliers/index';
import { type AdministrationRfqSourceSub } from './rfq.model';
import { administrationRfqRepository as repository } from './rfq.repository';

const VIEW = 'administrationRfq.view';
/** The one status with an award to order from: an RFQ ends in it, or without one. */
const AWARDED = 'awarded' satisfies AdministrationRfqStatus;

/** A line the award gave one quotation: the RFQ's line, and what was offered for it. */
export interface AwardedLine {
  quotationLineId: Types.ObjectId;
  rfqLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  stockTracked: boolean;
  offeredQty: number;
  unitPriceMinor: number;
  /** Why the award chose this offer, where it gave a reason. */
  justification: string | null;
  /** The purchase-request lines it is bought for, as the RFQ cites them. */
  sources: readonly AdministrationRfqSourceSub[];
}

/** A quotation that won at least one line, and the lines it won, in the RFQ's order. */
export interface WinningQuotation {
  quotationId: Types.ObjectId;
  supplierId: Types.ObjectId;
  supplier: AdministrationSupplierPartySnap;
  supplierQuoteRef: string | null;
  /** The last Cairo day the offer holds, at UTC midnight. */
  validUntil: Date;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  currency: string;
  /** What all its lines come to, the ones it did not win included. */
  linesTotalMinor: number;
  adjustmentMinor: number;
  taxMinor: number;
  totalMinor: number;
  lines: AwardedLine[];
}

export interface RfqAwardView {
  rfqId: Types.ObjectId;
  number: string | null;
  branchId: Types.ObjectId;
  awardedByUserId: Types.ObjectId | null;
  /** Why the award went ahead on fewer quotations than the policy asks for. */
  shortfallReason: string | null;
  quotations: WinningQuotation[];
}

/**
 * The award of `rfqId`, or null while the RFQ has none. `reader` must be able to open the RFQ, else
 * 404; a null one reads without a scope what an order already cites.
 */
export const awardOf = async (
  rfqId: string,
  reader: AuthContext | null,
): Promise<RfqAwardView | null> => {
  const rfq = await repository.findById(
    rfqId,
    reader === null ? undefined : scopeSelector(reader, VIEW),
  );
  if (rfq === null) throw new NotFoundError('RFQ not found');
  if (rfq.status !== AWARDED) return null;

  const winners = (await quotations.ofRfq(String(rfq._id))).flatMap((quotation) => {
    const lines = rfq.lines.flatMap((line): AwardedLine[] => {
      const award = rfq.awards.find(
        (one) => one.rfqLineId.equals(line._id) && one.quotationId.equals(quotation._id),
      );
      const offer = quotation.lines.find((one) => award?.quotationLineId.equals(one._id));
      if (award === undefined || offer === undefined) return [];
      return [
        {
          quotationLineId: offer._id,
          rfqLineId: line._id,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemName: line.itemName,
          unitId: line.unitId,
          unitName: line.unitName ?? null,
          stockTracked: line.stockTracked,
          offeredQty: offer.offeredQty,
          unitPriceMinor: offer.unitPriceMinor,
          justification: award.justification,
          sources: line.sources,
        },
      ];
    });
    if (lines.length === 0) return [];
    return [
      {
        quotationId: quotation._id,
        supplierId: quotation.supplierId,
        supplier: quotation.supplier,
        supplierQuoteRef: quotation.supplierQuoteRef,
        validUntil: quotation.validUntil,
        deliveryTerms: quotation.deliveryTerms,
        paymentTerms: quotation.paymentTerms,
        notes: quotation.notes,
        currency: quotation.currency,
        linesTotalMinor: quotation.totalMinor - quotation.adjustmentMinor - quotation.taxMinor,
        adjustmentMinor: quotation.adjustmentMinor,
        taxMinor: quotation.taxMinor,
        totalMinor: quotation.totalMinor,
        lines,
      },
    ];
  });
  return {
    rfqId: rfq._id,
    number: rfq.number,
    branchId: rfq.branchId,
    awardedByUserId: rfq.awardedByUserId,
    shortfallReason: rfq.shortfallReason,
    quotations: winners,
  };
};

/**
 * An order's touch-write of the RFQ it is written from, in its submission's transaction: the RFQ's
 * version raised and nothing else, so two submissions of one award meet on one row, and the second
 * counts what the first took. No scope, since the order already cites the RFQ. An awarded RFQ stays
 * awarded, so a miss is not one that a caller can mend.
 */
export const touchAwarded = async (rfqId: string, session: ClientSession): Promise<void> => {
  if (!(await repository.touch(rfqId, [AWARDED], undefined, session))) {
    throw new InternalError(new Error(`RFQ ${rfqId} is cited by an order and is not awarded`));
  }
};

/** The RFQs' own indexes, awaited before a transaction that writes one (P4 plan §4.2, step 7). */
export const rfqsReady = (): Promise<void> => repository.ensureCollection();
