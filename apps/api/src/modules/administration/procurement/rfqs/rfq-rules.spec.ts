// An RFQ's pure rules (P3 plan §4.2, §4.4, §12.1): what stops its creator, each source problem and
// every one of them at once, the retired items and suppliers (P3.2); what an issue, a close, a
// cancel and a print are refused for, one case per code and every failed rule at once (P3.3); and
// what the record offers a reader at each status.
import {
  ADMINISTRATION_RFQ_STATUSES,
  ErrorCodes,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  biddingDue,
  cancelReasonRefusal,
  closeRefusal,
  creatorRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
  issueRefusal,
  printRefusal,
  rfqActions,
  sourcesRefusal,
  type SourceFacts,
} from './rfq-rules';

const ITEM = '64a0000000000000000000c1';
const OTHER_ITEM = '64a0000000000000000000c2';

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };

describe('who may draft an RFQ (P3 plan §4.2)', () => {
  it.each(['noEmployee', 'unplaced', 'placementMismatch'] as const)(
    '%s: 422 TRANSITION_BLOCKED on the requester, as a purchase request answers',
    (problem) => {
      expect(answer(creatorRefusal(problem))).toEqual({
        code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        status: 422,
        details: [`requester:${problem}`],
      });
    },
  );

  it('an employee who has left: 422 ADMINISTRATION_EMPLOYEE_EXITED, requester · exited', () => {
    expect(answer(creatorRefusal('exited'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      status: 422,
      details: ['requester:exited'],
    });
  });
});

describe('the sources of a line (P3 plan §4.4)', () => {
  let named = 0;
  const source = (
    over: Partial<{
      key: string;
      qty: number;
      itemId: string;
      left: number;
      buyable: boolean;
    }> = {},
  ): SourceFacts => {
    named += 1;
    return {
      key: over.key ?? `request:line-${String(named)}`,
      qty: over.qty ?? 1,
      found: {
        number: 'PR-2026-000001',
        itemId: over.itemId ?? ITEM,
        unitId: '64a0000000000000000000d1',
        sourceableQty: over.left ?? 5,
        sourceable: over.buyable ?? true,
      },
    };
  };
  const missing = (key = 'request:nowhere'): SourceFacts => ({ key, qty: 1, found: null });
  const refused = (lines: SourceFacts[][]) => answer(sourcesRefusal(lines))?.details ?? null;

  it('takes lines still to buy, up to all that is left of each, one item to a line', () => {
    expect(sourcesRefusal([])).toBeNull();
    expect(
      sourcesRefusal([
        [source({ qty: 5, left: 5 }), source({ qty: 1 })],
        [source({ itemId: OTHER_ITEM })],
      ]),
    ).toBeNull();
  });

  it('notSourceable: a line the caller does not reach, or one no longer to buy', () => {
    expect(answer(sourcesRefusal([[missing()]]))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['lines.0.sources.0:notSourceable'],
    });
    // Nothing is left of it, so its quantity is not a second problem.
    expect(refused([[source({ buyable: false, qty: 9, left: 0 })]])).toEqual([
      'lines.0.sources.0:notSourceable',
    ]);
  });

  it('qtyTooLarge: more than is still to buy, on the quantity', () => {
    expect(refused([[source({ qty: 6, left: 5 })]])).toEqual(['lines.0.sources.0.qty:qtyTooLarge']);
  });

  it('duplicateSource: one line cited twice, in one RFQ line or in two, named at its second place', () => {
    expect(refused([[source({ key: 'a' }), source({ key: 'a' })]])).toEqual([
      'lines.0.sources.1:duplicateSource',
    ]);
    expect(refused([[source({ key: 'a' })], [source(), source({ key: 'a' })]])).toEqual([
      'lines.1.sources.1:duplicateSource',
    ]);
  });

  it('mixedItems: two items in one RFQ line, on its sources; a source not found has no item to mix', () => {
    expect(refused([[source(), source({ itemId: OTHER_ITEM })]])).toEqual([
      'lines.0.sources:mixedItems',
    ]);
    expect(refused([[source(), missing()]])).toEqual(['lines.0.sources.1:notSourceable']);
  });

  it('reports every failed rule at once, by line and source', () => {
    expect(
      refused([
        [source({ key: 'a', qty: 9 }), source({ itemId: OTHER_ITEM })],
        [missing('b'), source({ key: 'a' })],
      ]),
    ).toEqual([
      'lines.0.sources.0.qty:qtyTooLarge',
      'lines.0.sources:mixedItems',
      'lines.1.sources.0:notSourceable',
      'lines.1.sources.1:duplicateSource',
    ]);
  });
});

