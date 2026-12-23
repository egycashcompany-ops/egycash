// What a quotation's editor holds and sends (P3 plan §4.1, §4.2, §6.2, §9.4; P3.W2): the paper's
// figures summed as they are typed, by the contracts' own function, in whole piasters; an adjustment
// that is a direction and an amount until it is sent; a line offered once anything is typed on it; an
// edit that sends what changed alone; a stale save laid over the quotation as it now is, box by box;
// and a refusal that stands only while the form still holds what it is about.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationQuotationSchema,
  MONEY_MAX_AMOUNT,
  UpdateAdministrationQuotationSchema,
} from '@ecms/contracts';
import { quotation, quotationLine, rfqDetail } from '../rfq-fixtures';
import {
  amountMinor,
  leadTimeOk,
  lineOffered,
  notesRequired,
  offeredInPart,
  offeredQtyOk,
  quotationChanges,
  quotationCreateBody,
  quotationFigures,
  quotationFormFrom,
  quotationRefusalStands,
  rebaseQuotationAfterStale,
  sentQuotation,
  signedAdjustment,
  validUntilOk,
  validityPast,
  withOffer,
  type QuotationForm,
  type QuotationLineForm,
} from './quotation-form';

const RFQ = rfqDetail();
const [FIRST, SECOND] = ['6500000000000000000000d1', '6500000000000000000000d2'] as const;
const FILE_ID = '6500000000000000000000f1';

const blank = (rfqLineId: string): QuotationLineForm => ({
  rfqLineId,
  offeredQty: '',
  unitPrice: '',
  leadTimeDays: '',
  notes: '',
});
const typed = (over: Partial<QuotationForm> = {}): QuotationForm => ({
  ...quotationFormFrom(RFQ, null),
  supplierId: '6500000000000000000000e1',
  validUntil: '2027-01-15',
  tax: '0',
  ...over,
});
const offer = (over: Partial<QuotationLineForm> = {}): QuotationLineForm => ({
  ...blank(FIRST),
  offeredQty: '3',
  unitPrice: '33.33',
  ...over,
});
/** The stored quotation's form, and one of its boxes typed anew. */
const STORED = quotation();
const stored = (over: Partial<QuotationForm> = {}): QuotationForm => ({
  ...quotationFormFrom(RFQ, STORED),
  ...over,
});
const row = (form: QuotationForm, id: string): QuotationLineForm => {
  const line = form.lines.find((one) => one.rfqLineId === id);
  if (line === undefined) throw new Error(`no line ${id}`);
  return line;
};

describe('the form a quotation opens with', () => {
  it('has one row for each line of the RFQ, in its order, empty for a new one', () => {
    const form = quotationFormFrom(RFQ, null);
    expect(form.lines).toEqual([blank(FIRST), blank(SECOND)]);
    // Nothing is put in a money box for the reader, the tax's zero included.
    expect([form.tax, form.total, form.adjustment]).toEqual(['', '', '']);
  });

  it('puts a stored one’s offers under the lines they answer, whatever order they were stored in', () => {
    const partial = quotation({
      lines: [quotationLine({ rfqLineId: SECOND, offeredQty: 2, leadTimeDays: 0, notes: 'أصلي' })],
    });
    const form = quotationFormFrom(RFQ, partial);
    expect(form.lines[0]).toEqual(blank(FIRST));
    // A lead time of no days is an answer.
    expect(form.lines[1]).toMatchObject({ offeredQty: '2', leadTimeDays: '0', notes: 'أصلي' });
  });

  it('writes an adjustment as a direction and an amount, never with a sign', () => {
    expect(stored()).toMatchObject({ direction: 'takesOff', adjustment: '50' });
    expect(quotationFormFrom(RFQ, quotation({ adjustment: 12.5 }))).toMatchObject({
      direction: 'adds',
      adjustment: '12.5',
    });
    expect(quotationFormFrom(RFQ, quotation({ adjustment: 0 }))).toMatchObject({
      direction: 'adds',
      adjustment: '',
    });
  });
});

