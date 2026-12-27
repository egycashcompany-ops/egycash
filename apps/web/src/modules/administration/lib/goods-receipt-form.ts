// A goods receipt's editor state and the bodies it sends (P5 plan §4.2, §6.12, §9.4; P5.W3b), mirroring the
// contracts: pure, so a spec proves each rule without a browser, after `lib/opening-balance-form.ts`. The
// server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • THE CARDS ARE THE ORDER'S LINES, not the writer's: what the order still brings to the store, then what
//     the draft holds beside it. A line of the order stands once on a receipt, so its id names its card. One
//     left empty did not come and is not sent, and a receipt with no line at all is a draft too.
//   • WHAT IS ACCEPTED FOLLOWS WHAT WAS DELIVERED, up to what is still to come, until somebody types in its
//     box. From there on it is theirs: 0 is an answer, and an emptied box asks for a number. Everything that
//     judges, sends or compares a line reads what its card SHOWS as accepted (`receiptAsShown`).
//   • WHAT IS STILL TO COME MAY NOT BE KNOWN: an order that ended, one delivered whole and one of another
//     branch are read alike, as nothing at all. Unknown says nothing, never 0, and holds no save.
//   • A REASON BELONGS TO WHAT WAS REFUSED. With nothing refused its boxes go and keep their text, and none
//     of it is sent; its words go under `other` alone.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the order or
//     the store, which a draft keeps for good.
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptLine,
  type AdministrationGoodsReceiptLineDto,
  type AdministrationReceivableOrderDto,
  type AdministrationRejectionReason,
  type CreateAdministrationGoodsReceipt,
  type LocalizedString,
  type UpdateAdministrationGoodsReceipt,
} from '@ecms/contracts';
import { orderTakesNoMore } from './goods-receipt-view';
import { QTY_MAX } from './purchase-request-form';
import { mergedBox, saidCount, saidText, wholeNumber } from './quotation-form';
import { overToComeWord, type ReceiptRefusalPlace, type ReceiptRefusalWord } from './refusals';

const ERRORS = 'administration.goodsReceipts.errors';

/** The longest number of the supplier's paper that the contract takes. */
export const DELIVERY_NOTE_MAX = 100;

/** One line of the order as the editor holds it. */
export interface ReceiptLineForm {
  poLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  delivered: string;
  /** Null while nobody has typed in it: it follows `delivered`. */
  accepted: string | null;
  reasonCode: AdministrationRejectionReason | '';
  /** The words of `other`. */
  reason: string;
  notes: string;
}

export interface ReceiptForm {
  deliveryNoteNo: string;
  notes: string;
  lines: ReceiptLineForm[];
}

/** A line with what its card shows as accepted, whoever put it there. */
export interface ShownReceiptLine extends ReceiptLineForm {
  accepted: string;
}

/** The form as it stands on screen: what is judged, sent, and compared with another save. */
export interface ShownReceipt extends ReceiptForm {
  lines: ShownReceiptLine[];
}

type LineId = Pick<ReceiptLineForm, 'poLineId'>;
type Identity = Pick<ReceiptLineForm, 'itemCode' | 'itemId' | 'itemName' | 'poLineId' | 'unitName'>;
/** What is still to come of a line, or null while it is not known. */
export type ToCome = (line: LineId) => number | null;

const isLine =
  ({ poLineId }: LineId) =>
  (other: LineId): boolean =>
    other.poLineId === poLineId;

/** The line with nothing typed on it, whatever else is read off `line`. */
const emptyLine = (line: Identity): ReceiptLineForm => ({
  poLineId: line.poLineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitName: line.unitName,
  delivered: '',
  accepted: null,
  reasonCode: '',
  reason: '',
  notes: '',
});

/** A stored line, its accepted as somebody's own: what they wrote once is not worked out again. */
const storedLine = (line: AdministrationGoodsReceiptLineDto): ShownReceiptLine => ({
  ...emptyLine(line),
  delivered: String(line.deliveredQty),
  accepted: String(line.acceptedQty),
  reasonCode: line.reasonCode ?? '',
  reason: line.reason ?? '',
  notes: line.notes ?? '',
});

