// A purchase order's pure rules (P4 plan §4.2, §4.4, §6.2, §12.1): what a draft may take of an award
// and of the requests behind it, what it may name, what its money may be, when it stands above its
// quotation, what its submission asks of it, when its cancel needs a reason, what of it may be cancelled
// in part, what has arrived of it, what a goods receipt may add and what a return would do to it (P5 plan
// §7.4, §7.8, §7.9), which act ends it, what prints of it, and what its record offers, whose decision and
// return are `shared/chain-acts.spec.ts`'s to prove. No database and no clock.
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  MONEY_MAX_AMOUNT,
  PO_RECEIVABLE,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { InternalError, type AppError } from '../../../../shared/errors';
import type { SourceableLine } from '../purchase-requests/index';
import { NO_RECEIPTS, type PurchaseOrderReceipts } from './purchase-order-receipts';
import {
  aboveQuotation,
  cancelReasonRefusal,
  creatorRefusal,
  cutsToEnd,
  draftOf,
  endRefusal,
  endedShort,
  hasRemainder,
  inactiveReferencesRefusal,
  invalidTransition,
  leavesNothingToCome,
  moneyOf,
  notAwardedRefusal,
  notSelectedRefusal,
  type OrderCharges,
  printRefusal,
  printsAs,
  purchaseOrderActions,
  receiptStatusOf,
  receivingProblems,
  receivingRefusal,
  remainderCuts,
  remainderRefusal,
  returnOutcomeOf,
  type SentLine,
  type SentSource,
  submissionProblems,
  type SubmittedDraft,
  takesWholeQuotation,
} from './purchase-order-rules';

const NO_CHARGE: OrderCharges = { adjustmentMinor: 0, adjustmentNote: null, taxMinor: 0 };

/** A refusal as the client reads it, or null for none. */
const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : { code: refusal.code, status: refusal.httpStatus, details: refusal.details };
const problemsOf = (refusal: AppError | null) =>
  ((refusal?.details ?? []) as { field: string; code: string; message: string }[]).map(
    ({ field, code, message }) =>
      /^\d+$/.test(message) ? `${field} ${code} ${message}` : `${field} ${code}`,
  );

describe('what an order is written from', () => {
  it('is a current employee’s place, an awarded RFQ and a quotation the award chose', () => {
    expect(answer(creatorRefusal('unplaced'))).toMatchObject({
      code: 'ADMINISTRATION_TRANSITION_BLOCKED',
      status: 422,
      details: [{ field: 'requester', code: 'unplaced' }],
    });
    expect(answer(notAwardedRefusal())).toMatchObject({
      code: 'ADMINISTRATION_TRANSITION_BLOCKED',
      status: 422,
      details: [{ field: 'rfqId', code: 'notAwarded' }],
    });
    expect(answer(notSelectedRefusal())).toMatchObject({
      code: 'ADMINISTRATION_TRANSITION_BLOCKED',
      status: 422,
      details: [{ field: 'quotationId', code: 'notSelected' }],
    });
  });

  it('a status that does not define an act answers with the status, ranked above a stale version', () => {
    expect(answer(invalidTransition('issued'))).toMatchObject({
      code: 'ADMINISTRATION_INVALID_TRANSITION',
      status: 422,
      details: [{ field: 'status', code: 'issued' }],
    });
  });
});

