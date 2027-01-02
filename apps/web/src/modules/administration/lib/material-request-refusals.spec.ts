// What the server refuses of a material request, in words (P6 plan §4.4, §9.4; P6.W1b, P6.W2): each detail the
// API sends of a save, a submission, a decision and a cancel, its own worded first and the rest as any
// request's; its alert, which says each once, on a line of its own, and a line's by its item; what the editor
// says in place of the record's words, and beside which of its boxes; and why no request can be begun.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS,
  ErrorCodes,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import {
  MATERIAL_REFUSAL_KEYS,
  materialRefusalAlert,
  materialRefusalAt,
  materialRefusalWords,
  materialStartKey,
} from './material-request-refusals';

const P = 'administration.materialRequests';
/** What any request is refused in. */
const ANY = 'administration.purchaseRequests';
const {
  ADMINISTRATION_APPROVAL_CHAIN_MISSING: CHAIN,
  ADMINISTRATION_EMPLOYEE_EXITED: EXITED,
  ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
  ADMINISTRATION_REFERENCE_INACTIVE: INACTIVE,
  ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
  VALIDATION_FAILED: INVALID,
} = ErrorCodes;
const t = (key: string, params?: Record<string, number | string>): string =>
  translate('ar', key, params);
const refused = (code: string, ...details: [field: string, code: string][]): ApiError =>
  new ApiError(
    code,
    'server english',
    422,
    details.map(([field, problem]) => ({ field, code: problem, message: 'server english' })),
  );

const item = (line: number) => ({ line, part: 'itemId' });
const AT_STORE = { warehouse: true } as const;
/** Each detail as the API sends it, and what it becomes: its own words, or any request's. */
const ROWS = [
  [BLOCKED, 'warehouseId', 'otherBranch', `${P}.refusals.otherBranch`, AT_STORE],
  [INACTIVE, 'warehouseId', 'inactive', `${P}.refusals.warehouseInactive`, AT_STORE],
  [
    BLOCKED,
    'lines.1.itemId',
    'notStocked',
    'administration.stockAdjustments.refusals.notStocked',
    item(1),
  ],
  [UNIT, 'lines.2.itemId', 'unitChanged', `${P}.lines.unitChanged`, item(2)],
  [
    BLOCKED,
    'lines.2.lineId',
    'duplicateLine',
    `${P}.refusals.duplicateLine`,
    { line: 2, part: 'lineId' },
  ],
  [
    BLOCKED,
    'lines.1.lineId',
    'unknownLine',
    `${ANY}.refusals.unknownLine`,
    { line: 1, part: 'lineId' },
  ],
  [BLOCKED, 'departmentId', 'copyMoved', `${P}.refusals.copyMoved`, null],
  [BLOCKED, 'lines.0.issuedQty', 'issued', `${P}.refusals.issued`, null],
  [BLOCKED, 'issues', 'draft', `${P}.refusals.draftIssue`, null],
  [CHAIN, 'approval', 'noChain', `${P}.refusals.chain.noChain`, null],
  [CHAIN, 'approval', 'unstaffed', `${P}.refusals.chain.unstaffed`, null],
  [CHAIN, 'approval', 'noEligibleApprover', `${P}.refusals.chain.noEligibleApprover`, null],
  [BLOCKED, 'lines', 'noLines', `${ANY}.refusals.noLines`, null],
  [BLOCKED, 'lines.0.itemId', 'itemMissing', `${ANY}.refusals.itemMissing`, item(0)],
  [BLOCKED, 'lines.0.itemId', 'itemInactive', `${ANY}.refusals.itemInactive`, item(0)],
  [BLOCKED, 'cuts', 'nothingLeft', `${ANY}.refusals.nothingLeft`, null],
  [BLOCKED, 'cuts.1.qty', 'cutTooLarge', `${ANY}.refusals.cutTooLarge`, { cut: 1 }],
  [BLOCKED, 'cuts.0.lineId', 'unknownLine', `${ANY}.refusals.unknownLine`, { cut: 0 }],
  [BLOCKED, 'requester', 'noEmployee', `${ANY}.refusals.requester.noEmployee`, null],
  [BLOCKED, 'requester', 'unplaced', `${ANY}.refusals.requester.unplaced`, null],
  [BLOCKED, 'requester', 'placementMismatch', `${ANY}.refusals.requester.placementMismatch`, null],
  [EXITED, 'requester', 'exited', `${ANY}.refusals.requester.exited`, null],
  [BLOCKED, 'approvalSteps', 'decided', `${ANY}.reasons.decided`, null],
] as const;

