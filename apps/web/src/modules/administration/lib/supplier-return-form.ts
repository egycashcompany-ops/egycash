// A supplier return's editor state and the bodies it sends (P5 plan §4.2, §6.12, §9.4; P5.W4b), mirroring
// the contracts: pure, so a spec proves each rule without a browser, after `lib/goods-receipt-form.ts`. The
// server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • ONE QUESTION COMES FIRST: do goods go back, or was the receipt typed wrong? The answer is the whole
//     return's (OD-84 B), and is never chosen for the writer. A correction puts its one reason on every
//     line, and the reasons of goods keep what was typed in them, out of sight. The server stores no answer:
//     a draft's lines say it, and one with no line asks again.
//   • THE CARDS ARE THE RECEIPT'S LINES, not the writer's: what is left to return, then what the draft holds
//     beside it. A line of the receipt stands once on a return, so its id names its card. A quantity is never
//     filled in, one left empty does not go back and is not sent, and a return with no line is a draft too.
//   • WHAT IS LEFT is the newest reading's, for other returns of the receipt may be posted meanwhile. Where
//     nothing says, nothing is said of it, never 0, and no save is held.
//   • A LINE OF GOODS SAYS WHY before it is saved, for the contract takes none without its reason; the words
//     of `other` may wait for the posting, and go under it alone.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the receipt,
//     which a draft keeps for good.
import {
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnLine,
  type AdministrationSupplierReturnLineDto,
  type AdministrationSupplierReturnReason,
  type CreateAdministrationSupplierReturn,
  type LocalizedString,
  type UpdateAdministrationSupplierReturn,
} from '@ecms/contracts';
import { QTY_MAX } from './purchase-request-form';
import { mergedBox, saidCount, saidText, wholeNumber } from './quotation-form';
import { overReturnableWord, type ReturnRefusalPlace, type ReturnRefusalWord } from './refusals';
import { returnKindOf, type SupplierReturnKind } from './supplier-return-view';

const CORRECTS = 'entryError' satisfies AdministrationSupplierReturnReason;
const WORDED = 'other' satisfies AdministrationSupplierReturnReason;

/** Why goods go back. A receipt typed wrong is no such reason: it is the other answer to the question. */
export type GoodsReturnReason = Exclude<AdministrationSupplierReturnReason, typeof CORRECTS>;
const isOfGoods = (reason: AdministrationSupplierReturnReason): reason is GoodsReturnReason =>
  reason !== CORRECTS;
/** The reasons a line of goods is given, in the contract's order. */
export const GOODS_RETURN_REASONS: readonly GoodsReturnReason[] =
  ADMINISTRATION_SUPPLIER_RETURN_REASONS.filter(isOfGoods);

/** One line of the receipt as the editor holds it. */
export interface ReturnLineForm {
  grnLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: string;
  /** Of goods alone: a correction shows no reason, and what was chosen here waits. */
  reasonCode: GoodsReturnReason | '';
  /** The words of `other`. */
  reason: string;
  notes: string;
}

export interface ReturnForm {
  /** Which of the two the whole return is; null until somebody answers. */
  kind: SupplierReturnKind | null;
  notes: string;
  lines: ReturnLineForm[];
}

/** What a draft's record says of what the form holds. */
type StoredReturn = Pick<AdministrationSupplierReturnDetailDto, 'lines' | 'notes'>;
type Reading = Pick<AdministrationReturnableLinesDto, 'lines'>;
type LineId = Pick<ReturnLineForm, 'grnLineId'>;
type Identity = Pick<ReturnLineForm, 'grnLineId' | 'itemCode' | 'itemId' | 'itemName' | 'unitName'>;
/** What is left to return of a line, or null while it is not known. */
export type LeftToReturn = (line: LineId) => number | null;

const isLine =
  ({ grnLineId }: LineId) =>
  (other: LineId): boolean =>
    other.grnLineId === grnLineId;

/** The line with nothing typed on it, whatever else is read off `line`. */
const emptyLine = (line: Identity): ReturnLineForm => ({
  grnLineId: line.grnLineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitName: line.unitName,
  qty: '',
  reasonCode: '',
  reason: '',
  notes: '',
});