describe('what the lines may take (P4 plan §4.4)', () => {
  let named = 0;
  const source = (
    over: Partial<{ key: string; qty: number; cited: boolean; left: number; open: boolean }> = {},
  ): SentSource => {
    named += 1;
    return {
      key: over.key ?? `request:line-${String(named)}`,
      qty: over.qty ?? 1,
      cited: over.cited ?? true,
      // Only what the rule reads of a request's line.
      found: {
        sourceableQty: over.left ?? 5,
        sourceable: over.open ?? true,
      } as SourceableLine,
    };
  };
  const line = (sources: SentSource[], over: Partial<SentLine> = {}): SentLine => ({
    offer: { quotationLineId: 'offer-1', leftQty: 10, unitPriceMinor: 1000 },
    sources,
    ...over,
  });
  const refused = (lines: SentLine[], stored: string[] = [], charges = NO_CHARGE) =>
    problemsOf(draftOf(lines, new Set(stored), charges).refusal);

  it('is all that is left of the offer, and all that is still to buy of each source, at its price', () => {
    expect(refused([])).toEqual([]);
    expect(draftOf([line([source({ qty: 5 }), source({ qty: 5 })])], new Set(), NO_CHARGE)).toEqual(
      {
        money: { lineTotalsMinor: [10_000], totalMinor: 10_000, finalTotalMinor: 10_000 },
        refusal: null,
      },
    );
  });

  it('is nothing of a quotation’s line the award did not choose, whatever its sources', () => {
    expect(refused([line([source({ cited: false })], { offer: null })])).toEqual([
      'lines.0.quotationLineId notSelected',
    ]);
  });

  it('is nothing of a line the RFQ did not cite, of one named twice, or of a request no longer approved', () => {
    const twice = source({ key: 'request:line' });
    expect(
      refused([
        line([
          source({ cited: false, left: 0 }),
          twice,
          twice,
          source({ open: false }),
          { key: 'request:gone', qty: 1, cited: true, found: null },
        ]),
      ]),
    ).toEqual([
      'lines.0.sources.0 notSource',
      'lines.0.sources.2 duplicateSource',
      'lines.0.sources.3 notSourceable',
      'lines.0.sources.4 notSourceable',
    ]);
  });

  it('counts a request’s line over the whole order, and says what is left at each place that shares it', () => {
    const shared = (qty: number) => source({ key: 'request:line', qty, left: 5 });
    expect(refused([line([shared(3)]), line([shared(2)])])).toEqual([]);
    expect(refused([line([shared(3)]), line([shared(3)])])).toEqual([
      'lines.0.sources.0.qty qtyTooLarge 5',
      'lines.1.sources.0.qty qtyTooLarge 5',
    ]);
    // A source refused for itself takes nothing from the others.
    const uncited = { ...shared(5), cited: false };
    expect(refused([line([shared(5)]), line([uncited])])).toEqual(['lines.1.sources.0 notSource']);
  });

  it('counts an offer over the whole order, its line split by warehouse, and each offer apart', () => {
    const lots = (qty: number) => source({ qty, left: 100 });
    expect(refused([line([lots(6)]), line([lots(4)])])).toEqual([]);
    expect(refused([line([lots(6)]), line([lots(5)])])).toEqual([
      'lines.0.qty overOffered 10',
      'lines.1.qty overOffered 10',
    ]);
    const other = { offer: { quotationLineId: 'offer-2', leftQty: 0, unitPriceMinor: 1000 } };
    expect(refused([line([lots(10)]), line([lots(1)], other)])).toEqual([
      'lines.1.qty overOffered 0',
    ]);
  });

  it('keeps a stored line once, and only one the draft has', () => {
    const kept = (lineId: string) => line([source()], { lineId });
    expect(refused([kept('a'), kept('b'), line([source()])], ['a', 'b', 'c'])).toEqual([]);
    expect(refused([kept('a'), kept('a'), kept('z')], ['a'])).toEqual([
      'lines.1.lineId duplicateLine',
      'lines.2.lineId unknownLine',
    ]);
  });

  it('answers every failed rule at once, the lines’ and the charges’ beside them (P4 plan §4.2)', () => {
    const tooMany = line([source({ qty: 6, left: 2 }), source({ qty: 6, left: 6 })], {
      lineId: 'z',
    });
    const gift = { ...NO_CHARGE, adjustmentMinor: -50_000 };
    const wrong = [
      'lines.0.lineId unknownLine',
      'lines.0.sources.0.qty qtyTooLarge 2',
      'lines.0.qty overOffered 10',
    ];
    expect(refused([tooMany], [])).toEqual(wrong);
    expect(refused([tooMany], [], gift)).toEqual([
      ...wrong,
      'adjustmentNote required',
      'finalTotal negative',
    ]);
    // A line the award does not know has no price: until it has one, the sum is not judged.
    expect(refused([line([source()], { offer: null })], [], gift)).toEqual([
      'lines.0.quotationLineId notSelected',
      'adjustmentNote required',
    ]);
  });
});

describe('what a draft lacks to be submitted (P4 plan §4.4)', () => {
  const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);
  const TODAY = '2026-12-31';
  const whole: SubmittedDraft = {
    lines: [{ deliveryWarehouseId: 'w1' }, { deliveryWarehouseId: 'w2' }],
    expectedDeliveryAt: day(TODAY),
    expiredOfferNote: null,
  };
  const lacks = (over: Partial<SubmittedDraft> = {}, validUntil = TODAY) =>
    submissionProblems({ ...whole, ...over }, day(validUntil), TODAY).map(
      ({ field, code }) => `${field} ${code}`,
    );

  it('is nothing, to the last day of the offer and of the delivery', () => {
    expect(lacks()).toEqual([]);
  });

  it('is a line, or a warehouse on each', () => {
    expect(lacks({ lines: [] })).toEqual(['lines noLines']);
    expect(
      lacks({ lines: [{ deliveryWarehouseId: 'w1' }, { deliveryWarehouseId: null }] }),
    ).toEqual(['lines.1.deliveryWarehouseId missing']);
  });

  it('is the day the goods are due, not yet past', () => {
    expect(lacks({ expectedDeliveryAt: null })).toEqual(['expectedDeliveryAt missing']);
    expect(lacks({ expectedDeliveryAt: day('2026-12-30') })).toEqual(['expectedDeliveryAt past']);
  });

  it('is the word that an expired offer’s price still holds, and a blank word is none (P4Q-5)', () => {
    for (const expiredOfferNote of [null, '  ']) {
      expect(lacks({ expiredOfferNote }, '2026-12-30')).toEqual(['expiredOfferNote required']);
    }
    expect(lacks({ expiredOfferNote: 'أكد المورد السعر' }, '2026-12-30')).toEqual([]);
  });

  it('is said all at once, after what the lines and the charges are refused for', () => {
    const none: SubmittedDraft = { lines: [], expectedDeliveryAt: null, expiredOfferNote: null };
    const charges = { adjustmentMinor: 100, adjustmentNote: null, taxMinor: 0 };
    const { refusal } = draftOf(
      [],
      new Set(),
      charges,
      submissionProblems(none, day('2026-12-30'), TODAY),
    );
    expect(refusal).toMatchObject({ code: 'ADMINISTRATION_TRANSITION_BLOCKED', httpStatus: 422 });
    expect(problemsOf(refusal)).toEqual([
      'adjustmentNote required',
      'lines noLines',
      'expectedDeliveryAt missing',
      'expiredOfferNote required',
    ]);
  });
});

