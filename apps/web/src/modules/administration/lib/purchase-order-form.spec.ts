// What a purchase order's editor holds and sends (P4 plan §4.1, §7.3, §7.5, §9.4; P4.W2): a new order
// over what an award left, or a stored draft over the same offer; a quantity left empty and a zero that
// say the same; two limits that are the whole order's, over the parts a line is split into; the sums by
// the contracts' own function; an edit that sends what changed alone; a stale save laid over the draft
// as it now is, row by row; and a refusal that stands only while the form still holds what it is about.
import { describe, expect, it } from 'vitest';
import {
  CreateAdministrationPurchaseOrderSchema,
  MONEY_MAX_AMOUNT,
  UpdateAdministrationPurchaseOrderSchema,
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderDetailDto,
} from '@ecms/contracts';
import {
  awardLine,
  awardSource,
  orderDraft,
  orderLine,
  orderSource,
  orderableAward,
} from '../purchase-order-fixtures';
import {
  leftOut,
  lineOrdered,
  lineOver,
  lineQty,
  linesChanged,
  orderChanges,
  orderCreateBody,
  orderFigures,
  orderFormFrom,
  orderLimits,
  orderQty,
  orderRefusalStands,
  rebaseOrderAfterStale,
  sentOrder,
  sourcesOver,
  splitLine,
  storeOfAll,
  withLine,
  withQty,
  withStoreOnAll,
  withoutPart,
  type OrderForm,
  type OrderLineForm,
  type OrderStore,
} from './purchase-order-form';

/** An id as the API writes one; the bodies are parsed by the contracts' own schemas. */
const id = (tail: string): string => tail.padStart(24, '0');
const [PAPER, PENS] = [id('a1'), id('a2')] as const;
const [REQUEST, OTHER_REQUEST] = [id('b1'), id('b2')] as const;
const [PAPER_1, PAPER_2, PENS_1] = [id('c1'), id('c2'), id('c3')] as const;
const AWARD = { rfqId: id('d1'), quotationId: id('d2') };

const store = (tail: string): OrderStore => ({
  warehouseId: id(tail),
  code: tail.toUpperCase(),
  name: { ar: `مخزن ${tail}`, en: `Store ${tail}` },
  branchName: null,
});
const [CAIRO, ALEX] = [store('e1'), store('e2')] as const;

/** Paper for two requests, six and four of the ten offered; and three boxes of pens for one. */
const paper = awardLine({
  quotationLineId: PAPER,
  sources: [
    awardSource({ purchaseRequestId: REQUEST, prLineId: PAPER_1, openQty: 6, defaultQty: 6 }),
    awardSource({ purchaseRequestId: OTHER_REQUEST, prLineId: PAPER_2, openQty: 5, defaultQty: 4 }),
  ],
});
const pens = awardLine({
  quotationLineId: PENS,
  offeredQty: 3,
  orderableQty: 3,
  unitPrice: 33.33,
  sources: [
    awardSource({ purchaseRequestId: REQUEST, prLineId: PENS_1, openQty: 3, defaultQty: 3 }),
  ],
});
const offerOf = (
  over: Partial<AdministrationPurchaseOrderAwardOfferDto> = {},
): AdministrationPurchaseOrderAwardOfferDto => {
  const [offer] = orderableAward([paper, pens]).offers;
  if (offer === undefined) throw new Error('no offer');
  return { ...offer, ...over };
};
const OFFER = offerOf({ deliveryTerms: 'خلال أسبوع', paymentTerms: 'آجل 30 يومًا', notes: 'أصلي' });

/** A new order's form, and what is typed on it. */
const fresh = (over: Partial<OrderForm> = {}): OrderForm => ({
  ...orderFormFrom(OFFER, null),
  ...over,
});
const rows = (
  form: OrderForm,
  press: (lines: readonly OrderLineForm[]) => OrderLineForm[],
): OrderForm => ({ ...form, lines: press(form.lines) });
const row = (form: OrderForm, key: string): OrderLineForm => {
  const line = form.lines.find((one) => one.key === key);
  if (line === undefined) throw new Error(`no row ${key}`);
  return line;
};
/** What a row takes of each request, as typed. */
const taken = (line: OrderLineForm): string[] => line.sources.map(({ qty }) => qty);

/** A stored draft: the paper in two parts for two stores, and no pens. */
const [PART_1, PART_2] = [id('f1'), id('f2')] as const;
const DRAFT = orderDraft({
  expectedDeliveryAt: '2027-01-10',
  deliveryTerms: 'خلال أسبوع',
  paymentTerms: null,
  notes: null,
  adjustment: -50,
  adjustmentNote: 'خصم',
  tax: 140,
  expiredOfferNote: null,
  lines: [
    orderLine({
      lineId: PART_1,
      quotationLineId: PAPER,
      qty: 6,
      deliveryWarehouse: CAIRO,
      sources: [orderSource({ purchaseRequestId: REQUEST, prLineId: PAPER_1, qty: 6 })],
    }),
    orderLine({
      lineId: PART_2,
      quotationLineId: PAPER,
      qty: 2,
      deliveryWarehouse: ALEX,
      notes: 'الدور الثاني',
      sources: [orderSource({ purchaseRequestId: OTHER_REQUEST, prLineId: PAPER_2, qty: 2 })],
    }),
  ],
});
const stored = (
  over: Partial<OrderForm> = {},
  draft: Partial<AdministrationPurchaseOrderDetailDto> = {},
): OrderForm => ({ ...orderFormFrom(OFFER, { ...DRAFT, ...draft }), ...over });