describe('what a box says', () => {
  it('reads an amount in either digits, and names none as null and too much as too much', () => {
    expect(amountMinor('1,200.50')).toBe(120_050);
    expect(amountMinor('١٢٠٫٥')).toBe(12_050);
    expect(amountMinor('')).toBeNull();
    expect(amountMinor('.')).toBeNull();
    expect(amountMinor('0')).toBe(0);
    expect(amountMinor(String(MONEY_MAX_AMOUNT))).toBe(Math.round(MONEY_MAX_AMOUNT * 100));
    // The contracts' own conversion throws past it: the boxes must never reach it.
    expect(amountMinor('99999999999999999999')).toBe('tooLarge');
  });

  it('takes a whole quantity from one to what was asked, and marks less than that', () => {
    expect(offeredQtyOk('1', 10)).toBe(true);
    expect(offeredQtyOk('١٠', 10)).toBe(true);
    for (const text of ['', '0', '11', '1.5', '-1', 'عشرة']) {
      expect(offeredQtyOk(text, 10), text).toBe(false);
      expect(offeredInPart(text, 10), text).toBe(false);
    }
    // A number JavaScript cannot hold exactly is no quantity, however much was asked.
    expect(offeredQtyOk('9'.repeat(17), Number.MAX_VALUE)).toBe(false);
    expect(offeredInPart('9', 10)).toBe(true);
    expect(offeredInPart('10', 10)).toBe(false);
  });

  it('takes no lead time, or whole days up to a year', () => {
    for (const text of ['', '  ', '0', '365', '١٤']) expect(leadTimeOk(text), text).toBe(true);
    for (const text of ['366', '1.5', '-1', 'x']) expect(leadTimeOk(text), text).toBe(false);
  });

  it('judges a validity by Cairo’s day, which still holds on its last one', () => {
    expect(validUntilOk('')).toBe(false);
    expect(validUntilOk('2027-01-15')).toBe(true);
    // Half past ten in the evening in London is the next day in Cairo.
    const lateInLondon = new Date('2027-01-15T22:30:00.000Z');
    expect(validityPast('2027-01-15', lateInLondon)).toBe(true);
    expect(validityPast('2027-01-15', new Date('2027-01-15T20:00:00.000Z'))).toBe(false);
    expect(validityPast('', lateInLondon)).toBe(false);
  });

  it('takes anything typed on a line for an offer, so nothing typed is dropped unseen', () => {
    expect(lineOffered(blank(FIRST))).toBe(false);
    for (const box of ['offeredQty', 'unitPrice', 'leadTimeDays', 'notes'] as const) {
      expect(lineOffered({ ...blank(FIRST), [box]: '1' }), box).toBe(true);
    }
    expect(lineOffered({ ...blank(FIRST), notes: '   ' })).toBe(false);
  });

  it('signs the adjustment by its direction alone, and asks its notes only once there is one', () => {
    const adjusted = (direction: QuotationForm['direction'], adjustment: string) => ({
      direction,
      adjustment,
    });
    expect(signedAdjustment(adjusted('takesOff', '50'))).toBe(-5000);
    expect(signedAdjustment(adjusted('adds', '٥٠'))).toBe(5000);
    // A zero is no adjustment and has no sign, whatever the direction says.
    expect(Object.is(signedAdjustment(adjusted('takesOff', '0')), 0)).toBe(true);
    expect(signedAdjustment(adjusted('takesOff', ''))).toBe(0);
    for (const direction of ['adds', 'takesOff'] as const) {
      expect(signedAdjustment(adjusted(direction, '.'))).toBeNull();
      expect(signedAdjustment(adjusted(direction, '99999999999999999999'))).toBe('tooLarge');
    }
    expect(notesRequired(adjusted('takesOff', '50'))).toBe(true);
    expect(notesRequired(adjusted('takesOff', '0'))).toBe(false);
    expect(notesRequired(adjusted('takesOff', ''))).toBe(false);
    expect(notesRequired(adjusted('takesOff', '.'))).toBe(false);
  });
});