describe('what a new order would name and is retired (OD-70 B)', () => {
  it('is refused by its place, all of it at once', () => {
    expect(inactiveReferencesRefusal({ warehouses: [], items: [], supplier: false })).toBeNull();
    const refusal = inactiveReferencesRefusal({ warehouses: [0, 2], items: [1], supplier: true });
    expect(answer(refusal)).toMatchObject({
      code: 'ADMINISTRATION_REFERENCE_INACTIVE',
      status: 422,
    });
    expect(problemsOf(refusal)).toEqual([
      'lines.0.deliveryWarehouseId inactive',
      'lines.2.deliveryWarehouseId inactive',
      'lines.1.itemId inactive',
      'supplierId inactive',
    ]);
  });
});

describe('an order’s money (P4 plan §6.2)', () => {
  const MAX = MONEY_MAX_AMOUNT * 100;
  const LINES = [
    { qty: 3, unitPriceMinor: 3333 },
    { qty: 2, unitPriceMinor: 5000 },
  ];
  const money = (over: Partial<OrderCharges> = {}, lines = LINES) =>
    moneyOf(lines, { ...NO_CHARGE, ...over });

  it('is the lines’ sum, and that sum with the adjustment and the tax', () => {
    expect(money({ adjustmentMinor: -500, adjustmentNote: 'خصم', taxMinor: 2800 })).toEqual({
      money: { lineTotalsMinor: [9999, 10000], totalMinor: 19999, finalTotalMinor: 22299 },
      refusal: null,
    });
    expect(money({}, []).money).toEqual({
      lineTotalsMinor: [],
      totalMinor: 0,
      finalTotalMinor: 0,
    });
  });

  it('asks why an amount is added or taken off, and a blank word is none', () => {
    for (const adjustmentNote of [null, '', '  ']) {
      const { refusal } = money({ adjustmentMinor: 100, adjustmentNote });
      expect(problemsOf(refusal), String(adjustmentNote)).toEqual(['adjustmentNote required']);
    }
    expect(money({ adjustmentNote: null }).refusal).toBeNull();
  });

  it('is never below zero, nor above what a record can hold, and says every reason at once', () => {
    expect(problemsOf(money({ adjustmentMinor: -20000 }).refusal)).toEqual([
      'adjustmentNote required',
      'finalTotal negative',
    ]);
    expect(money({ adjustmentMinor: -19999, adjustmentNote: 'هدية' }).money?.finalTotalMinor).toBe(
      0,
    );
    const above = money({}, [{ qty: 2, unitPriceMinor: MAX }]);
    expect(problemsOf(above.refusal)).toEqual(['finalTotal tooLarge']);
    expect(above.money).toBeNull();
  });
});

describe('an order beside its quotation (P4 plan §6.2; P4-R3)', () => {
  // Ten at 100.00: a discount of 50.00, and 133.00 of tax.
  const quotation = { linesTotalMinor: 100_000, adjustmentMinor: -5_000, taxMinor: 13_300 };
  const order = (qty: number, adjustmentMinor: number, taxMinor: number, cancelledQty = 0) => ({
    adjustmentMinor,
    taxMinor,
    lines: [{ qty, cancelledQty, unitPriceMinor: 10_000 }],
  });

  it('takes the whole of it when its lines come to the quotation’s, less what was cancelled', () => {
    const line = (qty: number, cancelledQty = 0) => [{ qty, cancelledQty, unitPriceMinor: 10_000 }];
    expect(takesWholeQuotation(line(10), quotation)).toBe(true);
    expect(takesWholeQuotation(line(9), quotation)).toBe(false);
    expect(takesWholeQuotation(line(10, 1), quotation)).toBe(false);
    expect(takesWholeQuotation([...line(4), ...line(6)], quotation)).toBe(true);
  });

  it('is marked for its tax once the orders together ask more than the quotation did', () => {
    const tax = (...orders: ReturnType<typeof order>[]) => aboveQuotation(orders, quotation).tax;
    expect(tax(order(10, -5_000, 13_300))).toBe(false);
    expect(tax(order(5, 0, 7_000), order(5, -5_000, 6_300))).toBe(false);
    expect(tax(order(5, 0, 7_000), order(5, -5_000, 6_301))).toBe(true);
  });

  it('is marked for a discount the orders lost, once they take all of it, and not for its first part', () => {
    const adjustment = (...orders: ReturnType<typeof order>[]) =>
      aboveQuotation(orders, quotation).adjustment;
    expect(adjustment(order(10, -5_000, 0))).toBe(false);
    expect(adjustment(order(10, -6_000, 0)), 'a larger discount').toBe(false);
    expect(adjustment(order(10, -4_999, 0))).toBe(true);
    expect(adjustment(order(5, 0, 0)), 'the rest may still carry it').toBe(false);
    expect(adjustment(order(5, 0, 0), order(5, 0, 0))).toBe(true);
    expect(adjustment(order(5, 100, 0)), 'a charge it never made').toBe(true);
  });

  it('is marked for a charge above the quotation’s own, whole or not', () => {
    const charged = { ...quotation, adjustmentMinor: 2_000 };
    expect(aboveQuotation([order(5, 2_000, 0)], charged).adjustment).toBe(false);
    expect(aboveQuotation([order(5, 2_001, 0)], charged).adjustment).toBe(true);
    expect(
      aboveQuotation([order(5, 0, 0)], charged).adjustment,
      'a charge left out is no more than it said',
    ).toBe(false);
  });
});

