// An opening balance's editor state and the bodies it sends (P5 plan §4.4, §6.6, §9.4; P5.W2), mirroring the
// contracts: pure, so a spec proves each rule without a browser, after `lib/stock-adjustment-form.ts`. The
// server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • AN ITEM STANDS ONCE, so its item is a line's name: a second line of it is told apart before any save,
//     and two saves meet item by item. A line has no id in what is sent.
//   • A COST IS WHAT ONE UNIT COST, so it stands in the unit it was written in as the quantity does, and
//     goes with it. It may be left out, which is "not known"; 0 is a cost.
//   • THE COUNT DATE is a day up to today on Cairo's calendar, and nobody fills it in for the writer.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the store,
//     which a draft keeps for good.
import {
  cairoYmd,
  isYmd,
  type AdministrationItemDto,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceLine,
  type AdministrationOpeningBalanceLineDto,
  type CreateAdministrationOpeningBalance,
  type UpdateAdministrationOpeningBalance,
} from '@ecms/contracts';
import { type OrderStore } from './purchase-order-form';
import { qtyOk } from './purchase-request-form';
import { amountMinor, mergedBox, pounds, saidAmount, saidText } from './quotation-form';
import { type OpeningRefusalWord } from './refusals';
import {
  boxesIn,
  itemOf,
  newStockLine,
  pickedItem,
  saidQty,
  storedLineItem,
  unwritten,
  type StockLineForm,
} from './stock-line-form';

/** The boxes written in the item's unit: how many, and what one of them cost. */
type Counted = 'qty' | 'unitCost';

/** One line as the editor holds it. */
export interface OpeningLineForm extends StockLineForm<Counted> {
  unitCost: string;
}

export interface OpeningForm {
  store: OrderStore | null;
  asOfDate: string;
  notes: string;
  lines: OpeningLineForm[];
}

/** What a save sent: a refusal names a line by its place in the body, and an edit may send no lines. */
export interface SentOpening {
  store: OrderStore | null;
  asOfDate: string;
  lines: readonly OpeningLineForm[];
}

const lineFormOf = (line: AdministrationOpeningBalanceLineDto): OpeningLineForm => ({
  key: line.lineId,
  ...storedLineItem(line, {
    qty: String(line.qty),
    unitCost: line.unitCost === null ? '' : String(line.unitCost),
  }),
  notes: line.notes ?? '',
});

/** The form for a draft, or an empty one for a new opening. */
export const openingFormFrom = (
  opening: AdministrationOpeningBalanceDetailDto | null,
): OpeningForm => ({
  store: opening?.warehouse ?? null,
  asOfDate: opening?.asOfDate ?? '',
  notes: opening?.notes ?? '',
  lines: opening === null ? [] : opening.lines.map(lineFormOf),
});

/** An empty line. */
export const newOpeningLine = (n: number): OpeningLineForm => ({
  ...newStockLine(n),
  unitCost: '',
});

const countedOf = ({ qty, unitCost }: Record<Counted, string>): Record<Counted, string> => ({
  qty,
  unitCost,
});

/** What a pick changes on a line, or the clearing of one. */
export const openingItemChange = (
  line: OpeningLineForm,
  item: AdministrationItemDto | null,
): Partial<OpeningLineForm> => pickedItem(line, countedOf(line), item);

// ── What a save asks for ────────────────────────────────────────────────────

/** The lines whose item an earlier line has, by key: the first of them keeps it. */
export const repeatedItems = (lines: readonly OpeningLineForm[]): ReadonlySet<string> => {
  const seen = new Set<string>();
  return new Set(
    lines.flatMap(({ key, itemId }) => {
      if (itemId === '') return [];
      if (seen.has(itemId)) return [key];
      seen.add(itemId);
      return [];
    }),
  );
};

/**
 * Whether each box of a line lets it be saved: an item no earlier line has, a whole quantity, and a cost
 * that is left out or no larger than an amount may be.
 */
export const openingLineReady = (
  line: OpeningLineForm,
  repeated: ReadonlySet<string>,
): { item: boolean; qty: boolean; unitCost: boolean } => ({
  item: line.itemId !== '' && !repeated.has(line.key),
  qty: qtyOk(line.qty),
  unitCost: amountMinor(line.unitCost) !== 'tooLarge',
});

