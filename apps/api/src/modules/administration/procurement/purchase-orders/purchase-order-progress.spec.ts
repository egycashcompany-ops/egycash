// What orders take of what they name (P4 plan §7.5, §12.1): a line's sources losing what was
// cancelled newest first, what an order gives back as it ends, the live orders of an award counted by
// offer and by request, whether they hold more of an offer than it has, the order needs are met in, and
// how a new draft is shared out. Pure: no database.
import { describe, expect, it } from 'vitest';
import {
  defaultSplit,
  heldBySource,
  heldSourcesOf,
  holdingsOf,
  holdsMoreThanOffered,
  oldestFirst,
  type OrderOfAward,
} from './purchase-order-progress';

describe('what each source of a line still holds (OD-25)', () => {
  const held = (cancelledQty: number) =>
    heldBySource({ sources: [{ qty: 5 }, { qty: 3 }, { qty: 2 }], cancelledQty });

  it.each([
    [0, [5, 3, 2]],
    [1, [5, 3, 1]],
    [2, [5, 3, 0]],
    [4, [5, 1, 0]],
    [6, [4, 0, 0]],
    [10, [0, 0, 0]],
  ])('of %i cancelled, the newest need loses first', (cancelledQty, expected) => {
    expect(held(cancelledQty)).toEqual(expected);
    expect(held(cancelledQty).reduce((sum, qty) => sum + qty, 0)).toBe(10 - cancelledQty);
  });
});

describe('what an order gives back as it ends (P4 plan §7.5)', () => {
  const source = (n: number, qty: number, number: string | null = `PR-2026-00000${n}`) => ({
    purchaseRequestId: { toString: () => `request-${n}` },
    purchaseRequestNumber: number,
    prLineId: { toString: () => `need-${n}` },
    qty,
  });
  const lines = [
    { itemCode: 'ITM-00001', cancelledQty: 4, sources: [source(1, 5), source(2, 3)] },
    { itemCode: 'ITM-00002', cancelledQty: 0, sources: [source(3, 2, null)] },
  ];
  const given = (status: Parameters<typeof heldSourcesOf>[0]['status']) =>
    heldSourcesOf({ status, lines }).map(({ prLineId, qty }) => [prLineId, qty]);

  it('is what each source still holds, and nothing for one that lost it all', () => {
    expect(heldSourcesOf({ status: 'issued', lines })).toEqual([
      {
        purchaseRequestId: 'request-1',
        purchaseRequestNumber: 'PR-2026-000001',
        prLineId: 'need-1',
        itemCode: 'ITM-00001',
        qty: 4,
      },
      {
        purchaseRequestId: 'request-3',
        purchaseRequestNumber: null,
        prLineId: 'need-3',
        itemCode: 'ITM-00002',
        qty: 2,
      },
    ]);
  });

  it('is nothing of a draft, which holds none, nor of an order that already gave its own back', () => {
    for (const status of ['pendingApproval', 'approved', 'issued'] as const) {
      expect(given(status), status).toEqual([
        ['need-1', 4],
        ['need-3', 2],
      ]);
    }
    for (const status of ['draft', 'rejected', 'cancelled'] as const) {
      expect(given(status), status).toEqual([]);
    }
  });
});

describe('what the live orders of an award hold', () => {
  const order = (over: Partial<OrderOfAward> = {}): OrderOfAward => ({
    status: 'issued',
    lines: [
      {
        quotationLineId: 'offer-1',
        qty: 8,
        cancelledQty: 0,
        sources: [
          { prLineId: 'need-1', qty: 5 },
          { prLineId: 'need-2', qty: 3 },
        ],
      },
    ],
    ...over,
  });

  it('adds up by offer and by request’s line, over every order and every line', () => {
    const split = order({
      lines: [
        {
          quotationLineId: 'offer-1',
          qty: 1,
          cancelledQty: 0,
          sources: [{ prLineId: 'need-2', qty: 1 }],
        },
        {
          quotationLineId: 'offer-2',
          qty: 4,
          cancelledQty: 0,
          sources: [{ prLineId: 'need-1', qty: 4 }],
        },
      ],
    });
    const holdings = holdingsOf([order(), split]);
    expect([holdings.ofOffer('offer-1'), holdings.ofOffer('offer-2')]).toEqual([9, 4]);
    expect([holdings.ofSource('need-1'), holdings.ofSource('need-2')]).toEqual([9, 4]);
    expect([holdings.ofOffer('offer-3'), holdings.ofSource('need-3')]).toEqual([0, 0]);
  });

  it('takes off what was cancelled, the newest need’s first', () => {
    const cut = order();
    const holdings = holdingsOf([
      { ...cut, lines: cut.lines.map((line) => ({ ...line, cancelledQty: 4 })) },
    ]);
    expect(holdings.ofOffer('offer-1')).toBe(4);
    expect([holdings.ofSource('need-1'), holdings.ofSource('need-2')]).toEqual([4, 0]);
  });

  it.each([
    ['draft', 0],
    ['pendingApproval', 8],
    ['approved', 8],
    ['issued', 8],
    ['closed', 8],
    ['rejected', 0],
    ['cancelled', 0],
  ] as const)('of an order in %s, %i', (status, qty) => {
    expect(holdingsOf([order({ status })]).ofOffer('offer-1')).toBe(qty);
  });
});

