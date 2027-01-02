// What the server refuses of a stock issue's save and of its posting, in words (P6 plan §4.4, §6.6; P6.W3b,
// P6.W5a): each detail the API sends of one, beside the box it names; what is left of a line, or on hand of
// its item, which its words carry; and the alert, which says each once, on a line of its own, and a line's by
// its item.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS,
  ErrorCodes,
  type AdministrationStockLegProblem,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import {
  ISSUE_REFUSAL_KEYS,
  issueRefusalAlert,
  issueRefusalAt,
  issueRefusalSentence,
  issueRefusalWords,
  overIssuableWord,
  type IssueRefusalPlace,
} from './stock-issue-refusals';

const P = 'administration.stockIssues';
const STOCK = 'administration.stockAdjustments';
const {
  ADMINISTRATION_EMPLOYEE_EXITED: EXITED,
  ADMINISTRATION_INSUFFICIENT_STOCK: SHORT,
  ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT_CHANGED,
  ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
  VALIDATION_FAILED: INVALID,
} = ErrorCodes;
const t = (key: string, params?: Record<string, number | string>): string =>
  translate('ar', key, params);
/** As the API sends one: the figure that goes with «more than is left» is its message. */
const refused = (code: string, ...details: [field: string, code: string, said?: string][]) =>
  new ApiError(
    code,
    'server english',
    422,
    details.map(([field, problem, message = 'server english']) => ({
      field,
      code: problem,
      message,
    })),
  );

const on = (line: number, part: 'itemId' | 'mrLineId' | 'qty') => ({ line, part });
/** What the ledger refuses of a line that is given out (the API's `issue` row in `stock-posting.ts`). */
const LEG_PROBLEMS = [
  'insufficientStock',
  'notStocked',
  'unitChanged',
] as const satisfies readonly AdministrationStockLegProblem[];
/** Each detail as the API sends it, and what it becomes. */
const ROWS = [
  [BLOCKED, 'lines', 'noLines', undefined, `${P}.refusals.noLines`, null],
  [BLOCKED, 'materialRequestId', 'notIssuable', undefined, `${P}.reasons.notIssuable`, null],
  [
    BLOCKED,
    'lines.1.mrLineId',
    'unknownLine',
    undefined,
    `${P}.refusals.unknownLine`,
    on(1, 'mrLineId'),
  ],
  [
    BLOCKED,
    'lines.2.mrLineId',
    'duplicateLine',
    undefined,
    `${P}.refusals.duplicateLine`,
    on(2, 'mrLineId'),
  ],
  [BLOCKED, 'lines.0.qty', 'qtyTooLarge', '4', `${P}.lines.overLeft`, on(0, 'qty')],
  [BLOCKED, 'lines.3.qty', 'qtyTooLarge', '0', `${P}.lines.leftNone`, on(3, 'qty')],
  // The ledger's own: what the store holds of the line's item, and the unit it is counted in now.
  [SHORT, 'lines.0.qty', 'insufficientStock', '4', `${STOCK}.lines.short`, on(0, 'qty')],
  [SHORT, 'lines.1.qty', 'insufficientStock', '0', `${STOCK}.lines.shortNone`, on(1, 'qty')],
  [
    UNIT_CHANGED,
    'lines.2.itemId',
    'unitChanged',
    undefined,
    `${P}.lines.unitChanged`,
    on(2, 'itemId'),
  ],
  // An item that no store keeps now is refused as that, and not as a shortage.
  [BLOCKED, 'lines.1.itemId', 'notStocked', undefined, `${P}.lines.notStocked`, on(1, 'itemId')],
  [
    EXITED,
    'recipientEmployeeId',
    'exited',
    undefined,
    `${P}.refusals.recipientExited`,
    { recipient: true },
  ],
  [
    INVALID,
    'branchId',
    'OUT_OF_REACH',
    undefined,
    'administration.stockAdjustments.refusals.branchOutOfReach',
    null,
  ],
] as const;

