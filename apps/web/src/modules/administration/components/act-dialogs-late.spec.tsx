// What each dialog of a document's acts hands over for a refusal that comes after its reader closed it
// (P4.W4): its own title, which names the act; its document's number, or whose quotation or which file it
// is about; the words the refusal would have had in the dialog; and, to put back after a moved version, what
// was entered. How they are told, and a moved version's own words, are the hook's
// (`act-dialog-hooks.spec.ts`); the signed copy's dialogs, a chosen file and an award's choices are their
// own specs'.
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ActDialogs from './act-dialogs';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { receiptDraft } from '../goods-receipt-fixtures';
import { materialPending } from '../material-request-fixtures';
import { act as listed, purchaseRequestDetail } from '../purchase-request-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { quotation as quotationOf, rfqComparison, rfqDetail, rfqDraft } from '../rfq-fixtures';
import { ar, renderScreen } from '../screen-fixtures';
import { adjustmentDetail, openingDraft } from '../stock-fixtures';
import { issueDraft } from '../stock-issue-fixtures';
import { stockReturnDraft } from '../stock-return-fixtures';
import { returnDraft } from '../supplier-return-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { AwardDialog } from './AwardDialog';
import {
  CancelMaterialRequestRemainderDialog,
  CancelPurchaseOrderRemainderDialog,
  CancelPurchaseRequestRemainderDialog,
} from './CancelRemainderDialog';
import { ClosePurchaseOrderDialog } from './ClosePurchaseOrderDialog';
import { CancelGoodsReceiptDialog, PostGoodsReceiptDialog } from './GoodsReceiptActionDialogs';
import {
  CancelMaterialRequestDialog,
  DecideMaterialRequestDialog,
  ReturnMaterialRequestDialog,
  SubmitMaterialRequestDialog,
} from './MaterialRequestActionDialogs';
import {
  CancelOpeningBalanceDialog,
  PostOpeningBalanceDialog,
} from './OpeningBalanceActionDialogs';
import {
  CancelPurchaseOrderDialog,
  DecidePurchaseOrderDialog,
  IssuePurchaseOrderDialog,
  ReturnPurchaseOrderDialog,
} from './PurchaseOrderActionDialogs';
import { DocumentAttachments } from './DocumentAttachments';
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
import {
  CancelStockAdjustmentDialog,
  DecideStockAdjustmentDialog,
  ReturnStockAdjustmentDialog,
  SubmitStockAdjustmentDialog,
} from './StockAdjustmentActionDialogs';
import { CancelStockIssueDialog, PostStockIssueDialog } from './StockIssueActionDialogs';
import { CancelStockReturnDialog, PostStockReturnDialog } from './StockReturnActionDialogs';
import { SubmitPurchaseOrderDialog } from './SubmitPurchaseOrderDialog';
import {
  CancelSupplierReturnDialog,
  PostSupplierReturnDialog,
} from './SupplierReturnActionDialogs';
import { sayGoneOrDone, useClosedWhenActGone, useRefusedPress } from './act-dialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const TYPED = 'ما كتبه المستخدم';
/** What a box was set to. */
const boxes = vi.hoisted(() => ({ set: [] as unknown[] }));
// Every box opens with something typed in it.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      initial === ''
        ? ['ما كتبه المستخدم', (next: unknown) => void boxes.set.push(next)]
        : actual.useState(initial),
  };
});
vi.mock('./act-dialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof ActDialogs>();
  return {
    ...actual,
    useRefusedPress: vi.fn(actual.useRefusedPress),
    useClosedWhenActGone: vi.fn(actual.useClosedWhenActGone),
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});

