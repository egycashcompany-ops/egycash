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
//   • A QUANTITY STANDS IN THE UNIT IT WAS WRITTEN IN (`stock-line-form.ts`), so each line sends that unit
//     with it, and neither side's figure meets the other's unit where two saves are laid over each other.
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
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { type OrderStore } from './purchase-order-form';
import { qtyOk } from './purchase-request-form';
import { mergedBox, saidText } from './quotation-form';
import { type AdjustmentRefusalPlace } from './refusals';
import { shortOnHand } from './stock-adjustment-view';
import { newStockLine, pickedItem, storedLineItem } from './stock-line-form';
import { mergedStockLines, type NamedStockLine } from './stock-line-merge';

/** One line as the editor holds it. */
export interface AdjustmentLineForm extends NamedStockLine {
  kind: AdministrationStockAdjustmentKind | '';
  reasonCode: AdministrationStockAdjustmentReason | '';
  /** The words of `other`. */
  reason: string;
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
  ...storedLineItem(line, { qty: String(line.qty) }),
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

/** An empty line. */
export const newAdjustmentLine = (n: number): AdjustmentLineForm => ({
  ...newStockLine(n),
  lineId: null,
  kind: '',
  reasonCode: '',
  reason: '',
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

/** What a pick changes on a line, or the clearing of one. */
export const itemChange = (
  line: AdjustmentLineForm,
  item: AdministrationItemDto | null,
): Partial<AdjustmentLineForm> => pickedItem(line, { qty: line.qty }, item);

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

/** A kind and its reason, with the words of `other`, are one value where two saves meet. */
const saidReason = (line: AdjustmentLineForm): string =>
  JSON.stringify([line.kind, line.reasonCode, reasonWords(line)]);

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box
 * by box over the draft as it now is, so the next Save never undoes the other one; its lines as
 * `stock-line-merge.ts` says. The store is the draft's own. `unanswered` is what this reader's unanswered
 * saves sent, any of which may be stored all the same.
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
  lines: mergedStockLines(
    {
      opened: opened.lines,
      typed: form.lines,
      fresh: now.lines,
      unanswered: unanswered.flatMap(({ lines }) => lines),
    },
    (line) => JSON.stringify(sentLine({ ...line, lineId: null })),
    (box) => {
      const { kind, reasonCode, reason } = box(saidReason);
      return { kind, reasonCode, reason };
    },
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