describe('the form an order opens with', () => {
  it('starts a new one from the server’s own split and the quotation’s words, with no warehouse', () => {
    const form = fresh();
    expect(form.lines.map(({ key, lineId, warehouse }) => ({ key, lineId, warehouse }))).toEqual([
      { key: PAPER, lineId: null, warehouse: null },
      { key: PENS, lineId: null, warehouse: null },
    ]);
    // What the server split, and not what is still to buy of the second request.
    expect(form.lines.map(taken)).toEqual([['6', '4'], ['3']]);
    expect(form).toMatchObject({
      expectedDeliveryAt: '',
      deliveryTerms: 'خلال أسبوع',
      paymentTerms: 'آجل 30 يومًا',
      notes: 'أصلي',
      adjustmentNote: '',
      expiredOfferNote: '',
    });
  });

  it('opens a draft of no tax on its 0, for the box is asked for', () => {
    expect(stored({}, { tax: 0 }).tax).toBe('0');
  });

  it('brings the quotation’s tax and adjustment only when the split takes the whole of it', () => {
    expect(fresh()).toMatchObject({ direction: 'adds', adjustment: '50', tax: '182' });
    const part = orderFormFrom({ ...OFFER, takesWhole: false }, null);
    // Nothing is put in the tax's box for the reader: a zero there would be saved for the tax.
    expect(part).toMatchObject({ direction: 'adds', adjustment: '', tax: '' });
    expect(orderFormFrom({ ...OFFER, adjustment: -20 }, null)).toMatchObject({
      direction: 'takesOff',
      adjustment: '20',
    });
  });

  it('opens a draft on its own words and parts, and a line it leaves out as a row that takes nothing', () => {
    const form = stored();
    expect(form.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_1, PART_1],
      [PART_2, PART_2],
      [PENS, null],
    ]);
    expect(form.lines.map(taken)).toEqual([['6', ''], ['', '2'], ['']]);
    expect(form.lines.map(({ warehouse }) => warehouse)).toEqual([CAIRO, ALEX, null]);
    // The draft cleared the quotation's payment terms: they do not come back.
    expect(form).toMatchObject({
      expectedDeliveryAt: '2027-01-10',
      paymentTerms: '',
      notes: '',
      direction: 'takesOff',
      adjustment: '50',
      adjustmentNote: 'خصم',
      tax: '140',
    });
  });
});

describe('what a box says', () => {
  it('reads an empty quantity as none, in either digits, and nothing else as one', () => {
    for (const [text, qty] of [
      ['', 0],
      ['  ', 0],
      ['0', 0],
      ['٠', 0],
      ['12', 12],
      ['١٢', 12],
      ['1000000', 1_000_000],
    ] as const) {
      expect(orderQty(text), text).toBe(qty);
    }
    for (const text of ['1.5', '-1', 'عشرة', '1000001', '9'.repeat(17)]) {
      expect(orderQty(text), text).toBeNull();
    }
  });

  it('orders a row that takes something or carries a note, and not one that holds a store alone', () => {
    const [, , none] = stored().lines;
    if (none === undefined) throw new Error('no row');
    expect(lineOrdered(none)).toBe(false);
    expect(lineOrdered({ ...none, warehouse: CAIRO } as OrderLineForm)).toBe(false);
    expect(lineOrdered({ ...none, notes: '   ' })).toBe(false);
    expect(lineOrdered({ ...none, notes: 'أزرق' })).toBe(true);
    // A box that cannot be read asks for something: it is never dropped unseen.
    for (const qty of ['1', 'x']) {
      expect(lineOrdered({ notes: '', sources: [{ ...none.sources[0]!, qty }] }), qty).toBe(true);
    }
    expect(lineOrdered({ notes: '', sources: [{ ...none.sources[0]!, qty: '0' }] })).toBe(false);
  });

  it('adds a row up over its requests, and says nothing while a box cannot be read', () => {
    expect(lineQty(row(fresh(), PAPER))).toBe(10);
    const [half] = withQty(fresh().lines, PAPER, PAPER_2, '');
    expect(half && lineQty(half)).toBe(6);
    const [unread] = withQty(fresh().lines, PAPER, PAPER_2, 'x');
    expect(unread && lineQty(unread)).toBeNull();
  });
});

