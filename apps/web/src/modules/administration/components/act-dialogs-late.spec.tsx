// What each dialog of a document's acts hands over for a refusal that comes after its reader closed it
// (P4.W4): its own title, which names the act; its document's number, or whose quotation or which file it
// is about; and the words the refusal would have had in the dialog. How they are told, and a moved
// version's own words, are the hook's (`act-dialog-hooks.spec.ts`); the signed copy's dialogs are their own
// spec's.
import { describe, expect, it, vi } from 'vitest';
import type * as ActDialogs from './act-dialogs';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { quotation as quotationOf, rfqComparison, rfqDetail } from '../rfq-fixtures';
import { ar, renderScreen } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { AwardDialog } from './AwardDialog';
import {
  CancelPurchaseOrderRemainderDialog,
  CancelPurchaseRequestRemainderDialog,
} from './CancelRemainderDialog';
import {
  CancelPurchaseOrderDialog,
  DecidePurchaseOrderDialog,
  IssuePurchaseOrderDialog,
  ReturnPurchaseOrderDialog,
} from './PurchaseOrderActionDialogs';
import { PurchaseRequestAttachments, isolatedLabel } from './PurchaseRequestAttachments';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from './PurchaseRequestActionDialogs';
import { WithdrawQuotationDialog } from './QuotationsCard';
import { ReplaceQuotationFileDialog } from './ReplaceQuotationFileDialog';
import { CancelRfqDialog, CloseRfqBiddingDialog, IssueRfqDialog } from './RfqActionDialogs';
import { SubmitPurchaseOrderDialog } from './SubmitPurchaseOrderDialog';
import { useRefusedPress } from './act-dialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
vi.mock('./act-dialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof ActDialogs>();
  return { ...actual, useRefusedPress: vi.fn(actual.useRefusedPress) };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});

const order = orderDetail();
const request = purchaseRequestDetail();
const rfq = rfqDetail();
const quotation = quotationOf();
/** Whose quotation it is: the reader knows each by its supplier. */
const supplier = isolatedLabel(quotation.supplier.name.ar);
const read = { open: true, onClose: () => undefined, unread: false, rereading: false };
const DIALOGS = [
  ['purchaseOrders', 'submit', <SubmitPurchaseOrderDialog {...read} order={order} />],
  ['purchaseOrders', 'decide', <DecidePurchaseOrderDialog {...read} order={order} />],
  ['purchaseOrders', 'return', <ReturnPurchaseOrderDialog {...read} order={order} />],
  ['purchaseOrders', 'issue', <IssuePurchaseOrderDialog {...read} order={order} />],
  ['purchaseOrders', 'cancel', <CancelPurchaseOrderDialog {...read} order={order} />],
  [
    'purchaseOrders',
    'cancel a part',
    <CancelPurchaseOrderRemainderDialog {...read} order={order} />,
  ],
  ['purchaseRequests', 'submit', <SubmitPurchaseRequestDialog {...read} request={request} />],
  ['purchaseRequests', 'decide', <DecidePurchaseRequestDialog {...read} request={request} />],
  ['purchaseRequests', 'return', <ReturnPurchaseRequestDialog {...read} request={request} />],
  [
    'purchaseRequests',
    'cancel',
    <CancelPurchaseRequestDialog {...read} request={request} act="cancel" />,
  ],
  [
    'purchaseRequests',
    'withdraw',
    <CancelPurchaseRequestDialog {...read} request={request} act="withdraw" />,
  ],
  [
    'purchaseRequests',
    'cancel the rest',
    <CancelPurchaseRequestRemainderDialog {...read} request={request} />,
  ],
  ['rfqs', 'issue', <IssueRfqDialog {...read} rfq={rfq} />],
  ['rfqs', 'close the bidding', <CloseRfqBiddingDialog {...read} rfq={rfq} />],
  ['rfqs', 'cancel', <CancelRfqDialog {...read} rfq={rfq} />],
  ['rfqs', 'award', <AwardDialog {...read} rfq={rfq} />],
  [
    'quotations',
    'replace the file',
    <ReplaceQuotationFileDialog {...read} quotation={quotation} />,
  ],
  [
    'quotations',
    'withdraw',
    <WithdrawQuotationDialog
      {...read}
      quotation={quotation}
      issued
      onWithdrawn={() => undefined}
    />,
  ],
] as const;
const ABOUT = {
  purchaseOrders: order.number,
  purchaseRequests: request.number,
  rfqs: rfq.number,
  quotations: supplier,
};

const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);

describe('a refusal that comes after its dialog was closed', () => {
  it.each(DIALOGS)('is told by the dialog’s own title and words: %s, %s', (of, _act, element) => {
    renderScreen({ element, route: '/', path: '/', keys: [] });
    const [, told, say] = vi.mocked(useRefusedPress).mock.lastCall ?? [];
    expect(told).toEqual({
      act: vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].title,
      of: ABOUT[of],
    });
    expect(ABOUT[of]).not.toBeNull();
    const refused = {
      error: forbidden,
      order,
      request,
      rfq,
      quotation,
      record: order,
      comparison: rfqComparison(),
      sent: [],
      unanswered: false,
    };
    expect(say?.(refused as never)).toMatch(/^[^a-z]+$/iu);
  });

  it('is told of a request’s files by the request to add one, and by the file to remove one', () => {
    vi.mocked(useRefusedPress).mockClear();
    renderScreen({
      element: (
        <PurchaseRequestAttachments
          request={request}
          unread={false}
          rereading={false}
          onScanPending={() => undefined}
        />
      ),
      route: '/',
      path: '/',
      keys: [],
    });
    const FILES = 'administration.purchaseRequests.attachments';
    // No file is asked about yet; which one is, is `purchase-request-file-dialogs.spec.tsx`'s.
    expect(vi.mocked(useRefusedPress).mock.calls.map(([open, told]) => [open, told])).toEqual([
      [false, { act: ar(`${FILES}.add`), of: request.number }],
      [false, { act: ar(`${FILES}.remove`), of: null }],
    ]);
    for (const [, , say] of vi.mocked(useRefusedPress).mock.calls)
      expect(say({ error: forbidden } as never)).toMatch(/^[^a-z]+$/iu);
  });
});
