// What an RFQ tells the rest of the system (design §8.2; P3 plan §10), in the purchase request's
// shape: one emitting helper per event name, each an in-process emit after the act's commit, its
// payload an object literal with one key per line, the form the platform's publisher scan reads its
// keys in (design §8.1). Facts only: ids, the number, the branch a filter needs, a count; no name,
// no free text, no amount. Nothing that happens to a draft is an event, its cancel included. The
// close of bidding announces nothing: it sends a notice (`rfq-notices.ts`), not an event.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationRfqDoc } from './rfq.model';

/** A draft numbered and sent to its suppliers (design §5.5 RF2): after the issue's commit. */
export const announceRfqIssued = async (doc: AdministrationRfqDoc): Promise<void> => {
  await emit(AdministrationEvents.RfqIssued, {
    rfqId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierIds: doc.invitedSuppliers.map((supplier) => String(supplier.supplierId)),
  });
};

/** An RFQ awarded (RF4): the quotations chosen for at least one line, each once, and who sent them. */
export const announceRfqAwarded = async (doc: AdministrationRfqDoc): Promise<void> => {
  await emit(AdministrationEvents.RfqAwarded, {
    rfqId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    quotationIds: [...new Set(doc.awards.map((award) => String(award.quotationId)))],
    supplierIds: [...new Set(doc.awards.map((award) => String(award.supplierId)))],
    status: doc.status,
  });
};

/** An issued RFQ cancelled, before its bidding closed or after (RF6, RF7). */
export const announceRfqCancelled = async (doc: AdministrationRfqDoc): Promise<void> => {
  await emit(AdministrationEvents.RfqCancelled, {
    rfqId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    status: doc.status,
  });
};