/** The form for a draft, or an empty one for a new receipt. */
export const receiptFormFrom = (
  receipt: AdministrationGoodsReceiptDetailDto | null,
): ShownReceipt => ({
  deliveryNoteNo: receipt?.deliveryNoteNo ?? '',
  notes: receipt?.notes ?? '',
  lines: receipt === null ? [] : receipt.lines.map(storedLine),
});

// ── The cards ───────────────────────────────────────────────────────────────

/** Whether anything is typed on a card. A reason that its card hides, for nothing is refused, is not. */
export const receiptLineTyped = ({
  delivered,
  accepted,
  notes,
}: Pick<ReceiptLineForm, 'accepted' | 'delivered' | 'notes'>): boolean =>
  [delivered, accepted ?? '', notes].some((box) => box.trim() !== '');

/**
 * The cards: what the order still brings to the store as the server sent it, then what the draft holds of
 * lines due there no more, then what was typed on a line that a fresh reading dropped, so that no typing
 * goes with one. `base` is the draft that the form stands on.
 */
export const receiptCards = (
  form: ReceiptForm,
  group: AdministrationReceivableOrderDto | null,
  base: AdministrationGoodsReceiptDetailDto | null,
): ReceiptLineForm[] => {
  const known = new Map<string, ReceiptLineForm>();
  for (const line of [...(group?.lines ?? []), ...(base?.lines ?? [])]) {
    known.set(line.poLineId, form.lines.find(isLine(line)) ?? emptyLine(line));
  }
  return [
    ...known.values(),
    ...form.lines.filter((line) => !known.has(line.poLineId) && receiptLineTyped(line)),
  ];
};

/**
 * What is still to come of a line: the group's own figure; else the record's, on a line the draft has; else
 * nothing, where the group was read and has no such line; else not known, for a group that is not there may
 * be of an order that ended, of one delivered whole, or of another branch. An order that takes no more
 * brings nothing to any line, and the note above the form says so once.
 */
export const toComeOf =
  (
    group: AdministrationReceivableOrderDto | null,
    record: AdministrationGoodsReceiptDetailDto | null,
  ): ToCome =>
  (line) => {
    if (record !== null && orderTakesNoMore(record.purchaseOrderStatus)) return null;
    const due = group?.lines.find(isLine(line))?.toComeQty;
    const stored = record?.lines.find(isLine(line))?.toComeQty;
    return due ?? stored ?? (group === null ? null : 0);
  };

/** What a press or a key changes on a card. */
export type ReceiptLineChange = Partial<
  Pick<ReceiptLineForm, 'accepted' | 'delivered' | 'notes' | 'reason' | 'reasonCode'>
>;

/** Accepted follows again once both boxes are empty, and not before: a typed figure never vanishes. */
const followsAgain = (line: ReceiptLineForm): ReceiptLineForm =>
  line.delivered.trim() === '' && line.accepted?.trim() === '' ? { ...line, accepted: null } : line;

/** The form with one card typed on; a card that nobody typed on before is held from here on. */
export const withReceiptLine = (
  form: ReceiptForm,
  card: Identity,
  change: ReceiptLineChange,
): ReceiptForm => {
  const isCard = isLine(card);
  const typed = followsAgain({ ...(form.lines.find(isCard) ?? emptyLine(card)), ...change });
  return {
    ...form,
    lines: form.lines.some(isCard)
      ? form.lines.map((line) => (isCard(line) ? typed : line))
      : [...form.lines, typed],
  };
};

// ── What a card shows ───────────────────────────────────────────────────────

/** A count from `least` to the most a line takes; null for anything else, an empty box too. */
const countIn = (text: string, least: 0 | 1): number | null => {
  const count = wholeNumber(text);
  return count !== null && count >= least && count <= QTY_MAX ? count : null;
};
const deliveredIn = ({ delivered }: Pick<ReceiptLineForm, 'delivered'>): number | null =>
  countIn(delivered, 1);
const acceptedIn = ({ accepted }: ShownReceiptLine): number | null => countIn(accepted, 0);

/**
 * What the accepted box says: what was typed in it, else all that was delivered, up to what is still to
 * come where that is known.
 */
export const acceptedShown = (
  line: Pick<ReceiptLineForm, 'accepted' | 'delivered'>,
  toCome: number | null,
): string => {
  if (line.accepted !== null) return line.accepted;
  const delivered = deliveredIn(line);
  if (delivered === null) return '';
  return String(toCome === null ? delivered : Math.min(delivered, toCome));
};

