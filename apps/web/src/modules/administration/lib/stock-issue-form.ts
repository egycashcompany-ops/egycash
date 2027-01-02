// A stock issue's editor state and the bodies it sends (P6 plan §4.3, §6.6, §9.4; P6.W3b), mirroring the
// contracts: pure, so a spec proves each rule without a browser, after `lib/supplier-return-form.ts`. The
// server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • THE CARDS ARE THE REQUEST'S LINES, not the writer's: what is left to issue, then what the draft holds
//     beside it. A line of the request stands once on an issue, so its id names its card. One whose boxes are
//     empty is not given out and is not sent, and an issue with no line is a draft too.
//   • A NEW ISSUE STARTS FILLED, each quantity with the smaller of what is left and what the store holds, after
//     what the lines before it of the same item start with; where the store holds none its box is empty. A
//     stored draft opens with its own quantities alone, and the request's other lines empty.
//   • WHAT IS LEFT HOLDS A SAVE, for the server refuses more than it. WHAT THE STORE HOLDS DOES NOT: no save is
//     asked for it, only the posting, so more than it is said beside the box and sent all the same.
//   • THE RECIPIENT IS ONE VALUE, their name with their id, for the box shows the one and sends the other. It
//     starts with whoever asked, where the server names them, and is never left out.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the request,
//     which a draft keeps for good.
import {
  type AdministrationIssuableLineDto,
  type AdministrationIssuableLinesDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueLine,
  type CreateAdministrationStockIssue,
  type LocalizedString,
  type UpdateAdministrationStockIssue,
} from '@ecms/contracts';
import { type ReceiptLineMark } from './goods-receipt-view';
import { QTY_MAX } from './purchase-request-form';
import { mergedBox, saidCount, saidText, wholeNumber } from './quotation-form';
import { shortOnHand } from './stock-adjustment-view';
import {
  overIssuableWord,
  type IssueRefusalPlace,
  type IssueRefusalWord,
} from './stock-issue-refusals';
import { shortMark } from './stock-issue-view';

/** One line of the request as the editor holds it. */
export interface IssueLineForm {
  mrLineId: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  qty: string;
  notes: string;
}

/** Who takes the goods: the id that is sent, and the name that the box shows. */
export interface IssueRecipient {
  id: string;
  label: string;
}

export interface IssueForm {
  recipient: IssueRecipient;
  notes: string;
  lines: IssueLineForm[];
}

/** What a draft's record says of what the form holds. */
type StoredIssue = Pick<
  AdministrationStockIssueDetailDto,
  'lines' | 'notes' | 'recipient' | 'recipientEmployeeId' | 'recipientName'
>;
type Reading = Pick<AdministrationIssuableLinesDto, 'lines' | 'requester'>;
type LineId = Pick<IssueLineForm, 'mrLineId'>;
type Identity = Pick<IssueLineForm, 'itemCode' | 'itemId' | 'itemName' | 'mrLineId' | 'unitName'>;
/** What is left to issue of a line, or null while it is not known. */
export type LeftToIssue = (line: LineId) => number | null;
/** What the store holds of an item, or undefined while it is not known. */
type OnHand = (itemId: string) => number | undefined;

const isLine =
  ({ mrLineId }: LineId) =>
  (other: LineId): boolean =>
    other.mrLineId === mrLineId;

/** The line with nothing typed on it, whatever else is read off `line`. */
const emptyLine = (line: Identity): IssueLineForm => ({
  mrLineId: line.mrLineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitName: line.unitName,
  qty: '',
  notes: '',
});

// ── How the form opens ──────────────────────────────────────────────────────

/** A draft's recipient as their chip says a pick of them: their name, with their code where HR has one. */
const recipientLabel = ({
  recipientName,
  recipient: { employeeCode },
}: Pick<StoredIssue, 'recipient' | 'recipientName'>): string =>
  employeeCode === null ? recipientName : `${recipientName} (${employeeCode})`;

/** What a new issue starts with of each line: all that is left of it that the store can give at its turn. */
const startingLines = (lines: readonly AdministrationIssuableLineDto[]): IssueLineForm[] => {
  const there = new Map(lines.map(({ itemId, onHandQty }) => [itemId, onHandQty] as const));
  return lines.map((line) => {
    const onHand = there.get(line.itemId) ?? 0;
    const qty = Math.max(0, Math.min(line.leftQty, onHand));
    there.set(line.itemId, onHand - qty);
    return { ...emptyLine(line), qty: qty === 0 ? '' : String(qty) };
  });
};

/** A new issue's form, on what was read of its request. */
export const newIssueForm = ({ requester, lines }: Reading): IssueForm => ({
  recipient:
    requester === null
      ? { id: '', label: '' }
      : { id: requester.employeeId, label: requester.name },
  notes: '',
  lines: startingLines(lines),
});

/** A stored draft's form. Its recipient is the draft's own, and may have left since. */
export const issueFormFrom = (issue: StoredIssue): IssueForm => ({
  recipient: {
    id: issue.recipientEmployeeId,
    label: recipientLabel(issue),
  },
  notes: issue.notes ?? '',
  lines: issue.lines.map((line) => ({
    ...emptyLine(line),
    qty: String(line.qty),
    notes: line.notes ?? '',
  })),
});

