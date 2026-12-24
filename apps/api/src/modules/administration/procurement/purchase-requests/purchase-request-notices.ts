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
// for quotation since P3.8.
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import { rbacService } from '../../../../platform/rbac';
import { type StuckAudience } from '../../shared/approval-trail';
import { aboutDocument, centralHolders, numbered } from '../../shared/notices';
import { inPairA1 } from '../../shared/separation-of-duties';
import { purchaseRequestEntityRef } from './purchase-request-audit';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

const VIEW = 'administrationPurchaseRequest.view';
const APPROVE = 'administrationPurchaseRequest.approve';
const RFQ_CREATE = 'administrationRfq.create';
const OVERRIDE = 'approval.override';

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
  stop: { firstUnsettled: number; cairoDay: string },
): Promise<void> => {
  if (approvers.length === 0 || !numbered(doc)) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseRequestReminder,
      to: { userIds: [...approvers] },
      ...about(doc),
    },
    {
      idempotencyKey: [
        AdministrationTemplates.PurchaseRequestReminder,
        String(doc._id),
        String(stop.firstUnsettled),
        stop.cairoDay,
      ].join(':'),
    },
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
 * Nobody can decide the request where it stands (PRQ-2 (b); P2 plan §8.6): the `approval.override`
 * holders of the audience its rungs left choose (`stuckAudienceOf`), kept only if they also hold
 * `.view` or `.approve` there — the two keys a record's read tries, so each one told can open it —
 * and sent as a list of users. Pair A1 is left out (the owner's answer of 2026-11-29): the
 * requester may neither decide nor return the request, so the notice asks nothing of them; pair B1
 * is kept, since a decider of the round may still return it. Its key carries the first unsettled
 * rung and the Cairo date, the daily sweep's own (P2 plan §11.2), so a rerun that day, or the sweep
 * after this decision, tells nobody twice of one stop, while a request that moves on and stops
 * again is reported again. It throws, as the sweep needs; a decision sends it through
 * `notifyStuck`.
 */
export const sendStuck = async (
  doc: AdministrationPurchaseRequestDoc,
  audience: StuckAudience,
  stop: { firstUnsettled: number; cairoDay: string },
): Promise<void> => {
  if (!numbered(doc)) return;
  const holders = (key: string): Promise<string[]> =>
    audience.scope === 'organization'
      ? rbacService.listUserIdsWithPermission(key, 'organization')
      : rbacService.listUserIdsWithPermission(key, 'branch', audience.branchId);
  const [overrides, viewers, approvers] = await Promise.all([
    holders(OVERRIDE),
    holders(VIEW),
    holders(APPROVE),
  ]);
  const readers = new Set([...viewers, ...approvers]);
  const told = overrides.filter((id) => readers.has(id) && !inPairA1(doc, id));
  if (told.length === 0) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.PurchaseRequestStuck,
      to: { userIds: told },
      ...about(doc),
    },
    {
      idempotencyKey: [
        AdministrationTemplates.PurchaseRequestStuck,
        String(doc._id),
        String(stop.firstUnsettled),
        stop.cairoDay,
      ].join(':'),
    },
  );
};

/** The stuck notice after a decision: best-effort, as every act's notice is. */
export const notifyStuck = (...args: Parameters<typeof sendStuck>): Promise<void> =>
  sendStuck(...args).catch(() => undefined);
