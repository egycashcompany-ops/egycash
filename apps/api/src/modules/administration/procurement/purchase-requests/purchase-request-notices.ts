// Who a purchase request's acts tell (P2 plan §11.1; OD-61 A): each notice after the act's commit,
// best-effort — a notice must never undo an act that was rightly recorded, so a failed send, a
// missing template among them, is swallowed, and so is a failed read of who to tell. The daily
// sweep's two sends are the exception (P2 plan §11.2; P2.7): notifying is all its run does, so
// `sendReminder` and `sendStuck` throw, and a failed send fails the run for the scheduler to retry;
// a decision's stuck notice is `sendStuck` swallowed. For every send, the module's
// seed spec is what keeps every template it sends seeded (RK-22), and it reads each send's
// `template:` where it is written. Each carries the request's `entityRef` and its number, and
// nothing personal. The approvers' notice ships with the submission (P2.3); the requester's three,
// procurement's and the stuck notice with the decision and the return (P2.4); the cancel's with
// its act (P2.5); the daily reminder with the sweep (P2.7). Procurement is whoever may draft a request
// for quotation since P3.8. What becomes of a request once it is approved, its requester hears here too
// (P4.8): the orders tell it of theirs, and it of a remainder's cancel; and of the goods, that they arrived
// or will not (P5.11b; P5 plan §11.1). NOT TOLD, on purpose: goods sent back to their supplier, which come
// again only while their order goes on, or a receipt put right on such an order (P5Q-4); and that a request
// closed.
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import { type StuckAudience } from '../../shared/approval-trail';
import {
  aboutDocument,
  centralHolders,
  numbered,
  stopKey,
  stuckReaders,
  type ChainStop,
} from '../../shared/notices';
import { pairA1Of } from '../../shared/separation-of-duties';
import { purchaseRequestEntityRef } from './purchase-request-audit';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';

const VIEW = 'administrationPurchaseRequest.view';
const APPROVE = 'administrationPurchaseRequest.approve';
const RFQ_CREATE = 'administrationRfq.create';

/** What every notice says of its request: the number, and the request it opens. */
const about = (doc: AdministrationPurchaseRequestDoc & { number: string }) =>
  aboutDocument(doc, purchaseRequestEntityRef);

/**
 * The live rung's eligible approvers are told the request awaits their decision — by name, as the
 * engine read them, never by a key, so a holder of the key on another rung hears nothing of it.
 */
export const notifyAwaitingDecision = async (
  doc: AdministrationPurchaseRequestDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || doc.number === null) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseRequestAwaitingDecision,
      to: { userIds: [...approvers] },
      data: { number: doc.number },
      entityRef: purchaseRequestEntityRef(String(doc._id)),
    })
    .catch(() => undefined);
};

/**
 * The daily sweep's reminder (P2 plan §11.2; OD-61 A): the live rung's eligible approvers, by name
 * as the engine read them, once the request's wait has crossed a Cairo day. Its key is the stuck
 * notice's shape — the template, the request, the first unsettled rung and the Cairo date — so a
 * rerun that day reminds nobody twice, while a request that moved on is reminded of its new rung.
 * It throws: only the sweep sends it, and a send that failed must fail the run, or the retry that
 * would send it never comes.
 */
export const sendReminder = async (
  doc: AdministrationPurchaseRequestDoc,
  approvers: readonly string[],
  stop: ChainStop,
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseRequestReminder,
      to: { userIds: [...approvers] },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.PurchaseRequestReminder, doc, stop) },
  );
};

/**
 * The chain approved the request (design §5.4 row 3): the requester, and procurement — the holders
 * of `administrationRfq.create` at organization scope, who draft the requests for quotation that its
 * lines now wait for (PRQ-2 (a); P3 plan §11, P3.8; the `.cancel` holders until then), kept only if
 * they may open it, so whoever is later given the keys there hears too. A branch's holder is not
 * told, nor a delegate, whose grant is a branch's. Nobody is left out for having decided it, and it
 * is one list of users, so a requester who also holds the key is told once.
 */
export const notifyApproved = async (doc: AdministrationPurchaseRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await (async () => {
    const procurement = await centralHolders(RFQ_CREATE, [VIEW, APPROVE], doc.branchId);
    await notificationsService.notify({
      template: AdministrationTemplates.PurchaseRequestApproved,
      to: { userIds: [String(doc.requesterUserId), ...procurement] },
      ...about(doc),
    });
  })().catch(() => undefined);
};

/**
 * A request awaiting its approvers was cancelled, or withdrawn by its requester (design §5.4 row
 * 7): the live rung's eligible approvers at the cancel, by name as the engine read them, so nobody
 * keeps waiting to decide what has ended. A draft's cancel and an approved request's tell nobody.
 */
