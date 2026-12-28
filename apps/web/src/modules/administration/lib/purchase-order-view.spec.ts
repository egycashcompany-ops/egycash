// How the purchase-order screens read an order (P4 plan §6.2, §7.5, §9.4), proven by its rules: the
// pill each status wears, the words of an order without a number, whose cancel asks a reason, when a
// list says the branch and how long an order has waited; the acts drawn here, as the server listed
// them, and which of them stand in the approval panel; which act ends an order, and so how a held act is
// worded (P5.W5b); what the issue warns of the paper, and when the signed copy has a card (P4.W4); which
// orders say what has arrived of them, and which are late (P5.W5a); which decision or return on the record
// is this reader's; what each request behind a line still holds, the newest losing first; what the order
// comes to after a part of it was cancelled; and what of a draft was taken since, over the whole order and
// by the submission's own two rules.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_PURCHASE_ORDER_ACTIONS,
  ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS,
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  PO_COUNTS_AS_ORDERED,
  PO_TAKES_SIGNED_COPY,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { act, pendingTrail } from '../purchase-request-fixtures';
import {
  awardLine,
  awardSource,
  orderDetail,
  orderLine,
  orderSource,
} from '../purchase-order-fixtures';
import { signedCopy } from '../rfq-fixtures';
import {
  PURCHASE_ORDER_RECORD_ACTS,
  PURCHASE_ORDER_STATUS_TONE,
  decidedByReader,
  endingActOf,
  heldBySource,
  holdsOrgWide,
  issueWarning,
  narrowingBranch,
  purchaseOrderActs,
  purchaseOrderCancelNeedsReason,
  purchaseOrderIsLate,
  purchaseOrderReasonKey,
  purchaseOrderSupplyKey,
  purchaseOrderUnnumberedKey,
  remainingTotal,
  returnedByReaderSince,
  seesSeveralBranches,
  showsSignedCopy,
  showsSupply,
  stillOrdered,
  stillToOrder,
  takenSince,
  waitedDays,
  type BranchReader,
} from './purchase-order-view';

const V = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';
const EDIT = 'administrationPurchaseOrder.edit';
const PRINT = 'administrationPurchaseOrder.print';
const ISSUE = 'administrationPurchaseOrder.issue';
/** One key for the cancel, the short-close and the cancel of a part. */
const CLOSE = 'administrationPurchaseOrder.close';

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

  it('is asked of a key held for the whole company, and of no narrower one (P5.W6b)', () => {
    expect(holdsOrgWide(reader('organization', 'b-1', ['b-2']), V)).toBe(true);
    for (const narrower of [reader('branch', 'b-1', ['b-1', 'b-2']), reader(null), null, undefined])
      expect(holdsOrgWide(narrower, V)).toBe(false);
    expect(holdsOrgWide(reader('organization'), APPROVE)).toBe(false);
  });

  it('is the one of the top bar alone where that narrows what is read, as the server folds it in (P5.W6b)', () => {
    expect(narrowingBranch(reader('organization'), 'b-9', V)).toBe('b-9');
    expect(narrowingBranch(reader('branch', 'b-1', ['b-2']), 'b-2', V)).toBe('b-2');
    expect(narrowingBranch(reader('branch', 'b-1'), 'b-1', V)).toBe('b-1');
    // One that another reader of the same computer left there is not theirs, by the key that is asked of.
    expect(narrowingBranch(reader('branch', 'b-1', ['b-1']), 'b-9', V)).toBeNull();
    expect(narrowingBranch(reader('organization', 'b-1'), 'b-9', APPROVE)).toBeNull();
    for (const nobody of [null, undefined]) expect(narrowingBranch(nobody, 'b-1', V)).toBeNull();
    expect(narrowingBranch(reader('organization'), null, V)).toBeNull();
  });

  it('is judged by the key its list is read under: whoever approves the company’s orders may read none', () => {
    const approver = {
      permissions: { [APPROVE]: 'organization' },
      branchId: 'b-1',
      branchIds: ['b-1'],
    } as unknown as BranchReader;
    expect(seesSeveralBranches(approver, null, APPROVE)).toBe(true);
    expect(seesSeveralBranches(approver, 'b-1', APPROVE)).toBe(false);
    expect(seesSeveralBranches(approver, null)).toBe(false);
    expect(seesSeveralBranches(reader('organization', 'b-1'), null, APPROVE)).toBe(false);
  });

  it('is judged so of a stock adjustment too, by its own two keys (P5.W1b)', () => {
    const [view, approve] = [
      'administrationStockAdjustment.view',
      'administrationStockAdjustment.approve',
    ];
    const keeper = {
      permissions: { [view]: 'branch', [approve]: 'organization' },
      branchId: 'b-1',
      branchIds: ['b-1'],
    } as unknown as BranchReader;
    expect(seesSeveralBranches(keeper, null, view)).toBe(false);
    expect(seesSeveralBranches(keeper, null, approve)).toBe(true);
    // Whoever reads the company's orders reads one branch's adjustments all the same.
    expect(seesSeveralBranches(reader('organization', 'b-1'), null, view)).toBe(false);
  });
});