const adjustment = adjustmentDetail();
/** Both its acts are pressed on a draft, which has no number. */
const opening = openingDraft();
/** Nor has this one, of both its acts: it goes by its order's. */
const receipt = receiptDraft();
/** Nor this one: it goes by its receipt's. */
const supplierReturn = returnDraft();
/** Nor this one: it goes by its request's. */
const stockIssue = issueDraft();
/** Nor this one: it goes by its issue's. */
const stockReturn = stockReturnDraft();
const order = orderDetail();
const request = purchaseRequestDetail();
const material = materialPending();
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
  ['purchaseOrders', 'end short', <ClosePurchaseOrderDialog {...read} order={order} />],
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
  ['materialRequests', 'submit', <SubmitMaterialRequestDialog {...read} request={material} />],
  ['materialRequests', 'decide', <DecideMaterialRequestDialog {...read} request={material} />],
  ['materialRequests', 'return', <ReturnMaterialRequestDialog {...read} request={material} />],
  [
    'materialRequests',
    'cancel',
    <CancelMaterialRequestDialog {...read} request={material} act="cancel" />,
  ],
  [
    'materialRequests',
    'withdraw',
    <CancelMaterialRequestDialog {...read} request={material} act="withdraw" />,
  ],
  [
    'materialRequests',
    'cancel the rest',
    <CancelMaterialRequestRemainderDialog {...read} request={material} />,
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
  ['stockAdjustments', 'submit', <SubmitStockAdjustmentDialog {...read} adjustment={adjustment} />],
  ['stockAdjustments', 'decide', <DecideStockAdjustmentDialog {...read} adjustment={adjustment} />],
  ['stockAdjustments', 'return', <ReturnStockAdjustmentDialog {...read} adjustment={adjustment} />],
  ['stockAdjustments', 'cancel', <CancelStockAdjustmentDialog {...read} adjustment={adjustment} />],
  ['openingBalances', 'post an opening', <PostOpeningBalanceDialog {...read} opening={opening} />],
  [
    'openingBalances',
    'cancel an opening',
    <CancelOpeningBalanceDialog {...read} opening={opening} />,
  ],
  ['goodsReceipts', 'post a receipt', <PostGoodsReceiptDialog {...read} receipt={receipt} />],
  ['goodsReceipts', 'cancel a receipt', <CancelGoodsReceiptDialog {...read} receipt={receipt} />],
  [
    'supplierReturns',
    'post a return',
    <PostSupplierReturnDialog {...read} supplierReturn={supplierReturn} effect={null} />,
  ],
  [
    'supplierReturns',
    'cancel a return',
    <CancelSupplierReturnDialog {...read} supplierReturn={supplierReturn} />,
  ],
  ['stockIssues', 'post an issue', <PostStockIssueDialog {...read} issue={stockIssue} />],
  ['stockIssues', 'cancel an issue', <CancelStockIssueDialog {...read} issue={stockIssue} />],
  [
    'stockReturns',
    'post a stock return',
    <PostStockReturnDialog {...read} stockReturn={stockReturn} />,
  ],
  [
    'stockReturns',
    'cancel a stock return',
    <CancelStockReturnDialog {...read} stockReturn={stockReturn} />,
  ],
] as const;
const ABOUT = {
  purchaseOrders: order.number,
  purchaseRequests: request.number,
  materialRequests: material.number,
  rfqs: rfq.number,
  // Over another page by then, a supplier alone would not say which RFQ's.
  quotations: `${quotation.rfqNumber ?? ''} — ${supplier}`,
  stockAdjustments: adjustment.number,
  openingBalances: isolatedLabel(opening.warehouse.name.ar),
  goodsReceipts: isolatedLabel(receipt.purchaseOrderNumber),
  supplierReturns: isolatedLabel(supplierReturn.goodsReceiptNumber),
  stockIssues: isolatedLabel(stockIssue.materialRequestNumber),
  stockReturns: isolatedLabel(stockReturn.stockIssueNumber),
};

/** The acts that ask for nothing in words. A file and an award's choices are their own specs'. */
const NOTHING_TYPED: readonly string[] = [
  'submit',
  'issue',
  'close the bidding',
  'replace the file',
  'post an opening',
  'cancel an opening',
  'post a receipt',
  'cancel a receipt',
  'post a return',
  'cancel a return',
  'post an issue',
  'cancel an issue',
  'post a stock return',
  'cancel a stock return',
];

const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);

