// Who an RFQ tells (P3 plan §11; P3.8; OD-61 A), in the purchase request's shape: each notice names the
// RFQ by its number, opens it, and carries nothing personal, no supplier and no price. Its audience is
// the one its act names, read when it is sent, and nobody is left out for being the actor (the owner's
// rule of 2026-11-29). The close of bidding and, since P4.8, the award tell after their commit,
// best-effort: a notice must never undo an act that was rightly recorded. The daily sweep's send is the
// exception, as the purchase requests' two are: notifying is all its run does, so `sendBiddingDue`
// throws, and a failed send fails the run for the scheduler to retry. The module's seed spec keeps
// every template sent here seeded (RK-22), and reads each send's `template:` where it is written.
import { AdministrationTemplates, QUOTATION_EDITABLE } from '@ecms/contracts';
import { fileService } from '../../../../platform/files';
import { notificationsService } from '../../../../platform/notifications';
import { cairoYmd } from '../../shared/cairo-day';
import { aboutDocument, centralHolders, numbered } from '../../shared/notices';
import { administrationQuotationService as quotations, isExpired } from '../quotations/index';
import { rfqEntityRef } from './rfq-audit';
import type { AdministrationRfqDoc } from './rfq.model';

const AWARD = 'administrationRfq.award';
const VIEW = 'administrationRfq.view';
const ORDER_CREATE = 'administrationPurchaseOrder.create';

/** What every notice says of its RFQ: the number, and the RFQ it opens. */
const about = (doc: AdministrationRfqDoc & { number: string }) => aboutDocument(doc, rfqEntityRef);

/**
 * Whether an offer of the RFQ may still be awarded: received, not expired today, and its file not
 * deleted. One whose file is archived or blocked, or whose supplier is retired, counts, since each
 * may be put right after the close. An expired offer cannot be, as none is recorded or edited then;
 * nor can a deleted file, which Files does not restore and no new version may follow.
 */
const hasOfferToAward = async (rfq: AdministrationRfqDoc): Promise<boolean> => {
  const today = cairoYmd(new Date());
  const inHand = (await quotations.ofRfq(String(rfq._id))).filter(
    ({ status, validUntil }) => QUOTATION_EDITABLE[status] && !isExpired(validUntil, today),
  );
  // Files answers for each file it still has, an archived one among them, and leaves out the rest.
  const files = await fileService.statesOf(
    inHand.map(({ quotationFile }) => String(quotationFile.fileId)),
  );
  return files.size > 0;
};

/**
 * Bidding is closed and the offers wait for their award (RF3): the holders of `.award` at
 * organization scope who may open the RFQ, each once however many roles give it to them. Buying is
 * central (OD-22 A), so a branch's holder is not told, nor a delegate, whose grant is a branch's.
 * With no offer left to award nothing awaits anybody, the RFQ can only be cancelled, and nobody is
 * told.
 */
export const notifyAwaitingAward = async (rfq: AdministrationRfqDoc): Promise<void> => {
  if (!numbered(rfq)) return;
  await (async () => {
    if (!(await hasOfferToAward(rfq))) return;
    await notificationsService.notify({
      template: AdministrationTemplates.RfqAwaitingAward,
      to: { userIds: await centralHolders(AWARD, [VIEW], rfq.branchId) },
      ...about(rfq),
    });
  })().catch(() => undefined);
};

/**
 * The RFQ is awarded and its order can be written (RF4): the holders of the order's `.create` at
 * organization scope who may open the RFQ, for writing it starts there.
 */
export const notifyAwaitingOrder = async (rfq: AdministrationRfqDoc): Promise<void> => {
  if (!numbered(rfq)) return;
  await centralHolders(ORDER_CREATE, [VIEW], rfq.branchId)
    .then((buyers) =>
      notificationsService.notify({
        template: AdministrationTemplates.RfqAwaitingOrder,
        to: { userIds: buyers },
        ...about(rfq),
      }),
    )
    .catch(() => undefined);
};

/**
 * The response time has passed and bidding is still open: whoever issued the RFQ, and nobody else. By
 * login, as a purchase request's requester is told: an issuer who has left, whose account is disabled
 * or who no longer holds an RFQ key is still the one named. Its key is the template and the RFQ
 * alone, with no day in it, so the reminder is sent once whatever is run again: the response time
 * cannot move after the issue. It throws: only the sweep sends it, and a send that failed must fail
 * the run.
 */
export const sendBiddingDue = async (doc: AdministrationRfqDoc): Promise<void> => {
  if (!numbered(doc) || doc.issuedByUserId === null) return;
  await notificationsService.notify(
    {
      template: AdministrationTemplates.RfqBiddingDue,
      to: { userId: String(doc.issuedByUserId) },
      ...about(doc),
    },
    { idempotencyKey: [AdministrationTemplates.RfqBiddingDue, String(doc._id)].join(':') },
  );
};