describe('a submission beside the other orders of its award (P4 plan §7.8)', () => {
  const bought = (over: Partial<OrderOfAward['lines'][number]>[]) => ({
    lines: over.map((line) => ({
      quotationLineId: 'offer-1',
      qty: 4,
      cancelledQty: 0,
      sources: [{ prLineId: 'need-1', qty: 4 }],
      ...line,
    })),
  });
  const waiting = (order: Pick<OrderOfAward, 'lines'>): OrderOfAward => ({
    ...order,
    status: 'pendingApproval',
  });
  const offers = [
    { quotationLineId: 'offer-1', offeredQty: 8 },
    { quotationLineId: 'offer-2', offeredQty: 3 },
  ];
  const [mine, theirs] = [bought([{}]), bought([{}])];

  it('takes what is left of each offer, to the last of it, and no more', () => {
    const over = (others: OrderOfAward[]) =>
      holdsMoreThanOffered(mine, offers, [waiting(mine), ...others]);
    expect(over([waiting(theirs)])).toBe(false);
    expect(over([waiting(bought([{ qty: 5 }]))])).toBe(true);
    // What another cancelled of it, or never sent, is left again.
    expect(over([waiting(bought([{ qty: 5, cancelledQty: 1 }]))])).toBe(false);
    expect(over([{ ...bought([{ qty: 5 }]), status: 'draft' }])).toBe(false);
  });

  it('asks each offer it buys, and none it does not', () => {
    const both = bought([{}, { quotationLineId: 'offer-2', qty: 3 }]);
    expect(holdsMoreThanOffered(both, offers, [waiting(both)])).toBe(false);
    const more = bought([{}, { quotationLineId: 'offer-2', qty: 4 }]);
    expect(holdsMoreThanOffered(more, offers, [waiting(more)])).toBe(true);
    // Another's excess is not this order's to answer for.
    expect(holdsMoreThanOffered(mine, offers, [waiting(mine), waiting(more)])).toBe(false);
  });
});

describe('the order needs are met in (OD-25)', () => {
  const at = (day: string) => new Date(`2026-12-${day}T08:00:00.000Z`);
  const sorted = (...placed: { approvedAt: Date | null; key: string }[]) =>
    placed.sort(oldestFirst).map(({ key }) => key);

  it('is by when each request was approved, then by its id and its line’s', () => {
    expect(
      sorted(
        { approvedAt: at('20'), key: 'a:1' },
        { approvedAt: at('10'), key: 'c:1' },
        { approvedAt: at('10'), key: 'b:2' },
        { approvedAt: at('10'), key: 'b:1' },
      ),
    ).toEqual(['b:1', 'b:2', 'c:1', 'a:1']);
  });

  it('puts a request that can no longer be read last, and two of them by their ids', () => {
    expect(
      sorted(
        { approvedAt: null, key: 'b:1' },
        { approvedAt: null, key: 'a:1' },
        { approvedAt: at('30'), key: 'z:1' },
      ),
    ).toEqual(['z:1', 'a:1', 'b:1']);
    expect(oldestFirst({ approvedAt: null, key: 'a:1' }, { approvedAt: null, key: 'a:1' })).toBe(0);
  });
});

describe('how a new draft shares out what is left of an offer (P4 plan §7.5)', () => {
  const source = (openQty: number, citedQty = openQty, heldQty = 0) => ({
    openQty,
    citedQty,
    heldQty,
  });

  it('fills the sources in turn, each up to what is still to buy of it', () => {
    expect(defaultSplit(10, [source(4), source(4), source(4)])).toEqual([4, 4, 2]);
    expect(defaultSplit(3, [source(4), source(4)])).toEqual([3, 0]);
    expect(defaultSplit(20, [source(4), source(4)])).toEqual([4, 4]);
  });

  it('gives a source no more than this award was asked for it, less what its orders hold', () => {
    // Ten still to buy, four of them asked for here, and one of those ordered already.
    expect(defaultSplit(10, [source(10, 4, 1), source(5)])).toEqual([3, 5]);
    // The buyer took more of it than the RFQ cited: nothing by default, never below zero.
    expect(defaultSplit(10, [source(10, 4, 6), source(5)])).toEqual([0, 5]);
  });

  it('shares nothing when nothing is left', () => {
    expect(defaultSplit(0, [source(4)])).toEqual([0]);
    expect(defaultSplit(-2, [source(4)])).toEqual([0]);
    expect(defaultSplit(5, [])).toEqual([]);
  });
});