const storedLine = (line: AdministrationSupplierReturnLineDto): ReturnLineForm => ({
  ...emptyLine(line),
  qty: String(line.qty),
  reasonCode: isOfGoods(line.reasonCode) ? line.reasonCode : '',
  reason: line.reason ?? '',
  notes: line.notes ?? '',
});

/** The form for a draft, or an empty one for a new return. */
export const returnFormFrom = (supplierReturn: StoredReturn | null): ReturnForm => ({
  kind: returnKindOf(supplierReturn?.lines ?? []),
  notes: supplierReturn?.notes ?? '',
  lines: (supplierReturn?.lines ?? []).map(storedLine),
});

// ── The cards ───────────────────────────────────────────────────────────────

/** Whether a card says anything of its line. A reason alone does not: it is of a quantity or of nothing. */
export const returnLineTyped = ({ qty, notes }: Pick<ReturnLineForm, 'notes' | 'qty'>): boolean =>
  [qty, notes].some((box) => box.trim() !== '');

/**
 * The cards: what is left of the receipt as the server sent it, then what the draft holds of lines with
 * nothing left, then what was typed on a line that a fresh reading dropped, so that no typing goes with one.
 * `base` is the draft that the form stands on.
 */
export const returnCards = (
  form: ReturnForm,
  reading: Reading | null,
  base: StoredReturn | null,
): ReturnLineForm[] => {
  const known = new Map<string, ReturnLineForm>();
  for (const line of [...(reading?.lines ?? []), ...(base?.lines ?? [])]) {
    known.set(line.grnLineId, form.lines.find(isLine(line)) ?? emptyLine(line));
  }
  return [
    ...known.values(),
    ...form.lines.filter((line) => !known.has(line.grnLineId) && returnLineTyped(line)),
  ];
};

/**
 * What is left to return of a line: the reading's own figure, and nothing of a line it does not list, for it
 * lists every one that has some left; the record's, where no reading was ever answered; else not known.
 */
export const leftToReturn =
  (reading: Reading | null, record: StoredReturn | null): LeftToReturn =>
  (line) =>
    reading === null
      ? (record?.lines.find(isLine(line))?.returnableQty ?? null)
      : (reading.lines.find(isLine(line))?.returnableQty ?? 0);

/** What a press or a key changes on a card. */
export type ReturnLineChange = Partial<
  Pick<ReturnLineForm, 'notes' | 'qty' | 'reason' | 'reasonCode'>
>;

/** The form with one card typed on; a card that nobody typed on before is held from here on. */
export const withReturnLine = (
  form: ReturnForm,
  card: Identity,
  change: ReturnLineChange,
): ReturnForm => {
  const isCard = isLine(card);
  const typed = { ...(form.lines.find(isCard) ?? emptyLine(card)), ...change };
  return {
    ...form,
    lines: form.lines.some(isCard)
      ? form.lines.map((line) => (isCard(line) ? typed : line))
      : [...form.lines, typed],
  };
};

// ── What a card shows ───────────────────────────────────────────────────────

/** A quantity the contract takes; null for anything else, an empty box too. */
const qtyIn = ({ qty }: Pick<ReturnLineForm, 'qty'>): number | null => {
  const count = wholeNumber(qty);
  return count !== null && count >= 1 && count <= QTY_MAX ? count : null;
};

/** Whether more goes back than is left, as last read. */
export const overReturnable = (line: ReturnLineForm, left: number | null): boolean =>
  left !== null && (qtyIn(line) ?? 0) > left;

/** Whether `other` lacks the words that the posting will ask for; a draft is saved without them. */
export const reasonWordsMissing = ({ reasonCode, reason }: ReturnLineForm): boolean =>
  reasonCode === WORDED && reason.trim() === '';

// ── What is sent ────────────────────────────────────────────────────────────

/**
 * The lines a save sends, in the cards' order: a refusal names one by its place among them. None before the
 * question is answered, for no card is drawn until then.
 */
export const sentReturnLines = ({ kind, lines }: ReturnForm): ReturnLineForm[] =>
  kind === null ? [] : lines.filter(returnLineTyped);

