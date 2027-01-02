// A stock return's editor state and the bodies it sends (P6 plan §4.3, §6.6, §9.4; P6.W4b), mirroring the
// contracts: pure, so a spec proves each rule without a browser, after `lib/supplier-return-form.ts` and
// `lib/stock-issue-form.ts`. The server decides; these only shape what is sent and say what is missing before
// a round trip.
//
//   • THE CARDS ARE THE ISSUE'S LINES, not the writer's: what may still come back, then what the draft holds
//     beside it. A line of the issue stands once on a return, so its id names its card, and goods of it that
//     came back in two conditions are two returns. A quantity is never filled in, one left empty did not come
//     back and is not sent, and a return with no line is a draft too.
//   • WHAT MAY STILL COME BACK is the newest reading's, for other returns of the issue may be posted meanwhile.
//     Where nothing says, nothing is said of it, never 0, and no save is held.
//   • A LINE SAYS IN WHAT CONDITION AND WHY before it is saved, for the contract takes none without both, and
//     neither is chosen for the writer. The words of `other` may wait for the posting, and go under it alone.
//   • WHOEVER BROUGHT THE GOODS IS ONE VALUE, their name with their id, for the box shows the one and sends the
//     other. It starts with whoever received them, and is never left out.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the issue, which
//     a draft keeps for good.
import {
  type AdministrationIssueReturnableLinesDto,
  type AdministrationStockReturnCondition,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnLine,
  type AdministrationStockReturnReason,
  type CreateAdministrationStockReturn,
  type LocalizedString,
  type UpdateAdministrationStockReturn,
} from '@ecms/contracts';
import { QTY_MAX } from './purchase-request-form';
import { mergedBox, saidCount, saidText, wholeNumber } from './quotation-form';
import {
  overReturnableWord,
  type StockReturnRefusalPlace,
  type StockReturnRefusalWord,
} from './stock-return-refusals';

const WORDED = 'other' satisfies AdministrationStockReturnReason;

/** One line of the issue as the editor holds it. */
export interface StockReturnLineForm {
  issueLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: string;
  condition: AdministrationStockReturnCondition | '';
  reasonCode: AdministrationStockReturnReason | '';
  /** The words of `other`. */
  reason: string;
  notes: string;
}

/** Who brought the goods back: the id that is sent, and the name that the box shows. */
export interface StockReturner {
  id: string;
  label: string;
}

export interface StockReturnForm {
  returner: StockReturner;
  notes: string;
  lines: StockReturnLineForm[];
}

/** What a draft's record says of what the form holds. */
type StoredReturn = Pick<
  AdministrationStockReturnDetailDto,
  'lines' | 'notes' | 'returnedBy' | 'returnedByEmployeeId' | 'returnedByName'
>;
type Reading = Pick<AdministrationIssueReturnableLinesDto, 'lines' | 'recipient'>;
type LineId = Pick<StockReturnLineForm, 'issueLineId'>;
type Identity = Pick<
  StockReturnLineForm,
  'issueLineId' | 'itemCode' | 'itemId' | 'itemName' | 'unitName'
>;
/** What may still come back of a line, or null while it is not known. */
export type LeftToComeBack = (line: LineId) => number | null;

const isLine =
  ({ issueLineId }: LineId) =>
  (other: LineId): boolean =>
    other.issueLineId === issueLineId;

/** The line with nothing typed on it, whatever else is read off `line`. */
const emptyLine = (line: Identity): StockReturnLineForm => ({
  issueLineId: line.issueLineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitName: line.unitName,
  qty: '',
  condition: '',
  reasonCode: '',
  reason: '',
  notes: '',
});

// ── How the form opens ──────────────────────────────────────────────────────

/** Whoever received the goods, as the box shows them: whom a return starts with, and may always name. */
export const returnerFrom = ({ recipient }: Pick<Reading, 'recipient'>): StockReturner => ({
  id: recipient.employeeId,
  label: recipient.name,
});