describe('a cancel’s reason (P4 plan §4.2)', () => {
  it('is asked once the order took a number, a returned draft included, and never of one that did not', () => {
    const refused = (
      status: Parameters<typeof cancelReasonRefusal>[0]['status'],
      number: string | null,
      reason?: string,
    ) => answer(cancelReasonRefusal({ status, number }, reason));
    expect(refused('draft', null)).toBeNull();
    expect(refused('draft', 'PO-2026-000001')).toMatchObject({
      code: 'ADMINISTRATION_REASON_REQUIRED',
      status: 422,
      details: [{ field: 'reason', code: 'required' }],
    });
    expect(refused('draft', 'PO-2026-000001', 'اعتذر المورد')).toBeNull();
    expect(refused('issued', 'PO-2026-000001')?.status).toBe(422);
  });
});

describe('what prints of an order (P4 plan §8.3)', () => {
  const approvedAt = new Date('2026-12-20T09:00:00Z');

  it('is a preview until its chain settles, then the paper, and nothing of an order no supplier held', () => {
    // As each status is reached: a rejected order was never approved, and a cancelled one may be either.
    expect(
      Object.fromEntries(
        ADMINISTRATION_PURCHASE_ORDER_STATUSES.map((status) => [
          status,
          [printsAs({ status, approvedAt: null }), printsAs({ status, approvedAt })],
        ]),
      ),
    ).toEqual({
      draft: ['preview', 'preview'],
      pendingApproval: ['preview', 'preview'],
      approved: [null, 'record'],
      issued: [null, 'record'],
      closed: [null, 'record'],
      rejected: [null, null],
      cancelled: [null, 'record'],
    });
  });

  it('refuses the rest by the status', () => {
    expect(answer(printRefusal())).toMatchObject({
      code: 'ADMINISTRATION_TRANSITION_BLOCKED',
      status: 422,
      details: [{ field: 'status', code: 'notAvailable' }],
    });
  });
});

const [ONE, TWO, OTHER] = [
  '64a00000000000000000000a',
  '64a00000000000000000000b',
  '64a00000000000000000000c',
];
/** An order's line, its id the database's own object. */
const line = (id: string, qty: number, cancelledQty = 0, receivedQty = 0) => ({
  _id: { toString: () => id },
  qty,
  cancelledQty,
  receivedQty,
});
const problems = (...details: [field: string, code: string, message?: string][]) => ({
  code: 'ADMINISTRATION_TRANSITION_BLOCKED',
  status: 422,
  details: details.map(([field, code, message]) => ({
    field,
    code,
    ...(message !== undefined && { message }),
  })),
});