/** Whether a day is after today on Cairo's calendar, where a count is of today or of a day before it. */
export const afterToday = (day: string, now: Date): boolean => isYmd(day) && day > cairoYmd(now);

/** Whether the day's year is not written in four digits: «26» typed in its box is the year 26. */
export const shortYear = (day: string): boolean => day.startsWith('0');

/** Whether the count date is a day the calendar has, its year in full, and not one to come. */
export const countDateReady = (day: string, now: Date): boolean =>
  isYmd(day) && !shortYear(day) && !afterToday(day, now);

// ── What is sent ────────────────────────────────────────────────────────────

const sentLine = (line: OpeningLineForm): AdministrationOpeningBalanceLine => {
  const cost = amountMinor(line.unitCost);
  const notes = line.notes.trim();
  return {
    itemId: line.itemId,
    unitId: line.unitId,
    qty: Number(line.qty.trim()),
    ...(cost === null ? {} : { unitCost: pounds(cost) }),
    ...(notes === '' ? {} : { notes }),
  };
};

/** What a create sends: the store, the day, the notes when set, and every line in the order entered. */
export const openingCreateBody = (form: OpeningForm): CreateAdministrationOpeningBalance => {
  const notes = form.notes.trim();
  return {
    warehouseId: form.store?.warehouseId ?? '',
    asOfDate: form.asOfDate,
    ...(notes === '' ? {} : { notes }),
    lines: form.lines.map(sentLine),
  };
};

/**
 * What an edit sends besides the version: the day and the notes when they changed (`null` clears notes),
 * and the lines whole when any of them did, since they replace the list.
 */
export const openingChanges = (
  form: OpeningForm,
  base: AdministrationOpeningBalanceDetailDto,
): Omit<UpdateAdministrationOpeningBalance, 'version'> => {
  const opened = openingFormFrom(base);
  const changes: Omit<UpdateAdministrationOpeningBalance, 'version'> = {};
  if (form.asOfDate !== opened.asOfDate) changes.asOfDate = form.asOfDate;
  if (saidText(form.notes) !== saidText(opened.notes)) {
    changes.notes = form.notes.trim() === '' ? null : form.notes.trim();
  }
  const lines = form.lines.map(sentLine);
  if (JSON.stringify(lines) !== JSON.stringify(opened.lines.map(sentLine))) changes.lines = lines;
  return changes;
};

// ── A stale save ────────────────────────────────────────────────────────────

type InUnit = Pick<OpeningLineForm, Counted | 'unitId' | 'unitName' | 'was'>;

/** A line's figures in the unit they were written in: what it was given, while its boxes are empty of it. */
const asWritten = (line: OpeningLineForm): InUnit =>
  line.was !== null && unwritten(countedOf(line)) ? { ...line.was, was: null } : line;

/**
 * A line's figures after a stale save, for the item as the draft has it. In one unit all round, the quantity
 * and the cost are a box each; where a side wrote in another, they are one value, for neither side's figure
 * may meet the other's unit.
 */
const mergedFigures = (
  before: OpeningLineForm,
  held: OpeningLineForm,
  fresh: OpeningLineForm,
  copies: readonly OpeningLineForm[],
): Pick<OpeningLineForm, Counted | 'was'> => {
  const [opened, typed, now] = [asWritten(before), asWritten(held), asWritten(fresh)];
  const sent = copies.map(asWritten);
  const box = (said: (from: InUnit) => string): InUnit => mergedBox(said, opened, typed, now, sent);
  const inUnit = (said: (from: InUnit) => string) => (from: InUnit) =>
    `${said(from)} ${from.unitId}`;
  const qty = ({ qty: text }: InUnit): string => saidQty(text);
  const cost = ({ unitCost: text }: InUnit): string => saidAmount(text);
  if ([opened, now].every(({ unitId }) => unitId === typed.unitId)) {
    const figures = { qty: box(inUnit(qty)).qty, unitCost: box(inUnit(cost)).unitCost };
    return boxesIn(fresh.unitId, figures, typed);
  }
  const one = box(inUnit((from) => `${qty(from)} ${cost(from)}`));
  return boxesIn(fresh.unitId, countedOf(one), one);
};