/** A new return's form, on what was read of its issue: nothing of the goods is filled in. */
export const newStockReturnForm = (reading: Pick<Reading, 'recipient'>): StockReturnForm => ({
  returner: returnerFrom(reading),
  notes: '',
  lines: [],
});

/** A draft's returner as their chip says a pick of them: their name, with their code where HR has one. */
const returnerLabel = ({
  returnedByName,
  returnedBy: { employeeCode },
}: Pick<StoredReturn, 'returnedBy' | 'returnedByName'>): string =>
  employeeCode === null ? returnedByName : `${returnedByName} (${employeeCode})`;

/** A stored draft's form. Its returner is the draft's own, and may have left since. */
export const stockReturnFormFrom = (stockReturn: StoredReturn): StockReturnForm => ({
  returner: { id: stockReturn.returnedByEmployeeId, label: returnerLabel(stockReturn) },
  notes: stockReturn.notes ?? '',
  lines: stockReturn.lines.map((line) => ({
    ...emptyLine(line),
    qty: String(line.qty),
    condition: line.condition,
    reasonCode: line.reasonCode,
    reason: line.reason ?? '',
    notes: line.notes ?? '',
  })),
});

// ── The cards ───────────────────────────────────────────────────────────────

/**
 * Whether a card says anything of its line. A condition or a reason alone does not: each is of a quantity or
 * of nothing.
 */
export const stockReturnLineTyped = ({
  qty,
  notes,
}: Pick<StockReturnLineForm, 'notes' | 'qty'>): boolean =>
  [qty, notes].some((box) => box.trim() !== '');

/**
 * The cards: what may still come back of the issue as the server sent it, then what the draft holds of lines
 * with nothing left, then what was typed on a line that a fresh reading dropped, so that no typing goes with
 * one. `base` is the draft that the form stands on.
 */
export const stockReturnCards = (
  form: StockReturnForm,
  reading: Pick<Reading, 'lines'> | null,
  base: Pick<StoredReturn, 'lines'> | null,
): StockReturnLineForm[] => {
  const known = new Map<string, StockReturnLineForm>();
  for (const line of [...(reading?.lines ?? []), ...(base?.lines ?? [])]) {
    known.set(line.issueLineId, form.lines.find(isLine(line)) ?? emptyLine(line));
  }
  return [
    ...known.values(),
    ...form.lines.filter((line) => !known.has(line.issueLineId) && stockReturnLineTyped(line)),
  ];
};

/**
 * What may still come back of a line: the reading's own figure, and nothing of a line it does not list, for it
 * lists every one that has some left; the record's, where no reading was ever answered; else not known.
 */
export const leftToComeBack =
  (
    reading: Pick<Reading, 'lines'> | null,
    record: Pick<StoredReturn, 'lines'> | null,
  ): LeftToComeBack =>
  (line) =>
    reading === null
      ? (record?.lines.find(isLine(line))?.returnableQty ?? null)
      : (reading.lines.find(isLine(line))?.returnableQty ?? 0);

/** What a press or a key changes on a card. */
export type StockReturnLineChange = Partial<
  Pick<StockReturnLineForm, 'condition' | 'notes' | 'qty' | 'reason' | 'reasonCode'>
>;