describe('how long an order has waited', () => {
  // Cairo's clock is two hours ahead of UTC in December.
  it('is counted in Cairo’s days, never in hours', () => {
    const now = new Date('2026-12-20T09:00:00.000Z');
    expect(waitedDays('2026-12-20T00:10:00.000Z', now)).toBe(0);
    // Half past eleven last night.
    expect(waitedDays('2026-12-19T21:30:00.000Z', now)).toBe(1);
    // Half past midnight in Cairo, while it is still yesterday by UTC.
    expect(waitedDays('2026-12-19T22:30:00.000Z', now)).toBe(0);
    // Thirty-seven hours over one midnight are a day, not two.
    expect(waitedDays('2026-12-18T22:30:00.000Z', new Date('2026-12-20T11:30:00.000Z'))).toBe(1);
    expect(waitedDays('2026-12-10T09:00:00.000Z', now)).toBe(10);
  });

  it('is nothing for a clock behind the server’s', () => {
    expect(waitedDays('2026-12-21T09:00:00.000Z', new Date('2026-12-20T09:00:00.000Z'))).toBe(0);
  });
});

describe('what has arrived of an order (P5.W5a)', () => {
  it('is said once it was sent, and after it closed, and of no other', () => {
    expect(
      ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => showsSupply({ status })),
    ).toEqual(['issued', 'closed']);
  });

  it('goes by the server’s own word, and by none where a row carries none', () => {
    for (const receiptStatus of ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES) {
      for (const status of ['issued', 'closed'] as const) {
        expect(purchaseOrderSupplyKey({ status, receiptStatus })).toBe(
          `administration.purchaseOrders.receiptStatus.${receiptStatus}`,
        );
      }
      // The server keeps one on an order that was never sent too.
      for (const status of ['draft', 'approved', 'cancelled'] as const) {
        expect(purchaseOrderSupplyKey({ status, receiptStatus }), status).toBeNull();
      }
    }
    // An RFQ's orders.
    expect(purchaseOrderSupplyKey({ status: 'issued' })).toBeNull();
  });
});

describe('an order that is late (P5.W5a)', () => {
  const due = (
    expectedDeliveryAt: string | null,
    now: string,
    status: AdministrationPurchaseOrderStatus = 'issued',
  ): boolean => purchaseOrderIsLate({ status, expectedDeliveryAt }, new Date(now));

  it('is so from the day after its delivery day, by the calendar in Cairo', () => {
    expect(due('2027-01-10', '2027-01-09T12:00:00.000Z')).toBe(false);
    // The day itself, to its last minute there.
    expect(due('2027-01-10', '2027-01-10T12:00:00.000Z')).toBe(false);
    expect(due('2027-01-10', '2027-01-10T21:59:00.000Z')).toBe(false);
    // Half past midnight in Cairo, while it is still the day itself by UTC.
    expect(due('2027-01-10', '2027-01-10T22:30:00.000Z')).toBe(true);
    expect(due('2027-01-10', '2027-01-11T12:00:00.000Z')).toBe(true);
  });

  it('is never one that names no day, nor one that is not on its way', () => {
    expect(due(null, '2027-01-11T12:00:00.000Z')).toBe(false);
    expect(
      ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) =>
        due('2027-01-10', '2027-01-11T12:00:00.000Z', status),
      ),
    ).toEqual(['issued']);
  });
});