/** The form as it stands on screen, its lines the cards'. */
export const receiptAsShown = (form: ReceiptForm, toCome: ToCome): ShownReceipt => ({
  ...form,
  lines: form.lines.map((line) => ({ ...line, accepted: acceptedShown(line, toCome(line)) })),
});

/** What was refused of a line, once both its counts say so. */
export const refusedQty = (line: ShownReceiptLine): number | null => {
  const [delivered, accepted] = [deliveredIn(line), acceptedIn(line)];
  return delivered === null || accepted === null || accepted > delivered
    ? null
    : delivered - accepted;
};

/** Whether more came than is still to come, so that not all of it can be accepted. */
export const deliveredOverToCome = (line: ShownReceiptLine, toCome: number | null): boolean =>
  toCome !== null && (deliveredIn(line) ?? 0) > toCome;

/** Whether more is accepted than is still to come, as last read. */
export const acceptedOverToCome = (line: ShownReceiptLine, toCome: number | null): boolean =>
  toCome !== null && (acceptedIn(line) ?? 0) > toCome;

/** Which box of a refused part's reason the posting will ask for; a draft is saved without it. */
export const reasonMissing = (line: ShownReceiptLine): 'reason' | 'reasonCode' | null => {
  if ((refusedQty(line) ?? 0) === 0) return null;
  if (line.reasonCode === '') return 'reasonCode';
  return line.reasonCode === 'other' && line.reason.trim() === '' ? 'reason' : null;
};

// ── What is sent ────────────────────────────────────────────────────────────

/** The lines a save sends, in the cards' order: a refusal names one by its place among them. */
export const sentReceiptLines = ({ lines }: ShownReceipt): ShownReceiptLine[] =>
  lines.filter(receiptLineTyped);

/** What is said of a reason: its words count under `other` alone. */
const reasonSaid = ({ reasonCode, reason }: ReceiptLineForm): [string, string] => [
  reasonCode,
  reasonCode === 'other' ? reason.trim() : '',
];

const sentLine = (line: ShownReceiptLine): AdministrationGoodsReceiptLine => {
  const { reasonCode } = line;
  const [, reason] = reasonSaid(line);
  const notes = line.notes.trim();
  // The contract answers a reason with nothing refused with a bare 400.
  const refused = (refusedQty(line) ?? 0) > 0;
  return {
    poLineId: line.poLineId,
    deliveredQty: wholeNumber(line.delivered) ?? 0,
    acceptedQty: wholeNumber(line.accepted) ?? 0,
    ...(refused && reasonCode !== '' ? { reasonCode } : {}),
    ...(refused && reason !== '' ? { reason } : {}),
    ...(notes === '' ? {} : { notes }),
  };
};

/** What a create sends, `at` the order and the store it starts from: each text only when it says something. */
export const receiptCreateBody = (
  at: Pick<CreateAdministrationGoodsReceipt, 'purchaseOrderId' | 'warehouseId'>,
  shown: ShownReceipt,
): CreateAdministrationGoodsReceipt => {
  const deliveryNoteNo = shown.deliveryNoteNo.trim();
  const notes = shown.notes.trim();
  return {
    purchaseOrderId: at.purchaseOrderId,
    warehouseId: at.warehouseId,
    ...(deliveryNoteNo === '' ? {} : { deliveryNoteNo }),
    ...(notes === '' ? {} : { notes }),
    lines: sentReceiptLines(shown).map(sentLine),
  };
};

const figuresSaid = ({ delivered, accepted }: ShownReceiptLine): string =>
  `${saidCount(delivered)} ${saidCount(accepted)}`;
/** A reason as it counts: none where nothing was refused, though its boxes keep their text. */
const countedReason = (line: ShownReceiptLine): string =>
  JSON.stringify(refusedQty(line) === 0 ? ['', ''] : reasonSaid(line));