describe('a material request’s refusal', () => {
  it.each(ROWS.map(([code, field, problem, key, place]) => ({ code, field, problem, key, place })))(
    '$field · $problem',
    ({ code, field, problem, key, place }) => {
      expect(materialRefusalWords(refused(code, [field, problem]))).toEqual([
        expect.objectContaining({ key, place }),
      ]);
      if (!key.startsWith(ANY)) expect(MATERIAL_REFUSAL_KEYS).toContain(key);
    },
  );

  it('words every problem the contracts name for its draft, its submission, its decision and its cancel', () => {
    const worded = ROWS.map(([, , problem]): string => problem);
    for (const problem of [
      ...ADMINISTRATION_MATERIAL_REQUEST_DRAFT_PROBLEMS,
      ...ADMINISTRATION_MATERIAL_REQUEST_SUBMIT_PROBLEMS,
      ...ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS,
      ...ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS,
      ...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
    ])
      expect(worded, problem).toContain(problem);
  });

  it('has no word for a detail that is nobody’s, nor for an error that is not the server’s', () => {
    for (const error of [
      refused(BLOCKED, ['warehouseId', 'inactive']),
      refused(INACTIVE, ['warehouseId', 'otherBranch']),
      refused(UNIT, ['lines.0.qty', 'unitChanged']),
      refused(CHAIN, ['approval', 'other']),
      new Error('lost'),
    ])
      expect(materialRefusalWords(error)).toEqual([]);
  });

  it('sends whoever sets up a chain to its own kind, never to the purchase requests’', () => {
    for (const [locale, kind, approve] of [
      ['ar', '«طلبات الصرف»', '«اعتماد طلبات الصرف»'],
      ['en', '“Material requests”', '“Approve material requests”'],
    ] as const) {
      const says = (problem: string): string => translate(locale, `${P}.refusals.chain.${problem}`);
      expect(says('noChain')).toContain(kind);
      expect(says('unstaffed')).toContain(approve);
      expect(says('noEligibleApprover')).toContain(approve);
    }
  });
});

describe('its alert', () => {
  const error = refused(
    BLOCKED,
    ['lines.0.itemId', 'notStocked'],
    ['lines.1.itemId', 'notStocked'],
    ['lines.2.itemId', 'itemInactive'],
    ['warehouseId', 'otherBranch'],
  );
  const itemName = (line: number): string | undefined => (line < 2 ? 'ورق تصوير' : undefined);

  it('says each once and on a line of its own, a line’s by its item, else by its number', () => {
    expect(materialRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [
        t('administration.rfqs.refusals.onItem', {
          item: 'ورق تصوير',
          words: t('administration.stockAdjustments.refusals.notStocked'),
        }),
        t(`${ANY}.refusals.onLine`, {
          n: formatNumber(3, 'ar'),
          words: t(`${ANY}.refusals.itemInactive`),
        }),
        t(`${P}.refusals.otherBranch`),
      ].join('\n'),
    );
  });

  it('says of the whole request, once, what was given of several of its lines', () => {
    const issued = refused(
      BLOCKED,
      ['lines.0.issuedQty', 'issued'],
      ['lines.3.issuedQty', 'issued'],
    );
    expect(materialRefusalAlert(issued, 'ar', t)).toBe(t(`${P}.refusals.issued`));
  });

  it('says whose draft issues hold its cancel, each as the server names it, set apart from the sentence', () => {
    const [one, two] = ['منى سمير · 2027-01-02', 'Karim Adel · 2027-01-03'];
    const held = new ApiError(
      BLOCKED,
      'server english',
      422,
      [one, two].map((message) => ({ field: 'issues', code: 'draft', message })),
    );
    const key = `${P}.refusals.draftIssue`;
    expect(materialRefusalWords(held)).toEqual([
      { key, place: null, said: one },
      { key, place: null, said: two },
    ]);
    // A name and a day: without the isolate, the line's direction would reorder them.
    const says = materialRefusalAlert(held, 'ar', t);
    expect(says).toBe([one, two].map((by) => t(key, { issue: `\u2068${by}\u2069` })).join('\n'));
    expect(says).toContain(`\u2068${one}\u2069`);
    expect(says).not.toContain('{{');
  });

  it('leaves out what its screen says beside a box, and says the code’s own where nothing is left', () => {
    const cut = refused(BLOCKED, ['cuts.0.qty', 'cutTooLarge'], ['departmentId', 'copyMoved']);
    const shown = (place: object): boolean => 'cut' in place;
    expect(materialRefusalAlert(cut, 'ar', t, { shown })).toBe(t(`${P}.refusals.copyMoved`));
    const unknown = refused(BLOCKED, ['x', 'y']);
    expect(materialRefusalAlert(unknown, 'ar', t)).toBe(errorMessage(unknown, 'ar'));
  });
});