describe('the two limits', () => {
  const [LEFT_OFFER, LEFT_SOURCE] = [
    (form: OrderForm) => Object.fromEntries(orderLimits(form, OFFER).offers),
    (form: OrderForm) => Object.fromEntries(orderLimits(form, OFFER).sources),
  ];
  const over = (form: OrderForm, key: string): boolean =>
    lineOver(row(form, key), orderLimits(form, OFFER));

  it('pass a split that takes all there is, and say what is left past it', () => {
    expect(LEFT_OFFER(fresh())).toEqual({});
    expect(LEFT_SOURCE(fresh())).toEqual({});
    // Five are still to buy of the second request, and eleven are not offered.
    const eleven = rows(fresh(), (lines) => withQty(lines, PAPER, PAPER_2, '5'));
    expect(LEFT_OFFER(eleven)).toEqual({ [PAPER]: 10 });
    expect(LEFT_SOURCE(eleven)).toEqual({});
    const seven = rows(fresh(), (lines) =>
      withQty(withQty(lines, PAPER, PAPER_1, '7'), PAPER, PAPER_2, ''),
    );
    expect(LEFT_OFFER(seven)).toEqual({});
    expect(LEFT_SOURCE(seven)).toEqual({ [PAPER_1]: 6 });
  });

  it('are the whole order’s: two parts that each fit may ask together for too much', () => {
    const split = rows(fresh(), (lines) =>
      withQty(splitLine(lines, PAPER, 1), 'new-1', PAPER_1, '1'),
    );
    expect(LEFT_OFFER(split)).toEqual({ [PAPER]: 10 });
    expect(LEFT_SOURCE(split)).toEqual({ [PAPER_1]: 6 });
    // Said on both parts of the line, and on no other.
    expect([PAPER, 'new-1', PENS].map((key) => over(split, key))).toEqual([true, true, false]);
  });

  it('count what other orders hold, and never mark a row that takes nothing of what is short', () => {
    const offer = {
      ...OFFER,
      lines: [
        { ...paper, orderedQty: 10, orderableQty: 0 },
        { ...pens, sources: [{ ...pens.sources[0]!, openQty: 1 }] },
      ],
    };
    const form = stored();
    const limits = orderLimits(form, offer);
    expect(Object.fromEntries(limits.offers)).toEqual({ [PAPER]: 0 });
    expect(form.lines.map((line) => lineOver(line, limits))).toEqual([true, true, false]);
    const penned = rows(form, (lines) => withQty(lines, PENS, PENS_1, '2'));
    const more = orderLimits(penned, offer);
    expect(Object.fromEntries(more.sources)).toEqual({ [PENS_1]: 1 });
    expect(lineOver(row(penned, PENS), more)).toBe(true);
    // A note alone keeps the row on the order, and takes nothing of the request.
    const noted = rows(penned, (lines) =>
      withQty(withLine(lines, PENS, { notes: 'أزرق' }), PENS, PENS_1, '0'),
    );
    expect(lineOver(row(noted, PENS), more)).toBe(false);
  });

  it('ask nothing for a box that cannot be read, which says so itself', () => {
    const form = rows(fresh(), (lines) => withQty(lines, PAPER, PAPER_1, 'x'));
    expect(LEFT_OFFER(form)).toEqual({});
    expect(LEFT_SOURCE(form)).toEqual({});
  });

  it('let one order cite a hundred request lines, and count what is past them', () => {
    const line = row(fresh(), PENS);
    const many = (count: number, qty: string): OrderForm => ({
      ...fresh(),
      lines: Array.from({ length: count }, (_, n) => ({
        ...line,
        key: `row-${String(n)}`,
        sources: line.sources.map((source) => ({ ...source, qty })),
      })),
    });
    expect(sourcesOver(many(100, '1'))).toBe(0);
    expect(sourcesOver(many(103, '1'))).toBe(3);
    // Those left empty are not sent.
    expect(sourcesOver(many(103, ''))).toBe(0);
  });
});

describe('the sums, as they are typed', () => {
  it('are the contracts’ own, in whole piasters', () => {
    const figures = orderFigures(fresh(), OFFER);
    expect(figures.lineTotals.get(PAPER)).toBe(125_000);
    expect(figures.lineTotals.get(PENS)).toBe(9999);
    expect(figures.net).toBe(134_999);
    expect(figures.final).toBe(134_999 + 5000 + 18_200);
  });

  it('make a net of nothing with no row ordered, and wait for nothing else', () => {
    const none = rows(fresh({ adjustment: '', tax: '0' }), (lines) =>
      leftOut(leftOut(lines, PAPER), PENS),
    );
    expect(orderFigures(none, OFFER)).toMatchObject({ net: 0, final: 0 });
  });

  it('say nothing while a box they need says nothing', () => {
    const unread = orderFigures(
      rows(fresh(), (lines) => withQty(lines, PAPER, PAPER_1, 'x')),
      OFFER,
    );
    expect(unread.lineTotals.get(PAPER)).toBeNull();
    // A row's own total does not wait for another row.
    expect(unread.lineTotals.get(PENS)).toBe(9999);
    expect(unread).toMatchObject({ net: null, final: null });
    expect(orderFigures(fresh({ tax: '' }), OFFER)).toMatchObject({ net: 134_999, final: null });
  });

  it('name a discount above everything it is taken off, and never throw past the largest amount', () => {
    expect(orderFigures(fresh({ direction: 'takesOff', adjustment: '5000' }), OFFER).final).toBe(
      'negative',
    );
    // The whole of it is no refusal: an order may come to nothing.
    expect(
      orderFigures(fresh({ direction: 'takesOff', adjustment: '1349.99', tax: '0' }), OFFER).final,
    ).toBe(0);
    const dear = { ...OFFER, lines: [{ ...paper, unitPrice: MONEY_MAX_AMOUNT }, pens] };
    const figures = orderFigures(fresh(), dear);
    expect(figures.lineTotals.get(PAPER)).toBe('tooLarge');
    expect(figures).toMatchObject({ net: 'tooLarge', final: 'tooLarge' });
  });
});

