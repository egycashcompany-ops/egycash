// A material request's editor state and the bodies it sends (P6 plan §6.4, §9.4; P6.W2), mirroring the
// contracts: pure, so a spec proves each rule without a browser, after `lib/stock-adjustment-form.ts`. The
// server decides; these only shape what is sent and say what is missing before a round trip.
//
//   • THE STORE IS ONE OF A FEW, the stores in use of the branch the request is filed in, and a draft may
//     change it. Where the branch has one, a new request has it chosen already.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E), its lines whole once any differs. The same item may stand
//     on several lines.
//   • A QUANTITY STANDS IN THE UNIT IT WAS WRITTEN IN (`stock-line-form.ts`), so each line sends that unit
//     with it.
//   • AN ITEM RETIRED SINCE STAYS on the line that has it, for the save takes it; the submission does not, so
//     the form says it beside the item.
import {
  type AdministrationItemDto,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestLineDto,
  type AdministrationMaterialRequestLineEdit,
  type AdministrationRequestableWarehouseDto,
  type CreateAdministrationMaterialRequest,
  type UpdateAdministrationMaterialRequest,
} from '@ecms/contracts';
import { type MaterialRefusalPlace } from './material-request-refusals';
import { qtyOk } from './purchase-request-form';
import { mergedBox, saidText } from './quotation-form';
import { newStockLine, pickedItem, storedLineItem } from './stock-line-form';
import { mergedStockLines, type NamedStockLine } from './stock-line-merge';

/** A store as the box names it. */
export type MaterialStore = AdministrationRequestableWarehouseDto;

/** One line as the editor holds it: what every stock document's line has, and nothing beside it. */
export type MaterialLineForm = NamedStockLine;

export interface MaterialRequestForm {
  store: MaterialStore | null;
  notes: string;
  lines: MaterialLineForm[];
}

/** What a save sent: a refusal names a line by its place in the body, and an edit may send no lines. */
export type SentMaterialRequest = Pick<MaterialRequestForm, 'store'> & {
  lines: readonly MaterialLineForm[];
};

const lineFormOf = (line: AdministrationMaterialRequestLineDto): MaterialLineForm => ({
  key: line.lineId,
  lineId: line.lineId,
  ...storedLineItem(line, { qty: String(line.qty) }),
  notes: line.notes ?? '',
});

/** The form for a draft. */
export const materialFormFrom = (
  request: AdministrationMaterialRequestDetailDto,
): MaterialRequestForm => ({
  store: request.warehouse,
  notes: request.notes ?? '',
  lines: request.lines.map(lineFormOf),
});

/** An empty form, its store chosen where there is one to choose. */
export const newMaterialForm = (stores: readonly MaterialStore[]): MaterialRequestForm => ({
  store: stores.length === 1 ? (stores[0] ?? null) : null,
  notes: '',
  lines: [],
});

/** An empty line. */
export const newMaterialLine = (n: number): MaterialLineForm => ({
  ...newStockLine(n),
  lineId: null,
});

/** What a pick changes on a line, or the clearing of one. */
export const materialItemChange = (
  line: MaterialLineForm,
  item: AdministrationItemDto | null,
): Partial<MaterialLineForm> => pickedItem(line, { qty: line.qty }, item);

/** Each line's two required values. */
export const materialLineRequired = (line: MaterialLineForm): { item: boolean; qty: boolean } => ({
  item: line.itemId !== '',
  qty: qtyOk(line.qty),
});

/**
 * What the box offers: the stores read, and after them the one chosen where it is not among them. Once they
 * are read, `missing` says why it is not. A draft's list is of the branch it was filed in, which a store
 * never leaves, so it went out of use. A new request's is of the branch its writer works in, and they may
 * have moved since it was chosen, so no more is known than that it is not offered.
 */
export const storeChoices = (
  stores: readonly MaterialStore[] | undefined,
  chosen: MaterialStore | null,
  filed: boolean,
): { offered: readonly MaterialStore[]; missing: 'retired' | 'notOffered' | null } => {
  const offered = stores ?? [];
  if (chosen === null || offered.some(({ warehouseId }) => warehouseId === chosen.warehouseId)) {
    return { offered, missing: null };
  }
  const why = filed ? 'retired' : 'notOffered';
  return { offered: [...offered, chosen], missing: stores === undefined ? null : why };
};

