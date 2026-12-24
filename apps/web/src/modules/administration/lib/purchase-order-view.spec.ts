// How the purchase-order screens read an order (P4 plan §6.2, §7.5, §9.4), proven by its rules: the
// pill each status wears, the words of an order without a number, whose cancel asks a reason, when a
// register says the branch; the acts drawn here, on a draft alone, whatever the server lists; what
// each request behind a line still holds, the newest losing first; what is still on order; and what of
// a draft was taken since, over the whole order and by the submission's own two rules.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  PO_COUNTS_AS_ORDERED,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { act } from '../purchase-request-fixtures';
import {
  awardLine,
  awardSource,
  orderDetail,
  orderLine,
  orderSource,
} from '../purchase-order-fixtures';
import {
  PURCHASE_ORDER_STATUS_TONE,
  heldBySource,
  purchaseOrderActs,
  purchaseOrderCancelNeedsReason,
  purchaseOrderUnnumberedKey,
  remainingTotal,
  seesSeveralBranches,
  stillOrdered,
  stillToOrder,
  takenSince,
  type BranchReader,
} from './purchase-order-view';

const V = 'administrationPurchaseOrder.view';
const EDIT = 'administrationPurchaseOrder.edit';
const CANCEL = 'administrationPurchaseOrder.cancel';

describe('words and tones', () => {
  it('give each status its pill: one sent is not the green of one settled, one refused is red', () => {
    expect(PURCHASE_ORDER_STATUS_TONE).toEqual({
      draft: 'neutral',
      pendingApproval: 'warning',
      approved: 'success',
      issued: 'info',
      closed: 'neutral',
      rejected: 'danger',
      cancelled: 'neutral',
    } satisfies Record<AdministrationPurchaseOrderStatus, string>);
  });

  it('call an order without a number a draft while it is one, and «بلا رقم» once it ended', () => {
    expect(purchaseOrderUnnumberedKey('draft')).toBe('administration.purchaseOrders.unnumbered');
    expect(purchaseOrderUnnumberedKey('cancelled')).toBe('administration.purchaseOrders.noNumber');
  });

  it('ask a reason of an order that took a number, whatever its status is now', () => {
    expect(purchaseOrderCancelNeedsReason({ number: null })).toBe(false);
    expect(purchaseOrderCancelNeedsReason({ number: 'PO-2026-000007' })).toBe(true);
  });
});

describe('the branch of a row', () => {
  const reader = (
    scope: string | null,
    branchId: string | null = null,
    branchIds: string[] = [],
  ): BranchReader =>
    ({
      permissions: scope === null ? {} : { [V]: scope },
      branchId,
      branchIds,
    }) as unknown as BranchReader;

  it('is said to who reads the company’s, until they choose one in the top bar', () => {
    expect(seesSeveralBranches(reader('organization'), null)).toBe(true);
    expect(seesSeveralBranches(reader('organization', 'b-1', ['b-2']), null)).toBe(true);
    expect(seesSeveralBranches(reader('organization'), 'b-1')).toBe(false);
  });

  it('is said to who holds more than one of their own, and to nobody else', () => {
    expect(seesSeveralBranches(reader('branch', 'b-1', ['b-1']), null)).toBe(false);
    expect(seesSeveralBranches(reader('branch', 'b-1', ['b-2']), null)).toBe(true);
    expect(seesSeveralBranches(reader('branch', null, ['b-1', 'b-2']), null)).toBe(true);
    // One of theirs chosen narrows the answer; a branch that is not theirs does not.
    expect(seesSeveralBranches(reader('branch', 'b-1', ['b-2']), 'b-2')).toBe(false);
    expect(seesSeveralBranches(reader('branch', 'b-1', ['b-2']), 'b-9')).toBe(true);
    expect(seesSeveralBranches(reader(null), null)).toBe(false);
    for (const nobody of [null, undefined]) {
      expect(seesSeveralBranches(nobody, null)).toBe(false);
    }
  });
});

describe('the acts drawn on a record', () => {
  const listed = [
    act('edit', EDIT),
    act('submit', EDIT),
    act('cancel', CANCEL, 'outOfReach'),
    act('cancelRemainder', CANCEL),
  ];

  it('are a draft’s edit, its submission and its cancel, as the server listed them, a reason with it', () => {
    expect(purchaseOrderActs({ status: 'draft', availableActions: listed })).toEqual(
      listed.slice(0, 3),
    );
    expect(purchaseOrderActs({ status: 'draft', availableActions: listed.slice(3) })).toEqual([]);
  });

  it('are none from the submission on, though the server lists a cancel there too', () => {
    const later = ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => status !== 'draft');
    expect(later).toHaveLength(6);
    for (const status of later) {
      expect(purchaseOrderActs({ status, availableActions: listed }), status).toEqual([]);
    }
  });
});

