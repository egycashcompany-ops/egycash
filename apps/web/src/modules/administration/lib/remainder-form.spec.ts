// The cancel of a part, proven by its rules (P4 plan §7.7, §9.4; P4.W3): what each document's line has
// left; a box as typed, else empty on an order and filled with what is left on a request; cuts for the
// boxes that cancel something and no other; a cut above what is left never sent; cuts that would leave
// nothing to come on an order; and the closed requests that a cut may still take from. The body is parsed by the contracts' own schemas, so what is sent is
// what the API takes.
import { describe, expect, it } from 'vitest';
import {
  CancelAdministrationPurchaseOrderRemainderSchema,
  CancelAdministrationPurchaseRequestRemainderSchema,
} from '@ecms/contracts';
import { orderLine, orderSource } from '../purchase-order-fixtures';
import {
  closedRequestsToLose,
  orderLineLeft,
  remainderBody,
  remainderCuts,
  remainderHeld,
  remainderLeavesNothing,
  remainderTooLarge,
  remainderValue,
  requestLineLeft,
} from './remainder-form';

const PAPER = { lineId: '6500000000000000000000a1', left: 8 };
const PENS = { lineId: '6500000000000000000000a2', left: 3 };
const DONE = { lineId: '6500000000000000000000a3', left: 0 };
const LINES = [PAPER, PENS, DONE];

describe('what is left of a line', () => {
  it('is what is still to come of an order’s, and what no order holds of a request’s', () => {
    expect(orderLineLeft({ qty: 10, receivedQty: 3, cancelledQty: 2 })).toBe(5);
    expect(orderLineLeft({ qty: 10, receivedQty: 10, cancelledQty: 0 })).toBe(0);
    // More arrived than was ordered: nothing is still to come, never less than nothing.
    expect(orderLineLeft({ qty: 10, receivedQty: 12, cancelledQty: 0 })).toBe(0);
    expect(requestLineLeft({ qty: 10, cancelledQty: 1, orderedQty: 4 })).toBe(5);
    expect(requestLineLeft({ qty: 10, cancelledQty: 0, orderedQty: 12 })).toBe(0);
  });
});

describe('what a box holds and cancels', () => {
  it('is as typed; untouched, it is empty on an order and all that is left on a request', () => {
    expect(remainderValue(PAPER, {}, false)).toBe('');
    expect(remainderValue(PAPER, {}, true)).toBe('8');
    expect(remainderValue(DONE, {}, true)).toBe('');
    for (const all of [false, true]) {
      expect(remainderValue(PAPER, { [PAPER.lineId]: '2' }, all)).toBe('2');
      // Cleared by the reader, it stays clear.
      expect(remainderValue(PAPER, { [PAPER.lineId]: '' }, all)).toBe('');
    }
  });

  it('follows the record while untouched, and stays as typed where it was typed', () => {
    const now = [{ ...PAPER, left: 5 }, PENS];
    expect(remainderCuts(now, { [PENS.lineId]: '1' }, true)).toEqual([
      { lineId: PAPER.lineId, qty: 5 },
      { lineId: PENS.lineId, qty: 1 },
    ]);
  });

  it('cancels nothing where it is empty or a zero', () => {
    expect(remainderCuts(LINES, {}, false)).toEqual([]);
    expect(remainderCuts(LINES, {}, true)).toEqual([
      { lineId: PAPER.lineId, qty: 8 },
      { lineId: PENS.lineId, qty: 3 },
    ]);
    expect(remainderCuts(LINES, { [PAPER.lineId]: '0', [PENS.lineId]: '2' }, true)).toEqual([
      { lineId: PENS.lineId, qty: 2 },
    ]);
  });

  it('asks for too much above what is left, and not at it', () => {
    expect(remainderTooLarge(PAPER, '8')).toBe(false);
    expect(remainderTooLarge(PAPER, '9')).toBe(true);
    expect(remainderTooLarge(PAPER, '')).toBe(false);
    expect(remainderTooLarge(DONE, '1')).toBe(true);
  });
});