describe('the cancel of what is left (OD-26 A; P4 plan §4.4)', () => {
  const ordered = [line(ONE, 10, 2, 3), line(TWO, 4)];
  const refusalOf = (
    sent: [string, number][],
    lines = ordered,
    endsBy: 'cancel' | 'close' = 'cancel',
  ) =>
    answer(
      remainderRefusal(
        lines,
        sent.map(([lineId, qty]) => ({ lineId, qty })),
        endsBy,
      ),
    );

  it('takes of a line up to what neither arrived nor was cancelled, however its id is spelled', () => {
    expect(refusalOf([[ONE, 5]])).toBeNull();
    expect(
      refusalOf([
        [ONE.toUpperCase(), 5],
        [TWO, 3],
      ]),
    ).toBeNull();
    expect(refusalOf([[ONE, 6]])).toMatchObject(problems(['lines.0.qty', 'qtyTooLarge', '5']));
  });

  it('says every line that is not the order’s, comes twice or is cut too far, in one answer', () => {
    expect(
      refusalOf([
        [OTHER, 1],
        [TWO, 5],
        [TWO.toUpperCase(), 1],
        [ONE, 9],
      ]),
    ).toMatchObject(
      problems(
        ['lines.0.lineId', 'unknownLine'],
        ['lines.1.qty', 'qtyTooLarge', '4'],
        ['lines.2.lineId', 'duplicateLine'],
        ['lines.3.qty', 'qtyTooLarge', '5'],
      ),
    );
  });

  it('refuses to leave nothing to come, and names the act that ends the order', () => {
    const none = [line(ONE, 10, 6), line(TWO, 4)];
    const all: [string, number][] = [
      [ONE, 4],
      [TWO, 4],
    ];
    expect(refusalOf(all, none)).toMatchObject(problems(['lines', 'nothingLeft', 'cancel']));
    expect(refusalOf(all, none, 'close')).toMatchObject(
      problems(['lines', 'nothingLeft', 'close']),
    );
    expect(
      refusalOf(
        [
          [ONE, 4],
          [TWO, 3],
        ],
        none,
      ),
    ).toBeNull();
  });

  it('counts nothing that arrived as left: all that is still to come is the order’s end (P5 plan §1.5)', () => {
    const rest: [string, number][] = [
      [ONE, 5],
      [TWO, 4],
    ];
    expect(refusalOf(rest, ordered, 'close')).toMatchObject(
      problems(['lines', 'nothingLeft', 'close']),
    );
    expect(refusalOf([[TWO, 4]], ordered, 'close')).toBeNull();
    // A line cut too far is said by itself, and never as the end of the order.
    expect(refusalOf([...rest.slice(0, 1), [TWO, 5]], ordered, 'close')).toMatchObject(
      problems(['lines.1.qty', 'qtyTooLarge', '4']),
    );
  });

  it('has a part to cancel where more than one unit is still to come, whatever arrived', () => {
    expect(hasRemainder([line(ONE, 2)])).toBe(true);
    expect(hasRemainder([line(ONE, 1), line(TWO, 1)])).toBe(true);
    expect(hasRemainder([line(ONE, 1)])).toBe(false);
    expect(hasRemainder([line(ONE, 5, 4), line(TWO, 3, 3)])).toBe(false);
    expect(hasRemainder([line(ONE, 5, 2, 3)])).toBe(false);
    expect(hasRemainder([line(ONE, 5, 2, 2)])).toBe(false);
    expect(hasRemainder([line(ONE, 5, 2, 1)])).toBe(true);
    expect(hasRemainder([])).toBe(false);
  });

  it('of an order nothing was received of, answers as it did before there were receipts', () => {
    // P4's own two sums, over what stays ordered: nothing on order may be left at nought.
    const leftOrdered = (lines: readonly ReturnType<typeof line>[], cut: number): number =>
      lines.reduce((sum, { qty, cancelledQty }) => sum + qty - cancelledQty, 0) - cut;
    const upTo = (most: number): number[] => Array.from({ length: most + 1 }, (_, n) => n);
    const pairs = (left: readonly number[], right: readonly number[]): [number, number][] =>
      left.flatMap((a) => right.map((b): [number, number] => [a, b]));
    let judged = 0;
    for (const [a, b] of pairs([1, 2, 3], [1, 2, 3])) {
      for (const [gone, too] of pairs(upTo(a), upTo(b))) {
        const lines = [line(ONE, a, gone), line(TWO, b, too)];
        expect(hasRemainder(lines)).toBe(leftOrdered(lines, 1) > 0);
        for (const [cut, more] of pairs(upTo(a - gone), upTo(b - too))) {
          const both: [string, number][] = [
            [ONE, cut],
            [TWO, more],
          ];
          const sent = both.filter(([, qty]) => qty > 0);
          if (sent.length === 0) continue;
          judged += 1;
          expect(refusalOf(sent, lines), JSON.stringify([a, b, gone, too, sent])).toEqual(
            leftOrdered(lines, cut + more) > 0
              ? null
              : expect.objectContaining(problems(['lines', 'nothingLeft', 'cancel'])),
          );
        }
      }
    }
    expect(judged).toBeGreaterThan(200);
  });

  it('keys what is cut by the order’s line, as the database spells it', () => {
    expect([...remainderCuts([{ lineId: ONE.toUpperCase(), qty: 2 }])]).toEqual([[ONE, 2]]);
  });
});

describe('what has arrived of an order (P5 plan §7.4)', () => {
  it.each([
    ['nothing of it', [line(ONE, 5), line(TWO, 3)], 'notReceived'],
    ['a part of one line', [line(ONE, 5, 0, 1), line(TWO, 3)], 'partiallyReceived'],
    [
      'one line whole, and none of the other',
      [line(ONE, 5, 0, 5), line(TWO, 3)],
      'partiallyReceived',
    ],
    ['all of it', [line(ONE, 5, 0, 5), line(TWO, 3, 0, 3)], 'fullyReceived'],
    ['all that was not cancelled', [line(ONE, 5, 2, 3), line(TWO, 3, 3)], 'fullyReceived'],
    [
      'a line cancelled whole beside one with nothing yet',
      [line(ONE, 5, 5), line(TWO, 3)],
      'notReceived',
    ],
    // Ended short on a receipt that refused every unit: nothing came, and nothing is to come.
    ['nothing, and all of it cancelled', [line(ONE, 5, 5), line(TWO, 3, 3)], 'fullyReceived'],
    ['all but one that went back', [line(ONE, 5, 0, 4), line(TWO, 3, 0, 3)], 'partiallyReceived'],
  ] as const)('%s', (_name, lines, status) => {
    expect(receiptStatusOf(lines)).toBe(status);
  });

  it('is full when nothing is to come, by the same sum that a cancel of a remainder may not reach', () => {
    const lines = [line(ONE, 5, 1, 2), line(TWO, 3)];
    expect(leavesNothingToCome(lines, [{ qty: 4 }])).toBe(false);
    expect(leavesNothingToCome(lines, [{ qty: 2 }, { qty: 3 }])).toBe(true);
    const ended = [line(ONE, 5, 3, 2), line(TWO, 3, 3)];
    expect([leavesNothingToCome(ended, []), receiptStatusOf(ended)]).toEqual([
      true,
      'fullyReceived',
    ]);
  });

  it('what ends it short is all that is to come, by line, and no line that has nothing', () => {
    expect([...cutsToEnd([line(ONE, 10, 2, 3), line(TWO, 4, 1, 3), line(OTHER, 6)])]).toEqual([
      [ONE, 5],
      [OTHER, 6],
    ]);
  });

  it('it ended short where a reason was given; one a receipt closed has none, nor one of before P5.5', () => {
    expect(endedShort({ closeReason: 'توقف المورد' })).toBe(true);
    expect(endedShort({ closeReason: null })).toBe(false);
    expect(endedShort({})).toBe(false);
  });
});