describe('whether a supplier has something left to order', () => {
  it('is whether any line the award gave it has', () => {
    const none = { ...awardLine(), orderableQty: 0 };
    expect(stillToOrder({ lines: [none, awardLine()] })).toBe(true);
    expect(stillToOrder({ lines: [none] })).toBe(false);
    expect(stillToOrder({ lines: [] })).toBe(false);
  });
});

describe('what an order holds', () => {
  const three = [
    orderSource({ prLineId: 'a-1', qty: 4 }),
    orderSource({ prLineId: 'a-2', qty: 3 }),
    orderSource({ prLineId: 'a-3', qty: 5 }),
  ];

  it('is given back by the newest request first, each to its last piece before the one before it', () => {
    for (const [cancelledQty, held] of [
      [0, [4, 3, 5]],
      [2, [4, 3, 3]],
      [5, [4, 3, 0]],
      [6, [4, 2, 0]],
      [12, [0, 0, 0]],
    ] as const) {
      expect(heldBySource({ sources: three, cancelledQty }), String(cancelledQty)).toEqual(held);
    }
    // The record's own list is not turned round.
    expect(three.map(({ prLineId }) => prLineId)).toEqual(['a-1', 'a-2', 'a-3']);
  });

  it('is nothing before its submission and after it ends, by the contracts’ own set', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      expect(stillOrdered({ status }), status).toBe(PO_COUNTS_AS_ORDERED[status]);
    }
    expect(stillOrdered({ status: 'draft' })).toBe(false);
    expect(stillOrdered({ status: 'cancelled' })).toBe(false);
  });

  it('comes to the approved net total less what was cancelled, to the piaster', () => {
    expect(remainingTotal(orderDetail({ netTotal: 1250, cancelledTotal: 0 }))).toBe(1250);
    // Not the 0.19999999999999998 the two make as they stand.
    expect(remainingTotal(orderDetail({ netTotal: 0.3, cancelledTotal: 0.1 }))).toBe(0.2);
  });
});

describe('what of a draft was taken since', () => {
  const taken = (...args: Parameters<typeof takenSince>): unknown[][] => {
    const { offers, sources } = takenSince(...args);
    return [[...offers], [...sources]];
  };

  it('is nothing while the offer and the request have exactly enough', () => {
    expect(taken([orderLine()], [awardLine()])).toEqual([[], []]);
    expect(taken([orderLine()], [])).toEqual([[], []]);
  });

  it('says what the live orders left of an offer, never less than none', () => {
    expect(taken([orderLine()], [awardLine({ orderedQty: 4 })])).toEqual([[['ql-1', 6]], []]);
    expect(taken([orderLine()], [awardLine({ orderedQty: 13 })])).toEqual([[['ql-1', 0]], []]);
  });

  it('says what is still to buy of a request, the others of its line left alone', () => {
    const line = orderLine({
      sources: [orderSource({ qty: 6 }), orderSource({ prLineId: 'a-2', qty: 4 })],
    });
    const offer = awardLine({
      sources: [awardSource({ openQty: 6 }), awardSource({ prLineId: 'a-2', openQty: 1 })],
    });
    expect(taken([line], [offer])).toEqual([[], [['a-2', 1]]]);
  });

  it('sums the whole order: one offer split between two warehouses is one asking', () => {
    const half = (lineId: string) =>
      orderLine({ lineId, qty: 5, sources: [orderSource({ qty: 5 })] });
    const both = [half('l-1'), half('l-2')];
    expect(taken(both, [awardLine()])).toEqual([[], []]);
    expect(
      taken(both, [awardLine({ orderedQty: 1, sources: [awardSource({ openQty: 9 })] })]),
    ).toEqual([[['ql-1', 9]], [['a-1', 9]]]);
    // An offer or a request this draft takes nothing of is not marked, however little is left of it.
    expect(
      taken(both, [
        awardLine(),
        awardLine({ quotationLineId: 'ql-9', orderedQty: 10, sources: [] }),
      ]),
    ).toEqual([[], []]);
  });
});
