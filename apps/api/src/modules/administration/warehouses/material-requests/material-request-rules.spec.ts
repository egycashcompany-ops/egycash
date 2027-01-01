// A material request's pure rules (P6 plan §4.2, §4.4): the store it may ask, what its lines may name, who
// may end it, over its own table, and what its record offers each reader, a held-back act in the words its
// own route would answer. No database and no clock.
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ErrorCodes,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  cancelAuthorityRefusal,
  cancelRuleRefusal,
  draftLinesRefusal,
  invalidTransition,
  materialRequestActions,
  otherBranchRefusal,
  type ActionFacts,
} from './material-request-rules';

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };
const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;

it('an act its status does not define is 422, its status named', () => {
  expect(answer(invalidTransition('closed'))).toEqual({
    code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
    status: 422,
    details: ['status:closed'],
  });
});

describe('the store it asks', () => {
  it('is of the request’s own branch, an id given as either type', () => {
    expect(otherBranchRefusal({ branchId: 'b1' }, 'b1')).toBeNull();
    expect(otherBranchRefusal({ branchId: { toString: () => 'b1' } }, 'b1')).toBeNull();
    expect(answer(otherBranchRefusal({ branchId: 'b2' }, 'b1'))).toEqual({
      code: BLOCKED,
      status: 422,
      details: ['warehouseId:otherBranch'],
    });
  });
});

describe('the lines a draft sends', () => {
  const STORED = new Set(['a', 'b']);

  it('pass when each keeps a line of this draft once, or is new, and a store keeps its item', () => {
    expect(draftLinesRefusal([], STORED)).toBeNull();
    expect(
      draftLinesRefusal(
        [
          { lineId: 'a', stockTracked: true },
          { stockTracked: true },
          { lineId: undefined, stockTracked: true },
          { lineId: 'b', stockTracked: true },
        ],
        STORED,
      ),
    ).toBeNull();
  });

  it('are refused together, every failed rule at the line it is of', () => {
    expect(
      answer(
        draftLinesRefusal(
          [
            { lineId: 'a', stockTracked: false },
            { lineId: 'x', stockTracked: true },
            { lineId: 'a', stockTracked: true },
            { stockTracked: false },
          ],
          STORED,
        ),
      ),
    ).toEqual({
      code: BLOCKED,
      status: 422,
      details: [
        'lines.0.itemId:notStocked',
        'lines.1.lineId:unknownLine',
        'lines.2.lineId:duplicateLine',
        'lines.3.itemId:notStocked',
      ],
    });
  });

  it('of a create keep no line at all', () => {
    expect(
      answer(draftLinesRefusal([{ lineId: 'a', stockTracked: true }], new Set()))?.details,
    ).toEqual(['lines.0.lineId:unknownLine']);
  });
});

describe('who may end it, over its own table', () => {
  const sent = {
    authority: 'cancel' as const,
    number: 'MR-2027-000001' as string | null,
    approvalSteps: [] as unknown[],
    reason: undefined as string | undefined,
  };

  it('the key’s holder from draft, from what waits and from approved; its requester not once approved', () => {
    const allowed = (authority: 'cancel' | 'withdrawal') =>
      ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter(
        (status) => cancelAuthorityRefusal(status, authority) === null,
      );
    expect(allowed('cancel')).toEqual(['draft', 'pendingApproval', 'approved']);
    expect(allowed('withdrawal')).toEqual(['draft', 'pendingApproval']);
    // Somebody with neither right is told so, and a status that defines no cancel says its own.
    expect(answer(cancelAuthorityRefusal('draft', null))?.status).toBe(403);
    expect(answer(cancelAuthorityRefusal('approved', 'withdrawal'))?.status).toBe(403);
    expect(answer(cancelAuthorityRefusal('closed', 'cancel'))?.code).toBe(
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
    );
  });

  it('a draft without a number ends silently; one that was returned, and all beyond draft, say why', () => {
    const refused = (status: AdministrationMaterialRequestStatus, over: object = {}) =>
      answer(cancelRuleRefusal({ ...sent, status, ...over }))?.code ?? null;
    expect(refused('draft', { number: null })).toBeNull();
    for (const status of ['draft', 'pendingApproval', 'approved'] as const) {
      expect(refused(status), status).toBe(ErrorCodes.ADMINISTRATION_REASON_REQUIRED);
      expect(refused(status, { reason: 'لم نعد نحتاجه' }), status).toBeNull();
    }
  });

  it('a withdrawal stops at the round’s first decision', () => {
    const withdrawal = {
      ...sent,
      status: 'pendingApproval' as const,
      authority: 'withdrawal' as const,
      reason: 'لم نعد نحتاجه',
    };
    expect(cancelRuleRefusal(withdrawal)).toBeNull();
    expect(answer(cancelRuleRefusal({ ...withdrawal, approvalSteps: [{}] }))).toMatchObject({
      code: BLOCKED,
      details: ['approvalSteps:decided'],
    });
  });
});

describe('what the record offers (P6 plan §4.4)', () => {
  const ME = 'u1';
  const VIEW = 'administrationMaterialRequest.view';
  const EDIT = 'administrationMaterialRequest.edit';
  const CANCEL = 'administrationMaterialRequest.cancel';
  /** A reader holding `keys`, each of which covers the request and loads it unless `over` says. */
  const offered = (keys: string[], over: Partial<ActionFacts> = {}) =>
    materialRequestActions({
      requesterUserId: ME,
      status: 'draft',
      userId: ME,
      holds: (key) => keys.includes(key),
      covers: () => true,
      loads: () => true,
      viewReads: true,
      ...over,
    }).map((act) => `${act.key}: ${act.enabled ? act.permission : String(act.reason)}`);

  it('its requester edits it and withdraws it; a holder of the cancel key cancels it', () => {
    expect(offered([VIEW, EDIT])).toEqual([`edit: ${EDIT}`, `withdraw: ${VIEW}`]);
    expect(offered([VIEW, EDIT, CANCEL])).toEqual([
      `edit: ${EDIT}`,
      `cancel: ${CANCEL}`,
      `withdraw: ${VIEW}`,
    ]);
  });

  it('a colleague with the same keys edits nothing and withdraws nothing, and is told why of the edit', () => {
    const colleague = { userId: 'u2' };
    expect(offered([VIEW, EDIT], colleague)).toEqual(['edit: notRequester']);
    expect(offered([VIEW, CANCEL], colleague)).toEqual([`cancel: ${CANCEL}`]);
  });

  it('a reader who holds no key of an act is not shown it', () => {
    expect(offered([VIEW], { userId: 'u2' })).toEqual([]);
    expect(offered([])).toEqual([]);
  });

  it('a key that does not reach is held back before whose draft it is, as its route refuses it', () => {
    for (const short of [{ covers: () => false }, { loads: () => false }]) {
      expect(offered([VIEW, EDIT], { ...short, userId: 'u2' })).toEqual(['edit: outOfReach']);
    }
    // The cancel's own key gives the right, and `.view` loads it: either one short holds it back.
    expect(offered([CANCEL], { userId: 'u2', covers: () => false })).toEqual([
      'cancel: outOfReach',
    ]);
    expect(offered([VIEW, CANCEL], { viewReads: false })).toEqual([
      'cancel: outOfReach',
      'withdraw: outOfReach',
    ]);
  });

  it('offers nothing once it left draft: the acts beyond it come with their routes', () => {
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter((s) => s !== 'draft')) {
      expect(offered([VIEW, EDIT, CANCEL], { status }), status).toEqual([]);
    }
  });
});
