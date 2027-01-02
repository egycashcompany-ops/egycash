// A material request's pure rules (P6 plan §4.2, §4.4): the store it may ask, what its lines may name, what
// it still lacks for its approvers, who may end it, over its own table, who may end what is left of it and how
// much that is, what a stock issue may take of it, and what its record offers each reader, a held-back act in
// the words its own route would answer. No database and no clock.
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ErrorCodes,
  MR_ISSUABLE,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  cancelAuthorityRefusal,
  cancelRuleRefusal,
  draftIssuesRefusal,
  draftLinesRefusal,
  invalidTransition,
  issuedRefusal,
  issuingProblems,
  leftToIssueOf,
  materialRequestActions,
  otherBranchRefusal,
  remainderDoorOf,
  remainderOf,
  remainderRefusal,
  submitProblem,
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

describe('what it still lacks for its approvers', () => {
  const GOOD = { item: { isActive: true, stockTracked: true } };
  it('nothing, when every line names an item in use that a store keeps', () => {
    expect(submitProblem([GOOD, GOOD])).toBeNull();
  });

  it('a line at all', () => {
    expect(answer(submitProblem([]))).toEqual({
      code: BLOCKED,
      status: 422,
      details: ['lines:noLines'],
    });
  });

  it('an item the catalog still has, in use, and kept by a store: every line that fails, at once', () => {
    expect(
      answer(
        submitProblem([
          { item: null },
          GOOD,
          { item: { isActive: false, stockTracked: true } },
          { item: { isActive: false, stockTracked: false } },
        ]),
      ),
    ).toEqual({
      code: BLOCKED,
      status: 422,
      details: [
        'lines.0.itemId:itemMissing',
        'lines.2.itemId:itemInactive',
        'lines.3.itemId:itemInactive',
        'lines.3.itemId:notStocked',
      ],
    });
  });
});

it('once something of it was issued, it is not cancelled whole: each such line is named', () => {
  expect(issuedRefusal([{ issuedQty: 0 }, { issuedQty: 0 }])).toBeNull();
  expect(answer(issuedRefusal([{ issuedQty: 0 }, { issuedQty: 2 }, { issuedQty: 1 }]))).toEqual({
    code: BLOCKED,
    status: 422,
    details: ['lines.1.issuedQty:issued', 'lines.2.issuedQty:issued'],
  });
});

it('while a stock issue of it is in draft it is not ended: each is told by who wrote it and the day (P6 plan §7.5)', () => {
  expect(draftIssuesRefusal([])).toBeNull();
  const refusal = draftIssuesRefusal([
    { writtenBy: 'منى سمير', day: '2027-01-02' },
    { writtenBy: '—', day: '2027-01-03' },
  ]);
  expect(answer(refusal)).toEqual({
    code: BLOCKED,
    status: 422,
    details: ['issues:draft', 'issues:draft'],
  });
  expect(refusal?.details?.map((detail) => detail.message)).toEqual([
    'منى سمير · 2027-01-02',
    '— · 2027-01-03',
  ]);
});