describe('the sums, as they are typed', () => {
  it('are whole piasters: 33.33 three times and 0.01 make 100.00', () => {
    const figures = quotationFigures(
      typed({ lines: [offer(), blank(SECOND)], adjustment: '0.01', notes: 'فرق', total: '100' }),
    );
    expect(figures.lineTotals.get(FIRST)).toBe(9999);
    expect(figures.linesSum).toBe(9999);
    expect(figures.computed).toBe(10_000);
    expect(figures.difference).toBe(0);
  });

  it('say how far the paper’s total is, either way, and fill nothing in', () => {
    const lines = [offer({ offeredQty: '10', unitPrice: '100' }), blank(SECOND)];
    const form = typed({ lines, total: '900' });
    expect(quotationFigures(form).difference).toBe(10_000);
    expect(quotationFigures({ ...form, total: '1100' }).difference).toBe(-10_000);
    // The difference is never taken for a discount: the form is as it was.
    expect(form.adjustment).toBe('');
    // The tax and a discount count, and the discount takes off.
    expect(
      quotationFigures({ ...form, direction: 'takesOff', adjustment: '100', tax: '0' }).difference,
    ).toBe(0);
    expect(quotationFigures({ ...form, tax: '14' }).computed).toBe(101_400);
  });

  it('say nothing while a box they need says nothing', () => {
    expect(quotationFigures(typed({ total: '5' }))).toMatchObject({
      linesSum: null,
      computed: null,
      difference: null,
    });
    const halfTyped = quotationFigures(
      typed({ lines: [offer(), { ...blank(SECOND), offeredQty: '1' }], total: '5' }),
    );
    // A line's own total does not wait for another line.
    expect(halfTyped.lineTotals.get(FIRST)).toBe(9999);
    expect(halfTyped.linesSum).toBeNull();
    // A price without its quantity is no total, not a total of nothing.
    const priceAlone = quotationFigures(
      typed({ lines: [offer({ offeredQty: '' }), blank(SECOND)] }),
    );
    expect(priceAlone.lineTotals.get(FIRST)).toBeNull();
    expect(priceAlone.linesSum).toBeNull();
    const noTax = quotationFigures(typed({ lines: [offer(), blank(SECOND)], tax: '' }));
    expect(noTax.linesSum).toBe(9999);
    expect(noTax.computed).toBeNull();
    expect(
      quotationFigures(typed({ lines: [offer(), blank(SECOND)], total: '' })).difference,
    ).toBeNull();
  });

  it('never throw past the largest amount: the line, the sum or the total says so', () => {
    const most = String(MONEY_MAX_AMOUNT);
    const over = quotationFigures(
      typed({ lines: [offer({ unitPrice: `${most}9` }), blank(SECOND)] }),
    );
    expect(over.lineTotals.get(FIRST)).toBe('tooLarge');
    expect(over.computed).toBe('tooLarge');
    const line = quotationFigures(typed({ lines: [offer({ unitPrice: most }), blank(SECOND)] }));
    expect(line.lineTotals.get(FIRST)).toBe('tooLarge');
    const sum = quotationFigures(
      typed({
        lines: [
          offer({ offeredQty: '1', unitPrice: most }),
          { ...blank(SECOND), offeredQty: '1', unitPrice: most },
        ],
        total: most,
      }),
    );
    expect(sum.lineTotals.get(FIRST)).toBe(Math.round(MONEY_MAX_AMOUNT * 100));
    expect(sum.computed).toBe('tooLarge');
    expect(sum.difference).toBeNull();
  });
});

describe('what a recording sends', () => {
  it('is what the contracts take: the offered lines alone, no line total, and no empty text', () => {
    const body = quotationCreateBody(
      typed({
        supplierQuoteRef: ' Q-118 ',
        direction: 'takesOff',
        adjustment: '٩٫٩٩',
        total: '90',
        notes: ' خصم ',
        lines: [offer({ leadTimeDays: '٧', notes: ' أصلي ' }), blank(SECOND)],
      }),
      FILE_ID,
    );
    expect(body).toEqual({
      supplierId: '6500000000000000000000e1',
      supplierQuoteRef: 'Q-118',
      validUntil: '2027-01-15',
      currency: 'EGP',
      adjustment: -9.99,
      tax: 0,
      total: 90,
      notes: 'خصم',
      fileId: FILE_ID,
      lines: [
        { rfqLineId: FIRST, offeredQty: 3, unitPrice: 33.33, leadTimeDays: 7, notes: 'أصلي' },
      ],
    });
    expect(CreateAdministrationQuotationSchema.safeParse(body).success).toBe(true);
  });

  it('sends no adjustment that is none', () => {
    for (const adjustment of ['', '0', '0.00']) {
      const body = quotationCreateBody(typed({ adjustment, lines: [offer()] }), FILE_ID);
      expect(body, adjustment).not.toHaveProperty('adjustment');
      expect(body.lines).toEqual([{ rfqLineId: FIRST, offeredQty: 3, unitPrice: 33.33 }]);
    }
  });
});