// ── The cards ───────────────────────────────────────────────────────────────

/** Whether a card says anything of its line. */
export const issueLineTyped = ({ qty, notes }: Pick<IssueLineForm, 'notes' | 'qty'>): boolean =>
  [qty, notes].some((box) => box.trim() !== '');

/**
 * The cards: what is left of the request as the server sent it, then what the draft holds of lines with
 * nothing left, then a line that a fresh reading dropped whose boxes say anything, filled in here or typed, so
 * that nothing said goes with one.
 * `base` is the draft that the form stands on.
 */
export const issueCards = (
  form: IssueForm,
  reading: Pick<Reading, 'lines'> | null,
  base: Pick<StoredIssue, 'lines'> | null,
): IssueLineForm[] => {
  const known = new Map<string, IssueLineForm>();
  for (const line of [...(reading?.lines ?? []), ...(base?.lines ?? [])]) {
    known.set(line.mrLineId, form.lines.find(isLine(line)) ?? emptyLine(line));
  }
  return [
    ...known.values(),
    ...form.lines.filter((line) => !known.has(line.mrLineId) && issueLineTyped(line)),
  ];
};

/**
 * What is left to issue of a line: the reading's own figure, and nothing of a line it does not list, for it
 * lists every one that has some left; the record's, where no reading was ever answered; else not known.
 */
export const leftToIssueOf =
  (
    reading: Pick<Reading, 'lines'> | null,
    record: Pick<StoredIssue, 'lines'> | null,
  ): LeftToIssue =>
  (line) =>
    reading === null
      ? (record?.lines.find(isLine(line))?.leftQty ?? null)
      : (reading.lines.find(isLine(line))?.leftQty ?? 0);

/**
 * What the store holds of an item, by whichever line says it: the reading's first, then the record's, which
 * says it of a line that has nothing left too. Not known, it is not said, never 0.
 */
export const onHandOf = (
  reading: Pick<Reading, 'lines'> | null,
  record: Pick<StoredIssue, 'lines'> | null,
): OnHand => {
  const there = new Map<string, number>();
  for (const { itemId, onHandQty } of [...(reading?.lines ?? []), ...(record?.lines ?? [])]) {
    if (onHandQty !== null && !there.has(itemId)) there.set(itemId, onHandQty);
  }
  return (itemId) => there.get(itemId);
};

/** What a key changes on a card. */
export type IssueLineChange = Partial<Pick<IssueLineForm, 'notes' | 'qty'>>;