describe('the cancel of what is left of it (P6 plan §7.5)', () => {
  const [A, B, C] = [
    '64a0000000000000000000aa',
    '64a0000000000000000000bb',
    '64a0000000000000000000cc',
  ];
  const line = (_id: string, qty: number, issuedQty: number, cancelledQty = 0) => ({
    ...{ _id, qty, issuedQty, cancelledQty },
  });
  /** Three, and seven of ten, still to issue; of the last, nothing. */
  const lines = [line(A, 5, 2), line(B, 10, 2, 1), line(C, 4, 3, 1)];

  it('takes all that is still to issue when no line is named, or what is named, and nothing that was issued', () => {
    expect(remainderRefusal(lines, undefined)).toBeNull();
    expect(remainderOf(lines, undefined)).toEqual([
      { lineId: A, qty: 3 },
      { lineId: B, qty: 7 },
    ]);
    const sent = [{ lineId: B.toUpperCase(), qty: 7 }];
    expect(remainderRefusal(lines, sent)).toBeNull();
    expect(remainderOf(lines, sent)).toEqual([{ lineId: B, qty: 7 }]);
  });

  it('is refused while nothing was issued, for that is the cancel, and where nothing is left', () => {
    const untouched = [line(A, 5, 0), line(B, 5, 0, 5)];
    const full = [line(A, 5, 5), line(B, 6, 4, 2)];
    for (const sent of [undefined, [{ lineId: A, qty: 1 }]]) {
      expect(answer(remainderRefusal(untouched, sent))).toEqual({
        ...{ code: BLOCKED, status: 422, details: ['lines:nothingIssued'] },
      });
      expect(answer(remainderRefusal(full, sent))?.details).toEqual(['lines:nothingOpen']);
    }
  });

  it('names every line sent that fails, by its place in what was sent, and how much is left of it', () => {
    const refusal = remainderRefusal(lines, [
      { lineId: A, qty: 4 },
      { lineId: '64a0000000000000000000d9', qty: 1 },
      { lineId: B, qty: 1 },
      { lineId: B, qty: 1 },
      { lineId: C, qty: 1 },
    ]);
    expect(answer(refusal)).toEqual({
      code: BLOCKED,
      status: 422,
      details: [
        'lines.0.qty:qtyTooLarge',
        'lines.1.lineId:unknownLine',
        'lines.3.lineId:duplicateLine',
        'lines.4.qty:qtyTooLarge',
      ],
    });
    expect([0, 3].map((at) => refusal?.details?.[at]?.message)).toEqual(['3', '0']);
  });

  const CANCEL = 'administrationMaterialRequest.cancel';
  const ISSUE = 'administrationStockIssue.create';
  const only = (key: string) => (asked: string) => asked === key;
  const none = () => false;
  it.each<[string, Parameters<typeof remainderDoorOf>[0], ReturnType<typeof remainderDoorOf>]>([
    [
      'the department’s key, which covers it and loads it',
      { covers: only(CANCEL), loads: only(CANCEL), reachesStore: none },
      'department',
    ],
    [
      'the store’s own key, over its branch, whatever covers its department',
      { covers: none, loads: none, reachesStore: only(ISSUE) },
      'keeper',
    ],
    [
      'both: the department’s, for that is the one asked first',
      { covers: () => true, loads: () => true, reachesStore: () => true },
      'department',
    ],
    [
      'the department’s, narrowed away by the top bar’s choice',
      { covers: only(CANCEL), loads: none, reachesStore: none },
      null,
    ],
    [
      'the department’s, of another department',
      { covers: none, loads: only(CANCEL), reachesStore: none },
      null,
    ],
    [
      // `grantsOver` answers that it reaches no store.
      'the store’s key over the request’s own department alone: it covers the department, and keeps no store',
      { covers: only(ISSUE), loads: only(ISSUE), reachesStore: none },
      null,
    ],
    [
      'the department’s key over the whole branch of the store: it gives nothing out',
      { covers: none, loads: none, reachesStore: only(CANCEL) },
      null,
    ],
  ])('is done on behalf of whoever the key is of: %s', (_, reach, door) => {
    expect(remainderDoorOf(reach)).toBe(door);
  });
});

