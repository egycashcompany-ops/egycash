// What the module's documents share in telling people of themselves (P2 plan §11.1; P3 plan §11): a
// notice names its document by the number, opens its record, and carries nothing personal. Moved
// here from the purchase request's notices when the RFQ gained its own (P3.8).
import type { EntityRef } from '@ecms/contracts';
import type { Types } from 'mongoose';

/** A document numbered, as every notice names one: a draft that never left draft tells nobody. */
export const numbered = <Doc extends { number: string | null }>(
  doc: Doc,
): doc is Doc & { number: string } => doc.number !== null;

/** What every notice of one kind of document says: the number, and the record it opens. */
export const aboutDocument = (
  doc: { _id: Types.ObjectId; number: string },
  entityRef: (id: string) => EntityRef,
) => ({ data: { number: doc.number }, entityRef: entityRef(String(doc._id)) });