describe('the acts drawn on a record', () => {
  const listed = [
    act('edit', EDIT),
    act('submit', EDIT),
    act('decide', APPROVE),
    act('return', APPROVE, 'separationOfDuties'),
    act('print', PRINT),
    act('issue', ISSUE, 'outOfReach'),
    act('cancel', CLOSE, 'outOfReach'),
    act('close', CLOSE, 'draftReceipt'),
    act('cancelRemainder', CLOSE),
  ];
  const acts = (approvalTrail: ReturnType<typeof pendingTrail> | null, availableActions = listed) =>
    purchaseOrderActs({ approvalTrail, availableActions });

  it('are those the server listed, in its order, each with its reason, and no other', () => {
    expect(acts(null)).toEqual({ header: listed, panel: [] });
    expect(acts(null, [...listed].reverse())).toEqual({ header: listed, panel: [] });
    expect(acts(null, [])).toEqual({ header: [], panel: [] });
    // The server's order is the contracts'.
    const drawn: readonly string[] = PURCHASE_ORDER_RECORD_ACTS;
    expect(ADMINISTRATION_PURCHASE_ORDER_ACTIONS.filter((key) => drawn.includes(key))).toEqual(
      drawn,
    );
    // The signed copy's act is drawn by its own card, and one the module does not know by nothing.
    const later = ['signedCopy', 'attachSignedCopy', 'removeSignedCopy', 'withdraw'];
    expect(
      acts(
        null,
        later.map((key) => act(key, CLOSE)),
      ),
    ).toEqual({ header: [], panel: [] });
  });

  it('stand in the approval panel for the decision and the return, while it offers them', () => {
    const [edit, submit, decide, back, print, issue, cancel, close, part] = listed;
    for (const trail of [
      pendingTrail(),
      pendingTrail({ viewerMayDecide: false, viewerMayOverride: true }),
    ]) {
      expect(acts(trail)).toEqual({
        header: [edit, submit, print, issue, cancel, close, part],
        panel: [decide, back],
      });
    }
    // The panel draws nothing for a reader it takes no decision from: the header says why.
    expect(acts(pendingTrail({ viewerMayDecide: false }))).toEqual({ header: listed, panel: [] });
  });
});

describe('the act that ends an order (P5.W5b)', () => {
  const REASONS = 'administration.purchaseOrders.reasons';
  const listing = (...availableActions: ReturnType<typeof act>[]) => ({ availableActions });

  it('is its short-close where the record lists it, held or not, and else its cancel', () => {
    expect(endingActOf(listing(act('close', CLOSE)))).toBe('close');
    for (const reason of ['draftReceipt', 'outOfReach']) {
      expect(endingActOf(listing(act('close', CLOSE, reason))), reason).toBe('close');
    }
    expect(endingActOf(listing(act('cancel', CLOSE)))).toBe('cancel');
    // One that lists neither is worded as it always was.
    expect(endingActOf(listing())).toBe('cancel');
  });

  it('goes by the acts alone: a receipt that accepted nothing leaves nothing received, and takes the cancel', () => {
    const refusedWhole = orderDetail({
      lines: [orderLine({ receivedQty: 0 })],
      availableActions: [act('close', CLOSE), act('cancelRemainder', CLOSE)],
    });
    expect(endingActOf(refusedWhole)).toBe('close');
    const partly = orderDetail({
      lines: [orderLine({ receivedQty: 4 })],
      availableActions: [act('cancel', CLOSE)],
    });
    expect(endingActOf(partly)).toBe('cancel');
  });

  it('is the one that a cancel of a part held for one unit points to, and changes no other reason', () => {
    const cancelled = listing(act('cancel', CLOSE), act('cancelRemainder', CLOSE, 'nothingLeft'));
    const ended = listing(
      act('close', CLOSE, 'draftReceipt'),
      act('cancelRemainder', CLOSE, 'nothingLeft'),
    );
    expect(purchaseOrderReasonKey(cancelled, 'nothingLeft')).toBe(`${REASONS}.nothingLeft`);
    expect(purchaseOrderReasonKey(ended, 'nothingLeft')).toBe(`${REASONS}.nothingLeftClose`);
    for (const reason of ADMINISTRATION_PURCHASE_ORDER_ACTION_REASONS) {
      if (reason === 'nothingLeft') continue;
      for (const order of [cancelled, ended]) {
        expect(purchaseOrderReasonKey(order, reason)).toBe(`${REASONS}.${reason}`);
      }
    }
  });
});

