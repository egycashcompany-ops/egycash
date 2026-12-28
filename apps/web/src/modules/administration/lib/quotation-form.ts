// A quotation's editor state and the bodies it sends (P3 plan §4.1, §4.2, §6.2, §9.4), mirroring the
// contracts: pure, so a spec proves each rule without a browser. The server decides; these only shape
// what is sent, show the sums as they are typed and say what is missing before a round trip.
//
//   • A QUOTATION SAYS WHAT THE SUPPLIER'S PAPER SAYS. The buyer copies its figures, its total too,
//     and the lines, the adjustment and the tax must make that total. The sum is the contracts' own
//     `quotationTotals`, the function the server judges by, over whole piasters; the difference is
//     shown and never filled in, since a typing mistake would look like a discount.
//   • A LINE IS THE RFQ'S, known by `rfqLineId`: the form holds one row for each, in the RFQ's order.
//     A row with every box empty is not offered and is not sent; one with anything typed is offered, so
//     a price or a note is never dropped unseen. The quotation's own line ids are new after each save.
//   • THE ADJUSTMENT IS A DIRECTION AND AN AMOUNT on the form and one signed figure when it is sent:
//     a minus sign is easily missed, and in Arabic text it can end up on the wrong side. They meet in
//     `signedAdjustment` alone.
//   • A BOX IS COMPARED BY WHAT IT SAYS, not by its text: `100` and `100.00` are one amount, and Arabic
//     digits give what Latin ones give. So a figure typed again as it was is no change, and does not
//     undo another buyer's.
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  MONEY_MAX_AMOUNT,
  asciiDigits,
  cairoYmd,
  fromMinorUnits,
  isYmd,
  quotationTotals,
  toMinorUnits,
  type AdministrationQuotationDto,
  type AdministrationQuotationLine,
  type AdministrationRfqDetailDto,
  type CreateAdministrationQuotation,
  type UpdateAdministrationQuotation,
} from '@ecms/contracts';
import { sanitizeAmount } from '../../../shared/lib/money-input';
import { type QuotationRefusalPlace } from './refusals';

/** The contracts' bounds, as the boxes write them. A line's notes take what the quotation's do. */
export const QUOTATION_REF_MAX = 100;
export const QUOTATION_TERMS_MAX = 500;
export const QUOTATION_NOTES_MAX = 2000;
const LEAD_TIME_MAX = 365;

/** Which way the adjustment goes: the paper adds it to its lines, or takes it off them. */
export const ADJUSTMENT_DIRECTIONS = ['adds', 'takesOff'] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

/** What is offered of one of the RFQ's lines, as its boxes hold it. */
export interface QuotationLineForm {
  rfqLineId: string;
  offeredQty: string;
  unitPrice: string;
  leadTimeDays: string;
  notes: string;
}

export interface QuotationForm {
  supplierId: string;
  supplierQuoteRef: string;
  /** 'YYYY-MM-DD', or ''. */
  validUntil: string;
  deliveryTerms: string;
  paymentTerms: string;
  direction: AdjustmentDirection;
  adjustment: string;
  tax: string;
  total: string;
  notes: string;
  /** One row for each line of the RFQ, in its order. */
  lines: QuotationLineForm[];
}

type QuotedRfq = { lines: readonly Pick<AdministrationRfqDetailDto['lines'][number], 'lineId'>[] };

/** The form for a new quotation, or for a stored one: its offers under the RFQ's lines. */
export const quotationFormFrom = (
  rfq: QuotedRfq,
  quotation: AdministrationQuotationDto | null,
): QuotationForm => {
  const adjustment = quotation?.adjustment ?? 0;
  const offers = new Map(quotation?.lines.map((line) => [line.rfqLineId, line]));
  return {
    supplierId: quotation?.supplier.supplierId ?? '',
    supplierQuoteRef: quotation?.supplierQuoteRef ?? '',
    validUntil: quotation?.validUntil ?? '',
    deliveryTerms: quotation?.deliveryTerms ?? '',
    paymentTerms: quotation?.paymentTerms ?? '',
    direction: adjustment < 0 ? 'takesOff' : 'adds',
    adjustment: adjustment === 0 ? '' : String(Math.abs(adjustment)),
    tax: quotation === null ? '' : String(quotation.tax),
    total: quotation === null ? '' : String(quotation.total),
    notes: quotation?.notes ?? '',
    lines: rfq.lines.map(({ lineId }) => {
      const offer = offers.get(lineId);
      return {
        rfqLineId: lineId,
        offeredQty: offer === undefined ? '' : String(offer.offeredQty),
        unitPrice: offer === undefined ? '' : String(offer.unitPrice),
        leadTimeDays: offer?.leadTimeDays == null ? '' : String(offer.leadTimeDays),
        notes: offer?.notes ?? '',
      };
    }),
  };
};