/** Whether a save has lines to send: any of them differs from the draft's, their order aside. */
const linesDiffer = (shown: ShownReceipt, base: AdministrationGoodsReceiptDetailDto): boolean => {
  const said = (form: ShownReceipt): string =>
    JSON.stringify(
      sentReceiptLines(form)
        .map((line) => [
          line.poLineId,
          figuresSaid(line),
          countedReason(line),
          saidText(line.notes),
        ])
        .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
    );
  return said(shown) !== said(receiptFormFrom(base));
};

/**
 * What an edit sends besides the version: each text that changed (`null` clears it), and the lines whole
 * when any of them did, since they replace the list.
 */
export const receiptChanges = (
  shown: ShownReceipt,
  base: AdministrationGoodsReceiptDetailDto,
): Omit<UpdateAdministrationGoodsReceipt, 'version'> => {
  const opened = receiptFormFrom(base);
  const text = (typed: string): string | null => (typed.trim() === '' ? null : typed.trim());
  const changes: Omit<UpdateAdministrationGoodsReceipt, 'version'> = {};
  if (saidText(shown.deliveryNoteNo) !== saidText(opened.deliveryNoteNo)) {
    changes.deliveryNoteNo = text(shown.deliveryNoteNo);
  }
  if (saidText(shown.notes) !== saidText(opened.notes)) changes.notes = text(shown.notes);
  if (linesDiffer(shown, base)) changes.lines = sentReceiptLines(shown).map(sentLine);
  return changes;
};

// ── What holds Save ─────────────────────────────────────────────────────────

/** What is wrong with each count of a card, in the words of its own box. */
export interface ReceiptLineErrors {
  delivered: ReceiptRefusalWord | null;
  accepted: ReceiptRefusalWord | null;
}

const errorWord = (
  key: 'accepted' | 'acceptedOverDelivered' | 'delivered',
): ReceiptRefusalWord => ({
  key: `${ERRORS}.${key}`,
  place: null,
});

const acceptedError = (
  line: ShownReceiptLine,
  toCome: number | null,
): ReceiptRefusalWord | null => {
  const [delivered, accepted] = [deliveredIn(line), acceptedIn(line)];
  if (accepted === null) {
    // Empty beside no count of what came, it waits for that one: nothing is asked of it yet.
    return delivered === null && line.accepted.trim() === '' ? null : errorWord('accepted');
  }
  if (delivered !== null && accepted > delivered) return errorWord('acceptedOverDelivered');
  return toCome !== null && accepted > toCome ? overToComeWord(toCome) : null;
};

/**
 * What holds Save, by the line it is on; a card with nothing typed on it holds none. More accepted than is
 * still to come is held for only where the save sends the lines, since the server judges no line that an
 * edit leaves out: whoever mends the note's number alone answers for no line of an older day. Nor where the
 * last reading of what is due failed (`unread`), for its figures may be old: the server is asked instead.
 */