describe('what its editor says (P6.W2)', () => {
  const E = `${P}.editor`;
  const PICK_AGAIN = 'administration.stockAdjustments.editor.pickAgain';
  const RETIRED = 'administration.purchaseOrders.refusals.warehouseInactive';

  it('is what to change on the form, where the record says to edit the request', () => {
    for (const [code, field, problem, onForm] of [
      [BLOCKED, 'warehouseId', 'otherBranch', `${E}.otherBranch`],
      [INACTIVE, 'warehouseId', 'inactive', RETIRED],
      [UNIT, 'lines.1.itemId', 'unitChanged', PICK_AGAIN],
    ] as const) {
      const error = refused(code, [field, problem]);
      const [said] = materialRefusalWords(error, true);
      const [asRecord] = materialRefusalWords(error);
      expect(said?.key, problem).toBe(onForm);
      expect(said?.place, problem).toEqual(asRecord?.place);
      expect(asRecord?.key, problem).not.toBe(onForm);
      expect(MATERIAL_REFUSAL_KEYS).toContain(onForm);
      expect(materialRefusalAlert(error, 'ar', t, { onForm: true }), problem).toContain(t(onForm));
    }
    // The rest it says as the record does.
    const error = refused(
      BLOCKED,
      ['lines.0.itemId', 'notStocked'],
      ['lines.1.lineId', 'unknownLine'],
    );
    expect(materialRefusalWords(error, true)).toEqual(materialRefusalWords(error));
  });

  it('is found by the box it is said at: the store, a line of it, or that line’s item', () => {
    const words = materialRefusalWords(
      refused(
        BLOCKED,
        ['warehouseId', 'otherBranch'],
        ['lines.0.itemId', 'notStocked'],
        ['lines.1.lineId', 'duplicateLine'],
        ['departmentId', 'copyMoved'],
      ),
      true,
    );
    const at = (...[place]: [Parameters<typeof materialRefusalAt>[1]]): string | undefined =>
      materialRefusalAt(words, place);
    expect(at({ warehouse: true })).toBe(`${E}.otherBranch`);
    expect(at({ line: 0, part: 'itemId' })).toBe(
      'administration.stockAdjustments.refusals.notStocked',
    );
    expect(at({ line: 1, part: 'lineId' })).toBe(`${P}.refusals.duplicateLine`);
    for (const place of [
      { line: 0, part: 'lineId' },
      { line: 1, part: 'itemId' },
      { line: 2, part: 'itemId' },
    ] as const)
      expect(at(place), JSON.stringify(place)).toBeUndefined();
    // A decision's cut is no line of the form.
    const cut = materialRefusalWords(refused(BLOCKED, ['cuts.0.qty', 'cutTooLarge']));
    expect(materialRefusalAt(cut, { line: 0, part: 'qty' })).toBeUndefined();
    expect(materialRefusalAt(cut, { warehouse: true })).toBeUndefined();
  });

  it('is why none can be begun, in what is wrong with who asks, or the top bar’s branch', () => {
    const key = (field: string, problem: string): string | null =>
      materialStartKey(refused(INVALID, [field, problem]));
    expect(key('branchId', 'OUT_OF_REACH')).toBe(`${E}.branchOutOfReach`);
    expect(MATERIAL_REFUSAL_KEYS).toContain(`${E}.branchOutOfReach`);
    // What the record would say of that branch asks to save again, and there is nothing to save yet.
    expect(t(`${E}.branchOutOfReach`)).not.toBe(t(`${ANY}.refusals.branchOutOfReach`));
    for (const [code, field, problem, words] of ROWS.filter(([, field]) => field === 'requester')) {
      expect(materialStartKey(refused(code, [field, problem])), problem).toBe(words);
    }
    // Any other failure is the read's own, with its retry.
    for (const error of [
      null,
      new Error('lost'),
      new ApiError(ErrorCodes.INTERNAL, 'x', 500),
      new ApiError(ErrorCodes.FORBIDDEN, 'x', 403),
    ])
      expect(materialStartKey(error)).toBeNull();
  });
});