describe('what a new order sends', () => {
  it('is what the contracts take: the rows ordered, no item, price or total, and what was cleared', () => {
    const form = rows(
      fresh({
        expectedDeliveryAt: '2027-01-10',
        deliveryTerms: ' خلال أسبوع ',
        paymentTerms: '',
        notes: '  ',
        direction: 'takesOff',
        adjustment: '٩٫٩٩',
        adjustmentNote: ' خصم ',
        tax: '١٤٠',
        expiredOfferNote: ' أكد المورد ',
      }),
      (lines) =>
        leftOut(
          withLine(withQty(lines, PAPER, PAPER_2, '0'), PAPER, { warehouse: CAIRO, notes: ' أ4 ' }),
          PENS,
        ),
    );
    const body = orderCreateBody(form, AWARD);
    expect(body).toEqual({
      ...AWARD,
      expectedDeliveryAt: '2027-01-10',
      deliveryTerms: 'خلال أسبوع',
      // Cleared, so the server does not put the quotation's own back.
      paymentTerms: null,
      notes: null,
      adjustment: -9.99,
      adjustmentNote: 'خصم',
      tax: 140,
      expiredOfferNote: 'أكد المورد',
      lines: [
        {
          quotationLineId: PAPER,
          deliveryWarehouseId: CAIRO.warehouseId,
          notes: 'أ4',
          sources: [{ purchaseRequestId: REQUEST, prLineId: PAPER_1, qty: 6 }],
        },
      ],
    });
    expect(CreateAdministrationPurchaseOrderSchema.safeParse(body).success).toBe(true);
  });

  it('leaves out what says nothing: no date, no adjustment, no note, and no warehouse', () => {
    const body = orderCreateBody(fresh({ adjustment: '0', adjustmentNote: 'قديم' }), AWARD);
    // A note goes with an adjustment alone.
    for (const key of ['expectedDeliveryAt', 'adjustment', 'adjustmentNote', 'expiredOfferNote']) {
      expect(body, key).not.toHaveProperty(key);
    }
    expect(body.lines[0]).not.toHaveProperty('deliveryWarehouseId');
    expect(CreateAdministrationPurchaseOrderSchema.safeParse(body).success).toBe(true);
  });

  it('may be an order of nothing: a draft holds nothing', () => {
    const none = rows(fresh(), (lines) => leftOut(leftOut(lines, PAPER), PENS));
    const body = orderCreateBody(none, AWARD);
    expect(body.lines).toEqual([]);
    expect(CreateAdministrationPurchaseOrderSchema.safeParse(body).success).toBe(true);
  });
});

describe('what an edit sends', () => {
  it('is nothing for the same words typed another way, nor for a store on a row that is not ordered', () => {
    const same = rows(
      stored({ tax: '140.00', adjustment: '٥٠', deliveryTerms: ' خلال أسبوع ' }),
      (lines) =>
        withLine(withQty(withQty(lines, PART_1, PAPER_1, '٦'), PART_1, PAPER_2, '0'), PENS, {
          warehouse: CAIRO,
        }),
    );
    expect(orderChanges(same, stored())).toEqual({});
    expect(linesChanged(same, stored())).toBe(false);
  });

  it('is each box that changed, an emptied one as null', () => {
    const cases: [Partial<OrderForm>, Record<string, unknown>][] = [
      [{ expectedDeliveryAt: '' }, { expectedDeliveryAt: null }],
      [{ deliveryTerms: '' }, { deliveryTerms: null }],
      [{ paymentTerms: ' نقدًا ' }, { paymentTerms: 'نقدًا' }],
      [{ notes: 'عاجل' }, { notes: 'عاجل' }],
      [{ expiredOfferNote: 'أكد' }, { expiredOfferNote: 'أكد' }],
      [{ tax: '0' }, { tax: 0 }],
      [{ direction: 'adds' }, { adjustment: 50 }],
      [{ adjustmentNote: 'خصم موسمي' }, { adjustmentNote: 'خصم موسمي' }],
      // Clearing the adjustment clears its note, whatever still stands in the box.
      [{ adjustment: '' }, { adjustment: null, adjustmentNote: null }],
    ];
    for (const [typed, sent] of cases) {
      const changes = orderChanges(stored(typed), stored());
      expect(changes).toEqual(sent);
      expect(
        UpdateAdministrationPurchaseOrderSchema.safeParse({ ...changes, version: 3 }).success,
      ).toBe(true);
    }
  });

  it('sends the lines whole once any of them did, a stored one by its id', () => {
    const form = rows(stored(), (lines) =>
      withQty(withLine(lines, PART_2, { warehouse: null }), PENS, PENS_1, '1'),
    );
    const changes = orderChanges(form, stored());
    expect(changes).toEqual({
      lines: [
        {
          lineId: PART_1,
          quotationLineId: PAPER,
          deliveryWarehouseId: CAIRO.warehouseId,
          sources: [{ purchaseRequestId: REQUEST, prLineId: PAPER_1, qty: 6 }],
        },
        {
          lineId: PART_2,
          quotationLineId: PAPER,
          notes: 'الدور الثاني',
          sources: [{ purchaseRequestId: OTHER_REQUEST, prLineId: PAPER_2, qty: 2 }],
        },
        {
          quotationLineId: PENS,
          sources: [{ purchaseRequestId: REQUEST, prLineId: PENS_1, qty: 1 }],
        },
      ],
    });
    expect(
      UpdateAdministrationPurchaseOrderSchema.safeParse({ ...changes, version: 3 }).success,
    ).toBe(true);
  });
});