describe('the issue’s warning of the paper handed over (P4.W4)', () => {
  const of = (
    printCount: number,
    lastPrintedAt: string | null = null,
    remainderCancelledAt: string | null = null,
  ) => issueWarning({ printCount, lastPrintedAt, remainderCancelledAt });
  const PRINTED = '2026-12-20T09:00:00.000Z';

  it('is that none was printed since the approval, whatever was cancelled since', () => {
    expect(of(0)).toBe('notPrinted');
    expect(of(0, null, '2026-12-21T09:00:00.000Z')).toBe('notPrinted');
  });

  it('is that the last one was printed before a part was cancelled, and nothing once it is printed again', () => {
    expect(of(1, PRINTED)).toBeNull();
    // A second later, then a second earlier: the paper says what was cut only in the second.
    expect(of(1, PRINTED, '2026-12-20T09:00:01.000Z')).toBe('printedBeforeCut');
    expect(of(2, PRINTED, '2026-12-20T08:59:59.000Z')).toBeNull();
    expect(of(2, PRINTED, PRINTED)).toBeNull();
    // A count with no day of its own says nothing of what came first.
    expect(of(1, null, '2026-12-21T09:00:00.000Z')).toBeNull();
  });
});

describe('the card of the supplier’s signed copy (P4.W4)', () => {
  it('stands while the order takes one, filed or not, and after that for the one it kept', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      expect(showsSignedCopy({ status, signedCopy: null }), status).toBe(
        PO_TAKES_SIGNED_COPY[status],
      );
      expect(showsSignedCopy({ status, signedCopy: signedCopy() }), status).toBe(true);
    }
    // "Not uploaded yet" is true of an issued order, and never of one cancelled with none.
    expect(showsSignedCopy({ status: 'issued', signedCopy: null })).toBe(true);
    expect(showsSignedCopy({ status: 'cancelled', signedCopy: null })).toBe(false);
  });
});

describe('an act no answer came to', () => {
  const step = (id: string | null) => {
    const trail = pendingTrail();
    const [first, ...rest] = trail.steps;
    if (first === undefined) throw new Error('the fixture has no step');
    return {
      ...trail,
      steps: [...rest, { ...first, decidedBy: id === null ? null : { id, name: 'سارة نبيل' } }],
    };
  };

  it('is this reader’s decision once a step of the round is in their name', () => {
    expect(decidedByReader({ approvalTrail: step('u-1') }, 'u-1')).toBe(true);
    expect(decidedByReader({ approvalTrail: step('u-2') }, 'u-1')).toBe(false);
    expect(decidedByReader({ approvalTrail: step(null) }, 'u-1')).toBe(false);
    expect(decidedByReader({ approvalTrail: null }, 'u-1')).toBe(false);
    expect(decidedByReader({ approvalTrail: step(null) }, undefined)).toBe(false);
  });

  it('is this reader’s return once the order came back in their name since the press', () => {
    const at = (returnedAt: string | null, returnedByUserId: string | null) => ({
      returnedAt,
      returnedByUserId,
    });
    const before = at(null, null);
    const now = at('2026-12-20T09:00:00.000Z', 'u-1');
    expect(returnedByReaderSince(now, before, 'u-1')).toBe(true);
    expect(returnedByReaderSince(now, before, 'u-2')).toBe(false);
    // The one that stood when they pressed is an older round's.
    expect(returnedByReaderSince(now, now, 'u-1')).toBe(false);
    expect(returnedByReaderSince(now, at('2026-12-19T09:00:00.000Z', 'u-1'), 'u-1')).toBe(true);
    expect(returnedByReaderSince(before, now, undefined)).toBe(false);
    expect(returnedByReaderSince(at('2026-12-20T09:00:00.000Z', null), before, undefined)).toBe(
      false,
    );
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
