// How the stock issues' screens read one (P6 plan §6.6, §9.4): pure, so a spec proves each rule without a
// browser, after `lib/goods-receipt-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and the record draws those it has a screen for: a
//     draft's edit (P6.W3b), its posting (P6.W5a) and its cancel (P6.W3a), and a posted one's return (P6.W4b).
//     The paper comes with its own.
//   • A DRAFT'S LINE IS MARKED, NOT REFUSED: it is saved as it is, and the marks say what its posting would
//     be refused for, now that others may have taken of the same request and the same store since.
import {
  type AdministrationAvailableActionDto,
  type AdministrationStockIssueAction,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueLineDto,
} from '@ecms/contracts';
import { type ReceiptLineMark } from './goods-receipt-view';
import { shortNow } from './stock-adjustment-view';

const P = 'administration.stockIssues';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** The acts the record draws, in the order the server lists them. */
export const STOCK_ISSUE_RECORD_ACTS = [
  'edit',
  'post',
  'cancel',
  'return',
] as const satisfies readonly AdministrationStockIssueAction[];

/** A listed act the record has a button for. */
export type StockIssueAct = AdministrationAvailableActionDto & {
  key: (typeof STOCK_ISSUE_RECORD_ACTS)[number];
};

/** The record's buttons: what the server listed, of the acts drawn here. */
export const stockIssueActs = ({
  availableActions,
}: Pick<AdministrationStockIssueDetailDto, 'availableActions'>): StockIssueAct[] =>
  STOCK_ISSUE_RECORD_ACTS.flatMap((key) =>
    availableActions.flatMap((act): StockIssueAct[] => (act.key === key ? [{ ...act, key }] : [])),
  );

/**
 * That a draft's line gives out more than is left of it. Once its request takes no issue, what is left of
 * every line is 0, and the note above says why: no line says it again.
 */
export const overLeftMark = (
  { qty, leftQty }: Pick<AdministrationStockIssueLineDto, 'leftQty' | 'qty'>,
  issuable: boolean | null,
): ReceiptLineMark | null => {
  if (leftQty === null || issuable !== true || qty <= leftQty) return null;
  return leftQty === 0
    ? { key: `${P}.lines.leftNone` }
    : { key: `${P}.lines.overLeft`, qty: leftQty };
};

/** What there is of an item, for a line that the store cannot meet. */
export const shortMark = (there: number): ReceiptLineMark =>
  there === 0 ? { key: `${STOCK}.lines.shortNone` } : { key: `${STOCK}.lines.short`, qty: there };

/**
 * The lines that the store cannot meet as it stands now, by `lineId`, each with what there is for it at its
 * turn. Whoever may not edit the issue is told nothing of what the store holds, and sees no mark.
 */
export const shortMarks = (
  lines: readonly Pick<
    AdministrationStockIssueLineDto,
    'itemId' | 'lineId' | 'onHandQty' | 'qty'
  >[],
): ReadonlyMap<string, ReceiptLineMark> =>
  new Map(
    [...shortNow({ lines: lines.map((line) => ({ ...line, kind: 'issue' })) })].map(
      ([lineId, there]) => [lineId, shortMark(there)],
    ),
  );