describe('what a press changes', () => {
  it('puts one warehouse on every row, ordered or not', () => {
    expect(withStoreOnAll(stored().lines, ALEX).every(({ warehouse }) => warehouse === ALEX)).toBe(
      true,
    );
  });

  it('takes it off them all too, and is said while every ordered row has the same', () => {
    const all = withStoreOnAll(fresh().lines, CAIRO);
    expect(storeOfAll(all)).toEqual(CAIRO);
    expect(storeOfAll(withLine(all, PENS, { warehouse: ALEX }))).toBeNull();
    // A row that orders nothing has no say, unless none orders.
    const out = leftOut(withLine(all, PENS, { warehouse: ALEX }), PENS);
    expect(storeOfAll(out)).toEqual(CAIRO);
    expect(storeOfAll(leftOut(out, PAPER))).toBeNull();
    expect(storeOfAll(leftOut(leftOut(all, PENS), PAPER))).toEqual(CAIRO);
    const none = withStoreOnAll(all, null);
    expect(none.map(({ warehouse }) => warehouse)).toEqual([null, null]);
    expect(storeOfAll(none)).toBeNull();
    expect(storeOfAll([])).toBeNull();
  });

  it('adds an empty part right under its row with nothing written on it, and takes it off again', () => {
    const noted = withLine(fresh().lines, PAPER, { notes: 'أزرق' });
    expect(splitLine(noted, PAPER, 1).map(({ notes }) => notes)).toEqual(['أزرق', '', '']);
    const lines = splitLine(withLine(fresh().lines, PAPER, { warehouse: CAIRO }), PAPER, 1);
    expect(lines.map(({ key }) => key)).toEqual([PAPER, 'new-1', PENS]);
    expect(lines[1]).toMatchObject({
      lineId: null,
      quotationLineId: PAPER,
      warehouse: null,
      notes: '',
    });
    expect(lines[1] && taken(lines[1])).toEqual(['', '']);
    expect(withoutPart(lines, 'new-1').map(({ key }) => key)).toEqual([PAPER, PENS]);
    // A stored line split gives its part no id of its own: the first keeps it.
    expect(splitLine(stored().lines, PART_1, 2)[1]).toMatchObject({ key: 'new-2', lineId: null });
  });

  it('never takes the last row of an offer’s line: it is left out, with its store, and can return', () => {
    expect(withoutPart(fresh().lines, PENS)).toEqual(fresh().lines);
    const out = leftOut(withLine(fresh().lines, PENS, { warehouse: CAIRO, notes: 'أزرق' }), PENS);
    expect(out[1]).toMatchObject({ key: PENS, warehouse: CAIRO, notes: '' });
    expect(out[1] && lineOrdered(out[1])).toBe(false);
    expect(out[0]).toEqual(fresh().lines[0]);
  });
});