describe('what a stock issue may take of it (P6 plan §4.4, §7.4)', () => {
  const [A, B, C] = ['64a0000000000000000000aa', '64a0000000000000000000bb', 'c'];
  const lines = [
    { _id: A, qty: 10, issuedQty: 4, cancelledQty: 1 },
    { _id: B, qty: 3, issuedQty: 0, cancelledQty: 0 },
    { _id: C, qty: 2, issuedQty: 1, cancelledQty: 1 },
  ];
  const approved = { status: 'approved' as const, lines };
  const problems = (
    sent: { mrLineId: string; qty: number }[],
    request: Parameters<typeof issuingProblems>[0] = approved,
  ) => issuingProblems(request, sent).map((d) => `${d.field ?? ''}:${d.code}`);

  it('is what was asked less what was given and what was cancelled, and nothing unless it is approved', () => {
    expect([...leftToIssueOf(approved)]).toEqual([
      [A, 5],
      [B, 3],
      [C, 0],
    ]);
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      if (MR_ISSUABLE[status]) continue;
      expect([...leftToIssueOf({ status, lines }).values()], status).toEqual([0, 0, 0]);
      // Said once, whatever the lines are.
      expect(problems([{ mrLineId: 'x', qty: 99 }], { status, lines }), status).toEqual([
        'materialRequestId:notIssuable',
      ]);
    }
  });

  it('takes what is left and no more, line by line, and no line at all is no problem of the request', () => {
    expect(problems([])).toEqual([]);
    expect(
      problems([
        { mrLineId: A, qty: 5 },
        { mrLineId: B, qty: 1 },
      ]),
    ).toEqual([]);
    const over = issuingProblems(approved, [
      { mrLineId: B, qty: 3 },
      { mrLineId: A, qty: 6 },
      { mrLineId: C, qty: 1 },
    ]);
    // What is left is the message: the screen says it beside the line.
    expect(over).toEqual([
      { field: 'lines.1.qty', code: 'qtyTooLarge', message: '5' },
      { field: 'lines.2.qty', code: 'qtyTooLarge', message: '0' },
    ]);
  });

  it('refuses a line that is not the request’s and one named twice, at their places, and asks neither its quantity', () => {
    expect(
      problems([
        { mrLineId: '64a0000000000000000000ff', qty: 99 },
        { mrLineId: A, qty: 1 },
        // An id is the same in capitals.
        { mrLineId: A.toUpperCase(), qty: 99 },
        { mrLineId: B, qty: 4 },
      ]),
    ).toEqual([
      'lines.0.mrLineId:unknownLine',
      'lines.2.mrLineId:duplicateLine',
      'lines.3.qty:qtyTooLarge',
    ]);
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
  const CREATE = 'administrationMaterialRequest.create';
  const EDIT = 'administrationMaterialRequest.edit';
  const APPROVE = 'administrationMaterialRequest.approve';
  const CANCEL = 'administrationMaterialRequest.cancel';
  const OVERRIDE = 'approval.override';
  const ISSUE = 'administrationStockIssue.create';
  const [MINE, STEPPING_IN] = [
    { viewerMayDecide: true, viewerMayOverride: false },
    { viewerMayDecide: false, viewerMayOverride: true },
  ];
  /** A reader holding `keys`, each of which covers the request and loads it unless `over` says. */
  const offered = (keys: string[], over: Partial<ActionFacts> = {}) =>
    materialRequestActions({
      requesterUserId: ME,
      createdBy: ME,
      submittedBy: null,
      approvalSteps: [],
      status: 'draft',
      lines: [{ issuedQty: 0 }],
      userId: ME,
      holds: (key) => keys.includes(key),
      // A key that is not held covers nothing and reaches no store; its scope alone would load (ADR-028).
      covers: (key) => keys.includes(key),
      loads: () => true,
      viewReads: true,
      reachesStore: (key) => keys.includes(key),
      draftIssue: false,
      trail: null,
      ...over,
    }).map((act) => `${act.key}: ${act.enabled ? act.permission : String(act.reason)}`);

  it('its requester edits, submits and withdraws it; a holder of the cancel key cancels it', () => {
    expect(offered([VIEW, EDIT])).toEqual([`edit: ${EDIT}`, `withdraw: ${VIEW}`]);
    expect(offered([VIEW, CREATE])).toEqual([`submit: ${CREATE}`, `withdraw: ${VIEW}`]);
    // A draft waits on nobody, whoever holds the key that decides.
    expect(offered([VIEW, CREATE, EDIT, APPROVE, OVERRIDE, CANCEL])).toEqual([
      `edit: ${EDIT}`,
      `submit: ${CREATE}`,
      `cancel: ${CANCEL}`,
      `withdraw: ${VIEW}`,
    ]);
  });

  it('a colleague with the same keys edits, submits and withdraws nothing, and is told why of the first two', () => {
    const colleague = { userId: 'u2' };
    expect(offered([VIEW, EDIT, CREATE], colleague)).toEqual([
      'edit: notRequester',
      'submit: notRequester',
    ]);
    expect(offered([VIEW, CANCEL], colleague)).toEqual([`cancel: ${CANCEL}`]);
  });

  it('a reader who holds no key of an act is not shown it', () => {
    expect(offered([VIEW], { userId: 'u2' })).toEqual([]);
    expect(offered([])).toEqual([]);
  });

  it('a key that does not reach is held back before whose draft it is, as its route refuses it', () => {
    for (const short of [{ covers: () => false }, { loads: () => false }]) {
      expect(offered([VIEW, EDIT, CREATE], { ...short, userId: 'u2' })).toEqual([
        'edit: outOfReach',
        'submit: outOfReach',
      ]);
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

  it('while it waits, whoever stands on its chain decides or returns it, by the key or by the override', () => {
    const waiting = { status: 'pendingApproval', userId: 'u2', submittedBy: ME } as const;
    expect(offered([APPROVE], { ...waiting, trail: MINE })).toEqual([
      `decide: ${APPROVE}`,
      `return: ${APPROVE}`,
    ]);
    expect(offered([OVERRIDE], { ...waiting, trail: STEPPING_IN })).toEqual([
      `decide: ${OVERRIDE}`,
      `return: ${OVERRIDE}`,
    ]);
    // The reasons of whoever may not are the chain's own (`shared/chain-acts.spec.ts`).
    expect(
      offered([APPROVE], {
        ...waiting,
        trail: { viewerMayDecide: false, viewerMayOverride: false },
      }),
    ).toEqual(['decide: notYourStep', 'return: notYourStep']);
    expect(offered([APPROVE], { ...waiting, userId: ME, trail: MINE })).toEqual([
      expect.stringContaining('decide: '),
      expect.stringContaining('return: '),
    ]);
    expect(offered([APPROVE], { ...waiting, userId: ME, trail: MINE }).join(' ')).not.toContain(
      APPROVE,
    );
  });

  it('its requester withdraws it until the round’s first decision, and is told why after it', () => {
    const waiting = { status: 'pendingApproval', submittedBy: ME } as const;
    expect(offered([VIEW], waiting)).toEqual([`withdraw: ${VIEW}`]);
    const decided = {
      ...waiting,
      approvalSteps: [{ stepIndex: 0, outcome: 'approved' as const, deciderUserId: 'u3' }],
    };
    expect(offered([VIEW], decided)).toEqual(['withdraw: decided']);
    // The department's right does not end there.
    expect(offered([VIEW, CANCEL], decided)).toEqual([`cancel: ${CANCEL}`, 'withdraw: decided']);
  });

  it('once approved, it is cancelled by the key alone, and once something was issued what is left of it is', () => {
    expect(offered([VIEW, EDIT, CREATE, CANCEL], { status: 'approved' })).toEqual([
      `cancel: ${CANCEL}`,
    ]);
    const issued = { status: 'approved', lines: [{ issuedQty: 0 }, { issuedQty: 1 }] } as const;
    expect(offered([VIEW, CANCEL], issued)).toEqual([`cancelRemainder: ${CANCEL}`]);
    // A cut that leaves something to issue leaves the draft its request.
    expect(offered([VIEW, CANCEL], { ...issued, draftIssue: true })).toEqual([
      `cancelRemainder: ${CANCEL}`,
    ]);
    // Its requester has no right of their own to it: what is left is no withdrawal.
    expect(offered([VIEW, EDIT, CREATE], issued)).toEqual([]);
  });

  it('what is left of it its store may end too, once something was issued, under the key that gives out', () => {
    const byKeeper = { status: 'approved', userId: 'u2', covers: () => false } as const;
    const issued = { ...byKeeper, lines: [{ issuedQty: 1 }] };
    expect(offered([ISSUE], issued)).toEqual([`cancelRemainder: ${ISSUE}`, `issue: ${ISSUE}`]);
    // Until then it is told that the act is there, and why not yet.
    expect(offered([ISSUE], byKeeper)).toEqual([
      'cancelRemainder: nothingIssued',
      `issue: ${ISSUE}`,
    ]);
    // A reader of both is the department's, whose cancel stands until something is issued.
    expect(offered([CANCEL, ISSUE], { status: 'approved' })).toEqual([
      `cancel: ${CANCEL}`,
      `issue: ${ISSUE}`,
    ]);
    expect(offered([CANCEL, ISSUE], { status: 'approved', lines: [{ issuedQty: 1 }] })).toEqual([
      `cancelRemainder: ${CANCEL}`,
      `issue: ${ISSUE}`,
    ]);
    // The one key out of reach leaves the act to the other.
    expect(offered([CANCEL, ISSUE], issued)).toEqual([
      `cancelRemainder: ${ISSUE}`,
      `issue: ${ISSUE}`,
    ]);
    const astray = { ...issued, reachesStore: () => false };
    expect(offered([CANCEL, ISSUE], astray)).toEqual([
      'cancelRemainder: outOfReach',
      'issue: outOfReach',
    ]);
    expect(offered([VIEW], astray)).toEqual([]);
  });

  it('while a stock issue of it is in draft, its cancel waits for the store to let that go', () => {
    const drafted = { status: 'approved', draftIssue: true } as const;
    expect(offered([VIEW, CANCEL], drafted)).toEqual(['cancel: draftIssue']);
    // What the reader lacks is said first, as the route refuses it.
    expect(offered([VIEW, CANCEL], { ...drafted, covers: () => false })).toEqual([
      'cancel: outOfReach',
    ]);
  });

  it('once approved, whoever gives out of its store issues it, whatever is in draft or was issued', () => {
    const approved = { status: 'approved', userId: 'u2' } as const;
    const issue = (over: Partial<ActionFacts> = {}) =>
      offered([ISSUE], { ...approved, ...over }).filter((act) => act.startsWith('issue: '));
    expect(issue()).toEqual([`issue: ${ISSUE}`]);
    expect(issue({ draftIssue: true })).toEqual([`issue: ${ISSUE}`]);
    expect(issue({ lines: [{ issuedQty: 1 }] })).toEqual([`issue: ${ISSUE}`]);
    // The store's branch alone is asked: no key of requests, and not the request's department.
    expect(issue({ covers: () => false, loads: () => false, viewReads: false })).toEqual([
      `issue: ${ISSUE}`,
    ]);
    expect(issue({ reachesStore: () => false })).toEqual(['issue: outOfReach']);
    for (const status of ['draft', 'pendingApproval', 'closed'] as const) {
      expect(offered([ISSUE], { ...approved, status }), status).toEqual([]);
    }
  });

  it('offers nothing of one that has ended', () => {
    const ended = ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter(
      (status) => !['draft', 'pendingApproval', 'approved'].includes(status),
    );
    expect(ended).toHaveLength(3);
    for (const status of ended) {
      expect(
        offered([VIEW, CREATE, EDIT, APPROVE, OVERRIDE, CANCEL, ISSUE], { status, trail: MINE }),
        status,
      ).toEqual([]);
    }
  });
});