/** What the boxes of a reason say: its words count under `other` alone. */
const reasonSaid = ({ reasonCode, reason }: ReturnLineForm): string =>
  JSON.stringify([reasonCode, reasonCode === WORDED ? reason.trim() : '']);

/** What each line sends, whatever its boxes keep out of sight. */
const sentLines = (form: ReturnForm): AdministrationSupplierReturnLine[] =>
  sentReturnLines(form).map((line) => {
    const reason = form.kind === 'goods' && line.reasonCode === WORDED ? line.reason.trim() : '';
    const notes = line.notes.trim();
    return {
      grnLineId: line.grnLineId,
      qty: wholeNumber(line.qty) ?? 0,
      // Save waits until every line of goods has one (`returnErrors`).
      reasonCode: form.kind === 'goods' ? (line.reasonCode as GoodsReturnReason) : CORRECTS,
      ...(reason === '' ? {} : { reason }),
      ...(notes === '' ? {} : { notes }),
    };
  });

/** What a create sends, of the receipt it starts from: the notes only when they say something. */
export const returnCreateBody = (
  goodsReceiptId: string,
  shown: ReturnForm,
): CreateAdministrationSupplierReturn => {
  const notes = shown.notes.trim();
  return { goodsReceiptId, ...(notes === '' ? {} : { notes }), lines: sentLines(shown) };
};

/** Whether a save has lines to send: any of them differs from the draft's, their order aside. */
const linesDiffer = (shown: ReturnForm, base: StoredReturn): boolean => {
  const said = (form: ReturnForm): string =>
    JSON.stringify(
      sentReturnLines(form)
        .map((line) => [
          line.grnLineId,
          saidCount(line.qty),
          form.kind === 'goods' ? reasonSaid(line) : CORRECTS,
          saidText(line.notes),
        ])
        .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
    );
  return said(shown) !== said(returnFormFrom(base));
};

/**
 * What an edit sends besides the version: the notes when they changed (`null` clears them), and the lines
 * whole when any of them did, since they replace the list. An answer changed over no line at all is nothing
 * to send: the server would have nowhere to keep it.
 */
export const returnChanges = (
  shown: ReturnForm,
  base: StoredReturn,
): Omit<UpdateAdministrationSupplierReturn, 'version'> => ({
  ...(saidText(shown.notes) === saidText(base.notes ?? '')
    ? {}
    : { notes: shown.notes.trim() === '' ? null : shown.notes.trim() }),
  ...(linesDiffer(shown, base) ? { lines: sentLines(shown) } : {}),
});

// ── What holds Save ─────────────────────────────────────────────────────────

/** What is wrong with a card: its quantity, in the words of its own box, and a reason nobody chose. */
export interface ReturnLineErrors {
  qty: ReturnRefusalWord | null;
  reasonCode: boolean;
}

/**
 * Whether the question holds Save. A new return is one of the two or it is nothing; a draft that holds no
 * line may have its notes mended with the question open.
 */
export const kindMissing = ({ kind }: ReturnForm, base: StoredReturn | null): boolean =>
  base === null && kind === null;

/**
 * What holds Save, by the line it is on; a card with nothing typed on it holds none. More than is left is
 * held for only where the save sends the lines, since the server judges no line that an edit leaves out:
 * whoever mends the notes alone answers for no return posted since. Nor where the last reading of what is
 * left failed (`unread`), for its figures may be old: the server is asked instead.
 */