describe('a stale save', () => {
  const opened = stored();
  /** The draft as another save left it. */
  const other = (press: (lines: readonly OrderLineForm[]) => OrderLineForm[]): OrderForm =>
    rows(stored(), press);

  it('keeps what the reader typed and takes the rest from the other save, box by box', () => {
    const now = {
      ...other((lines) =>
        withLine(withQty(lines, PART_1, PAPER_1, '5'), PART_1, { warehouse: ALEX }),
      ),
      notes: 'من غيري',
      tax: '150',
    };
    const mine = {
      ...rows(stored(), (lines) => withQty(lines, PART_1, PAPER_1, '4')),
      tax: '140.0',
      deliveryTerms: 'فورًا',
    };
    const merged = rebaseOrderAfterStale(opened, mine, now);
    expect(merged).toMatchObject({ notes: 'من غيري', tax: '150', deliveryTerms: 'فورًا' });
    expect(row(merged, PART_1)).toMatchObject({ lineId: PART_1, warehouse: ALEX });
    expect(taken(row(merged, PART_1))).toEqual(['4', '']);
  });

  it('takes every word of the other save’s that the reader left alone, and keeps every one of theirs', () => {
    const theirs = {
      direction: 'adds',
      adjustment: '80',
      adjustmentNote: 'من غيري',
      expectedDeliveryAt: '2027-02-01',
      expiredOfferNote: 'أكد',
      paymentTerms: 'نقدًا',
      deliveryTerms: 'فورًا',
    } as const;
    expect(rebaseOrderAfterStale(opened, stored({ notes: 'عاجل' }), stored(theirs))).toMatchObject({
      ...theirs,
      notes: 'عاجل',
    });
    expect(rebaseOrderAfterStale(opened, stored(theirs), stored({ notes: 'x' }))).toMatchObject({
      ...theirs,
      notes: 'x',
    });
  });

  it('keeps the reader’s store and note on a line of which the other save changed the quantity', () => {
    const mine = rows(stored(), (lines) =>
      withLine(lines, PART_1, { warehouse: ALEX, notes: 'الدور الأول' }),
    );
    const now = other((lines) => withQty(lines, PART_1, PAPER_1, '5'));
    const merged = rebaseOrderAfterStale(opened, mine, now);
    expect(row(merged, PART_1)).toMatchObject({ warehouse: ALEX, notes: 'الدور الأول' });
    expect(taken(row(merged, PART_1))).toEqual(['5', '']);
  });

  it('keeps a part that the other save added, for the next save would take it off', () => {
    const third = orderLine({
      lineId: id('f9'),
      quotationLineId: PAPER,
      qty: 1,
      deliveryWarehouse: ALEX,
      sources: [orderSource({ purchaseRequestId: REQUEST, prLineId: PAPER_1, qty: 1 })],
    });
    const now = stored({}, { lines: [...DRAFT.lines, third] });
    const merged = rebaseOrderAfterStale(opened, stored({ notes: 'عاجل' }), now);
    expect(merged.lines.map(({ lineId }) => lineId)).toEqual([PART_1, PART_2, id('f9'), null]);
  });

  it('asks once for a line the reader ordered, of which the other save said nothing', () => {
    const mine = rows(stored(), (lines) => withQty(lines, PENS, PENS_1, '3'));
    const merged = rebaseOrderAfterStale(opened, mine, stored({ notes: 'من غيري' }));
    expect(merged.lines.map(({ key }) => key)).toEqual([PART_1, PART_2, PENS]);
    expect(taken(row(merged, PENS))).toEqual(['3']);
  });

  it('lets a line go that the other save took off, whose id would be refused', () => {
    const now = stored({}, { lines: [DRAFT.lines[1]!] });
    const mine = rows(stored(), (lines) => withQty(lines, PART_1, PAPER_1, '4'));
    const merged = rebaseOrderAfterStale(opened, mine, now);
    expect(merged.lines.map(({ lineId }) => lineId)).toEqual([PART_2, null]);
    // Both parts gone, the offer's line keeps a row to be ordered again on.
    const none = rebaseOrderAfterStale(opened, mine, stored({}, { lines: [] }));
    expect(none.lines.map(({ quotationLineId, lineId }) => [quotationLineId, lineId])).toEqual([
      [PAPER, null],
      [PENS, null],
    ]);
  });

  it('leaves a row to order a line on again, once each side took one of its parts off', () => {
    const mine = rows(stored(), (lines) => withoutPart(lines, PART_2));
    const merged = rebaseOrderAfterStale(opened, mine, stored({}, { lines: [DRAFT.lines[1]!] }));
    expect(merged.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PAPER, null],
      [PENS, null],
    ]);
    expect(taken(row(merged, PAPER))).toEqual(['', '']);
  });

  it('keeps off a part the reader took off, and keeps a part they added', () => {
    const now = other((lines) => withLine(lines, PART_1, { notes: 'من غيري' }));
    const mine = rows(stored(), (lines) =>
      withQty(splitLine(withoutPart(lines, PART_2), PART_1, 1), 'new-1', PAPER_2, '3'),
    );
    const merged = rebaseOrderAfterStale(opened, mine, now);
    expect(merged.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_1, PART_1],
      ['new-1', null],
      [PENS, null],
    ]);
    expect(row(merged, PART_1).notes).toBe('من غيري');
    // A part added and left empty says nothing, and is let go.
    const empty = rows(stored(), (lines) => splitLine(lines, PART_1, 1));
    expect(rebaseOrderAfterStale(opened, empty, now).lines).toHaveLength(3);
  });

  it('meets a line both ordered since: the reader’s quantity stands, never the two together', () => {
    const now = stored(
      {},
      {
        lines: [
          ...DRAFT.lines,
          orderLine({
            lineId: id('f3'),
            quotationLineId: PENS,
            qty: 2,
            deliveryWarehouse: CAIRO,
            sources: [orderSource({ purchaseRequestId: REQUEST, prLineId: PENS_1, qty: 2 })],
          }),
        ],
      },
    );
    const mine = rows(stored(), (lines) => withQty(lines, PENS, PENS_1, '1'));
    const pensAfter = rebaseOrderAfterStale(opened, mine, now).lines.filter(
      ({ quotationLineId }) => quotationLineId === PENS,
    );
    expect(pensAfter).toHaveLength(1);
    expect(pensAfter[0]).toMatchObject({ key: PENS, lineId: id('f3'), warehouse: CAIRO });
    expect(pensAfter[0] && taken(pensAfter[0])).toEqual(['1']);
    // Left alone by the reader, it is the other save's whole.
    const theirs = rebaseOrderAfterStale(opened, stored(), now).lines.at(-1);
    expect(theirs && taken(theirs)).toEqual(['2']);
  });

  it('knows a part its own unanswered save stored, and does not order it twice', () => {
    const sent = rows(stored(), (lines) =>
      withLine(withQty(splitLine(lines, PART_1, 1), 'new-1', PAPER_2, '2'), 'new-1', {
        warehouse: ALEX,
      }),
    );
    const now = stored(
      {},
      {
        lines: [
          DRAFT.lines[0]!,
          orderLine({
            lineId: id('f4'),
            quotationLineId: PAPER,
            qty: 2,
            deliveryWarehouse: ALEX,
            sources: [orderSource({ purchaseRequestId: OTHER_REQUEST, prLineId: PAPER_2, qty: 2 })],
          }),
          DRAFT.lines[1]!,
        ],
      },
    );
    // The reader typed on after the answer was lost.
    const mine = rows(sent, (lines) => withQty(lines, 'new-1', PAPER_2, '3'));
    const merged = rebaseOrderAfterStale(opened, mine, now, [sent]);
    expect(merged.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_1, PART_1],
      ['new-1', id('f4')],
      [PART_2, PART_2],
      [PENS, null],
    ]);
    expect(taken(row(merged, 'new-1'))).toEqual(['', '3']);
    // Taken off by the reader since, it stays off.
    const without = rebaseOrderAfterStale(opened, stored(), now, [sent]);
    expect(without.lines.map(({ lineId }) => lineId)).toEqual([PART_1, PART_2, null]);
  });

  it('knows two parts alike that its own unanswered save stored, each as one', () => {
    const sent = rows(stored(), (lines) =>
      withQty(
        splitLine(withQty(splitLine(lines, PART_1, 1), 'new-1', PAPER_2, '1'), 'new-1', 2),
        'new-2',
        PAPER_2,
        '1',
      ),
    );
    const part = (tail: string): (typeof DRAFT.lines)[number] =>
      orderLine({
        lineId: id(tail),
        quotationLineId: PAPER,
        qty: 1,
        deliveryWarehouse: null,
        sources: [orderSource({ purchaseRequestId: OTHER_REQUEST, prLineId: PAPER_2, qty: 1 })],
      });
    const now = stored({}, { lines: [DRAFT.lines[0]!, part('f5'), part('f6'), DRAFT.lines[1]!] });
    expect(
      rebaseOrderAfterStale(opened, sent, now, [sent]).lines.map(({ key, lineId }) => [
        key,
        lineId,
      ]),
    ).toEqual([
      [PART_1, PART_1],
      ['new-1', id('f5')],
      ['new-2', id('f6')],
      [PART_2, PART_2],
      [PENS, null],
    ]);
  });

  it('takes a quantity put back since its own unanswered save for a change', () => {
    const sent = rows(stored(), (lines) => withQty(lines, PART_1, PAPER_1, '5'));
    const merged = rebaseOrderAfterStale(opened, stored(), sent, [sent]);
    expect(taken(row(merged, PART_1))).toEqual(['6', '']);
  });

  it('keeps a line ordered again since its own unanswered save left it out, under no id', () => {
    const [part] = DRAFT.lines;
    const one = { lines: part === undefined ? [] : [part] };
    const was = stored({}, one);
    const sent = rows(was, (lines) => leftOut(lines, PART_1));
    // The save landed: the draft holds no line of the paper, and the reader wants four of it again.
    const now = stored({}, { lines: [] });
    const mine = rows(was, (lines) => withQty(lines, PART_1, PAPER_1, '4'));
    const merged = rebaseOrderAfterStale(was, mine, now, [sent]);
    expect(merged.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_1, null],
      [PENS, null],
    ]);
    expect(taken(row(merged, PART_1))).toEqual(['4', '']);
    // Taken off by another's save, it goes as before: no save of the reader's left it out.
    for (const saves of [[], [mine]]) {
      expect(rebaseOrderAfterStale(was, mine, now, saves).lines.map(({ key }) => key)).toEqual([
        PAPER,
        PENS,
      ]);
    }
  });

  it('meets with that line the one another person ordered of the same meanwhile, so neither is ordered twice', () => {
    const [part, other] = DRAFT.lines;
    if (part === undefined || other === undefined) throw new Error('the fixture has two lines');
    const theirs = orderLine({
      lineId: id('f7'),
      quotationLineId: PAPER,
      qty: 5,
      deliveryWarehouse: ALEX,
      sources: [orderSource({ prLineId: PAPER_1, qty: 5 })],
    });
    const was = stored({}, { lines: [part] });
    const sent = rows(was, (lines) => leftOut(lines, PART_1));
    const mine = rows(was, (lines) => withQty(lines, PART_1, PAPER_1, '4'));
    const merged = rebaseOrderAfterStale(was, mine, stored({}, { lines: [theirs] }), [sent]);
    expect(merged.lines.map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_1, id('f7')],
      [PENS, null],
    ]);
    // The quantity the reader typed, and the warehouse the other one chose.
    expect(taken(row(merged, PART_1))[0]).toBe('4');
    expect(row(merged, PART_1).warehouse?.warehouseId).toBe(ALEX.warehouseId);
    // While another part of it is stored still, theirs is a part of its own, as any two are.
    const both = stored({}, { lines: [part, other] });
    const apart = rebaseOrderAfterStale(
      both,
      rows(both, (lines) => withQty(lines, PART_1, PAPER_1, '4')),
      stored({}, { lines: [other, theirs] }),
      [rows(both, (lines) => leftOut(lines, PART_1))],
    );
    expect(apart.lines.filter(lineOrdered).map(({ key, lineId }) => [key, lineId])).toEqual([
      [PART_2, PART_2],
      [id('f7'), id('f7')],
      [PART_1, null],
    ]);
  });
});