/** The items a draft's lines hold that were retired since, by the line's id: a submission refuses them. */
export const retiredItems = (
  request: Pick<AdministrationMaterialRequestDetailDto, 'lines'> | null,
): ReadonlyMap<string, string> =>
  new Map(
    (request?.lines ?? []).flatMap(({ lineId, itemId, itemInactive }) =>
      itemInactive ? [[lineId, itemId] as const] : [],
    ),
  );

// ── What a save sends ───────────────────────────────────────────────────────

const sentLine = (line: MaterialLineForm): AdministrationMaterialRequestLineEdit => {
  const notes = line.notes.trim();
  return {
    ...(line.lineId === null ? {} : { lineId: line.lineId }),
    itemId: line.itemId,
    unitId: line.unitId,
    qty: Number(line.qty.trim()),
    ...(notes === '' ? {} : { notes }),
  };
};

/** What a create sends: the store, the notes when set, and every line in the order entered. */
export const materialCreateBody = (
  form: MaterialRequestForm,
): CreateAdministrationMaterialRequest => {
  const notes = form.notes.trim();
  return {
    warehouseId: form.store?.warehouseId ?? '',
    ...(notes === '' ? {} : { notes }),
    lines: form.lines.map(sentLine),
  };
};

/**
 * What an edit sends besides the version: the store and the notes when they changed (`null` clears the
 * notes), and the lines whole when any of them did, since they replace the list.
 */
export const materialChanges = (
  form: MaterialRequestForm,
  base: AdministrationMaterialRequestDetailDto,
): Omit<UpdateAdministrationMaterialRequest, 'version'> => {
  const opened = materialFormFrom(base);
  const changes: Omit<UpdateAdministrationMaterialRequest, 'version'> = {};
  const store = form.store?.warehouseId;
  if (store !== undefined && store !== base.warehouse.warehouseId) changes.warehouseId = store;
  if (saidText(form.notes) !== saidText(opened.notes)) {
    changes.notes = form.notes.trim() === '' ? null : form.notes.trim();
  }
  const lines = form.lines.map(sentLine);
  if (JSON.stringify(lines) !== JSON.stringify(opened.lines.map(sentLine))) changes.lines = lines;
  return changes;
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid box
 * by box over the draft as it now is, so the next Save never undoes the other one; its lines as
 * `stock-line-merge.ts` says. `unanswered` is what this reader's unanswered saves sent, any of which may be
 * stored all the same.
 */
export const rebaseMaterialAfterStale = (
  opened: MaterialRequestForm,
  form: MaterialRequestForm,
  now: MaterialRequestForm,
  unanswered: readonly MaterialRequestForm[] = [],
): MaterialRequestForm => ({
  store: mergedBox(
    (store) => store?.warehouseId ?? '',
    opened.store,
    form.store,
    now.store,
    unanswered.map(({ store }) => store),
  ),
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
    () => ({}),
  ),
});

// ── Where a refused save's words belong ─────────────────────────────────────

/**
 * Whether the form still holds what a refusal's detail is about: the store it was refused for, or the line
 * sent at that index with what was refused on it, an item with its unit. Changed or taken off, it is
 * answered and said nowhere; the line is found by its key, for its number may be another line's by now.
 */
export const materialRefusalStands =
  (sent: SentMaterialRequest, form: MaterialRequestForm) =>
  (place: MaterialRefusalPlace): boolean => {
    if ('warehouse' in place) return form.store?.warehouseId === sent.store?.warehouseId;
    if ('cut' in place) return true;
    const refused = sent.lines[place.line];
    const held = form.lines.find(({ key }) => key === refused?.key);
    return (
      held !== undefined &&
      held[place.part] === refused?.[place.part] &&
      (place.part !== 'itemId' || held.unitId === refused?.unitId)
    );
  };