/** The form with one card typed on; a card that nobody typed on before is held from here on. */
export const withIssueLine = (
  form: IssueForm,
  card: Identity,
  change: IssueLineChange,
): IssueForm => {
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
const qtyIn = ({ qty }: Pick<IssueLineForm, 'qty'>): number | null => {
  const count = wholeNumber(qty);
  return count !== null && count >= 1 && count <= QTY_MAX ? count : null;
};

/** Whether more goes out than is left, as last read. */
export const overIssuable = (line: Pick<IssueLineForm, 'qty'>, left: number | null): boolean =>
  left !== null && (qtyIn(line) ?? 0) > left;

/**
 * The cards that the store cannot meet as it was last read, by the request's line, each with what there is
 * for it at its turn, as the record marks a draft's (`shortMarks`).
 */
export const shortCards = (
  cards: readonly IssueLineForm[],
  onHand: OnHand,
): ReadonlyMap<string, ReceiptLineMark> =>
  new Map(
    [
      ...shortOnHand(
        cards.flatMap((line) => {
          const qty = qtyIn(line);
          return qty === null
            ? []
            : [{ key: line.mrLineId, itemId: line.itemId, kind: 'issue' as const, qty }];
        }),
        onHand,
      ),
    ].map(([mrLineId, there]) => [mrLineId, shortMark(there)]),
  );

// ── What is sent ────────────────────────────────────────────────────────────

/** The lines a save sends, in the cards' order: a refusal names one by its place among them. */
export const sentIssueLines = ({ lines }: Pick<IssueForm, 'lines'>): IssueLineForm[] =>
  lines.filter(issueLineTyped);

const sentLines = (form: IssueForm): AdministrationStockIssueLine[] =>
  sentIssueLines(form).map((line) => {
    const notes = line.notes.trim();
    return {
      mrLineId: line.mrLineId,
      // Save waits until every line that is sent has one (`issueErrors`).
      qty: wholeNumber(line.qty) ?? 0,
      ...(notes === '' ? {} : { notes }),
    };
  });

/** What a create sends, of the request it starts from: the notes only when they say something. */
export const issueCreateBody = (
  materialRequestId: string,
  shown: IssueForm,
): CreateAdministrationStockIssue => {
  const notes = shown.notes.trim();
  return {
    materialRequestId,
    recipientEmployeeId: shown.recipient.id,
    ...(notes === '' ? {} : { notes }),
    lines: sentLines(shown),
  };
};

/** Whether a save has lines to send: any of them differs from the draft's, their order aside. */
const linesDiffer = (shown: IssueForm, base: StoredIssue): boolean => {
  const said = (form: IssueForm): string =>
    JSON.stringify(
      sentIssueLines(form)
        .map((line) => [line.mrLineId, saidCount(line.qty), saidText(line.notes)])
        .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
    );
  return said(shown) !== said(issueFormFrom(base));
};

/**
 * What an edit sends besides the version: the recipient when they are another person, the notes when they
 * changed (`null` clears them), and the lines whole when any of them did, since they replace the list.
 */
export const issueChanges = (
  shown: IssueForm,
  base: StoredIssue,
): Omit<UpdateAdministrationStockIssue, 'version'> => ({
  ...(shown.recipient.id === base.recipientEmployeeId
    ? {}
    : { recipientEmployeeId: shown.recipient.id }),
  ...(saidText(shown.notes) === saidText(base.notes ?? '')
    ? {}
    : { notes: shown.notes.trim() === '' ? null : shown.notes.trim() }),
  ...(linesDiffer(shown, base) ? { lines: sentLines(shown) } : {}),
});

// ── What holds Save ─────────────────────────────────────────────────────────

/**
 * What holds Save of a quantity, by the line it is on, in the words of its own box; a card with nothing typed
 * on it holds none. More than is left is held for only where the save sends the lines, since the server
 * judges no line that an edit leaves out: whoever mends the notes alone answers for no issue posted since.
 * Nor where the last reading of what is left failed (`unread`), for its figures may be old: the server is
 * asked instead.
 */
export const issueErrors = (
  shown: IssueForm,
  { base, left, unread }: { base: StoredIssue | null; left: LeftToIssue; unread: boolean },
): ReadonlyMap<string, IssueRefusalWord> => {
  const judged = !unread && (base === null || linesDiffer(shown, base));
  return new Map(
    sentIssueLines(shown).flatMap((line): [string, IssueRefusalWord][] => {
      if (qtyIn(line) === null) {
        return [[line.mrLineId, { key: 'administration.stockIssues.errors.qty', place: null }]];
      }
      const there = judged ? left(line) : null;
      return there !== null && overIssuable(line, there)
        ? [[line.mrLineId, overIssuableWord(there)]]
        : [];
    }),
  );
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box by
 * box over the draft as it now is, so the next Save never undoes the other one. Both sides' lines meet by the
 * request's line; of each, the quantity is one value and the notes another.
 *
 * A line that one side does not hold reads as an empty card. So one emptied here comes off, unless its notes
 * were changed there: it stays with those, and asks for its quantity. A quantity kept from here brings its
 * notes too over a line that is there no more. `typed` is what was typed, and not what a press sent;
 * `unanswered` is what this reader's unanswered saves sent, any of which may be stored.
 */
export const rebaseIssue = (
  opened: IssueForm,
  typed: IssueForm,
  now: IssueForm,
  unanswered: readonly IssueForm[] = [],
): IssueForm => {
  const mergedLine = (line: IssueLineForm): IssueLineForm => {
    const empty = emptyLine(line);
    const lineIn = (lines: readonly IssueLineForm[]): IssueLineForm =>
      lines.find(isLine(line)) ?? empty;
    const [here, there] = [lineIn(typed.lines), lineIn(now.lines)];
    const box = (said: (from: IssueLineForm) => string): IssueLineForm =>
      mergedBox(
        said,
        lineIn(opened.lines),
        here,
        there,
        unanswered.map((sent) => lineIn(sent.lines)),
      );
    const counted = box(({ qty }) => saidCount(qty));
    const { notes } =
      there === empty && counted === here && here.qty.trim() !== ''
        ? here
        : box((from) => saidText(from.notes));
    return { ...empty, qty: counted.qty, notes };
  };
  return {
    recipient: mergedBox(
      ({ id }) => id,
      opened.recipient,
      typed.recipient,
      now.recipient,
      unanswered.map(({ recipient }) => recipient),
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

/** What a refused save sent, for its refusal's words to be found again on the form. */
export interface SentIssue {
  recipientId: string;
  lines: readonly IssueLineForm[];
}

/**
 * Whether the form still holds what a refusal's word is about, `sent` what its save sent. The request and the
 * store are not the form's to change, so what is refused of them stands. What is refused of the recipient
 * stands while they are named. A line is found by the request's, for a card's place on screen is not its
 * place in the body: refused for itself, it stands until its card is empty; for its quantity, until that
 * changes.
 */
export const issueRefusalStands =
  (sent: SentIssue, shown: IssueForm) =>
  ({ place }: { place: IssueRefusalPlace | null }): boolean => {
    if (place === null) return true;
    if ('recipient' in place) return shown.recipient.id === sent.recipientId;
    const refused = sent.lines[place.line];
    const held = refused === undefined ? undefined : shown.lines.find(isLine(refused));
    if (refused === undefined || held === undefined || !issueLineTyped(held)) return false;
    return place.part === 'mrLineId' || saidCount(held.qty) === saidCount(refused.qty);
  };