export const receiptErrors = (
  shown: ShownReceipt,
  {
    base,
    toCome,
    unread,
  }: { base: AdministrationGoodsReceiptDetailDto | null; toCome: ToCome; unread: boolean },
): ReadonlyMap<string, ReceiptLineErrors> => {
  const judged = !unread && (base === null || linesDiffer(shown, base));
  return new Map(
    sentReceiptLines(shown).flatMap((line): [string, ReceiptLineErrors][] => {
      const delivered = deliveredIn(line) === null ? errorWord('delivered') : null;
      const accepted = acceptedError(line, judged ? toCome(line) : null);
      return delivered === null && accepted === null
        ? []
        : [[line.poLineId, { delivered, accepted }]];
    }),
  );
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box by
 * box over the draft as it now is, so the next Save never undoes the other one. Both sides' lines meet by
 * the order's line. Its two counts are one value: apart, one side's accepted would meet the other's
 * delivered, and could end above it. Its reason with the words is another, and its notes a third.
 *
 * This reader's counts, where they are kept, bring their reason over a line that refuses nothing there, and
 * their notes too over one that is there no more: that side has none to put in their place. A reason given
 * here to such a line keeps its counts as well, for it is of nothing without them. An accepted that nobody
 * typed (`form` holds what was typed) follows on, unless the draft holds that very figure now.
 *
 * A line that one side does not hold reads as an empty card. So one emptied here comes off, unless its notes
 * were changed there: it stays with those, and asks for what was delivered. `unanswered` is what this
 * reader's unanswered saves sent; one of them may be stored, and a line put back since it went is theirs.
 */
export const rebaseReceipt = (
  opened: ShownReceipt,
  typed: ShownReceipt,
  now: ShownReceipt,
  unanswered: readonly ShownReceipt[] = [],
  form: ReceiptForm = typed,
): ReceiptForm => {
  const text = (read: (from: ShownReceipt) => string): string =>
    mergedBox(saidText, read(opened), read(typed), read(now), unanswered.map(read));
  const mergedLine = (line: ShownReceiptLine): ReceiptLineForm => {
    const empty: ShownReceiptLine = { ...emptyLine(line), accepted: '' };
    const lineIn = (lines: readonly ShownReceiptLine[]): ShownReceiptLine =>
      lines.find(isLine(line)) ?? empty;
    const [here, there] = [lineIn(typed.lines), lineIn(now.lines)];
    const box = (said: (from: ShownReceiptLine) => string): ShownReceiptLine =>
      mergedBox(
        said,
        lineIn(opened.lines),
        here,
        there,
        // A line that a save left out reads as empty, whatever text its card had kept.
        unanswered.map((sent) => lineIn(sentReceiptLines(sent))),
      );
    const reasoned =
      there === empty &&
      countedReason(here) !== countedReason(empty) &&
      box(countedReason) === here;
    const counts = reasoned ? here : box(figuresSaid);
    const { delivered, accepted } = counts;
    const own = counts === here && receiptLineTyped({ delivered, accepted, notes: '' });
    const { reasonCode, reason } =
      own && (refusedQty(there) ?? 0) === 0 ? here : box(countedReason);
    const { notes } = own && there === empty ? here : box((from) => saidText(from.notes));
    const follows =
      own &&
      figuresSaid(here) !== figuresSaid(there) &&
      form.lines.find(isLine(line))?.accepted === null;
    // Shown empty for want of a count of what came, it was typed in by nobody either.
    const waits = accepted.trim() === '' && countIn(delivered, 1) === null;
    return {
      ...empty,
      delivered,
      accepted: follows || waits ? null : accepted,
      reasonCode,
      reason,
      notes,
    };
  };
  return {
    deliveryNoteNo: text(({ deliveryNoteNo }) => deliveryNoteNo),
    notes: text(({ notes }) => notes),
    lines: [...now.lines, ...typed.lines.filter((line) => !now.lines.some(isLine(line)))].map(
      mergedLine,
    ),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/**
 * Whether the form still holds what a refusal's word is about, `sent` the lines its save sent. The order, the
 * store and its branch are not the form's to change, so what is refused of them stands. A line is found by
 * the order's line, for a card's place on screen is not its place in the body: refused for itself, it stands
 * until its card is empty; for what was accepted of it, until that count changes.
 */
export const receiptRefusalStands =
  (sent: readonly ShownReceiptLine[], shown: ShownReceipt) =>
  ({ place }: { place: ReceiptRefusalPlace | null }): boolean => {
    if (place === null) return true;
    const refused = sent[place.line];
    const held = refused === undefined ? undefined : shown.lines.find(isLine(refused));
    if (refused === undefined || held === undefined || !receiptLineTyped(held)) return false;
    return place.part === 'poLineId' || saidCount(held.accepted) === saidCount(refused.accepted);
  };

/**
 * Whether a refusal's word is still said above the form: while it stands, and where nobody has answered it
 * though it stands no more. What nobody typed as accepted follows a newer reading of what is to come by
 * itself, so the card is right again before its reader has looked at it, and only the sentence above tells
 * them why nothing was saved. `form` is what was typed, not what the cards show.
 */
export const receiptRefusalUnanswered = (
  sent: readonly ShownReceiptLine[],
  shown: ShownReceipt,
  form: ReceiptForm,
): ((word: { place: ReceiptRefusalPlace | null }) => boolean) => {
  const stands = receiptRefusalStands(sent, shown);
  return (word) => {
    if (stands(word)) return true;
    const refused = word.place?.part === 'poLineId' ? undefined : sent[word.place?.line ?? -1];
    const typed = refused === undefined ? undefined : form.lines.find(isLine(refused));
    return (
      typed?.accepted === null && saidCount(typed.delivered) === saidCount(refused?.delivered ?? '')
    );
  };
};