describe('what ends an issued order (P5 plan §4.4, §7.10)', () => {
  const draft = { warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' };
  const later = { warehouseCode: 'ALX-02', writtenBy: 'كريم عادل', day: '2026-12-27' };
  const said = 'CAI-01 · منى سمير · 2026-12-26';
  const receipts = (over: Partial<PurchaseOrderReceipts> = {}) => ({ ...NO_RECEIPTS, ...over });
  const posted = 'GRN-2026-000007';

  it('the cancel, where no receipt was ever posted; the close, where one was', () => {
    expect(endRefusal('cancel', receipts())).toBeNull();
    expect(endRefusal('close', receipts({ posted }))).toBeNull();
    expect(answer(endRefusal('cancel', receipts({ posted })))).toMatchObject(
      problems(['receipts', 'posted', posted]),
    );
    expect(answer(endRefusal('close', receipts()))).toMatchObject(problems(['receipts', 'none']));
  });

  it('neither while a draft stands: one detail a draft, by its store, its writer and its day', () => {
    const drafts = [draft, later];
    const each: [string, string, string][] = [
      ['receipts', 'draft', said],
      ['receipts', 'draft', 'ALX-02 · كريم عادل · 2026-12-27'],
    ];
    expect(answer(endRefusal('cancel', receipts({ drafts })))).toMatchObject(problems(...each));
    expect(answer(endRefusal('close', receipts({ posted, drafts })))).toMatchObject(
      problems(...each),
    );
    // Both reasons in one answer, the act to take instead first.
    expect(answer(endRefusal('cancel', receipts({ posted, drafts: [draft] })))).toMatchObject(
      problems(['receipts', 'posted', posted], ['receipts', 'draft', said]),
    );
    expect(answer(endRefusal('close', receipts({ drafts: [draft] })))).toMatchObject(
      problems(['receipts', 'none'], ['receipts', 'draft', said]),
    );
  });
});

describe('what a return would do to an order (P5 plan §7.9)', () => {
  it('brings goods again to an order that still receives, corrects one that ended by how it ended, and leaves it to real goods', () => {
    const short = 'توقف المورد';
    expect(returnOutcomeOf({ status: 'issued', closeReason: null })).toEqual({
      goods: 'comesAgain',
      correction: 'comesAgain',
    });
    // One of before P5.5 says no reason at all.
    for (const closed of [{ closeReason: null }, {}]) {
      expect(returnOutcomeOf({ status: 'closed', ...closed })).toEqual({
        goods: 'orderUnchanged',
        correction: 'reopensOrder',
      });
    }
    expect(returnOutcomeOf({ status: 'closed', closeReason: short })).toEqual({
      goods: 'orderUnchanged',
      correction: 'backToRequests',
    });
  });

  it('is asked of no order that received nothing: none but an issued one and a closed one did', () => {
    const received = ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => {
      try {
        return returnOutcomeOf({ status, closeReason: null }) !== null;
      } catch (thrown) {
        expect(thrown, status).toBeInstanceOf(InternalError);
        return false;
      }
    });
    expect(received).toEqual(['issued', 'closed']);
  });
});

