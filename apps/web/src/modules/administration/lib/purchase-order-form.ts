// A purchase order's editor state and the bodies it sends (P4 plan §4.1, §6.2, §7.3, §7.5, §9.4),
// mirroring the contracts: pure, so a spec proves each rule without a browser, after
// `lib/quotation-form.ts`, whose boxes it reads the same way. The server decides; these only shape what
// is sent, add up what is typed and say what is missing before a round trip.
//
//   • AN ORDER BUYS WHAT AN AWARD GAVE ONE SUPPLIER. The item, the price and what is left of each are
//     the award's, read by their ids from the offer that is held, and never copied into the form.
//   • A LINE SENT TO TWO WAREHOUSES is two rows of one offer line, side by side, each with its own store,
//     note and quantities. What a row orders is the sum of what it takes of its requests.
//   • A QUANTITY LEFT EMPTY AND A ZERO SAY THE SAME: nothing of that request is taken, and nothing is
//     sent of it. A row with a note and no quantity is ordered still, and asks for one: nothing typed is
//     dropped unseen. A store alone orders nothing, since one press sets it on every row.
//   • TWO LIMITS ARE THE WHOLE ORDER'S, added up over its rows: what is left of the offer, and what is
//     still to buy of a request. The server judges them when a save sends its lines, so an edit of the
//     rest passes with a line that has less left than it asks for: it is said, and stops nothing.
//   • THE TAX AND THE ADJUSTMENT ARE THIS ORDER'S OWN (P4Q-4). They start from the quotation's when the
//     default split takes the whole of it, and a quantity changed later changes neither.
import {
  ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES,
  orderTotals,
  toMinorUnits,
  type AdministrationPurchaseOrderAwardLineDto,
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderLineEdit,
  type CreateAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import { QTY_MAX } from './purchase-request-form';
import { takenSince, type TakenSince } from './purchase-order-view';
import {
  amountMinor,
  mergedBox,
  missingFigure,
  notesRequired,
  pounds,
  saidAdjustment,
  saidAmount,
  saidText,
  signedAdjustment,
  wholeNumber,
  type Adjustment,
  type AdjustmentDirection,
  type QuotationFigure,
} from './quotation-form';
import { type OrderRefusalPlace } from './refusals';

/** The contracts' bound on the buyer's word on an amount or on an offer whose last day has passed. */
export const ORDER_NOTE_MAX = 1000;

/** Where a row is delivered, as its chip names it. */
export type OrderStore = NonNullable<AdministrationPurchaseOrderLineDto['deliveryWarehouse']>;

/** What a row takes of one request's line; empty while it takes nothing. */
export interface OrderSourceForm {
  purchaseRequestId: string;
  prLineId: string;
  qty: string;
}

/** One row: an offer line, or a part of one that goes to a warehouse of its own. */
export interface OrderLineForm {
  /** React's key: the stored line's id, the offer line's for its first row, a local one for a part. */
  key: string;
  /** The id of a line the draft already has; null for one it does not. */
  lineId: string | null;
  quotationLineId: string;
  warehouse: OrderStore | null;
  notes: string;
  /** Every request the award's line cites, in the award's order. */
  sources: OrderSourceForm[];
}

export interface OrderForm {
  /** 'YYYY-MM-DD', or ''. */
  expectedDeliveryAt: string;
  deliveryTerms: string;
  paymentTerms: string;
  notes: string;
  direction: AdjustmentDirection;
  adjustment: string;
  adjustmentNote: string;
  tax: string;
  /** The buyer's word that the supplier still holds its prices, once its offer has expired. */
  expiredOfferNote: string;
  lines: OrderLineForm[];
}

// ── How it is filled ────────────────────────────────────────────────────────

/** A row of an offer line, with what `take` says of each of its requests. */
const rowOf = (
  offered: AdministrationPurchaseOrderAwardLineDto,
  row: Pick<OrderLineForm, 'key' | 'lineId' | 'notes' | 'warehouse'>,
  take: (source: AdministrationPurchaseOrderAwardLineDto['sources'][number]) => number,
): OrderLineForm => ({
  ...row,
  quotationLineId: offered.quotationLineId,
  sources: offered.sources.map((source) => {
    const qty = take(source);
    return {
      purchaseRequestId: source.purchaseRequestId,
      prLineId: source.prLineId,
      qty: qty === 0 ? '' : String(qty),
    };
  }),
});

/** An offer line's first row while the order has none of it stored. */
const firstRow = (
  offered: AdministrationPurchaseOrderAwardLineDto,
  take: Parameters<typeof rowOf>[2],
): OrderLineForm =>
  rowOf(offered, { key: offered.quotationLineId, lineId: null, warehouse: null, notes: '' }, take);

/** An offer line's rows of a stored draft: its parts as they were saved, or one that takes nothing. */
const storedRows = (
  offered: AdministrationPurchaseOrderAwardLineDto,
  lines: readonly AdministrationPurchaseOrderLineDto[],
): OrderLineForm[] => {
  const parts = lines.filter((line) => line.quotationLineId === offered.quotationLineId);
  if (parts.length === 0) return [firstRow(offered, () => 0)];
  return parts.map((line) => {
    const taken = new Map(line.sources.map((source) => [source.prLineId, source.qty]));
    return rowOf(
      offered,
      {
        key: line.lineId,
        lineId: line.lineId,
        warehouse: line.deliveryWarehouse,
        notes: line.notes ?? '',
      },
      (source) => taken.get(source.prLineId) ?? 0,
    );
  });
};

/**
 * The form of a new order over the offer it buys, or of a stored draft over the same offer. A new one
 * starts from the server's own split and the quotation's own words; the quotation's tax and adjustment
 * come with it only when that split takes the whole of the quotation.
 */
export const orderFormFrom = (
  offer: AdministrationPurchaseOrderAwardOfferDto,
  order: AdministrationPurchaseOrderDetailDto | null,
): OrderForm => {
  const said = order ?? offer;
  const own = order ?? (offer.takesWhole ? offer : null);
  const adjustment = own?.adjustment ?? 0;
  return {
    expectedDeliveryAt: order?.expectedDeliveryAt ?? '',
    deliveryTerms: said.deliveryTerms ?? '',
    paymentTerms: said.paymentTerms ?? '',
    notes: said.notes ?? '',
    direction: adjustment < 0 ? 'takesOff' : 'adds',
    adjustment: adjustment === 0 ? '' : String(Math.abs(adjustment)),
    adjustmentNote: order?.adjustmentNote ?? '',
    tax: own === null ? '' : String(own.tax),
    expiredOfferNote: order?.expiredOfferNote ?? '',
    lines: offer.lines.flatMap((offered) =>
      order === null
        ? [firstRow(offered, (source) => source.defaultQty)]
        : storedRows(offered, order.lines),
    ),
  };
};

// ── What a box says ─────────────────────────────────────────────────────────

/** A quantity box: 0 while it is empty, else a whole number; null for what cannot be read as one. */
export const orderQty = (text: string): number | null => {
  if (text.trim() === '') return 0;
  const qty = wholeNumber(text);
  return qty !== null && qty <= QTY_MAX ? qty : null;
};

/** Whether a row is on the order: a quantity typed on it, or a note. */
export const lineOrdered = (line: Pick<OrderLineForm, 'notes' | 'sources'>): boolean =>
  line.notes.trim() !== '' || line.sources.some(({ qty }) => orderQty(qty) !== 0);

/** What a row orders, over its requests; null while one of its boxes cannot be read. */
export const lineQty = ({ sources }: Pick<OrderLineForm, 'sources'>): number | null =>
  sources.reduce<number | null>((sum, { qty }) => {
    const taken = orderQty(qty);
    return sum === null || taken === null ? null : sum + taken;
  }, 0);

/**
 * What the form asks for beyond what is left, over the whole order (`takenSince`, the submission's own
 * rule). A box that cannot be read asks for nothing here: it says so itself.
 */
export const orderLimits = (
  form: Pick<OrderForm, 'lines'>,
  offer: Pick<AdministrationPurchaseOrderAwardOfferDto, 'lines'>,
): TakenSince =>
  takenSince(
    form.lines.map((line) => {
      const sources = line.sources.map(({ prLineId, qty }) => ({
        prLineId,
        qty: orderQty(qty) ?? 0,
      }));
      return {
        quotationLineId: line.quotationLineId,
        qty: sources.reduce((sum, { qty }) => sum + qty, 0),
        sources,
      };
    }),
    offer.lines,
  );

/** Whether a row asks for more than is left: of its offer, or of a request it takes something of. */
export const lineOver = (line: OrderLineForm, limits: TakenSince): boolean =>
  lineOrdered(line) &&
  (limits.offers.has(line.quotationLineId) ||
    line.sources.some(({ prLineId, qty }) => orderQty(qty) !== 0 && limits.sources.has(prLineId)));

/** How many quantities the order takes beyond what one order may cite; 0 within it. */
export const sourcesOver = ({ lines }: Pick<OrderForm, 'lines'>): number =>
  Math.max(
    0,
    lines.flatMap(({ sources }) => sources).filter(({ qty }) => orderQty(qty) !== 0).length -
      ADMINISTRATION_PURCHASE_ORDER_MAX_SOURCES,
  );

// ── The sums, as they are typed ─────────────────────────────────────────────

export interface OrderFigures {
  /** Each row's total, by its key. */
  lineTotals: ReadonlyMap<string, QuotationFigure>;
  /** The ordered rows together, before the adjustment and the tax: what the order is approved by. */
  net: QuotationFigure;
  /** What the supplier is paid; `negative` when a discount is above the rows and the tax. */
  final: QuotationFigure | 'negative';
}

/** What the form's figures make, by the contracts' own sum. It never throws and fills nothing in. */
export const orderFigures = (
  form: OrderForm,
  offer: Pick<AdministrationPurchaseOrderAwardOfferDto, 'lines'>,
): OrderFigures => {
  const prices = new Map(
    offer.lines.map((line) => [line.quotationLineId, toMinorUnits(line.unitPrice)]),
  );
  const priced = (line: OrderLineForm): { qty: number; unitPriceMinor: number }[] => {
    const qty = lineQty(line);
    const unitPriceMinor = prices.get(line.quotationLineId);
    return qty === null || unitPriceMinor === undefined ? [] : [{ qty, unitPriceMinor }];
  };
  const alone = { adjustmentMinor: 0, taxMinor: 0 };
  const lineTotals = new Map<string, QuotationFigure>(
    form.lines.map((line) => {
      const lines = priced(line);
      if (lines.length === 0) return [line.key, null];
      return [line.key, orderTotals({ lines, ...alone }).lineTotalsMinor[0] ?? 'tooLarge'];
    }),
  );
  const ordered = form.lines.filter(lineOrdered);
  const lines = ordered.flatMap(priced);
  const missingLine = missingFigure(ordered.map(({ key }) => lineTotals.get(key) ?? null));
  const net =
    missingLine === undefined
      ? (orderTotals({ lines, ...alone }).netTotalMinor ?? 'tooLarge')
      : missingLine.is;

  const adjustment = signedAdjustment(form);
  const tax = amountMinor(form.tax);
  const missing = missingFigure([net, adjustment, tax]);
  if (missing !== undefined || typeof adjustment !== 'number' || typeof tax !== 'number') {
    return { lineTotals, net, final: missing?.is ?? null };
  }
  const { finalTotalMinor } = orderTotals({ lines, adjustmentMinor: adjustment, taxMinor: tax });
  const final = finalTotalMinor ?? 'tooLarge';
  return {
    lineTotals,
    net,
    final: typeof final === 'number' && final < 0 ? 'negative' : final,
  };
};

// ── What is sent ────────────────────────────────────────────────────────────

/** A row as a body names it: the quantities it takes, and no item, price or total. */
const sentLine = (line: OrderLineForm): AdministrationPurchaseOrderLineEdit => {
  const notes = line.notes.trim();
  return {
    ...(line.lineId === null ? {} : { lineId: line.lineId }),
    quotationLineId: line.quotationLineId,
    ...(line.warehouse === null ? {} : { deliveryWarehouseId: line.warehouse.warehouseId }),
    ...(notes === '' ? {} : { notes }),
    // A save is only sent once every box it reads holds a quantity.
    sources: line.sources.flatMap(({ purchaseRequestId, prLineId, qty }) => {
      const taken = orderQty(qty);
      return taken === 0 ? [] : [{ purchaseRequestId, prLineId, qty: taken ?? Number.NaN }];
    }),
  };
};

const sentLines = ({ lines }: Pick<OrderForm, 'lines'>): AdministrationPurchaseOrderLineEdit[] =>
  lines.filter(lineOrdered).map(sentLine);

/** Whether a save of the form would send its lines: only then does the server judge them. */
export const linesChanged = (form: OrderForm, opened: OrderForm): boolean =>
  JSON.stringify(sentLines(form)) !== JSON.stringify(sentLines(opened));

const textOrNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** The adjustment's note as it is sent: with an adjustment alone, so clearing one clears both. */
const sentAdjustmentNote = (form: OrderForm): string =>
  notesRequired(form) ? form.adjustmentNote : '';

/**
 * What a new order sends. The three texts always go, the quotation's own having filled them: left out,
 * the server would put back what the buyer cleared. The rest goes only where it says something.
 */
export const orderCreateBody = (
  form: OrderForm,
  award: Pick<CreateAdministrationPurchaseOrder, 'quotationId' | 'rfqId'>,
): CreateAdministrationPurchaseOrder => {
  const set = <K extends string>(key: K, text: string): Partial<Record<K, string>> =>
    text.trim() === '' ? {} : ({ [key]: text.trim() } as Record<K, string>);
  const adjustment = signedAdjustment(form);
  return {
    rfqId: award.rfqId,
    quotationId: award.quotationId,
    ...set('expectedDeliveryAt', form.expectedDeliveryAt),
    deliveryTerms: textOrNull(form.deliveryTerms),
    paymentTerms: textOrNull(form.paymentTerms),
    notes: textOrNull(form.notes),
    ...(adjustment === 0 ? {} : { adjustment: pounds(adjustment) }),
    ...set('adjustmentNote', sentAdjustmentNote(form)),
    tax: pounds(amountMinor(form.tax)),
    ...set('expiredOfferNote', form.expiredOfferNote),
    lines: sentLines(form),
  };
};

/**
 * What an edit sends besides the version: each field that changed since the draft the form stands on
 * (`opened`) — an emptied one as `null`, which clears it — and `lines` whole when any of them did,
 * since they replace the list. Never the award, which an edit does not change.
 */
export const orderChanges = (
  form: OrderForm,
  opened: OrderForm,
): Omit<UpdateAdministrationPurchaseOrder, 'version'> => {
  const changes: Omit<UpdateAdministrationPurchaseOrder, 'version'> = {};
  const texts = [
    'expectedDeliveryAt',
    'deliveryTerms',
    'paymentTerms',
    'notes',
    'expiredOfferNote',
  ] as const;
  for (const key of texts) {
    if (saidText(form[key]) !== saidText(opened[key])) changes[key] = textOrNull(form[key]);
  }
  if (saidAdjustment(form) !== saidAdjustment(opened)) {
    const adjustment = signedAdjustment(form);
    changes.adjustment = adjustment === 0 ? null : pounds(adjustment);
  }
  const note = sentAdjustmentNote(form);
  if (saidText(note) !== saidText(sentAdjustmentNote(opened))) {
    changes.adjustmentNote = textOrNull(note);
  }
  if (saidAmount(form.tax) !== saidAmount(opened.tax)) changes.tax = pounds(amountMinor(form.tax));
  if (linesChanged(form, opened)) changes.lines = sentLines(form);
  return changes;
};

// ── A stale save ────────────────────────────────────────────────────────────

const saidQty = (text: string): string => String(orderQty(text) ?? text.trim());
const saidStore = (store: OrderStore | null): string => store?.warehouseId ?? '';

/** Whether two rows are one: by the line they stand for, or by their key while neither is stored. */
const sameRow = (a: OrderLineForm, b: OrderLineForm): boolean =>
  b.lineId === null ? a.lineId === null && a.key === b.key : a.lineId === b.lineId;

/** The rows after a stale save, as `rebaseOrderAfterStale` says. */
const mergedLines = (
  open: readonly OrderLineForm[],
  form: readonly OrderLineForm[],
  fresh: readonly OrderLineForm[],
  unanswered: readonly OrderLineForm[],
): OrderLineForm[] => {
  const stands = ({ lineId }: OrderLineForm): boolean =>
    lineId !== null && fresh.some((one) => one.lineId === lineId);
  /** A row whose line this reader's own unanswered save took off, and that they ordered again since. */
  const again = (line: OrderLineForm): boolean =>
    line.lineId !== null &&
    !stands(line) &&
    lineOrdered(line) &&
    unanswered.some((one) => one.lineId === line.lineId && !lineOrdered(one));
  // It is a row of no stored line now; and it was an empty one, where that save left nothing stored of
  // what was offered.
  const typed = form.map((line) => (again(line) ? { ...line, lineId: null } : line));
  const opened = open.map((line) =>
    form.some((one) => sameRow(one, line) && again(one)) &&
    !open.some((one) => one.quotationLineId === line.quotationLineId && stands(one))
      ? { ...emptied(line), lineId: null }
      : line,
  );
  /** The reader's rows that a line of the fresh order answers for, by key: none is asked for twice. */
  const answered = new Set<string>();
  const said = (line: OrderLineForm): string => JSON.stringify(sentLine({ ...line, lineId: null }));

  /** What a line of the fresh order was when the reader last saw it, and their row of it now. */
  const seen = (
    line: OrderLineForm,
  ): { before: OrderLineForm; held: OrderLineForm | undefined } | undefined => {
    const known = opened.find((one) => sameRow(one, line));
    if (known !== undefined)
      return { before: known, held: typed.find((one) => sameRow(one, known)) };
    if (line.lineId === null) return undefined;
    // A part that one of this reader's unanswered saves added, stored since under an id of its own.
    const sent = unanswered.find(
      (one) => one.lineId === null && !answered.has(one.key) && said(one) === said(line),
    );
    if (sent !== undefined) {
      answered.add(sent.key);
      return { before: sent, held: typed.find((one) => one.key === sent.key) };
    }
    // The first line stored of what opened as an empty row meets the reader's first row of it: apart,
    // both sides' quantities would be ordered.
    const empty = opened.find(
      (one) =>
        one.lineId === null &&
        one.quotationLineId === line.quotationLineId &&
        !answered.has(one.key),
    );
    const mine = typed.find(
      (one) =>
        one.lineId === null &&
        one.quotationLineId === line.quotationLineId &&
        !answered.has(one.key),
    );
    if (empty === undefined || mine === undefined) return undefined;
    answered.add(empty.key);
    return { before: empty, held: mine };
  };

  const kept = fresh.flatMap((line): OrderLineForm[] => {
    const met = seen(line);
    if (met === undefined) return [line];
    const { before, held } = met;
    // Taken off by the reader, it stays off.
    if (held === undefined) return [];
    answered.add(held.key);
    const copies = unanswered.filter((one) => sameRow(one, before));
    const taken = (row: OrderLineForm, { prLineId }: OrderSourceForm): string =>
      row.sources.find((source) => source.prLineId === prLineId)?.qty ?? '';
    return [
      {
        ...line,
        key: held.key,
        warehouse: mergedBox(
          saidStore,
          before.warehouse,
          held.warehouse,
          line.warehouse,
          copies.map(({ warehouse }) => warehouse),
        ),
        notes: mergedBox(
          saidText,
          before.notes,
          held.notes,
          line.notes,
          copies.map(({ notes }) => notes),
        ),
        sources: line.sources.map((source) => ({
          ...source,
          qty: mergedBox(
            saidQty,
            taken(before, source),
            taken(held, source),
            source.qty,
            copies.map((copy) => taken(copy, source)),
          ),
        })),
      },
    ];
  });
  // The reader's other parts are theirs alone, and follow; one that says nothing is let go.
  const added = typed.filter(
    (line) => line.lineId === null && !answered.has(line.key) && lineOrdered(line),
  );
  return [...new Set(fresh.map(({ quotationLineId }) => quotationLineId))].flatMap((id) => {
    const rows = [...kept, ...added].filter(({ quotationLineId }) => quotationLineId === id);
    const said = rows.filter((line) => line.lineId !== null || lineOrdered(line));
    if (said.length > 0) return said;
    if (rows.length > 0) return rows;
    // Never without a row: there would be nowhere to order the line again.
    return fresh
      .filter(({ quotationLineId }) => quotationLineId === id)
      .slice(0, 1)
      .map((line) => emptied({ ...line, key: id, lineId: null, warehouse: null }));
  });
};

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid
 * box by box over the draft as it now is, so the next Save never undoes the other one. The rows meet by
 * the line they are stored as; one that is gone from the draft goes from the form, whose id would be
 * refused, unless the reader's own save took it off and they ordered it again: then it stays, as a row of
 * no stored line. `unanswered` is what this reader's unanswered saves sent.
 */
export const rebaseOrderAfterStale = (
  opened: OrderForm,
  form: OrderForm,
  now: OrderForm,
  unanswered: readonly OrderForm[] = [],
): OrderForm => {
  const box = (said: (value: string) => string, read: (from: OrderForm) => string): string =>
    mergedBox(said, read(opened), read(form), read(now), unanswered.map(read));
  const { direction, adjustment } = mergedBox<Adjustment>(
    saidAdjustment,
    opened,
    form,
    now,
    unanswered,
  );
  return {
    expectedDeliveryAt: box(saidText, (from) => from.expectedDeliveryAt),
    deliveryTerms: box(saidText, (from) => from.deliveryTerms),
    paymentTerms: box(saidText, (from) => from.paymentTerms),
    notes: box(saidText, (from) => from.notes),
    direction,
    adjustment,
    adjustmentNote: box(saidText, (from) => from.adjustmentNote),
    tax: box(saidAmount, (from) => from.tax),
    expiredOfferNote: box(saidText, (from) => from.expiredOfferNote),
    lines: mergedLines(
      opened.lines,
      form.lines,
      now.lines,
      unanswered.flatMap(({ lines }) => lines),
    ),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/** What a save sent: a refusal names a line, and a source of it, by their places in the body. */
export interface SentOrder {
  form: OrderForm;
  /** The rows sent, by key, each with the request lines it took of; none when an edit sent no lines. */
  rows: readonly { key: string; sources: readonly string[] }[];
}

/** What the form sends now, for the refusal that may come back. */
export const sentOrder = (form: OrderForm, linesSent: boolean): SentOrder => ({
  form,
  rows: linesSent
    ? form.lines.filter(lineOrdered).map((line) => ({
        key: line.key,
        sources: sentLine(line).sources.map(({ prLineId }) => prLineId),
      }))
    : [],
});

/** What the whole form takes, of one offer line or of one request's line. */
const asked = (form: OrderForm, of: { offer: string } | { source: string }): number =>
  form.lines
    .filter((line) => !('offer' in of) || line.quotationLineId === of.offer)
    .flatMap(({ sources }) => sources)
    .filter(({ prLineId }) => !('source' in of) || prLineId === of.source)
    .reduce((sum, { qty }) => sum + (orderQty(qty) ?? Number.NaN), 0);

/** Every figure the final total is made of, as one text. */
const saidFigures = (form: OrderForm): string =>
  JSON.stringify([
    saidAdjustment(form),
    saidAmount(form.tax),
    ...form.lines.map((line) => [line.quotationLineId, ...line.sources.map((s) => saidQty(s.qty))]),
  ]);

/**
 * Whether the form still holds what a refusal's detail is about. Typed anew, taken off or explained, it
 * is answered and said nowhere, and it is never said of another row: the row is found by its key. What
 * is left of an offer or of a request is the whole order's, so typing on any part of it answers.
 */
export const orderRefusalStands =
  (sent: SentOrder, form: OrderForm) =>
  (place: OrderRefusalPlace): boolean => {
    if (place.adjustmentNote === true) {
      return notesRequired(form) && form.adjustmentNote.trim() === '';
    }
    if (place.finalTotal === true) return saidFigures(form) === saidFigures(sent.form);
    const row = place.line === undefined ? undefined : sent.rows[place.line];
    const was = sent.form.lines.find(({ key }) => key === row?.key);
    const now = form.lines.find(({ key }) => key === row?.key);
    if (row === undefined || was === undefined || now === undefined) return false;
    if (place.source !== undefined) {
      const id = row.sources[place.source];
      const box = now.sources.find(({ prLineId }) => prLineId === id);
      if (id === undefined || box === undefined || orderQty(box.qty) === 0) return false;
      const of = { source: id };
      return place.part !== 'qty' || Object.is(asked(form, of), asked(sent.form, of));
    }
    if (!lineOrdered(now)) return false;
    if (place.part === 'warehouse') return saidStore(now.warehouse) === saidStore(was.warehouse);
    const of = { offer: now.quotationLineId };
    return place.part !== 'qty' || Object.is(asked(form, of), asked(sent.form, of));
  };

// ── What a press changes ────────────────────────────────────────────────────

/** A row's quantities and note emptied; its store stays, since a store orders nothing. */
const emptied = (line: OrderLineForm): OrderLineForm => ({
  ...line,
  notes: '',
  sources: line.sources.map((source) => ({ ...source, qty: '' })),
});

/** The rows with one row's store or note anew. */
export const withLine = (
  lines: readonly OrderLineForm[],
  key: string,
  typed: Partial<Pick<OrderLineForm, 'notes' | 'warehouse'>>,
): OrderLineForm[] => lines.map((line) => (line.key === key ? { ...line, ...typed } : line));

/** The rows with what one row takes of one request typed anew. */
export const withQty = (
  lines: readonly OrderLineForm[],
  key: string,
  prLineId: string,
  qty: string,
): OrderLineForm[] =>
  lines.map((line) =>
    line.key === key
      ? {
          ...line,
          sources: line.sources.map((source) =>
            source.prLineId === prLineId ? { ...source, qty } : source,
          ),
        }
      : line,
  );

/** One warehouse for every row, ordered or not; null takes it off them all. */
export const withStoreOnAll = (
  lines: readonly OrderLineForm[],
  warehouse: OrderStore | null,
): OrderLineForm[] => lines.map((line) => ({ ...line, warehouse }));

/** The warehouse that every ordered row goes to — every row, while none is ordered — or null. */
export const storeOfAll = (lines: readonly OrderLineForm[]): OrderStore | null => {
  const ordered = lines.filter(lineOrdered);
  const stores = (ordered.length === 0 ? lines : ordered).map(({ warehouse }) => warehouse);
  const shared = stores[0] ?? null;
  return stores.every((store) => saidStore(store) === saidStore(shared)) ? shared : null;
};

/** The rows with an empty part right under one, for another warehouse; `n` counts the parts added. */
export const splitLine = (
  lines: readonly OrderLineForm[],
  key: string,
  n: number,
): OrderLineForm[] =>
  lines.flatMap((line) =>
    line.key === key
      ? [line, emptied({ ...line, key: `new-${String(n)}`, lineId: null, warehouse: null })]
      : [line],
  );

/** The rows without one part of an offer line, whose last row always stays. */
export const withoutPart = (lines: readonly OrderLineForm[], key: string): OrderLineForm[] => {
  const line = lines.find((one) => one.key === key);
  const parts = lines.filter((one) => one.quotationLineId === line?.quotationLineId);
  return parts.length > 1 ? lines.filter((one) => one.key !== key) : [...lines];
};

/** The rows with one left out of the order: a way back, for its row stays. */
export const leftOut = (lines: readonly OrderLineForm[], key: string): OrderLineForm[] =>
  lines.map((line) => (line.key === key ? emptied(line) : line));