// ── What a box says ─────────────────────────────────────────────────────────

/**
 * An amount box in piasters: null while it names none — empty, or a lone point — and `tooLarge` past
 * the largest amount, which `toMinorUnits` would throw on.
 */
export const amountMinor = (text: string): number | null | 'tooLarge' => {
  const canonical = sanitizeAmount(text);
  if (!/\d/u.test(canonical)) return null;
  const amount = Number(canonical);
  return amount > MONEY_MAX_AMOUNT ? 'tooLarge' : toMinorUnits(amount);
};

/** A whole number, in either digits; null for anything else. */
export const wholeNumber = (text: string): number | null => {
  const digits = asciiDigits(text).trim();
  const value = /^\d+$/u.test(digits) ? Number(digits) : Number.NaN;
  return Number.isSafeInteger(value) ? value : null;
};

/** Whether a row is offered: anything typed on it says so. */
export const lineOffered = (line: QuotationLineForm): boolean =>
  [line.offeredQty, line.unitPrice, line.leadTimeDays, line.notes].some((box) => box.trim() !== '');

/** Whether the quantity box holds a whole number from 1 to what the RFQ's line asks for. */
export const offeredQtyOk = (text: string, asked: number): boolean => {
  const qty = wholeNumber(text);
  return qty !== null && qty >= 1 && qty <= asked;
};

/** Whether a row offers less than its line asks for, which is allowed and marked. */
export const offeredInPart = (text: string, asked: number): boolean =>
  offeredQtyOk(text, asked) && wholeNumber(text) !== asked;

/** Whether the lead time's box is empty or a whole number of days, 0 to 365. */
export const leadTimeOk = (text: string): boolean => {
  if (text.trim() === '') return true;
  const days = wholeNumber(text);
  return days !== null && days <= LEAD_TIME_MAX;
};

/** Whether the validity box holds a day. */
export const validUntilOk = (day: string): boolean => isYmd(day);

/** Whether the last day the offer holds has passed on Cairo's calendar; that day itself still holds. */
export const validityPast = (day: string, now: Date): boolean =>
  validUntilOk(day) && day < cairoYmd(now);

/**
 * The adjustment as one signed figure, in piasters: 0 for an empty box or a zero, whatever the
 * direction says; null for a half-typed one.
 */
export const signedAdjustment = (
  form: Pick<QuotationForm, 'direction' | 'adjustment'>,
): number | null | 'tooLarge' => {
  if (form.adjustment.trim() === '') return 0;
  const size = amountMinor(form.adjustment);
  if (typeof size !== 'number' || size === 0) return size;
  return form.direction === 'takesOff' ? -size : size;
};

/** Whether the notes must say what the adjustment is: once there is one. */
export const notesRequired = (form: Pick<QuotationForm, 'direction' | 'adjustment'>): boolean => {
  const adjustment = signedAdjustment(form);
  return adjustment !== null && adjustment !== 0;
};

// ── The sums, as they are typed ─────────────────────────────────────────────

/** A figure in piasters; null while a box it needs says nothing; `tooLarge` past the largest amount. */
export type QuotationFigure = number | null | 'tooLarge';

export interface QuotationFigures {
  /** Each row's total, by its RFQ line. */
  lineTotals: ReadonlyMap<string, QuotationFigure>;
  /** The offered rows together, before the adjustment and the tax. */
  linesSum: QuotationFigure;
  /** The lines, the adjustment and the tax. */
  computed: QuotationFigure;
  /** How far the computed total is above the paper's (below, when negative); null until both are. */
  difference: number | null;
}

/** The first of several figures that is not a number, or null when every one is. */
export const missingFigure = (
  figures: readonly QuotationFigure[],
): { is: null | 'tooLarge' } | undefined => {
  if (figures.includes('tooLarge')) return { is: 'tooLarge' };
  return figures.includes(null) ? { is: null } : undefined;
};