describe('what an edit sends', () => {
  it('is nothing for the same figures typed another way', () => {
    const same = stored({
      tax: '196.00',
      total: '١٥٩٦',
      adjustment: '50.0',
      supplierQuoteRef: ' Q-118 ',
      lines: withOffer(stored().lines, FIRST, { unitPrice: '120.00', offeredQty: '١٠' }),
    });
    expect(quotationChanges(same, stored())).toEqual({});
  });

  it('is each box that changed, an emptied one as null, never the supplier nor the file', () => {
    const changes = quotationChanges(
      stored({ supplierId: 'e-9', supplierQuoteRef: '', deliveryTerms: 'فورًا', tax: '200' }),
      stored(),
    );
    expect(changes).toEqual({ supplierQuoteRef: null, deliveryTerms: 'فورًا', tax: 200 });
    expect(UpdateAdministrationQuotationSchema.safeParse({ ...changes, version: 4 }).success).toBe(
      true,
    );
    const others: [Partial<QuotationForm>, Record<string, unknown>][] = [
      [{ validUntil: '2027-02-01' }, { validUntil: '2027-02-01' }],
      [{ paymentTerms: ' آجل 30 يومًا ' }, { paymentTerms: 'آجل 30 يومًا' }],
      [{ total: '1600' }, { total: 1600 }],
      [{ notes: 'خصم موسمي' }, { notes: 'خصم موسمي' }],
    ];
    for (const [typedAnew, sent] of others) {
      const alone = quotationChanges(stored(typedAnew), stored());
      expect(alone).toEqual(sent);
      expect(Object.keys(alone)).toEqual(Object.keys(sent));
    }
  });

  it('sends the adjustment as one signed figure, and null to clear it', () => {
    expect(quotationChanges(stored({ direction: 'adds' }), stored())).toEqual({ adjustment: 50 });
    expect(quotationChanges(stored({ adjustment: '' }), stored())).toEqual({ adjustment: null });
    // Of no adjustment there is no direction to change.
    const none = quotationFormFrom(RFQ, quotation({ adjustment: 0 }));
    expect(quotationChanges({ ...none, direction: 'takesOff' }, none)).toEqual({});
  });

  it('sends the lines whole once any of them did, a line emptied left out', () => {
    const lines = withOffer(stored().lines, SECOND, {
      offeredQty: '',
      unitPrice: '',
      leadTimeDays: '',
      notes: '',
    });
    expect(quotationChanges(stored({ lines }), stored())).toEqual({
      lines: [{ rfqLineId: FIRST, offeredQty: 10, unitPrice: 120, leadTimeDays: 7 }],
    });
  });
});

describe('a stale save', () => {
  const opened = stored();

  it('keeps what the reader typed and takes the rest from the other save', () => {
    const now = stored({
      supplierQuoteRef: 'Q-200',
      deliveryTerms: 'فورًا',
      lines: withOffer(opened.lines, FIRST, { unitPrice: '110', leadTimeDays: '3' }),
    });
    const mine = stored({
      supplierQuoteRef: 'Q-MINE',
      lines: withOffer(opened.lines, FIRST, { unitPrice: '100' }),
    });
    const merged = rebaseQuotationAfterStale(opened, mine, now);
    expect(merged.supplierQuoteRef).toBe('Q-MINE');
    expect(merged.deliveryTerms).toBe('فورًا');
    // Box by box, within one line too.
    expect(row(merged, FIRST)).toMatchObject({ unitPrice: '100', leadTimeDays: '3' });
  });

  it('keeps an adjustment’s direction and amount together: one side’s sign never meets the other’s', () => {
    // The other save turned the discount into a bigger addition; the reader changed the discount.
    const now = stored({ direction: 'adds', adjustment: '80' });
    const mine = stored({ adjustment: '60' });
    expect(rebaseQuotationAfterStale(opened, mine, now)).toMatchObject({
      direction: 'takesOff',
      adjustment: '60',
    });
    // And left alone, it is the other save's, whole.
    expect(rebaseQuotationAfterStale(opened, opened, now)).toMatchObject({
      direction: 'adds',
      adjustment: '80',
    });
  });

  it('takes a figure typed another way for the same, so it does not undo the other save', () => {
    const now = stored({ tax: '210' });
    expect(rebaseQuotationAfterStale(opened, stored({ tax: '196.00' }), now).tax).toBe('210');
  });

  it('knows its own save whose answer never came: a value put back since is kept', () => {
    // Sent 'Q-SENT' and stored, unanswered; then the reader put the first text back.
    const sent = stored({ supplierQuoteRef: 'Q-SENT', tax: '210' });
    const now = stored({ supplierQuoteRef: 'Q-SENT', tax: '220' });
    const back = stored({ supplierQuoteRef: 'Q-118', tax: '196' });
    const merged = rebaseQuotationAfterStale(opened, back, now, [sent]);
    expect(merged.supplierQuoteRef).toBe('Q-118');
    // A box that says something else than what was sent is another buyer's.
    expect(merged.tax).toBe('220');
    // Without it, the first text reads as untouched and the stored one stands.
    expect(rebaseQuotationAfterStale(opened, back, now).supplierQuoteRef).toBe('Q-SENT');
  });
});

