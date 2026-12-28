// A purchase request's files «مرفقات الطلب» (P2 plan §4.3; design §11.4–§11.5, OD-76 A): what the
// requester attaches to explain the need — a spec sheet, a photo of the fault, a memo. The card, its two
// dialogs and its viewer are `DocumentAttachments.tsx`'s, shared since P5.W1b; here are the request's own
// words, its calls and what a file of it may be.
//
// WHO ADDS AND REMOVES is the record's to say (design §22, P2.6 built): files change only while the
// request is a draft, by its requester, under the first write key whose scope finds it and covers
// its Unit (the owner's answer of 2026-11-29), never by the status or the requester alone. After
// submission nobody changes the files the approvers read. No file is required (OD-76 A), so the card
// is told of nothing it `needs`.
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  type AdministrationPurchaseRequestDetailDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { toast } from '../../../shared/ui/toast/toast-store';
import { fetchPurchaseRequestAttachment } from '../api/purchase-requests-api';
import {
  useAddPurchaseRequestAttachment,
  useRemovePurchaseRequestAttachment,
} from '../api/purchase-requests-queries';
import { DocumentAttachments, type DocumentAttachmentsProps } from './DocumentAttachments';

// Its older importers read it here.
export { isolatedLabel } from './DocumentAttachments';

const P = 'administration.purchaseRequests.attachments';
const REFUSALS = 'administration.purchaseRequests.refusals';

/** What a file may be: a phone photo, or a scanned or saved PDF (OD-76 formats (i)). */
const TAKES = {
  mimes: ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  maxMb: ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
};

export const PurchaseRequestAttachments = ({
  request,
  unread,
  rereading,
  onScanPending,
  className,
}: Pick<DocumentAttachmentsProps, 'className' | 'onScanPending' | 'rereading' | 'unread'> & {
  request: AdministrationPurchaseRequestDetailDto;
}): JSX.Element => {
  const t = useT();
  const add = useAddPurchaseRequestAttachment();
  const remove = useRemovePurchaseRequestAttachment();
  return (
    <DocumentAttachments
      of="request"
      record={request}
      takes={TAKES}
      words={{
        title: t(`${P}.title`),
        none: t(`${P}.none`),
        full: t(`${P}.full`),
        labelHint: t(`${P}.labelHint`),
        removeBody: t(`${P}.removeBody`),
        unconfirmed: t(`${P}.unconfirmed`),
        stale: t(`${REFUSALS}.stale`),
        staleUnread: t(`${REFUSALS}.staleUnread`),
        moved: t(`${REFUSALS}.moved`),
      }}
      add={add}
      remove={remove}
      load={(attachmentId) => fetchPurchaseRequestAttachment(request.id, attachmentId)}
      // The server always answers these two with the record: there is no 204 to tell of.
      say={(outcome) => toast.success(outcome)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      {...(className === undefined ? {} : { className })}
    />
  );
};