/** What the form's figures make, by the contracts' own sum. It never throws and fills nothing in. */
export const quotationFigures = (form: QuotationForm): QuotationFigures => {
  const boxes = form.lines.map((line) => ({
    rfqLineId: line.rfqLineId,
    offered: lineOffered(line),
    offeredQty: wholeNumber(line.offeredQty),
    unitPriceMinor: amountMinor(line.unitPrice),
  }));
  const lineTotals = new Map<string, QuotationFigure>(
    boxes.map(({ rfqLineId, offeredQty, unitPriceMinor }) => {
      if (offeredQty === null || typeof unitPriceMinor !== 'number') {
        return [rfqLineId, unitPriceMinor === 'tooLarge' ? 'tooLarge' : null];
      }
      const { lineTotalsMinor } = quotationTotals({
        lines: [{ offeredQty, unitPriceMinor }],
        adjustmentMinor: 0,
        taxMinor: 0,
      });
      return [rfqLineId, lineTotalsMinor[0] ?? 'tooLarge'];
    }),
  );
  const offered = boxes.filter((box) => box.offered);
  const sumOf = (adjustmentMinor: number, taxMinor: number): QuotationFigure => {
    const lines = offered.flatMap(({ offeredQty, unitPriceMinor }) =>
      offeredQty === null || typeof unitPriceMinor !== 'number'
        ? []
        : [{ offeredQty, unitPriceMinor }],
    );
    return quotationTotals({ lines, adjustmentMinor, taxMinor }).sumMinor ?? 'tooLarge';
  };
  const missingLine =
    offered.length === 0
      ? { is: null }
      : missingFigure(offered.map(({ rfqLineId }) => lineTotals.get(rfqLineId) ?? null));
  const linesSum = missingLine === undefined ? sumOf(0, 0) : missingLine.is;

  const adjustment = signedAdjustment(form);
  const tax = amountMinor(form.tax);
  const missing = missingLine ?? missingFigure([adjustment, tax]);
  const computed =
    missing === undefined && typeof adjustment === 'number' && typeof tax === 'number'
      ? sumOf(adjustment, tax)
      : (missing?.is ?? null);

  const total = amountMinor(form.total);
  return {
    lineTotals,
    linesSum,
    computed,
    difference: typeof computed === 'number' && typeof total === 'number' ? computed - total : null,
  };
};

// ── What is sent ────────────────────────────────────────────────────────────

/** An amount box in pounds. A save is only sent once every box it reads names an amount. */
export const pounds = (minor: number | null | 'tooLarge'): number =>
  typeof minor === 'number' ? fromMinorUnits(minor) : Number.NaN;

/** The offered rows in the RFQ's order. No line total: the server counts it. */
const sentLines = (lines: readonly QuotationLineForm[]): AdministrationQuotationLine[] =>
  lines.filter(lineOffered).map((line) => {
    const notes = line.notes.trim();
    return {
      rfqLineId: line.rfqLineId,
      offeredQty: wholeNumber(line.offeredQty) ?? Number.NaN,
      unitPrice: pounds(amountMinor(line.unitPrice)),
      ...(line.leadTimeDays.trim() === ''
        ? {}
        : { leadTimeDays: wholeNumber(line.leadTimeDays) ?? Number.NaN }),
      ...(notes === '' ? {} : { notes }),
    };
  });

/** What a recording sends: the texts that are set, an adjustment that is one, and what is offered. */
export const quotationCreateBody = (
  form: QuotationForm,
  fileId: string,
): CreateAdministrationQuotation => {
  const set = <K extends string>(key: K, text: string): Partial<Record<K, string>> =>
    text.trim() === '' ? {} : ({ [key]: text.trim() } as Record<K, string>);
  const adjustment = signedAdjustment(form);
  return {
    supplierId: form.supplierId,
    ...set('supplierQuoteRef', form.supplierQuoteRef),
    validUntil: form.validUntil,
    currency: ADMINISTRATION_QUOTATION_CURRENCY,
    ...set('deliveryTerms', form.deliveryTerms),
    ...set('paymentTerms', form.paymentTerms),
    ...(adjustment === 0 ? {} : { adjustment: pounds(adjustment) }),
    tax: pounds(amountMinor(form.tax)),
    total: pounds(amountMinor(form.total)),
    ...set('notes', form.notes),
    fileId,
    lines: sentLines(form.lines),
  };
};

