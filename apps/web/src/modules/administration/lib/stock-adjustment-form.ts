// A stock adjustment's editor state and the bodies it sends (P5 plan §4.2, §6.7, §9.4; P5.W1c), mirroring
// the contracts: pure, so a spec proves each rule without a browser, after `lib/purchase-request-form.ts`.
// The server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • A LINE'S KIND DECIDES ITS DIRECTION AND ITS REASONS, so it is chosen first and has no default, and
//     the reason goes when the new kind does not take it. The three are one value wherever two saves meet:
//     apart, one side's kind would meet the other's reason, a pair the server refuses naming no box.
//   • THE WORDS OF A REASON GO WITH `other` ALONE. Typed under it, they stay on the form when another
//     reason is chosen and come back with it, and nothing sends them meanwhile.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs, and never the store,
//     which a draft keeps for good. The same item may stand on several lines.
//   • A QUANTITY STANDS IN THE UNIT IT WAS WRITTEN IN, so each line sends that unit with it. Where the item
//     is counted in another, changed since or picked anew, the box is emptied and the line says what was
//     written: 40 pieces never become 40 boxes, by two saves laid over each other among the rest.
//   • TOO LITTLE ON HAND STOPS NO SAVE: the lines the store cannot meet are only marked, for the last
//     approval judges them.
import {
  adjustmentReasonFits,
  directionOf,
  type AdministrationItemDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockAdjustmentLineDto,
  type AdministrationStockAdjustmentLineEdit,
  type AdministrationStockAdjustmentReason,
  type CreateAdministrationStockAdjustment,
  type LocalizedString,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { type OrderStore } from './purchase-order-form';
import { qtyOk } from './purchase-request-form';
import { mergedBox, saidText } from './quotation-form';
import { type AdjustmentRefusalPlace } from './refusals';
import { shortOnHand } from './stock-adjustment-view';

/** One line as the editor holds it. */
export interface AdjustmentLineForm {
  /** React's key: the line's id when it was stored, a local one when it was added here. */
  key: string;
  /** The id of a line the draft already has; null for a new one. */
  lineId: string | null;
  kind: AdministrationStockAdjustmentKind | '';
  itemId: string;
  /** The item as its chip names it: the line's own copy, or the row just picked. */
  itemCode: string;
  itemName: LocalizedString | null;
  /** The unit its quantity is written in, '' until an item is first chosen. */
  unitId: string;
  unitName: LocalizedString | null;
  qty: string;
  /** The quantity as it was written in a unit that is not its item's, until the line is saved. */
  was: { qty: string; unitId: string; unitName: LocalizedString | null } | null;
  reasonCode: AdministrationStockAdjustmentReason | '';
  /** The words of `other`. */
  reason: string;
  notes: string;
}

export interface AdjustmentForm {
  store: OrderStore | null;
  notes: string;
  lines: AdjustmentLineForm[];
}

/** What a save sent: a refusal names a line by its place in the body, and an edit may send no lines. */
export interface SentAdjustment {
  store: OrderStore | null;
  lines: readonly AdjustmentLineForm[];
}

const lineFormOf = (line: AdministrationStockAdjustmentLineDto): AdjustmentLineForm => ({
  key: line.lineId,
  lineId: line.lineId,
  kind: line.kind,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  ...(line.unitNow === null
    ? { unitId: line.unitId, unitName: line.unitName, qty: String(line.qty), was: null }
    : {
        ...line.unitNow,
        qty: '',
        was: { qty: String(line.qty), unitId: line.unitId, unitName: line.unitName },
      }),
  reasonCode: line.reasonCode,
  reason: line.reason ?? '',
  notes: line.notes ?? '',
});

/** The form for a draft, or an empty one for a new adjustment. */
export const adjustmentFormFrom = (
  adjustment: AdministrationStockAdjustmentDetailDto | null,
): AdjustmentForm => ({
  store: adjustment?.warehouse ?? null,
  notes: adjustment?.notes ?? '',
  lines: adjustment === null ? [] : adjustment.lines.map(lineFormOf),
});

/** An empty line, keyed `new-<n>` so two added lines never share a key. */
export const newAdjustmentLine = (n: number): AdjustmentLineForm => ({
  key: `new-${String(n)}`,
  lineId: null,
  kind: '',
  itemId: '',
  itemCode: '',
  itemName: null,
  unitId: '',
  unitName: null,
  qty: '',
  was: null,
  reasonCode: '',
  reason: '',
  notes: '',
});

/** The line of another kind, with its reason when that kind takes it too. */
export const withKind = (
  line: AdjustmentLineForm,
  kind: AdjustmentLineForm['kind'],
): AdjustmentLineForm => {
  const { reasonCode } = line;
  const fits = kind !== '' && reasonCode !== '' && adjustmentReasonFits(kind, reasonCode);
  return { ...line, kind, reasonCode: fits ? reasonCode : '' };
};

/**
 * One quantity for an item counted in `unitId`: written in another unit, it is asked for again, and it
 * comes back with its own unit, as when the item is picked again after a slip.
 */
const qtyIn = (
  unitId: string,
  { qty, was, ...line }: AdjustmentLineForm,
): Pick<AdjustmentLineForm, 'qty' | 'was'> => {
  if (qty.trim() === '') return was?.unitId === unitId ? { qty: was.qty, was: null } : { qty, was };
  return [unitId, ''].includes(line.unitId)
    ? { qty, was }
    : { qty: '', was: { qty: qty.trim(), unitId: line.unitId, unitName: line.unitName } };
};

/** What a pick changes on a line, or the clearing of one, which leaves the quantity and its unit there. */
export const itemChange = (
  line: AdjustmentLineForm,
  item: AdministrationItemDto | null,
): Partial<AdjustmentLineForm> =>
  item === null
    ? { itemId: '', itemCode: '', itemName: null }
    : {
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unitId: item.unitId,
        unitName: item.unitName,
        ...qtyIn(item.unitId, line),
      };

/** Whether the line takes its item out of the store; one with no kind yet says nothing of it. */
export const takesOut = ({ kind }: AdjustmentLineForm): boolean =>
  kind !== '' && directionOf(kind, 'onHand') === 'out';

/** Each line's four required values; the words of `other` are asked at the submission. */
export const adjustmentLineRequired = (
  line: AdjustmentLineForm,
): { kind: boolean; item: boolean; qty: boolean; reasonCode: boolean } => ({
  kind: line.kind !== '',
  item: line.itemId !== '',
  qty: qtyOk(line.qty),
  reasonCode: line.reasonCode !== '',
});

/** What is said of the reason in words, which only `other` takes. */
const reasonWords = ({ reasonCode, reason }: AdjustmentLineForm): string =>
  reasonCode === 'other' ? reason.trim() : '';

/** A line as a save sends it; its kind and reason are chosen by then, for a save asks for both. */
export const sentLine = (line: AdjustmentLineForm): AdministrationStockAdjustmentLineEdit => {
  const reason = reasonWords(line);
  const notes = line.notes.trim();
  return {
    ...(line.lineId === null ? {} : { lineId: line.lineId }),
    itemId: line.itemId,
    unitId: line.unitId,
    kind: line.kind as AdministrationStockAdjustmentKind,
    qty: Number(line.qty.trim()),
    reasonCode: line.reasonCode as AdministrationStockAdjustmentReason,
    ...(reason === '' ? {} : { reason }),
    ...(notes === '' ? {} : { notes }),
  };
};

/** What a create sends: the store, the notes when set, and every line in the order entered. */
export const adjustmentCreateBody = (form: AdjustmentForm): CreateAdministrationStockAdjustment => {
  const notes = form.notes.trim();
  return {
    warehouseId: form.store?.warehouseId ?? '',
    ...(notes === '' ? {} : { notes }),
    lines: form.lines.map(sentLine),
  };
};

/**
 * What an edit sends besides the version: the notes when they changed (`null` clears them), and the lines
 * whole when any of them did, since they replace the list.
 */
export const adjustmentChanges = (
  form: AdjustmentForm,
  base: AdministrationStockAdjustmentDetailDto,
): Omit<UpdateAdministrationStockAdjustment, 'version'> => {
  const opened = adjustmentFormFrom(base);
  const changes: Omit<UpdateAdministrationStockAdjustment, 'version'> = {};
  if (saidText(form.notes) !== saidText(opened.notes)) {
    changes.notes = form.notes.trim() === '' ? null : form.notes.trim();
  }
  const lines = form.lines.map(sentLine);
  if (JSON.stringify(lines) !== JSON.stringify(opened.lines.map(sentLine))) changes.lines = lines;
  return changes;
};

// ── A stale save ────────────────────────────────────────────────────────────

/** The boxes of a line that are one value each: an item and its names, a kind and its reason, and a
 *  quantity and its unit (`saidQty`). */
const itemOf = ({ itemId, itemCode, itemName, unitId, unitName }: AdjustmentLineForm) => ({
  itemId,
  itemCode,
  itemName,
  unitId,
  unitName,
});
const reasonOf = ({ kind, reasonCode, reason }: AdjustmentLineForm) => ({
  kind,
  reasonCode,
  reason,
});
const saidQty = ({ qty, unitId }: AdjustmentLineForm): string =>
  `${qtyOk(qty) ? String(Number(qty.trim())) : qty.trim()} ${unitId}`;

/** A line by the id it is stored under, or by its key while it has none. */
const idOf = ({ lineId, key }: AdjustmentLineForm): string => lineId ?? key;

/** The lines after a stale save, as `rebaseAdjustmentAfterStale` says. */
const mergedLines = (
  opened: readonly AdjustmentLineForm[],
  typed: readonly AdjustmentLineForm[],
  fresh: readonly AdjustmentLineForm[],
  unanswered: readonly AdjustmentLineForm[],
): AdjustmentLineForm[] => {
  /** The added lines that a stored one answers for, by key: none is asked for twice. */
  const stored = new Set<string>();
  const said = (line: AdjustmentLineForm): string =>
    JSON.stringify(sentLine({ ...line, lineId: null }));
  const sentAs = (line: AdjustmentLineForm): AdjustmentLineForm | undefined => {
    // As it was written: an item counted in another unit since has its box empty here.
    const { was } = line;
    const written = said(was === null ? line : { ...line, qty: was.qty, unitId: was.unitId });
    const sent = unanswered.find(
      (one) => one.lineId === null && !stored.has(one.key) && said(one) === written,
    );
    if (sent !== undefined) stored.add(sent.key);
    return sent;
  };
  return [
    ...fresh.flatMap((line): AdjustmentLineForm[] => {
      const before = opened.find((one) => idOf(one) === idOf(line)) ?? sentAs(line);
      if (before === undefined) return [line];
      const held = typed.find((one) => idOf(one) === idOf(before));
      if (held === undefined) return [];
      const copies = unanswered.filter((one) => idOf(one) === idOf(before));
      const box = (saidOf: (one: AdjustmentLineForm) => string): AdjustmentLineForm =>
        mergedBox(saidOf, before, held, line, copies);
      const picked = box(({ itemId }) => itemId);
      // An item both sides hold is named, and counted, as the draft has it now.
      const item = itemOf(picked.itemId === line.itemId ? line : picked);
      return [
        {
          key: held.key,
          lineId: line.lineId,
          ...item,
          ...reasonOf(box((one) => JSON.stringify([one.kind, one.reasonCode, reasonWords(one)]))),
          ...qtyIn(item.unitId, box(saidQty)),
          notes: box(({ notes }) => saidText(notes)).notes,
        },
      ];
    }),
    ...typed.filter((line) => line.lineId === null && !stored.has(line.key)),
  ];
};

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box
 * by box over the draft as it now is, so the next Save never undoes the other one. The other save's lines
 * come first, in its order, then the lines added here; a line either side took off stays off, for its id
 * would be refused. The store is the draft's own.
 *
 * `unanswered` is what this reader's unanswered saves sent. One may be stored all the same, with the lines
 * it added under ids the form never learned: each is known by what it says, and keeps its card.
 */
export const rebaseAdjustmentAfterStale = (
  opened: AdjustmentForm,
  form: AdjustmentForm,
  now: AdjustmentForm,
  unanswered: readonly AdjustmentForm[] = [],
): AdjustmentForm => ({
  store: now.store,
  notes: mergedBox(
    saidText,
    opened.notes,
    form.notes,
    now.notes,
    unanswered.map(({ notes }) => notes),
  ),
  lines: mergedLines(
    opened.lines,
    form.lines,
    now.lines,
    unanswered.flatMap(({ lines }) => lines),
  ),
});

// ── Where a refused save's words belong ─────────────────────────────────────

/**
 * Whether the form still holds what a refusal's detail is about: the store it was refused for, or the line
 * sent at that index with what was refused on it, an item with its unit. Changed or taken off, it is
 * answered and said nowhere; the line is found by its key, for its number may be another line's by now.
 */
export const adjustmentRefusalStands =
  (sent: SentAdjustment, form: AdjustmentForm) =>
  (place: AdjustmentRefusalPlace): boolean => {
    if ('warehouse' in place) return form.store?.warehouseId === sent.store?.warehouseId;
    const refused = sent.lines[place.line];
    const held = form.lines.find(({ key }) => key === refused?.key);
    return (
      held !== undefined &&
      held[place.part] === refused?.[place.part] &&
      (place.part !== 'itemId' || held.unitId === refused?.unitId)
    );
  };

// ── What the store is short of ──────────────────────────────────────────────

/**
 * The lines typed that the store cannot meet, by their key, each with what there is of its item at its
 * turn: the record's own rule (`shortOnHand`). A line that lacks its kind, its item or its quantity asks
 * for nothing yet, and an item whose figure is not known marks none.
 */
export const shortAdjustmentLines = (
  lines: readonly AdjustmentLineForm[],
  onHandOf: (itemId: string) => number | 'none' | undefined,
): ReadonlyMap<string, number> =>
  shortOnHand(
    lines.flatMap(({ key, itemId, kind, qty }) =>
      kind === '' || itemId === '' || !qtyOk(qty)
        ? []
        : [{ key, itemId, kind, qty: Number(qty.trim()) }],
    ),
    (itemId) => {
      const there = onHandOf(itemId);
      return there === 'none' ? undefined : there;
    },
  );
