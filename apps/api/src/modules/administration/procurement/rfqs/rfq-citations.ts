// The RFQ's answer to "which RFQs cite this purchase request?" (OD-28.3; P3 plan §7.8): registered
// with the purchase request feature at module load, so its queue shows who already asks prices for a
// line and its cancel is refused while an RFQ holds the request.
import { registerRfqCitationReader, type RfqCitation } from '../purchase-requests/index';
import { administrationRfqRepository as repository, type RfqCitationRow } from './rfq.repository';

/** One citation per source of the RFQ that names one of `purchaseRequestIds`, in its line order. */
export const citationsOf = (
  rfq: RfqCitationRow,
  purchaseRequestIds: ReadonlySet<string>,
): RfqCitation[] => {
  const awarded = new Set(rfq.awards.map((award) => String(award.rfqLineId)));
  return rfq.lines.flatMap((line) =>
    line.sources
      .filter((source) => purchaseRequestIds.has(String(source.purchaseRequestId)))
      .map((source) => ({
        purchaseRequestId: String(source.purchaseRequestId),
        prLineId: String(source.prLineId),
        rfqId: String(rfq._id),
        number: rfq.number,
        status: rfq.status,
        awarded: awarded.has(String(line._id)),
      })),
  );
};

registerRfqCitationReader(async (purchaseRequestIds) => {
  const asked = new Set(purchaseRequestIds);
  return (await repository.citing(purchaseRequestIds)).flatMap((rfq) => citationsOf(rfq, asked));
});
