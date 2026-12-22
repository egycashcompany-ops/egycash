// An RFQ's pure rules (P3 plan §4.2, §4.4, §12.1; P3.2's share): what stops its creator, each
// source problem and every one of them at once, the retired items and suppliers, and what the
// record offers a reader at each status.
import {
  ADMINISTRATION_RFQ_STATUSES,
  ErrorCodes,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  creatorRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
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

describe('retired items and suppliers', () => {
  it('names each by its index in the body: 422 REFERENCE_INACTIVE, the lines first', () => {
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
  const offered = (
    status: AdministrationRfqStatus,
    over: Partial<{ holds: boolean; reaches: boolean }> = {},
  ) =>
    rfqActions({
      status,
      holds: () => over.holds ?? true,
      reaches: () => over.reaches ?? true,
    });

  it('a draft offers its edit and its cancel, both under the edit key', () => {
    expect(offered('draft')).toEqual([
      { key: 'edit', permission: 'administrationRfq.edit', enabled: true, reason: null },
      { key: 'cancel', permission: 'administrationRfq.edit', enabled: true, reason: null },
    ]);
  });

  it('a holder whose key does not write to the branch sees both, disabled with outOfReach', () => {
    expect(
      offered('draft', { reaches: false }).map(
        (a) => `${a.key}:${String(a.enabled)}:${a.reason ?? ''}`,
      ),
    ).toEqual(['edit:false:outOfReach', 'cancel:false:outOfReach']);
  });

  it('offers nothing to one without the key, and nothing past a draft in this slice', () => {
    expect(offered('draft', { holds: false })).toEqual([]);
    for (const status of ADMINISTRATION_RFQ_STATUSES.filter((s) => s !== 'draft')) {
      expect(offered(status), status).toEqual([]);
    }
  });
});
