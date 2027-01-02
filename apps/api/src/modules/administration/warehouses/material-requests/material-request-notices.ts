// Who a material request's acts tell (P6 plan §11.1), in the stock adjustment's shape: each notice names the
// request by its number, opens it, and carries nothing else: no store, no item, no quantity, no reason. Its
// audience is the one its act names, read when it is sent, and nobody is left out for being the actor (the
// owner's rule of 2026-11-29), but for the last of them, whose rule is that somebody else acted. Each goes
// after the act's commit, best-effort: a notice must never undo an act that was rightly recorded. The daily
// sweep's two sends are the exception: `sendReminder` and `sendStuck` throw, and a failed send fails the run
// for the scheduler to retry. The module's seed spec keeps every template sent here seeded (RK-22), and
// reads each send's `template:` where it is written.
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
import { pairA1Of } from '../../shared/separation-of-duties';
import { materialRequestEntityRef } from './material-request-audit';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

/** One record serves whoever views requests and whoever decides them. */
const READ_KEYS = [
  'administrationMaterialRequest.view',
  'administrationMaterialRequest.approve',
] as const;

/** Whoever holds it in the store's branch gives the request out. */
const ISSUE = 'administrationStockIssue.create';

/** What every notice says of its request: the number, and the request it opens. */
const about = (doc: AdministrationMaterialRequestDoc & { number: string }) =>
  aboutDocument(doc, materialRequestEntityRef);

/** Whoever asked for it, by login. */
const requesterOf = ({ requesterUserId }: AdministrationMaterialRequestDoc) => ({
  userIds: [String(requesterUserId)],
});

/** Submitted, or moved to its next rung: whom it waits on now, by name as the engine read them. */
export const notifyAwaitingDecision = async (
  doc: AdministrationMaterialRequestDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestAwaitingDecision,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The daily sweep's reminder, to the same people once the wait has crossed a Cairo day. It throws. */
export const sendReminder = async (
  doc: AdministrationMaterialRequestDoc,
  approvers: readonly string[],
  stop: ChainStop,
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.MaterialRequestReminder,
      to: { userIds: [...approvers] },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.MaterialRequestReminder, doc, stop) },
  );
};

/**
 * Nobody can decide the request where it stands: the override's holders who can open it, as a purchase
 * request's notice finds them. Left out is whoever asked for it (A1), whom no override lets decide it; a
 * decider of the round (B1) is told, for they may still return it. It throws, as the sweep needs; a decision
 * sends it through `notifyStuck`.
 */
export const sendStuck = async (
  doc: AdministrationMaterialRequestDoc,
  stop: ChainStop,
): Promise<void> => {
  if (!numbered(doc)) return;
  const told = await stuckReaders(
    stuckAudienceOf({
      branchId: doc.branchId,
      chain: doc.approvalChainShape,
      firstUnsettled: stop.firstUnsettled,
    }),
    READ_KEYS,
    pairA1Of(doc),
  );
  if (told.length === 0) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.MaterialRequestStuck,
      to: { userIds: told },
      ...about(doc),
    },
    { idempotencyKey: stopKey(AdministrationTemplates.MaterialRequestStuck, doc, stop) },
  );
};

/** The stuck notice after a decision: best-effort, as every act's notice is. */
export const notifyStuck = (...args: Parameters<typeof sendStuck>): Promise<void> =>
  sendStuck(...args).catch(() => undefined);

/** Its last approval: whoever asked for it. */
export const notifyApproved = async (doc: AdministrationMaterialRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestApproved,
      to: requesterOf(doc),
      ...about(doc),
    })
    .catch(() => undefined);
};

/**
 * Its last approval: whoever gives goods out of its store, as P5 tells them of a late delivery. A key is held
 * by branch and not by store, so every keeper of the branch.
 */
export const notifyReadyToIssue = async (doc: AdministrationMaterialRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestReadyToIssue,
      to: { permission: ISSUE, scope: 'branch', branchId: String(doc.branchId) },
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The store gave some of it out: whoever asked for it, whether or not something is left. */
export const notifyIssued = async (doc: AdministrationMaterialRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestIssued,
      to: requesterOf(doc),
      ...about(doc),
    })
    .catch(() => undefined);
};

/** The chain rejected it: whoever asked for it. */
export const notifyRejected = async (doc: AdministrationMaterialRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestRejected,
      to: requesterOf(doc),
      ...about(doc),
    })
    .catch(() => undefined);
};

/** It came back for amendment: whoever asked for it, whose draft it is again. */
export const notifyReturned = async (doc: AdministrationMaterialRequestDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestReturned,
      to: requesterOf(doc),
      ...about(doc),
    })
    .catch(() => undefined);
};

/** Cancelled while it awaited a decision: whom it waited on, so nobody keeps waiting to decide it. */
export const notifyCancelled = async (
  doc: AdministrationMaterialRequestDoc,
  approvers: readonly string[],
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestCancelled,
      to: { userIds: [...approvers] },
      ...about(doc),
    })
    .catch(() => undefined);
};

/**
 * `endedBy` ended what the store had not given out of it: whoever asked for it is told, for they wait for
 * goods that will not come (P6 plan §1.4, C7), unless it was themselves.
 */
export const notifyUnissuedCancelled = async (
  doc: AdministrationMaterialRequestDoc,
  endedBy: string,
): Promise<void> => {
  if (!numbered(doc) || String(doc.requesterUserId) === endedBy) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.MaterialRequestUnissuedCancelled,
      to: requesterOf(doc),
      ...about(doc),
    })
    .catch(() => undefined);
};
