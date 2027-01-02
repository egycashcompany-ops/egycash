// How the stock returns' screens read one (P6 plan §6.6, §9.4): pure, so a spec proves each rule without a
// browser, after `lib/stock-issue-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and the record draws those it has a screen for: the
//     edit (P6.W4b), the posting and the cancel (P6.W4a). The form and its signed copy come with theirs.
//   • A DRAFT'S LINE IS MARKED, NOT REFUSED: other returns of the issue may have been posted since it was
//     saved, and the marks say what its posting would be refused for.
//   • DAMAGED GOODS GO ON THE BALANCE AS SOUND ONES DO (OD-43 A), and leave it by a write-off. So a return
//     that brought some says it: to who posts it, and on the posted record for as long as that is read.
import {
  type AdministrationAvailableActionDto,
  type AdministrationPostingStatus,
  type AdministrationStockReturnAction,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnLineDto,
  type AdministrationStockReturnReason,
} from '@ecms/contracts';
import { type ReceiptLineMark } from './goods-receipt-view';

/** What a return to a supplier says of a line is said of a return to the store in the same words. */
const BACK = 'administration.supplierReturns';

/**
 * The posted issues, which are what a return starts from, in one store where one is chosen: the
 * issues' register, where each row opens its record.
 */
export const postedIssuesPath = (warehouseId = ''): string =>
  `/administration/stock-issues?${new URLSearchParams({
    status: 'posted' satisfies AdministrationPostingStatus,
    ...(warehouseId === '' ? {} : { warehouse: warehouseId }),
  }).toString()}`;

/** The acts the record draws, in the order the server lists them. */
export const STOCK_RETURN_RECORD_ACTS = [
  'edit',
  'post',
  'cancel',
] as const satisfies readonly AdministrationStockReturnAction[];

/** A listed act the record has a button for. */
export type StockReturnAct = AdministrationAvailableActionDto & {
  key: (typeof STOCK_RETURN_RECORD_ACTS)[number];
};

/** The record's buttons: what the server listed, of the acts drawn here. */
export const stockReturnActs = ({
  availableActions,
}: Pick<AdministrationStockReturnDetailDto, 'availableActions'>): StockReturnAct[] =>
  STOCK_RETURN_RECORD_ACTS.flatMap((key) =>
    availableActions.flatMap((act): StockReturnAct[] => (act.key === key ? [{ ...act, key }] : [])),
  );

const WORDED = 'other' satisfies AdministrationStockReturnReason;

/** More than may still come back of its line: in the words the posting's refusal has too. */
export const overReturnableMark = (left: number): ReceiptLineMark =>
  left === 0
    ? { key: `${BACK}.refusals.qtyNone` }
    : { key: `${BACK}.lines.overReturnable`, qty: left };

/** That the reason «other» stands without its words. */
export const REASON_WORDS_MISSING = `${BACK}.lines.reasonWordsMissing`;

/** What the posting would be refused for on a draft's line, as things stand now; its unit has its own mark. */
export const stockReturnLineMarks = ({
  qty,
  returnableQty,
  reasonCode,
  reason,
}: Pick<
  AdministrationStockReturnLineDto,
  'qty' | 'reason' | 'reasonCode' | 'returnableQty'
>): ReceiptLineMark[] => [
  ...(returnableQty !== null && qty > returnableQty ? [overReturnableMark(returnableQty)] : []),
  ...(reasonCode === WORDED && reason === null ? [{ key: REASON_WORDS_MISSING }] : []),
];
