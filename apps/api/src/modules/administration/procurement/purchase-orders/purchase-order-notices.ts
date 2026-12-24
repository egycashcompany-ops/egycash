// Who a purchase order's acts tell (P4 plan §11.1; P4.8), in the purchase request's shape: each notice
// names the order by its number, opens it, and carries nothing else — no supplier, no item, no amount.
// Its audience is the one its act names, read when it is sent, and nobody is left out for being the
// actor (the owner's rule of 2026-11-29). Each goes after the act's commit, best-effort: a notice must
// never undo an act that was rightly recorded. The daily sweep's two sends are the exception, as the
// requests' are: `sendReminder` and `sendStuck` throw, and a failed send fails the run for the scheduler
// to retry. The module's seed spec keeps every template sent here seeded (RK-22), and reads each send's
// `template:` where it is written.
//
// THE BUYER is whoever wrote the order. NOT TOLD, on purpose: the approvers of an order cancelled after
// it was approved, whose part is done, and the buyer when somebody else cancels it, which its record
// shows. What the requesters of its items hear is the request's to say
// (`purchase-request-notices.ts`): they may not open an order.
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import { stuckAudienceOf } from '../../shared/approval-trail';
import {
  aboutDocument,
  centralHolders,
  numbered,
  stopKey,
  stuckReaders,
  type ChainStop,
} from '../../shared/notices';
import { barredFrom } from '../../shared/separation-of-duties';
import { purchaseOrderEntityRef } from './purchase-order-audit';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { PURCHASE_ORDER_READ_KEYS } from './purchase-order-readers';

const ISSUE = 'administrationPurchaseOrder.issue';

/** What every notice says of its order: the number, and the order it opens. */
const about = (doc: AdministrationPurchaseOrderDoc & { number: string }) =>
  aboutDocument(doc, purchaseOrderEntityRef);

/** The order's buyer, by login: a list, for one the system wrote has none. */
const buyerOf = ({ createdBy }: AdministrationPurchaseOrderDoc): string[] =>
  createdBy === null ? [] : [String(createdBy)];

/** Submitted, or moved to its next rung: whom it waits on now, by name as the engine read them. */
export const notifyAwaitingDecision = async (
  doc: AdministrationPurchaseOrderDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderAwaitingDecision,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The daily sweep's reminder, to the same people once the wait has crossed a Cairo day. It throws. */
export const sendReminder = async (
  doc: AdministrationPurchaseOrderDoc,
  approvers: readonly string[],
  stop: ChainStop,
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseOrderReminder,
      to: { userIds: [...approvers] },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.PurchaseOrderReminder, doc, stop) },
  );
};

/**
 * Nobody can decide the order where it stands: the override's holders who can open it, as a request's
 * notice finds them. Left out are its buyer and submitter (A1) and whoever chose its offer (B3), whom no
 * override lets decide it; a decider of the round (B1) is told, for they may still return it. It throws,
 * as the sweep needs; a decision sends it through `notifyStuck`.
 */
export const sendStuck = async (
  doc: AdministrationPurchaseOrderDoc,
  stop: ChainStop,
): Promise<void> => {
  if (!numbered(doc)) return;
  const told = await stuckReaders(
    stuckAudienceOf({
      branchId: doc.branchId,
      chain: doc.approvalChainShape,
      firstUnsettled: stop.firstUnsettled,
    }),
    PURCHASE_ORDER_READ_KEYS,
    barredFrom({ ...doc, approvalSteps: [] }, 'decide'),
  );
  if (told.length === 0) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseOrderStuck,
      to: { userIds: told },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.PurchaseOrderStuck, doc, stop) },
  );
};

/** The stuck notice after a decision: best-effort, as every act's notice is. */
export const notifyStuck = (...args: Parameters<typeof sendStuck>): Promise<void> =>
  sendStuck(...args).catch(() => undefined);

/**
 * The chain approved the order: its buyer, and whoever may issue it to the supplier — the holders of
 * `.issue` at organization scope who can open it, since buying is central (OD-22 A).
 */
export const notifyApproved = async (doc: AdministrationPurchaseOrderDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await centralHolders(ISSUE, PURCHASE_ORDER_READ_KEYS, doc.branchId)
    .then((issuers) =>
      notificationsService.notify({
        template: AdministrationTemplates.PurchaseOrderApproved,
        to: { userIds: [...buyerOf(doc), ...issuers] },
        ...about(doc),
      }),
    )
    .catch(() => undefined);
};

/** The chain rejected the order: its buyer alone. */
export const notifyRejected = async (doc: AdministrationPurchaseOrderDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderRejected,
      to: { userIds: buyerOf(doc) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The order came back for amendment: its buyer, whose draft it is again. */
export const notifyReturned = async (doc: AdministrationPurchaseOrderDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderReturned,
      to: { userIds: buyerOf(doc) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** Cancelled while it awaited a decision: whom it waited on, so nobody keeps waiting to decide it. */
export const notifyCancelled = async (
  doc: AdministrationPurchaseOrderDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderCancelled,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};