export const returnErrors = (
  shown: ReturnForm,
  { base, left, unread }: { base: StoredReturn | null; left: LeftToReturn; unread: boolean },
): ReadonlyMap<string, ReturnLineErrors> => {
  const judged = !unread && (base === null || linesDiffer(shown, base));
  return new Map(
    sentReturnLines(shown).flatMap((line): [string, ReturnLineErrors][] => {
      const there = judged ? left(line) : null;
      const qty = ((): ReturnRefusalWord | null => {
        if (qtyIn(line) === null) {
          return { key: 'administration.supplierReturns.errors.qty', place: null };
        }
        return there !== null && overReturnable(line, there) ? overReturnableWord(there) : null;
      })();
      const reasonCode = shown.kind === 'goods' && line.reasonCode === '';
      return qty === null && !reasonCode ? [] : [[line.grnLineId, { qty, reasonCode }]];
    }),
  );
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box by
 * box over the draft as it now is, so the next Save never undoes the other one. Both sides' lines meet by
 * the receipt's line.
 *
 * THE ANSWER IS ONE VALUE, for the whole return: line by line, two saves would put both kinds on one. A
 * draft that holds no line now says nothing of it, so the answer here stays.
 *
 * Of a line, the quantity is one value, the reason with its words another, and the notes a third. A side
 * with no reason of goods to say, for it corrects the receipt or has not the line, leaves the one here. A
 * quantity kept from here brings its notes too over a line that is there no more, and a reason given here
 * to such a line keeps its quantity: it is of nothing without it.
 *
 * A line that one side does not hold reads as an empty card. So one emptied here comes off, unless its notes
 * were changed there: it stays with those, and asks for its quantity. `typed` is what was typed, and not
 * what a press sent; `unanswered` is what this reader's unanswered saves sent, any of which may be stored.
 */
export const rebaseReturn = (
  opened: ReturnForm,
  typed: ReturnForm,
  now: ReturnForm,
  unanswered: readonly ReturnForm[] = [],
): ReturnForm => {
  const kind =
    now.kind === null
      ? typed.kind
      : mergedBox(
          (answer) => answer ?? '',
          opened.kind,
          typed.kind,
          now.kind,
          unanswered.map((sent) => sent.kind),
        );
  const mergedLine = (line: ReturnLineForm): ReturnLineForm => {
    const empty = emptyLine(line);
    const lineIn = (lines: readonly ReturnLineForm[]): ReturnLineForm =>
      lines.find(isLine(line)) ?? empty;
    const [mine, there] = [lineIn(typed.lines), lineIn(now.lines)];
    // A card filled and emptied again says nothing of a line the draft did not hold, whatever it kept.
    const here = returnLineTyped(mine) || opened.lines.some(isLine(line)) ? mine : empty;
    const box = (said: (from: ReturnLineForm) => string): ReturnLineForm =>
      mergedBox(
        said,
        lineIn(opened.lines),
        here,
        there,
        // A line that a save left out reads as empty, whatever reason its card had kept.
        unanswered.map((sent) => lineIn(sentReturnLines(sent))),
      );
    const gone = there === empty;
    const reasoned =
      gone &&
      kind === 'goods' &&
      reasonSaid(here) !== reasonSaid(empty) &&
      box(reasonSaid) === here;
    const counted = reasoned ? here : box(({ qty }) => saidCount(qty));
    const { reasonCode, reason } = gone || now.kind === 'correction' ? here : box(reasonSaid);
    const { notes } =
      gone && counted === here && here.qty.trim() !== ''
        ? here
        : box((from) => saidText(from.notes));
    return { ...empty, qty: counted.qty, reasonCode, reason, notes };
  };
  return {
    kind,
    notes: mergedBox(
      saidText,
      opened.notes,
      typed.notes,
      now.notes,
      unanswered.map(({ notes }) => notes),
    ),
    lines: [...now.lines, ...typed.lines.filter((line) => !now.lines.some(isLine(line)))].map(
      mergedLine,
    ),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/**
 * Whether the form still holds what a refusal's word is about, `sent` the lines its save sent. The receipt
 * is not the form's to change, so what is refused of it stands. A line is found by the receipt's, for a
 * card's place on screen is not its place in the body: refused for itself, it stands until its card is
 * empty; for its quantity, until that changes.
 */
export const returnRefusalStands =
  (sent: readonly ReturnLineForm[], shown: ReturnForm) =>
  ({ place }: { place: ReturnRefusalPlace | null }): boolean => {
    if (place === null || 'kind' in place) return true;
    const refused = sent[place.line];
    const held = refused === undefined ? undefined : shown.lines.find(isLine(refused));
    if (refused === undefined || held === undefined || !returnLineTyped(held)) return false;
    return place.part === 'grnLineId' || saidCount(held.qty) === saidCount(refused.qty);
  };
