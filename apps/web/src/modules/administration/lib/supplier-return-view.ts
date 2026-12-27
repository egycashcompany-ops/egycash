// How the supplier returns' screens read one (P5 plan §6.12, §7.9, §9.4): pure, so a spec proves each rule
// without a browser, after `lib/goods-receipt-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1): the dialogs of the posting and the cancel. A
//     draft's edit has no page before P5.W4b, so nothing stands for it yet.
//   • A RETURN IS WHOLLY ONE OF TWO, goods that go back or a correction of the receipt (OD-84 B). The server
//     keeps no such word: the reason of its lines says which.
//   • WHAT BECOMES OF THE QUANTITY ON THE ORDER IS THE SERVER'S WORD, for a draft and for a posted return
//     alike, and is never worked out from the order here.
//   • A DRAFT'S LINE IS MARKED, NOT REFUSED: other returns of the receipt may have been posted since it was
//     saved, and the marks say what its posting would be refused for.
import {
  type AdministrationAvailableActionDto,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnAction,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnLineDto,
  type AdministrationSupplierReturnReason,
} from '@ecms/contracts';
import { type ReceiptLineMark } from './goods-receipt-view';

const P = 'administration.supplierReturns';

/** The acts the record draws, in the order the server lists them: those that have a screen. */
export const SUPPLIER_RETURN_RECORD_ACTS = [
  'post',
  'cancel',
] as const satisfies readonly AdministrationSupplierReturnAction[];

/** A listed act the record has a button for. */
export type SupplierReturnAct = AdministrationAvailableActionDto & {
  key: (typeof SUPPLIER_RETURN_RECORD_ACTS)[number];
};

/** The record's buttons: what the server listed, of the acts drawn here. */
export const supplierReturnActs = ({
  availableActions,
}: Pick<AdministrationSupplierReturnDetailDto, 'availableActions'>): SupplierReturnAct[] =>
  SUPPLIER_RETURN_RECORD_ACTS.flatMap((key) =>
    availableActions.flatMap((act): SupplierReturnAct[] =>
      act.key === key ? [{ ...act, key }] : [],
    ),
  );

const CORRECTS = 'entryError' satisfies AdministrationSupplierReturnReason;
const WORDED = 'other' satisfies AdministrationSupplierReturnReason;

/** Goods that go back to the supplier, or a receipt typed wrong and put right. */
export type SupplierReturnKind = 'correction' | 'goods';

/** Which of the two a return is, or null while no line says. */
export const returnKindOf = (
  lines: readonly Pick<AdministrationSupplierReturnLineDto, 'reasonCode'>[],
): SupplierReturnKind | null => {
  if (lines.length === 0) return null;
  return lines.every(({ reasonCode }) => reasonCode === CORRECTS) ? 'correction' : 'goods';
};

/**
 * What to say of the order: what a posting did to it, or what posting a draft would do, `outcome` being what
 * the receipt's own read answers now. Null where nothing is said: a cancelled return, one with no line yet,
 * and a draft whose outcome is not known.
 */
export const returnEffectKey = (
  {
    status,
    gaveBack,
    lines,
  }: Pick<AdministrationSupplierReturnDetailDto, 'gaveBack' | 'lines' | 'status'>,
  outcome: AdministrationReturnableLinesDto['outcome'] | undefined,
): string | null => {
  if (gaveBack !== null) return `${P}.order.${gaveBack ? 'tookBack' : 'unchanged'}`;
  const kind = returnKindOf(lines);
  return status === 'draft' && kind !== null && outcome !== undefined
    ? `${P}.effects.${outcome[kind]}`
    : null;
};

/** What the posting would be refused for on a draft's line, as things stand now. */
export const returnLineMarks = ({
  qty,
  returnableQty,
  reasonCode,
  reason,
}: Pick<
  AdministrationSupplierReturnLineDto,
  'qty' | 'reason' | 'reasonCode' | 'returnableQty'
>): ReceiptLineMark[] => [
  ...(returnableQty !== null && qty > returnableQty
    ? [{ key: `${P}.lines.overReturnable`, qty: returnableQty }]
    : []),
  ...(reasonCode === WORDED && reason === null ? [{ key: `${P}.lines.reasonWordsMissing` }] : []),
];

/** Why goods go back, each reason in words, on one line. */
export const returnReasonWords = (
  reasons: readonly AdministrationSupplierReturnReason[],
  t: (key: string) => string,
): string => reasons.map((reason) => t(`${P}.reasonCodes.${reason}`)).join(' · ');
