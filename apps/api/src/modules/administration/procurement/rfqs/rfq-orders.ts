// "Which orders were written from this RFQ's award?" (P4 plan §6.7, §7.8) — asked by the RFQ's record.
//
// The question runs against the import direction: the order feature imports this one (its award), so
// this one never imports it back. It is inverted, as the purchase request's citations are
// (`purchase-request-citations.ts`): this file owns a small registry, and the order feature registers
// its reader at module load.
import { type AdministrationPurchaseOrderRefDto } from '@ecms/contracts';
import { type AuthContext } from '../../../../shared/types';

/** The RFQ's orders in ANY status that `reader` may open, newest first: a number, never a price. */
export type RfqOrderReader = (
  rfqId: string,
  reader: AuthContext,
) => Promise<AdministrationPurchaseOrderRefDto[]>;

const readers: RfqOrderReader[] = [];

/** Called once, at module load, by the feature whose documents are written from an award. */
export const registerRfqOrderReader = (reader: RfqOrderReader): void => {
  readers.push(reader);
};

export const ordersOfRfq: RfqOrderReader = async (rfqId, reader) =>
  (await Promise.all(readers.map((read) => read(rfqId, reader)))).flat();
