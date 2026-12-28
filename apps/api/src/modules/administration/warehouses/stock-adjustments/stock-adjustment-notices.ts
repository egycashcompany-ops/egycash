// Who a stock adjustment's acts tell (P5 plan §11.1; P5.11a), in the purchase order's shape: each notice
// names the adjustment by its number, opens it, and carries nothing else — no store, no item, no
// quantity, no reason. Its audience is the one its act names, read when it is sent, and nobody is left out
// for being the actor (the owner's rule of 2026-11-29). Each goes after the act's commit, best-effort: a
// notice must never undo an act that was rightly recorded. The daily sweep's two sends are the exception,
// as the orders' are: `sendReminder` and `sendStuck` throw, and a failed send fails the run for the
// scheduler to retry. The module's seed spec keeps every template sent here seeded (RK-22), and reads
// each send's `template:` where it is written.
//
// WHAT BECOMES OF IT IS TOLD TO WHOEVER WROTE IT, and not to a colleague who submitted it for them: any
// holder of `.create` in the branch may finish another's draft (OD-10 A), whose record shows the rest.
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import { stuckAudienceOf } from '../../shared/approval-trail';
import {
  aboutDocument,
  numbered,
  stopKey,
  stuckReaders,
  type ChainStop,
} from '../../shared/notices';
import { barredFrom } from '../../shared/separation-of-duties';
import { stockAdjustmentEntityRef } from './stock-adjustment-audit';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

/** One record serves whoever views adjustments and whoever decides them. */
const READ_KEYS = [
  'administrationStockAdjustment.view',
  'administrationStockAdjustment.approve',
] as const;

/** What every notice says of its adjustment: the number, and the adjustment it opens. */
const about = (doc: AdministrationStockAdjustmentDoc & { number: string }) =>
  aboutDocument(doc, stockAdjustmentEntityRef);

/** Whoever wrote it, by login: a list, for one the system wrote has none. */
const writerOf = ({ createdBy }: AdministrationStockAdjustmentDoc): string[] =>
  createdBy === null ? [] : [String(createdBy)];

/** Submitted, or moved to its next rung: whom it waits on now, by name as the engine read them. */
export const notifyAwaitingDecision = async (
  doc: AdministrationStockAdjustmentDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.StockAdjustmentAwaitingDecision,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The daily sweep's reminder, to the same people once the wait has crossed a Cairo day. It throws. */
export const sendReminder = async (
  doc: AdministrationStockAdjustmentDoc,
  approvers: readonly string[],
  stop: ChainStop,
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.StockAdjustmentReminder,
      to: { userIds: [...approvers] },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.StockAdjustmentReminder, doc, stop) },
  );
};

/**
 * Nobody can decide the adjustment where it stands: the override's holders who can open it, as an order's
 * notice finds them. Left out are whoever wrote it and whoever submitted it (A1), whom no override lets
 * decide it; a decider of the round (B1) is told, for they may still return it. It throws, as the sweep
 * needs; a decision sends it through `notifyStuck`.
 */
export const sendStuck = async (
  doc: AdministrationStockAdjustmentDoc,
  stop: ChainStop,
): Promise<void> => {
  if (!numbered(doc)) return;
  const told = await stuckReaders(
    stuckAudienceOf({
      branchId: doc.branchId,
      departmentId: doc.departmentId,
      chain: doc.approvalChainShape,
      firstUnsettled: stop.firstUnsettled,
    }),
    READ_KEYS,
    barredFrom({ ...doc, approvalSteps: [] }, 'decide'),
  );
  if (told.length === 0) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.StockAdjustmentStuck,
      to: { userIds: told },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.StockAdjustmentStuck, doc, stop) },
  );
};

/** The stuck notice after a decision: best-effort, as every act's notice is. */
export const notifyStuck = (...args: Parameters<typeof sendStuck>): Promise<void> =>
  sendStuck(...args).catch(() => undefined);

/** Its last approval posted it: whoever wrote it, for nothing of it is left to do. */
export const notifyApproved = async (doc: AdministrationStockAdjustmentDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.StockAdjustmentApproved,
      to: { userIds: writerOf(doc) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The chain rejected it: whoever wrote it. */
export const notifyRejected = async (doc: AdministrationStockAdjustmentDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.StockAdjustmentRejected,
      to: { userIds: writerOf(doc) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** It came back for amendment: whoever wrote it, whose draft it is again. */
export const notifyReturned = async (doc: AdministrationStockAdjustmentDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.StockAdjustmentReturned,
      to: { userIds: writerOf(doc) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** Cancelled while it awaited a decision: whom it waited on, so nobody keeps waiting to decide it. */
export const notifyCancelled = async (
  doc: AdministrationStockAdjustmentDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.StockAdjustmentCancelled,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};
