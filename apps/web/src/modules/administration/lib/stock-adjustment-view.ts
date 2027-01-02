// How the stock adjustments' screens read one (P5 plan §6.7, §9.4): pure, so a spec proves each rule
// without a browser, after `lib/purchase-order-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and the record draws those it has a screen for:
//     the edit's page (P5.W1c), the dialogs of the submission, the decision, the return and the cancel, and
//     the print. The server lists the signed copy too, which is its own card's.
//   • WHAT THE STORE IS SHORT OF is worked out here as the posting does it: each line of an item is asked
//     in the document's order, from what the lines before it left. It only marks the lines: a draft may be
//     submitted short, for the stock may come before the last approval, which is judged by the server.
//   • WHAT IS WRITTEN OFF NEEDS SOMETHING TO SHOW FOR IT, by the submission's own rule (OD-76 A): a file
//     that waits for its scan counts, and one found infected or gone does not.
import {
  ADJ_TAKES_SIGNED_COPY,
  directionOf,
  type AdministrationAvailableActionDto,
  type AdministrationStockAdjustmentAction,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentLineDto,
  type AdministrationStockAdjustmentStatus,
  type AdministrationStockDocumentFileDto,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import { type Tone } from '../../../shared/ui/Badge';
import { decidedByReader as decidedAStep } from './purchase-order-view';
import { panelOffers } from './purchase-request-view';

// ── Words and tones ─────────────────────────────────────────────────────────

/** Each status's pill: one posted has moved its stock, so it is the green of what is settled. */
export const STOCK_ADJUSTMENT_STATUS_TONE: Readonly<
  Record<AdministrationStockAdjustmentStatus, Tone>
> = {
  draft: 'neutral',
  pendingApproval: 'warning',
  posted: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

/** The word an adjustment without a number goes by, as an order's: a draft, or one cancelled as one. */
export const stockAdjustmentUnnumberedKey = (
  status: AdministrationStockAdjustmentStatus,
): string =>
  status === 'draft'
    ? 'administration.stockAdjustments.unnumbered'
    : 'administration.stockAdjustments.noNumber';

/** Whether cancelling asks a reason: of one that took a number, one returned to a draft too. */
export const stockAdjustmentCancelNeedsReason = ({ number }: { number: string | null }): boolean =>
  number !== null;

// ── The acts ────────────────────────────────────────────────────────────────

/** The acts the record draws, in the order the server lists them. */
export const STOCK_ADJUSTMENT_RECORD_ACTS = [
  'edit',
  'submit',
  'decide',
  'return',
  'print',
  'cancel',
] as const satisfies readonly AdministrationStockAdjustmentAction[];

/** A listed act the record has a button for. */
export type StockAdjustmentAct = AdministrationAvailableActionDto & {
  key: (typeof STOCK_ADJUSTMENT_RECORD_ACTS)[number];
};

/** Where the record draws each listed act. */
export interface StockAdjustmentActs {
  header: StockAdjustmentAct[];
  /** The decision and the return, while the approval panel offers them. */
  panel: StockAdjustmentAct[];
}

/**
 * The record's buttons: what the server listed, of the acts drawn here. A decision or a return listed
 * while the panel offers none comes up to the header, so each is drawn once.
 */
export const stockAdjustmentActs = ({
  availableActions,
  approvalTrail,
}: Pick<
  AdministrationStockAdjustmentDetailDto,
  'approvalTrail' | 'availableActions'
>): StockAdjustmentActs => {
  const acts = STOCK_ADJUSTMENT_RECORD_ACTS.flatMap((key) =>
    availableActions.flatMap((act): StockAdjustmentAct[] =>
      act.key === key ? [{ ...act, key }] : [],
    ),
  );
  const offers = panelOffers(approvalTrail);
  const inPanel = ({ key }: StockAdjustmentAct): boolean =>
    offers && (key === 'decide' || key === 'return');
  return { header: acts.filter((act) => !inPanel(act)), panel: acts.filter(inPanel) };
};

/**
 * Whether the record has a card for the signed copy, as an order's: while the adjustment takes one, filed
 * or not, and after that for the one it kept, on a draft it was returned to as on a rejected one.
 */
export const showsAdjustmentSignedCopy = ({
  status,
  signedCopy,
}: Pick<AdministrationStockAdjustmentDetailDto, 'signedCopy' | 'status'>): boolean =>
  ADJ_TAKES_SIGNED_COPY[status] || signedCopy !== null;

// ── What the store is short of ──────────────────────────────────────────────

/** A line as the rule of short lines asks it, of any document: `key` is how its caller finds it again. */
export interface ShortLineAsk {
  key: string;
  itemId: string;
  kind: AdministrationStockMovementKind;
  qty: number;
}

/**
 * The lines the store cannot meet, by their key, each with what there is of its item at its turn. One
 * that is short is left out, and those after it go on without it. An item whose figure is unknown marks
 * nothing.
 */
export const shortOnHand = (
  lines: readonly ShortLineAsk[],
  onHandOf: (itemId: string) => number | undefined,
): ReadonlyMap<string, number> => {
  const left = new Map<string, number>();
  const short = new Map<string, number>();
  for (const { key, itemId, kind, qty } of lines) {
    const there = left.get(itemId) ?? onHandOf(itemId);
    if (there === undefined) continue;
    const after = directionOf(kind, 'onHand') === 'in' ? there + qty : there - qty;
    if (after < 0) short.set(key, there);
    else left.set(itemId, after);
  }
  return short;
};

/**
 * The record's lines that the store cannot meet as it stands now, by `lineId`. A line that takes out says
 * what is there of its item, for all of the item's lines together. None does once the document has ended.
 * A stock issue's lines are asked here too, each of them one that takes out.
 */
export const shortNow = ({
  lines,
}: {
  lines: readonly (Pick<AdministrationStockAdjustmentLineDto, 'lineId' | 'onHandQty'> &
    Omit<ShortLineAsk, 'key'>)[];
}): ReadonlyMap<string, number> => {
  const onHand = new Map(
    lines.flatMap(({ itemId, onHandQty }) =>
      onHandQty === null ? [] : [[itemId, onHandQty] as const],
    ),
  );
  return shortOnHand(
    lines.map(({ lineId, itemId, kind, qty }) => ({ key: lineId, itemId, kind, qty })),
    (itemId) => onHand.get(itemId),
  );
};

// ── The evidence ────────────────────────────────────────────────────────────

/**
 * What a write-off still lacks before its adjustment may be submitted: a file, or another one, since none
 * of those there can be opened. Null when it lacks nothing, and where nothing is written off.
 */
export const evidenceNeed = ({
  lines,
  attachments,
}: {
  lines: readonly Pick<AdministrationStockAdjustmentLineDto, 'kind'>[];
  attachments: readonly Pick<AdministrationStockDocumentFileDto, 'scanStatus'>[];
}): 'needed' | 'neededOther' | null => {
  if (!lines.some(({ kind }) => kind === 'writeOff')) return null;
  if (attachments.length === 0) return 'needed';
  return attachments.some(({ scanStatus }) => scanStatus !== null && scanStatus !== 'blocked')
    ? null
    : 'neededOther';
};

// ── An act no answer came to ────────────────────────────────────────────────

/**
 * Whether the adjustment was submitted since the press made on `pressed`. Its status would not say: a
 * draft returned for amendment keeps the day it was submitted on.
 */
export const submittedSince = (
  now: Pick<AdministrationStockAdjustmentDetailDto, 'submittedAt'>,
  pressed: Pick<AdministrationStockAdjustmentDetailDto, 'submittedAt'>,
): boolean => now.submittedAt !== null && now.submittedAt !== pressed.submittedAt;

/**
 * Whether this reader decided a step of the round on the page, or settled it: the trail is not there to
 * ask once the adjustment's department has left its branch, and who posted or rejected it still is.
 */
export const decidedByReader = (
  adjustment: Pick<
    AdministrationStockAdjustmentDetailDto,
    'approvalTrail' | 'postedByUserId' | 'rejectedByUserId'
  >,
  readerId: string | undefined,
): boolean =>
  readerId !== undefined &&
  (decidedAStep(adjustment, readerId) ||
    adjustment.postedByUserId === readerId ||
    adjustment.rejectedByUserId === readerId);