describe('where a refused save’s words belong', () => {
  const file = new File(['%PDF-1.4'], 'offer.pdf', { type: 'application/pdf' });

  it('counts the lines judged: those sent, or the stored ones when an edit sent none', () => {
    const second = { ...blank(SECOND), offeredQty: '1', unitPrice: '5' };
    expect(sentQuotation(typed({ lines: [blank(FIRST), second] }), file, null).lineIds).toEqual([
      SECOND,
    ]);
    const reversed = [...STORED.lines].reverse();
    expect(sentQuotation(stored(), null, { lines: reversed, sent: false }).lineIds).toEqual([
      SECOND,
      FIRST,
    ]);
    expect(sentQuotation(stored(), null, { lines: reversed, sent: true }).lineIds).toEqual([
      FIRST,
      SECOND,
    ]);
  });

  it('holds each word only while the form still holds what it is about', () => {
    const form = typed({
      lines: [offer(), blank(SECOND)],
      adjustment: '1',
      total: '100',
    });
    const sent = sentQuotation(form, file, null);
    const stands = (now: QuotationForm, held: File | null = file) =>
      quotationRefusalStands(sent, now, held);
    const line = (over: Partial<QuotationLineForm>): QuotationForm => ({
      ...form,
      lines: withOffer(form.lines, FIRST, over),
    });
    expect(stands(form)({ supplier: true })).toBe(true);
    expect(stands({ ...form, supplierId: 'e-2' })({ supplier: true })).toBe(false);
    expect(stands(form)({ file: true })).toBe(true);
    expect(stands(form, null)({ file: true })).toBe(false);
    expect(stands(form)({ notes: true })).toBe(true);
    expect(stands({ ...form, notes: 'فرق' })({ notes: true })).toBe(false);
    expect(stands({ ...form, adjustment: '' })({ notes: true })).toBe(false);
    // Any figure the total is judged by answers it; a text does not, nor the same figure again.
    expect(stands({ ...form, supplierQuoteRef: 'Q', total: '100.00' })({ total: true })).toBe(true);
    expect(stands({ ...form, tax: '5' })({ total: true })).toBe(false);
    expect(stands(line({ unitPrice: '30' }))({ total: true })).toBe(false);
    expect(stands(line({ unitPrice: '30' }))({ line: 0, part: 'qty' })).toBe(true);
    expect(stands(line({ unitPrice: '30' }))({ line: 0, part: 'price' })).toBe(false);
    expect(stands(line({ offeredQty: '2' }))({ line: 0, part: 'qty' })).toBe(false);
    expect(stands(line({ offeredQty: '2' }))({ line: 0, part: 'price' })).toBe(false);
    // A line no longer offered is said nothing of, and an index nobody sent names no line.
    expect(stands(form)({ line: 0 })).toBe(true);
    expect(stands(line({ unitPrice: '30' }))({ line: 0 })).toBe(true);
    expect(stands({ ...form, lines: [blank(FIRST), blank(SECOND)] })({ line: 0 })).toBe(false);
    expect(stands(form)({ line: 3 })).toBe(false);
  });
});