/** The form with one card typed on; a card that nobody typed on before is held from here on. */
export const withStockReturnLine = (
  form: StockReturnForm,
  card: Identity,
  change: StockReturnLineChange,
): StockReturnForm => {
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
const qtyIn = ({ qty }: Pick<StockReturnLineForm, 'qty'>): number | null => {
  const count = wholeNumber(qty);
  return count !== null && count >= 1 && count <= QTY_MAX ? count : null;
};

/** Whether more came back than may, as last read. */
export const overComeBack = (
  line: Pick<StockReturnLineForm, 'qty'>,
  left: number | null,
): boolean => left !== null && (qtyIn(line) ?? 0) > left;

/** Whether `other` lacks the words that the posting will ask for; a draft is saved without them. */
export const stockReasonWordsMissing = ({
  reasonCode,
  reason,
}: Pick<StockReturnLineForm, 'reason' | 'reasonCode'>): boolean =>
  reasonCode === WORDED && reason.trim() === '';

// ── What is sent ────────────────────────────────────────────────────────────

/** The lines a save sends, in the cards' order: a refusal names one by its place among them. */
export const sentStockReturnLines = ({
  lines,
}: Pick<StockReturnForm, 'lines'>): StockReturnLineForm[] => lines.filter(stockReturnLineTyped);

/** What the boxes of a reason say: its words count under `other` alone. */
const reasonSaid = ({ reasonCode, reason }: StockReturnLineForm): string =>
  JSON.stringify([reasonCode, reasonCode === WORDED ? reason.trim() : '']);

const sentLines = (form: StockReturnForm): AdministrationStockReturnLine[] =>
  sentStockReturnLines(form).map((line) => {
    const reason = line.reasonCode === WORDED ? line.reason.trim() : '';
    const notes = line.notes.trim();
    return {
      issueLineId: line.issueLineId,
      // Save waits until every line that is sent has these three (`stockReturnErrors`).
      qty: wholeNumber(line.qty) ?? 0,
      condition: line.condition as AdministrationStockReturnCondition,
      reasonCode: line.reasonCode as AdministrationStockReturnReason,
      ...(reason === '' ? {} : { reason }),
      ...(notes === '' ? {} : { notes }),
    };
  });

/** What a create sends, of the issue it starts from: the notes only when they say something. */
export const stockReturnCreateBody = (
  stockIssueId: string,
  shown: StockReturnForm,
): CreateAdministrationStockReturn => {
  const notes = shown.notes.trim();
  return {
    stockIssueId,
    returnedByEmployeeId: shown.returner.id,
    ...(notes === '' ? {} : { notes }),
    lines: sentLines(shown),
  };
};

/** Whether a save has lines to send: any of them differs from the draft's, their order aside. */
const linesDiffer = (shown: StockReturnForm, base: StoredReturn): boolean => {
  const said = (form: StockReturnForm): string =>
    JSON.stringify(
      sentStockReturnLines(form)
        .map((line) => [
          line.issueLineId,
          saidCount(line.qty),
          line.condition,
          reasonSaid(line),
          saidText(line.notes),
        ])
        .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
    );
  return said(shown) !== said(stockReturnFormFrom(base));
};

/**
 * What an edit sends besides the version: the returner when they are another person, the notes when they
 * changed (`null` clears them), and the lines whole when any of them did, since they replace the list.
 */
export const stockReturnChanges = (
  shown: StockReturnForm,
  base: StoredReturn,
): Omit<UpdateAdministrationStockReturn, 'version'> => ({
  ...(shown.returner.id === base.returnedByEmployeeId
    ? {}
    : { returnedByEmployeeId: shown.returner.id }),
  ...(saidText(shown.notes) === saidText(base.notes ?? '')
    ? {}
    : { notes: shown.notes.trim() === '' ? null : shown.notes.trim() }),
  ...(linesDiffer(shown, base) ? { lines: sentLines(shown) } : {}),
});

// ── What holds Save ─────────────────────────────────────────────────────────

/** What is wrong with a card: its quantity, in the words of its own box, and the two that nobody chose. */
export interface StockReturnLineErrors {
  qty: StockReturnRefusalWord | null;
  condition: boolean;
  reasonCode: boolean;
}

/**
 * What holds Save, by the line it is on; a card with nothing typed on it holds none. More than may come back
 * is held for only where the save sends the lines, since the server judges no line that an edit leaves out:
 * whoever mends the notes alone answers for no return posted since. Nor where the last reading of it failed
 * (`unread`), for its figures may be old: the server is asked instead.
 */
export const stockReturnErrors = (
  shown: StockReturnForm,
  { base, left, unread }: { base: StoredReturn | null; left: LeftToComeBack; unread: boolean },
): ReadonlyMap<string, StockReturnLineErrors> => {
  const judged = !unread && (base === null || linesDiffer(shown, base));
  return new Map(
    sentStockReturnLines(shown).flatMap((line): [string, StockReturnLineErrors][] => {
      const there = judged ? left(line) : null;
      const qty = ((): StockReturnRefusalWord | null => {
        if (qtyIn(line) === null) {
          return { key: 'administration.supplierReturns.errors.qty', place: null };
        }
        return there !== null && overComeBack(line, there) ? overReturnableWord(there) : null;
      })();
      const [condition, reasonCode] = [line.condition === '', line.reasonCode === ''];
      return qty === null && !condition && !reasonCode
        ? []
        : [[line.issueLineId, { qty, condition, reasonCode }]];
    }),
  );
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box by
 * box over the draft as it now is, so the next Save never undoes the other one. Both sides' lines meet by the
 * issue's line.
 *
 * Of a line, the quantity is one value, the condition another, the reason with its words a third, and the
 * notes a fourth. A line that is on the draft no more keeps the condition and the reason it has here, for it
 * has none there. A quantity kept from here brings its notes too over such a line; and a condition or a
 * reason given to it here keeps its quantity, for each is of nothing without it.
 *
 * A line that one side does not hold reads as an empty card. So one emptied here comes off, unless its notes
 * were changed there: it stays with those, and asks for its quantity. `typed` is what was typed, and not
 * what a press sent; `unanswered` is what this reader's unanswered saves sent, any of which may be stored.
 */
export const rebaseStockReturn = (
  opened: StockReturnForm,
  typed: StockReturnForm,
  now: StockReturnForm,
  unanswered: readonly StockReturnForm[] = [],
): StockReturnForm => {
  const mergedLine = (line: StockReturnLineForm): StockReturnLineForm => {
    const empty = emptyLine(line);
    const lineIn = (lines: readonly StockReturnLineForm[]): StockReturnLineForm =>
      lines.find(isLine(line)) ?? empty;
    const [mine, there] = [lineIn(typed.lines), lineIn(now.lines)];
    // A card filled and emptied again says nothing of a line the draft did not hold, whatever it kept.
    const here = stockReturnLineTyped(mine) || opened.lines.some(isLine(line)) ? mine : empty;
    const box = (said: (from: StockReturnLineForm) => string): StockReturnLineForm =>
      mergedBox(
        said,
        lineIn(opened.lines),
        here,
        there,
        // A line that a save left out reads as empty, whatever its card had kept.
        unanswered.map((sent) => lineIn(sentStockReturnLines(sent))),
      );
    const conditionSaid = ({ condition }: StockReturnLineForm): string => condition;
    const gone = there === empty;
    /** The line is off the draft now, and its condition or its reason was given here since. */
    const answered =
      gone &&
      [conditionSaid, reasonSaid].some((said) => said(here) !== said(empty) && box(said) === here);
    const counted = answered ? here : box(({ qty }) => saidCount(qty));
    const { condition } = gone ? here : box(conditionSaid);
    const { reasonCode, reason } = gone ? here : box(reasonSaid);
    const { notes } =
      gone && counted === here && here.qty.trim() !== ''
        ? here
        : box((from) => saidText(from.notes));
    return { ...empty, qty: counted.qty, condition, reasonCode, reason, notes };
  };
  return {
    returner: mergedBox(
      ({ id }) => id,
      opened.returner,
      typed.returner,
      now.returner,
      unanswered.map(({ returner }) => returner),
    ),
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
 * Whether the form still holds what a refusal's word is about, `sent` the lines its save sent. The issue and
 * the store are not the form's to change, so what is refused of them stands. A line is found by the issue's,
 * for a card's place on screen is not its place in the body: refused for itself, it stands until its card is
 * empty; for its quantity, until that changes.
 */
export const stockReturnRefusalStands =
  (sent: readonly StockReturnLineForm[], shown: StockReturnForm) =>
  ({ place }: { place: StockReturnRefusalPlace | null }): boolean => {
    if (place === null) return true;
    const refused = sent[place.line];
    const held = refused === undefined ? undefined : shown.lines.find(isLine(refused));
    if (refused === undefined || held === undefined || !stockReturnLineTyped(held)) return false;
    return place.part !== 'qty' || saidCount(held.qty) === saidCount(refused.qty);
  };
