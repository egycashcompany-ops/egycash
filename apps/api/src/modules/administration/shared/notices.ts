// What the module's documents share in telling people of themselves (P2 plan §11.1; P3 plan §11): a
// notice names its document by the number, opens its record, and carries nothing personal. Moved
// here from the purchase request's notices when the RFQ gained its own (P3.8), beside the one
// audience the two share: whoever buys for the whole company. And, once a purchase order waited on a
// chain too (P4.8), what a document tells where it stopped: the key that tells a stop once, and who
// hears that nobody can decide it.
import type { EntityRef } from '@ecms/contracts';
import type { Types } from 'mongoose';
import { rbacService } from '../../../platform/rbac';
import type { StuckAudience } from './approval-trail';
import { APPROVAL_OVERRIDE } from './chain-acts';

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

/** Where a document waits on its chain, on one Cairo day: its round's first unsettled rung. */
export interface ChainStop {
  firstUnsettled: number;
  cairoDay: string;
}

/**
 * A stop's key: the template, the document, the first unsettled rung and the Cairo date. So a rerun
 * that day, or the daily sweep after a decision, tells nobody twice of one stop, while a document that
 * moved on and stopped at another rung is told of again. One returned, submitted anew and stopped at the
 * same rung within the day is told of the next morning.
 */
export const stopKey = (
  template: string,
  doc: { _id: Types.ObjectId },
  { firstUnsettled, cairoDay }: ChainStop,
): string => [template, String(doc._id), String(firstUnsettled), cairoDay].join(':');

/**
 * Who hears that nobody can decide a document (PRQ-2 (b); P2 plan §8.6): the `approval.override`
 * holders of the audience its rungs left choose (`stuckAudienceOf`), kept only if they also hold one of
 * `opens` there, the keys its record's read tries, so each one told can open it. `barred` are those who
 * may neither decide it nor step in for whoever would, whom the notice would ask nothing of.
 */
export const stuckReaders = async (
  audience: StuckAudience,
  opens: readonly string[],
  barred: readonly string[],
): Promise<string[]> => {
  const holders = (key: string): Promise<string[]> =>
    audience.scope === 'organization'
      ? rbacService.listUserIdsWithPermission(key, 'organization')
      : rbacService.listUserIdsWithPermission(key, 'branch', audience.branchId);
  const [overrides, ...readers] = await Promise.all([
    holders(APPROVAL_OVERRIDE),
    ...opens.map(holders),
  ]);
  const able = new Set(readers.flat());
  return overrides.filter((id) => able.has(id) && !barred.includes(id));
};