describe('where a refused save’s words belong', () => {
  const form = rows(fresh({ adjustment: '5', adjustmentNote: '' }), (lines) =>
    withLine(leftOut(lines, PAPER), PENS, { warehouse: CAIRO }),
  );
  const sent = sentOrder(form, true);
  const stands = (now: OrderForm) => orderRefusalStands(sent, now);
  const pensNow = (press: (lines: readonly OrderLineForm[]) => OrderLineForm[]): OrderForm =>
    rows(form, press);

  it('counts the rows sent, each with the requests it took of; none when an edit sent no lines', () => {
    expect(sent.rows).toEqual([{ key: PENS, sources: [PENS_1] }]);
    const half = rows(fresh(), (lines) => withQty(lines, PAPER, PAPER_1, '0'));
    expect(sentOrder(half, true).rows[0]).toEqual({ key: PAPER, sources: [PAPER_2] });
    expect(sentOrder(form, false).rows).toEqual([]);
    expect(orderRefusalStands(sentOrder(form, false), form)({ line: 0 })).toBe(false);
  });

  it('holds a row’s words while the row is ordered, and its warehouse’s while it is the same one', () => {
    expect(stands(form)({ line: 0 })).toBe(true);
    expect(stands(pensNow((lines) => leftOut(lines, PENS)))({ line: 0 })).toBe(false);
    expect(stands(form)({ line: 1 })).toBe(false);
    expect(stands(form)({ line: 0, part: 'warehouse' })).toBe(true);
    const moved = pensNow((lines) => withLine(lines, PENS, { warehouse: ALEX }));
    expect(stands(moved)({ line: 0, part: 'warehouse' })).toBe(false);
    expect(stands(moved)({ line: 0 })).toBe(true);
    // The row is found by its key: one put before it takes none of its words.
    const more = pensNow((lines) => withQty(lines, PAPER, PAPER_1, '1'));
    expect(stands(more)({ line: 0, part: 'warehouse' })).toBe(true);
  });

  it('holds a quantity’s words until what the whole order asks for is another', () => {
    const [ofOffer, ofSource, source] = [
      { line: 0, part: 'qty' },
      { line: 0, source: 0, part: 'qty' },
      { line: 0, source: 0 },
    ] as const;
    const same = pensNow((lines) => withQty(lines, PENS, PENS_1, '٣'));
    const fewer = pensNow((lines) => withQty(lines, PENS, PENS_1, '2'));
    const none = pensNow((lines) =>
      withQty(withLine(lines, PENS, { notes: 'أزرق' }), PENS, PENS_1, ''),
    );
    for (const place of [ofOffer, ofSource, source]) {
      expect(stands(form)(place)).toBe(true);
      expect(stands(same)(place)).toBe(true);
    }
    expect(stands(fewer)(ofOffer)).toBe(false);
    expect(stands(fewer)(ofSource)).toBe(false);
    // What is said of the request itself stands while the row still takes something of it.
    expect(stands(fewer)(source)).toBe(true);
    expect(stands(none)(source)).toBe(false);
    // Nothing typed of another line, nor of another request's, answers it.
    const more = pensNow((lines) => withQty(lines, PAPER, PAPER_1, '1'));
    expect(stands(more)(ofOffer)).toBe(true);
    expect(stands(more)(ofSource)).toBe(true);
    // Typed on another part of the line, it answers too.
    const other = pensNow((lines) => withQty(splitLine(lines, PENS, 1), 'new-1', PENS_1, '1'));
    expect(stands(other)(ofOffer)).toBe(false);
    expect(stands(other)(ofSource)).toBe(false);
  });

  it('holds the adjustment’s note while it is asked for, and the total until a figure of it changes', () => {
    expect(stands(form)({ adjustmentNote: true })).toBe(true);
    expect(stands({ ...form, adjustmentNote: 'نقل' })({ adjustmentNote: true })).toBe(false);
    expect(stands({ ...form, adjustment: '' })({ adjustmentNote: true })).toBe(false);
    expect(stands({ ...form, notes: 'x', tax: '182.00' })({ finalTotal: true })).toBe(true);
    expect(stands({ ...form, tax: '5' })({ finalTotal: true })).toBe(false);
    expect(stands({ ...form, adjustment: '6' })({ finalTotal: true })).toBe(false);
    expect(
      stands(pensNow((lines) => withQty(lines, PENS, PENS_1, '1')))({ finalTotal: true }),
    ).toBe(false);
  });
});
