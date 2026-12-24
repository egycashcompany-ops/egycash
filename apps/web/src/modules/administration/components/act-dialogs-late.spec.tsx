// What each dialog of a document's acts hands over for a refusal that comes after its reader closed it
// (P4.W4): its own title, which names the act, its document's number, and the words the refusal would have
// had in the dialog. How they are told, and a moved version's own words, are the hook's (`act-dialog-hooks.spec.ts`); the signed copy's dialogs are their own
// spec's.
import { describe, expect, it, vi } from 'vitest';
import type * as ActDialogs from './act-dialogs';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { renderScreen } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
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
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from './PurchaseRequestActionDialogs';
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
] as const;

describe('a refusal that comes after its dialog was closed', () => {
  it.each(DIALOGS)('is told by the dialog’s own title and words: %s, %s', (of, _act, element) => {
    renderScreen({ element, route: '/', path: '/', keys: [] });
    const [, told, say] = vi.mocked(useRefusedPress).mock.lastCall ?? [];
    expect(told).toEqual({
      act: vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].title,
      of: (of === 'purchaseOrders' ? order : request).number,
    });
    const error = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
    const refused = { error, order, request, record: order, sent: [], unanswered: false };
    expect(say?.(refused as never)).toMatch(/^[^a-z]+$/iu);
  });
});