describe('what a goods receipt may add to an order (P5 plan §4.4, §7.8)', () => {
  const [STORE, ELSEWHERE] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
  const due = (id: string, qty: number, cancelledQty = 0, receivedQty = 0, store = STORE) => ({
    ...line(id, qty, cancelledQty, receivedQty),
    deliveryWarehouseId: { toString: () => store },
  });
  const issued = {
    status: 'issued' as const,
    lines: [due(ONE, 10, 2, 3), due(TWO, 4), due(OTHER, 6, 0, 0, ELSEWHERE)],
  };
  const refused = (
    lines: [index: number, poLineId: string, acceptedQty: number][],
    order: Parameters<typeof receivingRefusal>[0] = issued,
    warehouseId = STORE,
  ) =>
    answer(
      receivingRefusal(order, {
        warehouseId,
        lines: lines.map(([index, poLineId, acceptedQty]) => ({ index, poLineId, acceptedQty })),
      }),
    );

  it('all that is to come of a line at the receipt’s store, however the ids are spelled, or nothing', () => {
    expect(
      refused(
        [
          [0, ONE.toUpperCase(), 5],
          [1, TWO, 0],
        ],
        issued,
        STORE.toUpperCase(),
      ),
    ).toBeNull();
    expect(refused([[0, ONE, 6]])).toMatchObject(
      problems(['lines.0.acceptedQty', 'qtyTooLarge', '5']),
    );
  });

  it('refuses each line by its place in the receipt, all of them in one answer', () => {
    expect(
      refused([
        [0, '64a00000000000000000000d', 1],
        [2, TWO, 5],
        [3, TWO.toUpperCase(), 1],
        [5, OTHER, 1],
        [6, ONE, 9],
      ]),
    ).toMatchObject(
      problems(
        ['lines.0.poLineId', 'unknownLine'],
        ['lines.2.acceptedQty', 'qtyTooLarge', '4'],
        ['lines.3.poLineId', 'duplicateLine'],
        ['lines.5.poLineId', 'otherWarehouse'],
        ['lines.6.acceptedQty', 'qtyTooLarge', '5'],
      ),
    );
  });

  it('asks the status first and alone: only an issued order receives', () => {
    const none = problems(['purchaseOrderId', 'notReceivable']);
    expect(refused([[0, OTHER, 99]], null)).toMatchObject(none);
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      const told = refused([[0, ONE, 9]], { ...issued, status });
      expect(told, status).toMatchObject(
        PO_RECEIVABLE[status] ? problems(['lines.0.acceptedQty', 'qtyTooLarge', '5']) : none,
      );
      expect(told?.details, status).toHaveLength(1);
    }
  });

  it('is told as details alone too, for a posting that says more beside them: the refusal’s own, word for word, and none where all of it is taken', () => {
    const at = (
      order: Parameters<typeof receivingProblems>[0],
      lines: Parameters<typeof receivingProblems>[1]['lines'],
    ) => {
      const received = { warehouseId: STORE, lines };
      return [receivingProblems(order, received), receivingRefusal(order, received)] as const;
    };
    const tooMuch = { index: 0, poLineId: ONE, acceptedQty: 9 };
    expect(at(issued, [{ ...tooMuch, acceptedQty: 5 }])).toEqual([[], null]);
    const notTaken = 'this purchase order does not take the goods receipt as it stands';
    const notIssued = 'goods are received only on an issued purchase order';
    const closed = { ...issued, status: 'closed' as const };
    const elsewhere = { index: 2, poLineId: OTHER, acceptedQty: 1 };
    for (const [order, message, told] of [
      [
        issued,
        notTaken,
        [
          ['lines.0.acceptedQty', 'qtyTooLarge', '5'],
          ['lines.2.poLineId', 'otherWarehouse', notTaken],
        ],
      ],
      [closed, notIssued, [['purchaseOrderId', 'notReceivable', notIssued]]],
      [null, notIssued, [['purchaseOrderId', 'notReceivable', notIssued]]],
    ] as const) {
      const [details, refusal] = at(order, [tooMuch, elsewhere]);
      expect(details.map((one) => [one.field, one.code, one.message])).toEqual(told);
      expect(refusal).toMatchObject({
        httpStatus: 422,
        code: 'ADMINISTRATION_TRANSITION_BLOCKED',
        message,
        details,
      });
    }
  });
});