describe('a refusal that comes after its dialog was closed', () => {
  it.each(DIALOGS)('is told by the dialog’s own title and words: %s, %s', (of, act, element) => {
    renderScreen({ element, route: '/', path: '/', keys: [] });
    const [, told, say, putBack] = vi.mocked(useRefusedPress).mock.lastCall ?? [];
    expect(told).toEqual({
      act: vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].title,
      of: ABOUT[of],
    });
    expect(ABOUT[of]).not.toBeNull();
    const refused = {
      error: forbidden,
      adjustment,
      opening,
      order,
      request,
      rfq,
      quotation,
      receipt,
      supplierReturn,
      issue: stockIssue,
      stockReturn,
      record: order,
      comparison: rfqComparison(),
      sent: [],
      unanswered: false,
    };
    expect(say?.(refused as never)).toMatch(/^[^a-z]+$/iu);
    boxes.set = [];
    putBack?.();
    expect(boxes.set).toEqual(NOTHING_TYPED.includes(act) ? [] : [TYPED]);
  });

  it('names the keeper’s cancel of the rest as what they do: its own title says how the request stands', () => {
    const kept = materialPending({
      availableActions: [listed('cancelRemainder', 'administrationStockIssue.create')],
    });
    renderScreen({
      element: <CancelMaterialRequestRemainderDialog {...read} request={kept} />,
      route: '/',
      path: '/',
      keys: [],
    });
    expect(vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].title).toBe(
      ar('administration.materialRequests.acts.cancelRemainder.keeper'),
    );
    expect(vi.mocked(useRefusedPress).mock.lastCall?.[1]).toEqual({
      act: ar('administration.materialRequests.dialogs.cancelRemainder.keeperAct'),
      of: kept.number,
    });
  });

  it('names a draft RFQ by its subject, which has no number, and one with neither by its act alone', () => {
    const named = (Which: typeof IssueRfqDialog, subject: string | null): unknown => {
      const element = <Which {...read} rfq={rfqDraft({ subject })} />;
      renderScreen({ element, route: '/', path: '/', keys: [] });
      return vi.mocked(useRefusedPress).mock.lastCall?.[1].of;
    };
    for (const Which of [IssueRfqDialog, CancelRfqDialog]) {
      expect(named(Which, 'توريد ورق')).toBe(isolatedLabel('توريد ورق'));
      expect(named(Which, null)).toBeNull();
    }
  });

  it.each(DIALOGS)('is not called refused where it may have landed: %s, %s', (of, act, element) => {
    vi.mocked(useClosedWhenActGone).mockClear();
    renderScreen({ element, route: '/', path: '/', keys: [] });
    // An order's record tells whether its act landed, and so do every stock document's and an award's.
    const tells =
      [
        'purchaseOrders',
        'stockAdjustments',
        'openingBalances',
        'goodsReceipts',
        'supplierReturns',
        'stockIssues',
        'stockReturns',
      ].includes(of) || ['award', 'cancel the rest'].includes(act);
    expect(vi.mocked(useClosedWhenActGone).mock.lastCall?.[6]).toBe(
      tells ? undefined : sayGoneOrDone,
    );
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

  it('is told of a file to add by the name its card is handed, of a document with no number yet', () => {
    const write = { mutateAsync: () => Promise.resolve(undefined), isPending: false };
    const named = (name?: string): unknown => {
      vi.mocked(useRefusedPress).mockClear();
      renderScreen({
        element: (
          <DocumentAttachments
            of="opening"
            record={opening}
            {...(name === undefined ? {} : { name })}
            takes={{ mimes: [], maxMb: 1 }}
            words={{} as never}
            add={write}
            remove={write}
            load={() => Promise.resolve(new Blob())}
            say={() => undefined}
            unread={false}
            rereading={false}
            onScanPending={() => undefined}
          />
        ),
        route: '/',
        path: '/',
        keys: [],
      });
      return vi.mocked(useRefusedPress).mock.calls[0]?.[1].of;
    };
    expect([named(ABOUT.openingBalances), named()]).toEqual([ABOUT.openingBalances, null]);
  });
});