/** The lines after a stale save, as `rebaseOpeningAfterStale` says. */
const mergedLines = (
  opened: readonly OpeningLineForm[],
  typed: readonly OpeningLineForm[],
  fresh: readonly OpeningLineForm[],
  unanswered: readonly (readonly OpeningLineForm[])[],
): OpeningLineForm[] => {
  /** The cards laid over a line of the draft, by key. */
  const laid = new Set<string>();
  const merged = fresh.flatMap((line): OpeningLineForm[] => {
    const same = (one: OpeningLineForm): boolean => one.itemId === line.itemId;
    const copies = unanswered.flatMap((lines) => lines.filter(same));
    const before = opened.find(same) ?? copies.at(-1);
    // Neither opened nor sent from here: the other person's, whatever was written here on its item.
    if (before === undefined) return [line];
    const held = typed.find((one) => same(one) && one.key === before.key) ?? typed.find(same);
    if (held === undefined) return [];
    laid.add(held.key);
    const notes = mergedBox(
      saidText,
      before.notes,
      held.notes,
      line.notes,
      copies.map((one) => one.notes),
    );
    // An item both sides hold is named, and counted, as the draft has it now.
    return [
      { key: held.key, ...itemOf(line), ...mergedFigures(before, held, line, copies), notes },
    ];
  });
  /**
   * Taken off by the other save: a line the draft had, whose item it no longer has. Not where an unanswered
   * save of this reader's went without that item: it may be what took the line off, put back here since.
   */
  const takenOff = ({ itemId }: OpeningLineForm): boolean => {
    const has = (lines: readonly OpeningLineForm[]): boolean =>
      lines.some((one) => one.itemId === itemId);
    return has(opened) && !has(fresh) && unanswered.every(has);
  };
  return [...merged, ...typed.filter((line) => !laid.has(line.key) && !takenOff(line))];
};

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box by
 * box over the draft as it now is, so the next Save never undoes the other one. Its lines come first, in its
 * order, then the ones added here, or given another item. A line either side took off stays off. An item
 * both sides added stands on both cards, the later marked as a second (`repeatedItems`): which of the two
 * counts is right is the writer's to say. The store is the draft's own.
 *
 * `unanswered` is what this reader's unanswered saves sent. One may be stored all the same, and its lines
 * are then this reader's own: each is known by its item, and keeps its card. A line put back since one of
 * them took it off is a change of theirs, and stays.
 */
export const rebaseOpeningAfterStale = (
  opened: OpeningForm,
  form: OpeningForm,
  now: OpeningForm,
  unanswered: readonly OpeningForm[] = [],
): OpeningForm => {
  const box = (text: (from: OpeningForm) => string): string =>
    mergedBox(saidText, text(opened), text(form), text(now), unanswered.map(text));
  return {
    store: now.store,
    asOfDate: box(({ asOfDate }) => asOfDate),
    notes: box(({ notes }) => notes),
    lines: mergedLines(
      opened.lines,
      form.lines,
      now.lines,
      unanswered.map(({ lines }) => lines),
    ),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/**
 * Whether the form still holds what a refusal's word is about: the store or the day it was refused for, or
 * the line sent at that index with its item, in its unit. An item that has moved in a store is refused for
 * that store, so another one answers it too. Changed or taken off, it is answered and said nowhere; the
 * line is found by its key, for its number may be another line's by now.
 */
export const openingRefusalStands =
  (sent: SentOpening, form: OpeningForm) =>
  ({ key, place }: OpeningRefusalWord): boolean => {
    if (place === null) return true;
    const sameStore = form.store?.warehouseId === sent.store?.warehouseId;
    if ('warehouse' in place) return sameStore;
    if ('date' in place) return form.asOfDate === sent.asOfDate;
    const refused = sent.lines[place.line];
    const held = form.lines.find((line) => line.key === refused?.key);
    return (
      held !== undefined &&
      held.itemId === refused?.itemId &&
      held.unitId === refused.unitId &&
      (sameStore || key !== 'administration.openingBalances.refusals.alreadyMoved')
    );
  };
