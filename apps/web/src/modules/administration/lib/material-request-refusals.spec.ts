// What the server refuses of a material request, in words (P6 plan §4.4, §9.4; P6.W1b): each detail the API
// sends of a submission, a decision and a cancel, its own worded first and the rest as any request's; and its
// alert, which says each once, on a line of its own, and a line's by its item.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_CANCEL_PROBLEMS,
  ADMINISTRATION_MATERIAL_REQUEST_DECISION_PROBLEMS,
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
  materialRefusalWords,
} from './material-request-refusals';

const P = 'administration.materialRequests';
/** What any request is refused in. */
const ANY = 'administration.purchaseRequests';
const {
  ADMINISTRATION_APPROVAL_CHAIN_MISSING: CHAIN,
  ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
  ADMINISTRATION_REFERENCE_INACTIVE: INACTIVE,
  ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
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
/** Each detail as the API sends it, and what it becomes: its own words, or any request's. */
const ROWS = [
  [BLOCKED, 'warehouseId', 'otherBranch', `${P}.refusals.otherBranch`, null],
  [INACTIVE, 'warehouseId', 'inactive', `${P}.refusals.warehouseInactive`, null],
  [
    BLOCKED,
    'lines.1.itemId',
    'notStocked',
    'administration.stockAdjustments.refusals.notStocked',
    item(1),
  ],
  [UNIT, 'lines.2.itemId', 'unitChanged', `${P}.lines.unitChanged`, item(2)],
  [BLOCKED, 'departmentId', 'copyMoved', `${P}.refusals.copyMoved`, null],
  [BLOCKED, 'lines.0.issuedQty', 'issued', `${P}.refusals.issued`, null],
  [CHAIN, 'approval', 'noChain', `${P}.refusals.chain.noChain`, null],
  [CHAIN, 'approval', 'unstaffed', `${P}.refusals.chain.unstaffed`, null],
  [CHAIN, 'approval', 'noEligibleApprover', `${P}.refusals.chain.noEligibleApprover`, null],
  [BLOCKED, 'lines', 'noLines', `${ANY}.refusals.noLines`, null],
  [BLOCKED, 'lines.0.itemId', 'itemMissing', `${ANY}.refusals.itemMissing`, item(0)],
  [BLOCKED, 'lines.0.itemId', 'itemInactive', `${ANY}.refusals.itemInactive`, item(0)],
  [BLOCKED, 'cuts', 'nothingLeft', `${ANY}.refusals.nothingLeft`, null],
  [BLOCKED, 'cuts.1.qty', 'cutTooLarge', `${ANY}.refusals.cutTooLarge`, { cut: 1 }],
  [BLOCKED, 'cuts.0.lineId', 'unknownLine', `${ANY}.refusals.unknownLine`, { cut: 0 }],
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

  it('words every problem the contracts name for its submission, its decision and its cancel', () => {
    const worded = ROWS.map(([, , problem]): string => problem);
    for (const problem of [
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

  it('leaves out what its screen says beside a box, and says the code’s own where nothing is left', () => {
    const cut = refused(BLOCKED, ['cuts.0.qty', 'cutTooLarge'], ['departmentId', 'copyMoved']);
    const shown = (place: object): boolean => 'cut' in place;
    expect(materialRefusalAlert(cut, 'ar', t, { shown })).toBe(t(`${P}.refusals.copyMoved`));
    const unknown = refused(BLOCKED, ['x', 'y']);
    expect(materialRefusalAlert(unknown, 'ar', t)).toBe(errorMessage(unknown, 'ar'));
  });
});