describe('a cancel that would leave nothing to come on an order', () => {
  const lines = [
    orderLine({ lineId: 'l-1', qty: 10, cancelledQty: 4 }),
    orderLine({ lineId: 'l-2', qty: 2 }),
  ];

  it('is one of all that is still to come, over every line', () => {
    const all = [
      { lineId: 'l-1', qty: 6 },
      { lineId: 'l-2', qty: 2 },
    ];
    expect(remainderLeavesNothing(lines, all)).toBe(true);
    expect(remainderLeavesNothing(lines, all.slice(0, 1))).toBe(false);
    expect(
      remainderLeavesNothing(lines, [
        { lineId: 'l-1', qty: 5 },
        { lineId: 'l-2', qty: 2 },
      ]),
    ).toBe(false);
    expect(remainderLeavesNothing(lines, [])).toBe(false);
  });

  it('is not said where a box asks for too much: that box says so itself', () => {
    expect(remainderLeavesNothing(lines, [{ lineId: 'l-1', qty: 20 }])).toBe(false);
  });

  it('is one of an order that something of has arrived too: what came is not still to come (P5.W5b)', () => {
    const arrived = [orderLine({ lineId: 'l-1', qty: 10, receivedQty: 4 })];
    expect(remainderLeavesNothing(arrived, [{ lineId: 'l-1', qty: 6 }])).toBe(true);
    expect(remainderLeavesNothing(arrived, [{ lineId: 'l-1', qty: 5 }])).toBe(false);
    // Nor does a line that all came of, or more than all, hold the rest up.
    const whole = [
      ...arrived,
      orderLine({ lineId: 'l-2', qty: 3, receivedQty: 3 }),
      orderLine({ lineId: 'l-3', qty: 2, receivedQty: 5 }),
    ];
    expect(remainderLeavesNothing(whole, [{ lineId: 'l-1', qty: 6 }])).toBe(true);
    expect(remainderLeavesNothing(whole, [{ lineId: 'l-1', qty: 5 }])).toBe(false);
  });
});

describe('the closed requests that a cut may still take from', () => {
  const of = (number: string | null, over: Parameters<typeof orderLine>[0]) =>
    orderLine({ sources: [orderSource({ purchaseRequestNumber: number })], ...over });

  it('are those with something of theirs still to come, on any of their lines', () => {
    const lines = [
      of('PR-1', { qty: 5, receivedQty: 5 }),
      of('PR-2', { qty: 5, receivedQty: 5 }),
      of('PR-2', { qty: 5, receivedQty: 4 }),
      of('PR-3', { qty: 5 }),
    ];
    expect(closedRequestsToLose({ closedRequests: ['PR-1', 'PR-2'], lines })).toEqual(['PR-2']);
    expect(closedRequestsToLose({ closedRequests: [], lines })).toEqual([]);
  });

  it('keep one that no line names: nothing says that it loses nothing', () => {
    const lines = [of(null, { qty: 5, receivedQty: 5 })];
    expect(closedRequestsToLose({ closedRequests: ['PR-1'], lines })).toEqual(['PR-1']);
  });
});

describe('whether what a press sent was cancelled', () => {
  const sent = [
    { lineId: PAPER.lineId, qty: 3, before: 2 },
    { lineId: PENS.lineId, qty: 1, before: 0 },
  ];
  const record = (paper: number, pens: number) => [
    { lineId: PAPER.lineId, cancelled: paper },
    { lineId: PENS.lineId, cancelled: pens },
    { lineId: DONE.lineId, cancelled: 4 },
  ];

  it('is that every line has lost as much since, at the least', () => {
    expect(remainderHeld(sent, record(5, 1))).toBe(true);
    expect(remainderHeld(sent, record(6, 1))).toBe(true);
    expect(remainderHeld(sent, record(2, 0))).toBe(false);
    expect(remainderHeld(sent, record(4, 1))).toBe(false);
    expect(remainderHeld(sent, record(5, 0))).toBe(false);
    expect(remainderHeld(sent, record(5, 1).slice(0, 1))).toBe(false);
  });
});

describe('the body', () => {
  it('is one the API takes of either document: the version, the reason, and each line it cancels of', () => {
    const body = remainderBody(4, '  لم نعد نحتاجها ', LINES, { [PAPER.lineId]: '2' }, true);
    expect(body).toEqual({
      version: 4,
      reason: 'لم نعد نحتاجها',
      lines: [
        { lineId: PAPER.lineId, qty: 2 },
        { lineId: PENS.lineId, qty: 3 },
      ],
    });
    expect(CancelAdministrationPurchaseOrderRemainderSchema.parse(body)).toEqual(body);
    expect(CancelAdministrationPurchaseRequestRemainderSchema.parse(body)).toEqual(body);
  });

  it('is none while nothing is cancelled, or while any box asks for too much', () => {
    expect(remainderBody(4, 'سبب', LINES, {}, false)).toBeNull();
    const over = { [PAPER.lineId]: '2', [PENS.lineId]: '4' };
    expect(remainderBody(4, 'سبب', LINES, over, false)).toBeNull();
    expect(remainderBody(4, 'سبب', LINES, { ...over, [PENS.lineId]: '3' }, false)).not.toBeNull();
  });
});
