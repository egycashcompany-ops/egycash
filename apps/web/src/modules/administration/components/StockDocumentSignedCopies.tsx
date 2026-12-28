// The signed copies of the warehouses' papers (P5 plan §8.1, §9.4; P5.W6a): a goods receipt's, a supplier
// return's and a stock adjustment's, each the one card of a signed copy (`SignedCopyCard.tsx`) with its own
// words, calls and refusals. In a file of their own, as an RFQ's page needs none of their three clients.
//
// A RECEIPT AND A RETURN TAKE THEIR COPY ONCE POSTED, when they have a paper of record, and keep it: neither
// is anything else afterwards. AN ADJUSTMENT TAKES ITS COPY WHILE IT AWAITS ITS DECISION TOO, and one returned
// to a draft keeps the copy it had, which the card goes on showing. A copy filed before the latest
// submission says so and holds nothing back: whoever decides reads what they decide on.
//
// EVERY COPY MAY BE TAKEN OFF by whoever may file it, so none of the three says that it is kept.
import {
  POSTING_IS_POSTED,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationSupplierReturnDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { fetchGoodsReceiptSignedCopy } from '../api/goods-receipts-api';
import {
  useFileGoodsReceiptSignedCopy,
  useRemoveGoodsReceiptSignedCopy,
} from '../api/goods-receipts-queries';
import { fetchStockAdjustmentSignedCopy } from '../api/stock-adjustments-api';
import {
  useFileStockAdjustmentSignedCopy,
  useRemoveStockAdjustmentSignedCopy,
} from '../api/stock-adjustments-queries';
import { fetchSupplierReturnSignedCopy } from '../api/supplier-returns-api';
import {
  useFileSupplierReturnSignedCopy,
  useRemoveSupplierReturnSignedCopy,
} from '../api/supplier-returns-queries';
import { adjustmentRefusalAlert, receiptRefusalAlert, returnRefusalAlert } from '../lib/refusals';
import { showsAdjustmentSignedCopy } from '../lib/stock-adjustment-view';
import { sayGoodsReceiptOutcome } from './GoodsReceiptActionDialogs';
import { SignedCopyCard, notSaved, type SignedCopyCardProps } from './SignedCopyCard';
import { sayStockAdjustmentOutcome } from './StockAdjustmentActionDialogs';
import { saySupplierReturnOutcome } from './SupplierReturnActionDialogs';
import { alertOf } from './act-dialogs';

/** What is said of a write that met the server's own fault: the words name no document. */
const NOT_SAVED = 'administration.rfqs.signedCopy.notSaved';

/** What its page hands each card, whichever document it is of. */
type PageProps = Pick<SignedCopyCardProps, 'onRefused' | 'rereading' | 'unread'>;

/** A posted paper's card has a row of its own: neither record keeps a column for one. */
const WHOLE_ROW = 'lg:col-span-3';

// ── Of a goods receipt ──────────────────────────────────────────────────────

const RECEIPT = 'administration.goodsReceipts';

export const GoodsReceiptSignedCopy = ({
  receipt,
  ...page
}: PageProps & { receipt: AdministrationGoodsReceiptDetailDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFileGoodsReceiptSignedCopy();
  const remove = useRemoveGoodsReceiptSignedCopy();
  return (
    <SignedCopyCard
      {...page}
      of="receipt"
      className={WHOLE_ROW}
      record={receipt}
      copy={receipt.signedCopy}
      shown={POSTING_IS_POSTED[receipt.status]}
      withdrawable
      words={{
        title: t(`${RECEIPT}.signedCopy.title`),
        removeBody: t(`${RECEIPT}.signedCopy.removeBody`),
        moved: t(`${RECEIPT}.refusals.moved`),
        reason: (key) => t(`${RECEIPT}.reasons.${key}`),
      }}
      alert={(error, failed) =>
        alertOf(error, t(`${RECEIPT}.refusals.${failed ? 'staleUnread' : 'stale'}`), (refused) =>
          notSaved(refused) ? t(NOT_SAVED) : receiptRefusalAlert(refused, locale, t),
        )
      }
      say={(outcome, answered) => sayGoodsReceiptOutcome(t, outcome, answered)}
      send={send}
      remove={remove}
      load={() => fetchGoodsReceiptSignedCopy(receipt.id)}
    />
  );
};

// ── Of a supplier return ────────────────────────────────────────────────────

const RETURN = 'administration.supplierReturns';

export const SupplierReturnSignedCopy = ({
  supplierReturn,
  ...page
}: PageProps & { supplierReturn: AdministrationSupplierReturnDetailDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFileSupplierReturnSignedCopy();
  const remove = useRemoveSupplierReturnSignedCopy();
  return (
    <SignedCopyCard
      {...page}
      of="return"
      className={WHOLE_ROW}
      record={supplierReturn}
      copy={supplierReturn.signedCopy}
      shown={POSTING_IS_POSTED[supplierReturn.status]}
      withdrawable
      words={{
        title: t(`${RETURN}.signedCopy.title`),
        removeBody: t(`${RETURN}.signedCopy.removeBody`),
        moved: t(`${RETURN}.refusals.moved`),
        reason: (key) => t(`${RETURN}.reasons.${key}`),
      }}
      alert={(error, failed) =>
        alertOf(error, t(`${RETURN}.refusals.${failed ? 'staleUnread' : 'stale'}`), (refused) =>
          notSaved(refused) ? t(NOT_SAVED) : returnRefusalAlert(refused, locale, t),
        )
      }
      say={(outcome, answered) => saySupplierReturnOutcome(t, outcome, answered)}
      send={send}
      remove={remove}
      load={() => fetchSupplierReturnSignedCopy(supplierReturn.id)}
    />
  );
};

// ── Of a stock adjustment ───────────────────────────────────────────────────

const ADJUSTMENT = 'administration.stockAdjustments';

export const StockAdjustmentSignedCopy = ({
  adjustment,
  ...page
}: PageProps & { adjustment: AdministrationStockAdjustmentDetailDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFileStockAdjustmentSignedCopy();
  const remove = useRemoveStockAdjustmentSignedCopy();
  return (
    <SignedCopyCard
      {...page}
      of="adjustment"
      record={adjustment}
      copy={adjustment.signedCopy}
      shown={showsAdjustmentSignedCopy(adjustment)}
      withdrawable
      words={{
        title: t(`${ADJUSTMENT}.signedCopy.title`),
        removeBody: t(`${ADJUSTMENT}.signedCopy.removeBody`),
        moved: t(`${ADJUSTMENT}.refusals.moved`),
        reason: (key) => t(`${ADJUSTMENT}.reasons.${key}`),
        ...(adjustment.signedCopyStale ? { stale: t(`${ADJUSTMENT}.signedCopy.stale`) } : {}),
      }}
      alert={(error, failed) =>
        alertOf(
          error,
          t(`${ADJUSTMENT}.refusals.${failed ? 'staleUnread' : 'stale'}`),
          (refused) =>
            notSaved(refused) ? t(NOT_SAVED) : adjustmentRefusalAlert(refused, locale, t),
        )
      }
      say={(outcome, answered) => sayStockAdjustmentOutcome(t, outcome, answered)}
      send={send}
      remove={remove}
      load={() => fetchStockAdjustmentSignedCopy(adjustment.id)}
    />
  );
};