describe('what an issue is refused for (P3 plan §4.4)', () => {
  const NOW = new Date('2026-12-22T10:00:00.000Z');
  const LATER = new Date('2026-12-22T10:00:00.001Z');
  const cited = (over: Partial<SourceFacts> = {}): SourceFacts => ({
    key: 'request:line',
    qty: 2,
    found: {
      number: 'PR-2026-000001',
      itemId: ITEM,
      unitId: '64a0000000000000000000d1',
      sourceableQty: 5,
      sourceable: true,
    },
    ...over,
  });
  const complete = {
    lines: [[cited()]],
    supplierCount: 1,
    subject: 'ورق تصوير',
    responseDueAt: LATER,
  };
  const refused = (over: Partial<Parameters<typeof issueRefusal>[0]>) =>
    answer(issueRefusal({ ...complete, ...over }, NOW));

  it('a complete draft, its lines still to buy and its response time a moment away, is issued', () => {
    expect(issueRefusal(complete, NOW)).toBeNull();
  });

  it.each<[string, Partial<Parameters<typeof issueRefusal>[0]>, string]>([
    ['no line', { lines: [] }, 'lines:noLines'],
    ['no supplier', { supplierCount: 0 }, 'supplierIds:noSuppliers'],
    ['no subject', { subject: null }, 'subject:missing'],
    ['no response time', { responseDueAt: null }, 'responseDueAt:missing'],
    // The instant itself is not to come: an offer would already be late.
    ['a response time that is now', { responseDueAt: NOW }, 'responseDueAt:notFuture'],
    [
      'a line no longer to buy',
      { lines: [[cited({ found: null })]] },
      'lines.0.sources.0:notSourceable',
    ],
    [
      'more than is still to buy',
      { lines: [[cited({ qty: 6 })]] },
      'lines.0.sources.0.qty:qtyTooLarge',
    ],
  ])('%s: 422 TRANSITION_BLOCKED, %s → %s', (_name, over, detail) => {
    expect(refused(over)).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: [detail],
    });
  });

  it('says every one of them at once, what the draft lacks first', () => {
    expect(
      refused({
        lines: [[cited()], [cited({ key: 'request:gone', found: null })]],
        supplierCount: 0,
        subject: null,
        responseDueAt: new Date('2026-12-21T10:00:00.000Z'),
      })?.details,
    ).toEqual([
      'supplierIds:noSuppliers',
      'subject:missing',
      'responseDueAt:notFuture',
      'lines.1.sources.0:notSourceable',
    ]);
    expect(
      refused({ lines: [], supplierCount: 0, subject: null, responseDueAt: null })?.details,
    ).toEqual([
      'lines:noLines',
      'supplierIds:noSuppliers',
      'subject:missing',
      'responseDueAt:missing',
    ]);
  });
});

describe('when bidding may close (RF3)', () => {
  const responseDueAt = new Date('2026-12-22T10:00:00.000Z');
  const before = new Date('2026-12-22T09:59:59.999Z');

  it('from the response time itself, and not a moment before it: responseDueAt · notReached', () => {
    expect(closeRefusal({ responseDueAt }, responseDueAt)).toBeNull();
    expect(answer(closeRefusal({ responseDueAt }, before))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['responseDueAt:notReached'],
    });
    expect([
      biddingDue({ responseDueAt }, responseDueAt),
      biddingDue({ responseDueAt }, before),
    ]).toEqual([true, false]);
    expect(biddingDue({ responseDueAt: null }, responseDueAt)).toBe(false);
  });
});

describe('when a cancel needs its reason (RF5 to RF7)', () => {
  it.each<[AdministrationRfqStatus, boolean]>([
    ['draft', false],
    ['issued', true],
    ['evaluating', true],
  ])('%s: %s', (status, needed) => {
    expect(cancelReasonRefusal(status, 'ألغي الاحتياج')).toBeNull();
    expect(answer(cancelReasonRefusal(status, undefined))).toEqual(
      needed
        ? {
            code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
            status: 422,
            details: ['reason:required'],
          }
        : null,
    );
  });
});