describe('what the record offers (P4 plan §4.4)', () => {
  const [BUYER, AWARDER, APPROVER] = ['buyer', 'awarder', 'approver'];
  const offers = (
    status: Parameters<typeof purchaseOrderActions>[0]['status'],
    held: string[],
    reached = held,
    {
      userId = APPROVER,
      approvedAt = null,
      left = 5,
      ...over
    }: Partial<Parameters<typeof purchaseOrderActions>[1]> & {
      approvedAt?: Date | null;
      left?: number;
    } = {},
  ) =>
    purchaseOrderActions(
      {
        status,
        approvedAt,
        createdBy: BUYER,
        submittedBy: BUYER,
        awardedByUserId: AWARDER,
        approvalSteps: [],
        lines: [{ qty: 5, receivedQty: 0, cancelledQty: 5 - left }],
      },
      {
        userId,
        holds: (key) => held.includes(key),
        reaches: (key) => reached.includes(key),
        loads: (key) => held.includes(key),
        place: { viewerMayDecide: true, viewerMayOverride: false },
        receipts: NO_RECEIPTS,
        ...over,
      },
    ).map(({ key, permission, enabled, reason }) => ({ key, permission, enabled, reason }));
  const EDIT = 'administrationPurchaseOrder.edit';
  const CREATE = 'administrationPurchaseOrder.create';
  const APPROVE = 'administrationPurchaseOrder.approve';
  const CLOSE = 'administrationPurchaseOrder.close';
  const PRINT = 'administrationPurchaseOrder.print';
  const ISSUE = 'administrationPurchaseOrder.issue';

  it('is each act of a draft whose key the reader holds, disabled where the key does not reach', () => {
    expect(offers('draft', [EDIT])).toEqual([
      { key: 'edit', permission: EDIT, enabled: true, reason: null },
    ]);
    expect(offers('draft', [EDIT, CREATE, CLOSE], [EDIT, CREATE])).toEqual([
      { key: 'edit', permission: EDIT, enabled: true, reason: null },
      { key: 'submit', permission: CREATE, enabled: true, reason: null },
      { key: 'cancel', permission: CLOSE, enabled: false, reason: 'outOfReach' },
    ]);
    expect(offers('draft', [])).toEqual([]);
  });

  it('is the two cancels of an order approved or sent, and nothing of one that ended', () => {
    const cancel = { key: 'cancel', permission: CLOSE, enabled: true, reason: null };
    const part = { ...cancel, key: 'cancelRemainder' };
    for (const status of ['approved', 'issued'] as const) {
      expect(offers(status, [EDIT, APPROVE, CLOSE]), status).toEqual([cancel, part]);
      // Of the last one still to come there is no part: that is the cancel. The key comes first.
      const last = { ...part, enabled: false, reason: 'nothingLeft' };
      expect(offers(status, [CLOSE], undefined, { left: 1 }), status).toEqual([cancel, last]);
      expect(offers(status, [CLOSE], [], { left: 1 }).at(-1), status).toEqual({
        ...last,
        reason: 'outOfReach',
      });
    }
    for (const status of ['closed', 'rejected', 'cancelled'] as const) {
      expect(offers(status, [EDIT, APPROVE, CLOSE]), status).toEqual([]);
    }
  });

  it('of an issued order offers its cancel or its close, never both and never neither, by what was received', () => {
    const drafts = [{ warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' }];
    const posted = 'GRN-2026-000007';
    const told = (receipts: PurchaseOrderReceipts, reached = [CLOSE], left = 5) =>
      offers('issued', [CLOSE], reached, { receipts, left }).map(
        ({ key, reason }) => `${key}: ${reason ?? 'on'}`,
      );
    expect(told({ posted: null, drafts: [] })).toEqual(['cancel: on', 'cancelRemainder: on']);
    // A draft holds the end of the order, and not the cancel of a part, after which it still receives.
    expect(told({ posted: null, drafts })).toEqual(['cancel: draftReceipt', 'cancelRemainder: on']);
    expect(told({ posted, drafts: [] })).toEqual(['close: on', 'cancelRemainder: on']);
    expect(told({ posted, drafts })).toEqual(['close: draftReceipt', 'cancelRemainder: on']);
    // One unit to come: whichever act ends the order takes it.
    expect(told({ posted, drafts: [] }, [CLOSE], 1)).toEqual([
      'close: on',
      'cancelRemainder: nothingLeft',
    ]);
    // The key comes before anything that stands on the order.
    expect(told({ posted, drafts }, [], 1)).toEqual([
      'close: outOfReach',
      'cancelRemainder: outOfReach',
    ]);
    expect(told({ posted: null, drafts }, [])[0]).toBe('cancel: outOfReach');
  });

  it('lists the same acts before an order is sent, and none once it ended, whatever stands on it', () => {
    const receipts = {
      posted: 'GRN-2026-000007',
      drafts: [{ warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' }],
    };
    for (const status of ['draft', 'pendingApproval', 'approved'] as const) {
      const keys = offers(status, [CLOSE], undefined, { receipts }).map(({ key }) => key);
      expect(keys, status).toContain('cancel');
      expect(keys, status).not.toContain('close');
    }
    for (const status of ['closed', 'rejected', 'cancelled'] as const) {
      expect(offers(status, [CLOSE], undefined, { receipts }), status).toEqual([]);
    }
  });

  it('prints and issues an approved order, prints one sent and files its copy, each where its key reaches', () => {
    const approvedAt = new Date();
    const act = (key: string, permission: string, reaches = true) => ({
      key,
      permission,
      enabled: reaches,
      reason: reaches ? null : 'outOfReach',
    });
    const both = [PRINT, ISSUE];
    expect(offers('approved', both, both, { approvedAt })).toEqual([
      act('print', PRINT),
      act('issue', ISSUE),
    ]);
    expect(offers('issued', both, [PRINT], { approvedAt })).toEqual([
      act('print', PRINT),
      act('signedCopy', ISSUE, false),
    ]);
    // The rest of the reader's keys open neither.
    expect(offers('approved', [EDIT, CREATE, APPROVE], undefined, { approvedAt })).toEqual([]);
  });

  it('offers no print of an order cancelled before it was approved, and one of an order cancelled since', () => {
    expect(offers('cancelled', [PRINT])).toEqual([]);
    expect(offers('cancelled', [PRINT], [PRINT], { approvedAt: new Date() })).toEqual([
      { key: 'print', permission: PRINT, enabled: true, reason: null },
    ]);
    expect(offers('draft', [PRINT]).map(({ key }) => key)).toEqual(['print']);
  });

  it('offers a decision and a return of an order that waits, by the key that finds it and not by its reach', () => {
    const act = (key: string, over: object = {}) => ({
      key,
      permission: APPROVE,
      enabled: true,
      reason: null,
      ...over,
    });
    expect(offers('pendingApproval', [APPROVE], [])).toEqual([act('decide'), act('return')]);
    // Whoever chose the offer may send the order back, and may not approve their own choice (B3).
    expect(offers('pendingApproval', [APPROVE], [], { userId: AWARDER })).toEqual([
      act('decide', { enabled: false, reason: 'separationOfDuties' }),
      act('return'),
    ]);
    expect(offers('pendingApproval', [APPROVE], [], { userId: BUYER })).toEqual([
      act('decide', { enabled: false, reason: 'separationOfDuties' }),
      act('return', { enabled: false, reason: 'separationOfDuties' }),
    ]);
  });
});
