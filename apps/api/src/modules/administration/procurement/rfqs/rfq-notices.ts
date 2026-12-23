// Who an RFQ tells (P3 plan §11; P3.8; OD-61 A), in the purchase request's shape: each notice names
// the RFQ by its number, opens it, and carries nothing personal, no supplier and no price. Its
// audience is the one its act names, read when it is sent, and nobody is left out for being the
// actor (the owner's rule of 2026-11-29). The close of bidding tells after its commit, best-effort:
// a notice must never undo an act that was rightly recorded. The daily sweep's send is the
// exception, as the purchase requests' two are: notifying is all its run does, so `sendBiddingDue`
// throws, and a failed send fails the run for the scheduler to retry. The module's seed spec keeps
// every template sent here seeded (RK-22), and reads each send's `template:` where it is written.
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import { aboutDocument, numbered } from '../../shared/notices';
import { rfqEntityRef } from './rfq-audit';
import type { AdministrationRfqDoc } from './rfq.model';

const AWARD = 'administrationRfq.award';

/** What every notice says of its RFQ: the number, and the RFQ it opens. */
const about = (doc: AdministrationRfqDoc & { number: string }) => aboutDocument(doc, rfqEntityRef);

/**
 * Bidding is closed and the offers wait for their award (RF3): the holders of `.award` at
 * organization scope, each once however many roles give it to them. Buying is central (OD-22 A), so a
 * branch's holder is not told, nor a delegate, whose grant is a branch's.
 */
export const notifyAwaitingAward = async (doc: AdministrationRfqDoc): Promise<void> => {
  if (!numbered(doc)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.RfqAwaitingAward,
      to: { permission: AWARD, scope: 'organization' },
      ...about(doc),
    })
    .catch(() => undefined);
};

/**
 * The response time has passed and bidding is still open: whoever issued the RFQ, and nobody else. By
 * login, as a purchase request's requester is told: an issuer who has left or whose account is
 * disabled is still the one named. Its key is the template and the RFQ alone, with no day in it, so
 * the reminder is sent once whatever is run again: the response time cannot move after the issue.
 * It throws: only the sweep sends it, and a send that failed must fail the run.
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
