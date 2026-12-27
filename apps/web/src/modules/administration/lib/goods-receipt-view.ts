// How the goods receipts' screens read one (P5 plan §6.12, §9.4): pure, so a spec proves each rule without
// a browser, after `lib/opening-balance-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and only one with a screen is drawn. The edit
//     has none before P5.W3b, so nothing stands for it yet.
//   • A DRAFT'S LINE IS MARKED, NOT REFUSED: it is saved as it is, and the marks say what its posting will
//     ask for, now that other receipts of the order may have been posted since.
import {
  ADMINISTRATION_GOODS_RECEIPT_ACTIONS,
  PO_RECEIVABLE,
  type AdministrationAvailableActionDto,
  type AdministrationGoodsReceiptAction,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptLineDto,
  type AdministrationPurchaseOrderStatus,
  type AdministrationRejectionReason,
} from '@ecms/contracts';

const P = 'administration.goodsReceipts';

/** The listed acts that have a screen. */
const DRAWN = ['cancel'] as const satisfies readonly AdministrationGoodsReceiptAction[];
type DrawnAction = (typeof DRAWN)[number];
const isDrawn = (key: AdministrationGoodsReceiptAction): key is DrawnAction =>
  (DRAWN as readonly string[]).includes(key);

/** A listed act the record has a button for. */
export type GoodsReceiptAct = AdministrationAvailableActionDto & { key: DrawnAction };

/** The record's buttons: what the server listed, in the contracts' order. */
export const goodsReceiptActs = ({
  availableActions,
}: Pick<AdministrationGoodsReceiptDetailDto, 'availableActions'>): GoodsReceiptAct[] =>
  ADMINISTRATION_GOODS_RECEIPT_ACTIONS.filter(isDrawn).flatMap((key) =>
    availableActions.flatMap((act): GoodsReceiptAct[] =>
      act.key === key ? [{ ...act, key }] : [],
    ),
  );

/**
 * Whether the order a draft was written on takes no more goods. A status of null is an order that was not
 * found, which says nothing of whether it ended.
 */
export const orderTakesNoMore = (status: AdministrationPurchaseOrderStatus | null): boolean =>
  status !== null && !PO_RECEIVABLE[status];

/** What is said in amber under a draft's line, and the figure its sentence names. */
export interface ReceiptLineMark {
  key: string;
  qty?: number;
}

const WORDED = 'other' satisfies AdministrationRejectionReason;

/**
 * What the posting will ask of a draft's line, `status` its order's. Once the order takes no more, what is
 * to come of every line is 0, and the note above says why: no line says it again.
 */
export const receiptLineMarks = (
  line: Pick<
    AdministrationGoodsReceiptLineDto,
    'acceptedQty' | 'rejectedQty' | 'reasonCode' | 'reason' | 'toComeQty'
  >,
  status: AdministrationPurchaseOrderStatus | null,
): ReceiptLineMark[] => {
  const { toComeQty } = line;
  const over =
    toComeQty !== null && !orderTakesNoMore(status) && line.acceptedQty > toComeQty
      ? [{ key: `${P}.lines.overToCome`, qty: toComeQty }]
      : [];
  if (line.rejectedQty === 0) return over;
  if (line.reasonCode === null) return [...over, { key: `${P}.lines.reasonMissing` }];
  return line.reasonCode === WORDED && line.reason === null
    ? [...over, { key: `${P}.lines.reasonWordsMissing` }]
    : over;
};