/** What each box says, for telling a change from the same thing typed again. */
export const saidAmount = (text: string): string => {
  const minor = amountMinor(text);
  return typeof minor === 'number' ? String(minor) : text.trim();
};
/** A whole number in one writing of it, `0` and its zeros in front too. */
export const saidCount = (text: string): string => String(wholeNumber(text) ?? text.trim());
export const saidText = (text: string): string => text.trim();
export type Adjustment = Pick<QuotationForm, 'direction' | 'adjustment'>;
/** The direction and the amount are one value: apart, one's sign would meet the other's figure. */
export const saidAdjustment = (value: Adjustment): string => {
  const signed = signedAdjustment(value);
  return typeof signed === 'number'
    ? String(signed)
    : `${value.direction} ${value.adjustment.trim()}`;
};

/**
 * What an edit sends besides the version: each field that changed since the quotation the form stands
 * on (`opened`) — an emptied one as `null`, which clears it — and `lines` whole when any of them did,
 * since they replace the list. Never the supplier or the file, which an edit does not change.
 */
export const quotationChanges = (
  form: QuotationForm,
  opened: QuotationForm,
): Omit<UpdateAdministrationQuotation, 'version'> => {
  const text = (typed: string, was: string): string | null | undefined => {
    if (saidText(typed) === saidText(was)) return undefined;
    return typed.trim() === '' ? null : typed.trim();
  };
  const changes: Omit<UpdateAdministrationQuotation, 'version'> = {};
  const supplierQuoteRef = text(form.supplierQuoteRef, opened.supplierQuoteRef);
  if (supplierQuoteRef !== undefined) changes.supplierQuoteRef = supplierQuoteRef;
  if (form.validUntil !== opened.validUntil) changes.validUntil = form.validUntil;
  const deliveryTerms = text(form.deliveryTerms, opened.deliveryTerms);
  if (deliveryTerms !== undefined) changes.deliveryTerms = deliveryTerms;
  const paymentTerms = text(form.paymentTerms, opened.paymentTerms);
  if (paymentTerms !== undefined) changes.paymentTerms = paymentTerms;
  if (saidAdjustment(form) !== saidAdjustment(opened)) {
    const adjustment = signedAdjustment(form);
    changes.adjustment = adjustment === 0 ? null : pounds(adjustment);
  }
  if (saidAmount(form.tax) !== saidAmount(opened.tax)) changes.tax = pounds(amountMinor(form.tax));
  if (saidAmount(form.total) !== saidAmount(opened.total)) {
    changes.total = pounds(amountMinor(form.total));
  }
  const notes = text(form.notes, opened.notes);
  if (notes !== undefined) changes.notes = notes;
  const lines = sentLines(form.lines);
  if (JSON.stringify(lines) !== JSON.stringify(sentLines(opened.lines))) changes.lines = lines;
  return changes;
};

// ── A stale save ────────────────────────────────────────────────────────────

/**
 * One box after a stale save: the reader's where they changed it, else the other save's. "The other
 * save" may be this reader's own, stored though its answer never came: where the box now says what one
 * of those sent, it is that one the reader's typing is compared with, so a value put back since is a
 * change and is kept.
 */
export const mergedBox = <T>(
  said: (value: T) => string,
  opened: T,
  typed: T,
  fresh: T,
  unanswered: readonly T[],
): T => {
  if (said(typed) === said(fresh)) return typed;
  const own = unanswered.some((sent) => said(sent) === said(fresh));
  return said(typed) === said(own ? fresh : opened) ? fresh : typed;
};

/**
 * The form after a stale save (design §13.6 E): the reader's own changes since the form opened, laid
 * box by box over the quotation as it now is, so the next Save never undoes the other one. The rows
 * meet by their RFQ line, which no save changes. `unanswered` is what this reader's unanswered saves
 * sent.
 */