export const notifyCancelled = async (
  doc: AdministrationPurchaseRequestDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseRequestCancelled,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The chain rejected the request (design §5.4 row 4): its requester alone. */
export const notifyRejected = async (doc: AdministrationPurchaseRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseRequestRejected,
      to: { userIds: [String(doc.requesterUserId)] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The request came back for amendment (design §5.4 row 5): its requester, whose draft it is. */
export const notifyReturned = async (doc: AdministrationPurchaseRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseRequestReturned,
      to: { userIds: [String(doc.requesterUserId)] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/**
 * Nobody can decide the request where it stands (PRQ-2 (b); P2 plan §8.6): the override's holders of
 * the audience its rungs left choose who can open it (`stuckReaders`), sent as a list of users. Pair
 * A1 is left out (the owner's answer of 2026-11-29): the requester may neither decide nor return the
 * request, so the notice asks nothing of them; pair B1 is kept, since a decider of the round may still
 * return it. Its key is the daily sweep's own (P2 plan §11.2), so the sweep after this decision tells
 * nobody again. It throws, as the sweep needs; a decision sends it through `notifyStuck`.
 */
export const sendStuck = async (
  doc: AdministrationPurchaseRequestDoc,
  audience: StuckAudience,
  stop: ChainStop,
): Promise<void> => {
  if (!numbered(doc)) return;
  const told = await stuckReaders(audience, [VIEW, APPROVE], pairA1Of(doc));
  if (told.length === 0) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseRequestStuck,
      to: { userIds: told },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.PurchaseRequestStuck, doc, stop) },
  );
};

/** The stuck notice after a decision: best-effort, as every act's notice is. */
export const notifyStuck = (...args: Parameters<typeof sendStuck>): Promise<void> =>
  sendStuck(...args).catch(() => undefined);

// ── What became of an approved request (P4 plan §11.1; P4.8; P5 plan §11.1; P5.11b) ──
//
// To its requester, by login, whatever has become of them since. An order's notice never names the
// order, which they may not open, only their own request.

/**
 * The requester of each request an order bought for, once per request however many of its lines the
 * order holds. Best-effort, each apart from the others: a requester who could not be told keeps nobody
 * else from hearing.
 */
const tellRequesters = async (
  requestIds: readonly string[],
  tell: (doc: AdministrationPurchaseRequestDoc & { number: string }) => Promise<unknown>,
): Promise<void> => {
  if (requestIds.length === 0) return;
  await repository
    .findByIds([...new Set(requestIds)])
    .then((docs) => Promise.allSettled(docs.filter(numbered).map(tell)))
    .catch(() => undefined);
};

/** An order that holds items of these requests was issued to its supplier. */
export const notifyOrdered = (requestIds: readonly string[]): Promise<void> =>
  tellRequesters(requestIds, (doc) =>
    notificationsService.notify({
      template: AdministrationTemplates.PurchaseRequestOrdered,
      to: { userId: String(doc.requesterUserId) },
      ...about(doc),
    }),
  );

/** An issued order that held items of these requests was cancelled: they may be ordered again. */
export const notifyOrderCancelled = (requestIds: readonly string[]): Promise<void> =>
  tellRequesters(requestIds, (doc) =>
    notificationsService.notify({
      template: AdministrationTemplates.PurchaseRequestOrderCancelled,
      to: { userId: String(doc.requesterUserId) },
      ...about(doc),
    }),
  );

/** A goods receipt was posted that accepted goods for these requests. */
export const notifyGoodsReceived = (requestIds: readonly string[]): Promise<void> =>
  tellRequesters(requestIds, (doc) =>
    notificationsService.notify({
      template: AdministrationTemplates.PurchaseRequestGoodsReceived,
      to: { userId: String(doc.requesterUserId) },
      ...about(doc),
    }),
  );

const sendDeliveryEnded = (doc: AdministrationPurchaseRequestDoc & { number: string }) =>
  notificationsService.notify({
    template: AdministrationTemplates.PurchaseRequestDeliveryEnded,
    to: { userId: String(doc.requesterUserId) },
    ...about(doc),
  });

/** Goods an order was to bring for these requests will not come: the closed among them are told too. */
export const notifyDeliveryEnded = (requestIds: readonly string[]): Promise<void> =>
  tellRequesters(requestIds, sendDeliveryEnded);

/**
 * The same, to those of these requests that have closed alone: what was cancelled can be ordered again on
 * any other, and on them it cannot.
 */
export const notifyDeliveryEndedOfClosed = (requestIds: readonly string[]): Promise<void> =>
  tellRequesters(requestIds, async (doc) => {
    if (doc.status === 'closed') await sendDeliveryEnded(doc);
  });

/** What was left of the request, or part of it, was cancelled, whoever cancelled it. */
export const notifyRemainderCancelled = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseRequestRemainderCancelled,
      to: { userId: String(doc.requesterUserId) },
      ...about(doc),
    })
    .catch(() => undefined);
};
