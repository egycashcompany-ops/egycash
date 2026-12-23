// What the module's documents share in telling people of themselves (P2 plan §11.1; P3 plan §11): a
// notice names its document by the number, opens its record, and carries nothing personal. Moved
// here from the purchase request's notices when the RFQ gained its own (P3.8), beside the one
// audience the two share: whoever buys for the whole company.
import type { EntityRef } from '@ecms/contracts';
import type { Types } from 'mongoose';
import { rbacService } from '../../../platform/rbac';

/** A document numbered, as every notice names one: a draft that never left draft tells nobody. */
export const numbered = <Doc extends { number: string | null }>(
  doc: Doc,
): doc is Doc & { number: string } => doc.number !== null;

/** What every notice of one kind of document says: the number, and the record it opens. */
export const aboutDocument = (
  doc: { _id: Types.ObjectId; number: string },
  entityRef: (id: string) => EntityRef,
) => ({ data: { number: doc.number }, entityRef: entityRef(String(doc._id)) });

/**
 * Whom a step of central buying tells (OD-22 A; P3 plan §11): the holders of `key` at organization
 * scope, each once, kept only if they also hold one of `opens`, the keys its record's read tries,
 * over the record's branch, so each one told can open it, as the stuck notice's are. A grant of
 * branch scope is no part of it, one that reaches every branch among them, nor is a delegate's.
 */
export const centralHolders = async (
  key: string,
  opens: readonly string[],
  branchId: Types.ObjectId,
): Promise<string[]> => {
  const [holders, ...readers] = await Promise.all([
    rbacService.listUserIdsWithPermission(key, 'organization'),
    ...opens.map((read) => rbacService.listUserIdsWithPermission(read, 'branch', String(branchId))),
  ]);
  const able = new Set(readers.flat());
  return holders.filter((id) => able.has(id));
};