export const rebaseQuotationAfterStale = (
  opened: QuotationForm,
  form: QuotationForm,
  now: QuotationForm,
  unanswered: readonly QuotationForm[] = [],
): QuotationForm => {
  const box = (said: (value: string) => string, read: (from: QuotationForm) => string): string =>
    mergedBox(said, read(opened), read(form), read(now), unanswered.map(read));
  const row = (from: QuotationForm, id: string): QuotationLineForm | undefined =>
    from.lines.find((line) => line.rfqLineId === id);
  const { direction, adjustment } = mergedBox<Adjustment>(
    saidAdjustment,
    opened,
    form,
    now,
    unanswered,
  );
  return {
    supplierId: form.supplierId,
    supplierQuoteRef: box(saidText, (from) => from.supplierQuoteRef),
    validUntil: box(saidText, (from) => from.validUntil),
    deliveryTerms: box(saidText, (from) => from.deliveryTerms),
    paymentTerms: box(saidText, (from) => from.paymentTerms),
    direction,
    adjustment,
    tax: box(saidAmount, (from) => from.tax),
    total: box(saidAmount, (from) => from.total),
    notes: box(saidText, (from) => from.notes),
    lines: now.lines.map(({ rfqLineId }) => ({
      rfqLineId,
      offeredQty: box(saidCount, (from) => row(from, rfqLineId)?.offeredQty ?? ''),
      unitPrice: box(saidAmount, (from) => row(from, rfqLineId)?.unitPrice ?? ''),
      leadTimeDays: box(saidCount, (from) => row(from, rfqLineId)?.leadTimeDays ?? ''),
      notes: box(saidText, (from) => row(from, rfqLineId)?.notes ?? ''),
    })),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/** What a save sent: a refusal names a line by its place among those the server judged. */
export interface SentQuotation {
  form: QuotationForm;
  /** The RFQ line of each line judged, in the order the refusal counts them. */
  lineIds: readonly string[];
  /** The file a recording was sent with; null on an edit, which names none. */
  file: File | null;
}

/**
 * What the form sends now, for the refusal that may come back. The server judges the lines a body
 * sends; an edit that sends none leaves it the stored ones, in the order it stored them.
 */
export const sentQuotation = (
  form: QuotationForm,
  file: File | null,
  stored: { lines: readonly { rfqLineId: string }[]; sent: boolean } | null,
): SentQuotation => ({
  form,
  lineIds:
    stored === null || stored.sent
      ? form.lines.filter(lineOffered).map((line) => line.rfqLineId)
      : stored.lines.map((line) => line.rfqLineId),
  file,
});

/** Every figure the total is judged by, as one text. */
const saidFigures = (form: QuotationForm): string =>
  JSON.stringify([
    saidAdjustment(form),
    saidAmount(form.tax),
    saidAmount(form.total),
    ...form.lines.map((line) => [saidCount(line.offeredQty), saidAmount(line.unitPrice)]),
  ]);

/**
 * Whether the form still holds what a refusal's detail is about. Typed anew, taken off or explained,
 * it is answered and said nowhere, and it is never said of another line: the place is found by the
 * RFQ line that was judged there.
 */
export const quotationRefusalStands =
  (sent: SentQuotation, form: QuotationForm, file: File | null) =>
  (place: QuotationRefusalPlace): boolean => {
    if (place.supplier === true) return form.supplierId === sent.form.supplierId;
    if (place.file === true) return file === sent.file;
    if (place.notes === true) return notesRequired(form) && form.notes.trim() === '';
    if (place.total === true) return saidFigures(form) === saidFigures(sent.form);
    const id = place.line === undefined ? undefined : sent.lineIds[place.line];
    const was = sent.form.lines.find((line) => line.rfqLineId === id);
    const now = form.lines.find((line) => line.rfqLineId === id);
    if (was === undefined || now === undefined || !lineOffered(now)) return false;
    const sameQty = saidCount(now.offeredQty) === saidCount(was.offeredQty);
    if (place.part === 'qty') return sameQty;
    if (place.part === 'price') {
      return sameQty && saidAmount(now.unitPrice) === saidAmount(was.unitPrice);
    }
    return true;
  };

// ── What a press changes ────────────────────────────────────────────────────

/** The rows with some of one row's boxes typed anew. */
export const withOffer = (
  lines: readonly QuotationLineForm[],
  rfqLineId: string,
  typed: Partial<Omit<QuotationLineForm, 'rfqLineId'>>,
): QuotationLineForm[] =>
  lines.map((line) => (line.rfqLineId === rfqLineId ? { ...line, ...typed } : line));