describe('a paper that does not print', () => {
  it.each([
    ['notAvailable', 'kind:notAvailable'],
    ['notInvited', 'supplierId:notInvited'],
  ] as const)('%s: 422 TRANSITION_BLOCKED, %s', (code, detail) => {
    expect(answer(printRefusal(code))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: [detail],
    });
  });
});

describe('retired items and suppliers', () => {
  it('names each by its index in its list: 422 REFERENCE_INACTIVE, the lines first', () => {
    expect(inactiveReferencesRefusal({ lines: [], suppliers: [] })).toBeNull();
    expect(answer(inactiveReferencesRefusal({ lines: [1], suppliers: [0, 2] }))).toEqual({
      code: ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      status: 422,
      details: ['lines.1.itemId:inactive', 'supplierIds.0:inactive', 'supplierIds.2:inactive'],
    });
  });
});

describe('a status that does not allow the act', () => {
  it('422 INVALID_TRANSITION, status · the status', () => {
    expect(answer(invalidTransition('cancelled'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      status: 422,
      details: ['status:cancelled'],
    });
  });
});

describe('what the record offers its reader (P3 plan §4.4)', () => {
  const EDIT = 'administrationRfq.edit';
  const CREATE = 'administrationRfq.create';
  const offered = (
    status: AdministrationRfqStatus,
    over: Partial<{ due: boolean; holds: string[]; reaches: string[] }> = {},
  ) =>
    rfqActions({
      status,
      due: over.due ?? true,
      holds: (key) => (over.holds ?? [EDIT, CREATE]).includes(key),
      reaches: (key) => (over.reaches ?? [EDIT, CREATE]).includes(key),
    });
  const said = (...args: Parameters<typeof offered>): string[] =>
    offered(...args).map((a) => `${a.key}:${a.enabled ? 'on' : (a.reason ?? '')}`);

  it('a draft offers its edit, its issue under the create key, and its cancel', () => {
    expect(offered('draft')).toEqual([
      { key: 'edit', permission: EDIT, enabled: true, reason: null },
      { key: 'issue', permission: CREATE, enabled: true, reason: null },
      { key: 'cancel', permission: EDIT, enabled: true, reason: null },
    ]);
  });

  it('an issued RFQ offers a quotation’s recording until bidding closes, its close, disabled with beforeDue until the response time, and its cancel', () => {
    expect(said('issued', { due: false })).toEqual([
      'recordQuotation:on',
      'closeBidding:beforeDue',
      'cancel:on',
    ]);
    // A late quotation is recorded all the same: the close is what ends the bidding, not the clock.
    expect(said('issued')).toEqual(['recordQuotation:on', 'closeBidding:on', 'cancel:on']);
    expect(said('evaluating')).toEqual(['cancel:on']);
  });

  it('a holder whose key does not write to the branch sees each act disabled with outOfReach', () => {
    expect(said('draft', { reaches: [] })).toEqual([
      'edit:outOfReach',
      'issue:outOfReach',
      'cancel:outOfReach',
    ]);
    // Each act asks its own key; the reach is said before the clock.
    expect(said('draft', { reaches: [CREATE] })).toEqual([
      'edit:outOfReach',
      'issue:on',
      'cancel:outOfReach',
    ]);
    expect(said('issued', { due: false, reaches: [] })).toEqual([
      'recordQuotation:outOfReach',
      'closeBidding:outOfReach',
      'cancel:outOfReach',
    ]);
  });

  it('offers each act to a holder of its key alone, and nothing of an RFQ that ended', () => {
    expect(said('draft', { holds: [] })).toEqual([]);
    expect(said('draft', { holds: [CREATE] })).toEqual(['issue:on']);
    expect(said('draft', { holds: [EDIT] })).toEqual(['edit:on', 'cancel:on']);
    const ended: AdministrationRfqStatus[] = ['awarded', 'cancelled'];
    expect(ADMINISTRATION_RFQ_STATUSES).toEqual(expect.arrayContaining(ended));
    for (const status of ended) expect(offered(status), status).toEqual([]);
  });
});