describe('a stock issue’s refusal', () => {
  it.each(
    ROWS.map(([code, field, problem, said, key, place]) => ({
      code,
      field,
      problem,
      said,
      key,
      place,
    })),
  )('$field · $problem', ({ code, field, problem, said, key, place }) => {
    const words = issueRefusalWords(
      refused(code, said === undefined ? [field, problem] : [field, problem, said]),
    );
    expect(words).toEqual([expect.objectContaining({ key, place })]);
    expect(words[0]?.left).toBe(said === '4' ? 4 : undefined);
    expect(ISSUE_REFUSAL_KEYS).toContain(key);
  });

  it('words every problem the contracts name for its draft and its posting, and lists no word beside', () => {
    const worded = ROWS.map(([, , problem]): string => problem);
    for (const problem of [
      ...ADMINISTRATION_STOCK_ISSUE_DRAFT_PROBLEMS,
      ...ADMINISTRATION_STOCK_ISSUE_POST_PROBLEMS,
      ...LEG_PROBLEMS,
    ])
      expect(worded, problem).toContain(problem);
    expect([...ISSUE_REFUSAL_KEYS].sort()).toEqual(ROWS.map(([, , , , key]) => key).sort());
  });

  it('has no word for a detail that is nobody’s, nor for an error that is not the server’s', () => {
    for (const error of [
      refused(BLOCKED, ['recipientEmployeeId', 'exited']),
      refused(BLOCKED, ['lines.0.qty', 'unknownLine']),
      // Nor is another problem of a quantity said as what is left of it, though it carries a figure.
      refused(BLOCKED, ['lines.0.qty', 'unknownLine', '4']),
      refused(BLOCKED, ['lines.0.mrLineId', 'qtyTooLarge', '4']),
      // What is left is its message: with no figure there is nothing to say.
      refused(BLOCKED, ['lines.0.qty', 'qtyTooLarge', 'four']),
      refused(EXITED, ['keeperEmployeeId', 'exited']),
      // Each code's own place and problem, and a shortage with its figure.
      refused(SHORT, ['lines.0.qty', 'qtyTooLarge', '4']),
      refused(SHORT, ['lines.0.itemId', 'insufficientStock', '4']),
      refused(SHORT, ['lines.0.qty', 'insufficientStock']),
      refused(UNIT_CHANGED, ['lines.0.qty', 'unitChanged']),
      refused(BLOCKED, ['lines.0.itemId', 'unitChanged']),
      refused(BLOCKED, ['lines.0.itemId', 'qtyTooLarge', '4']),
      refused(BLOCKED, ['lines.0.qty', 'notStocked']),
      refused(BLOCKED, ['lines.0.qty', 'noLines']),
      refused(INVALID, ['materialRequestId', 'notIssuable']),
      new Error('lost'),
    ])
      expect(issueRefusalWords(error)).toEqual([]);
  });

  it('is found by the box it is said at: a line, its quantity, or the recipient', () => {
    const words = [
      ...issueRefusalWords(
        refused(
          BLOCKED,
          ['materialRequestId', 'notIssuable'],
          ['lines.0.qty', 'qtyTooLarge', '4'],
          ['lines.1.mrLineId', 'unknownLine'],
        ),
      ),
      ...issueRefusalWords(refused(EXITED, ['recipientEmployeeId', 'exited'])),
    ];
    const at = (place: IssueRefusalPlace): string | undefined => issueRefusalAt(words, place)?.key;
    expect(at(on(0, 'qty'))).toBe(`${P}.lines.overLeft`);
    expect(at(on(1, 'mrLineId'))).toBe(`${P}.refusals.unknownLine`);
    expect(at({ recipient: true })).toBe(`${P}.refusals.recipientExited`);
    for (const place of [on(0, 'mrLineId'), on(1, 'qty'), on(2, 'qty')])
      expect(at(place), JSON.stringify(place)).toBeUndefined();
    expect(issueRefusalAt(words.slice(0, 3), { recipient: true })).toBeUndefined();
  });

  it('says how many are left inside its sentence, in the reader’s own digits', () => {
    for (const locale of ['ar', 'en'] as const) {
      const says = (left: number): string =>
        issueRefusalSentence(overIssuableWord(left), locale, (key, params) =>
          translate(locale, key, params),
        );
      expect(says(1250)).toContain(formatNumber(1250, locale));
      expect(says(0)).toBe(translate(locale, `${P}.lines.leftNone`));
      for (const left of [0, 1250]) expect(says(left)).not.toMatch(/\{\{|administration\./u);
    }
  });
});

describe('its alert', () => {
  const error = refused(
    BLOCKED,
    ['lines.0.qty', 'qtyTooLarge', '4'],
    ['lines.1.qty', 'qtyTooLarge', '0'],
    ['materialRequestId', 'notIssuable'],
  );

  it('says each on a line of its own, a line’s by its item, else by its number', () => {
    const itemName = (line: number): string | undefined => (line === 0 ? 'ورق تصوير' : undefined);
    expect(issueRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [
        t('administration.rfqs.refusals.onItem', {
          item: 'ورق تصوير',
          words: t(`${P}.lines.overLeft`, { qty: formatNumber(4, 'ar') }),
        }),
        t('administration.purchaseRequests.refusals.onLine', {
          n: formatNumber(2, 'ar'),
          words: t(`${P}.lines.leftNone`),
        }),
        t(`${P}.reasons.notIssuable`),
      ].join('\n'),
    );
  });

  it('leaves out what its screen says elsewhere, and says the code’s own where nothing is worded', () => {
    const shown = (place: IssueRefusalPlace): boolean => 'line' in place;
    expect(issueRefusalAlert(error, 'ar', t, { shown })).toBe(t(`${P}.reasons.notIssuable`));
    const unknown = refused(BLOCKED, ['x', 'y']);
    expect(issueRefusalAlert(unknown, 'ar', t)).toBe(errorMessage(unknown, 'ar'));
  });
});
