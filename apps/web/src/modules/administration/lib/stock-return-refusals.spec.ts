// What the server refuses of a stock return's save and of its posting, in words (P6 plan §4.4, §7.7; P6.W4a,
// P6.W4b): each detail the API sends of one, and the box it stands at; what may still come back of a line,
// which its words carry; and the alert, which says each once, on a line of its own, and a line's by its item.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
  ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS,
  ErrorCodes,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import {
  STOCK_RETURN_REFUSAL_KEYS,
  overReturnableWord,
  stockReturnRefusalAlert,
  stockReturnRefusalAt,
  stockReturnRefusalSentence,
  stockReturnRefusalWords,
  type StockReturnRefusalPlace,
} from './stock-return-refusals';

const P = 'administration.stockReturns';
const BACK = 'administration.supplierReturns';
const {
  ADMINISTRATION_ITEM_UNIT_CHANGED: UNIT,
  ADMINISTRATION_TRANSITION_BLOCKED: BLOCKED,
  ADMINISTRATION_WAREHOUSE_INACTIVE: RETIRED,
  VALIDATION_FAILED: INVALID,
} = ErrorCodes;
const t = (key: string, params?: Record<string, number | string>): string =>
  translate('ar', key, params);
/** As the API sends one: the figure that goes with «more than may come back» is its message. */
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

const on = (line: number, part: StockReturnRefusalPlace['part']): StockReturnRefusalPlace => ({
  line,
  part,
});
/** Each detail as the API sends it, and what it becomes. */
const ROWS = [
  [BLOCKED, 'lines', 'noLines', undefined, `${P}.refusals.noLines`, null],
  [BLOCKED, 'stockIssueId', 'notPosted', undefined, `${P}.refusals.notPosted`, null],
  [
    BLOCKED,
    'lines.1.issueLineId',
    'unknownLine',
    undefined,
    `${P}.refusals.unknownLine`,
    on(1, 'issueLineId'),
  ],
  [
    BLOCKED,
    'lines.2.issueLineId',
    'duplicateLine',
    undefined,
    `${P}.refusals.duplicateLine`,
    on(2, 'issueLineId'),
  ],
  [BLOCKED, 'lines.0.qty', 'qtyTooLarge', '4', `${BACK}.lines.overReturnable`, on(0, 'qty')],
  [BLOCKED, 'lines.3.qty', 'qtyTooLarge', '0', `${BACK}.refusals.qtyNone`, on(3, 'qty')],
  [
    BLOCKED,
    'lines.1.reason',
    'required',
    undefined,
    `${BACK}.lines.reasonWordsMissing`,
    on(1, 'reason'),
  ],
  [UNIT, 'lines.2.itemId', 'unitChanged', undefined, `${P}.lines.unitChanged`, on(2, 'itemId')],
  [
    INVALID,
    'branchId',
    'OUT_OF_REACH',
    undefined,
    'administration.stockAdjustments.refusals.branchOutOfReach',
    null,
  ],
] as const;

describe('a stock return’s refusal', () => {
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
    const words = stockReturnRefusalWords(
      refused(code, said === undefined ? [field, problem] : [field, problem, said]),
    );
    expect(words).toEqual([expect.objectContaining({ key, place })]);
    expect(words[0]?.left).toBe(said === '4' ? 4 : undefined);
    expect(STOCK_RETURN_REFUSAL_KEYS).toContain(key);
  });

  it('words every problem the contracts name for its draft and its posting, and lists no word beside', () => {
    const worded = ROWS.map(([, , problem]): string => problem);
    for (const problem of [
      ...ADMINISTRATION_STOCK_RETURN_DRAFT_PROBLEMS,
      ...ADMINISTRATION_STOCK_RETURN_POST_PROBLEMS,
    ])
      expect(worded, problem).toContain(problem);
    expect([...STOCK_RETURN_REFUSAL_KEYS].sort()).toEqual(ROWS.map(([, , , , key]) => key).sort());
  });

  it('has no word for a detail that is nobody’s, nor for an error that is not the server’s', () => {
    for (const error of [
      refused(BLOCKED, ['returnedByEmployeeId', 'noLines']),
      refused(BLOCKED, ['lines', 'notPosted']),
      refused(BLOCKED, ['stockIssueId', 'noLines']),
      refused(BLOCKED, ['lines.0.issueLineId', 'qtyTooLarge', '4']),
      // Nor is another problem of a quantity said as what may come back of it, though it carries a figure.
      refused(BLOCKED, ['lines.0.qty', 'unknownLine', '4']),
      refused(BLOCKED, ['lines.0.reason', 'unknownLine']),
      refused(BLOCKED, ['lines.0.itemId', 'unitChanged']),
      // What may come back is its message: with no figure there is nothing to say.
      refused(BLOCKED, ['lines.0.qty', 'qtyTooLarge', 'four']),
      refused(UNIT, ['lines.0.qty', 'unitChanged']),
      refused(UNIT, ['lines.0.itemId', 'unknownLine']),
      refused(RETIRED, ['stockIssueId', 'notPosted']),
      // The top bar's branch alone is out of reach by that name; a person's is a 404.
      refused(INVALID, ['returnedByEmployeeId', 'OUT_OF_REACH']),
      refused(INVALID, ['branchId', 'required']),
      refused(BLOCKED, ['branchId', 'OUT_OF_REACH']),
      new Error('lost'),
    ])
      expect(stockReturnRefusalWords(error), JSON.stringify(error)).toEqual([]);
  });

  it('is found by the box it is said at: a line, its quantity, or its reason (P6.W4b)', () => {
    const words = stockReturnRefusalWords(
      refused(
        BLOCKED,
        ['stockIssueId', 'notPosted'],
        ['lines.0.qty', 'qtyTooLarge', '4'],
        ['lines.1.issueLineId', 'unknownLine'],
        ['lines.1.reason', 'required'],
      ),
    );
    const at = (place: StockReturnRefusalPlace): string | undefined =>
      stockReturnRefusalAt(words, place)?.key;
    expect(at(on(0, 'qty'))).toBe(`${BACK}.lines.overReturnable`);
    expect(at(on(1, 'issueLineId'))).toBe(`${P}.refusals.unknownLine`);
    expect(at(on(1, 'reason'))).toBe(`${BACK}.lines.reasonWordsMissing`);
    // What is of the whole return stands at no box.
    for (const place of [on(0, 'issueLineId'), on(0, 'reason'), on(1, 'qty'), on(2, 'qty')])
      expect(at(place), JSON.stringify(place)).toBeUndefined();
  });

  it('says how many may come back inside its sentence, in the reader’s own digits', () => {
    for (const locale of ['ar', 'en'] as const) {
      const says = (left: number): string =>
        stockReturnRefusalSentence(overReturnableWord(left), locale, (key, params) =>
          translate(locale, key, params),
        );
      expect(says(1250)).toContain(formatNumber(1250, locale));
      expect(says(0)).toBe(translate(locale, `${BACK}.refusals.qtyNone`));
      for (const left of [0, 1250]) expect(says(left)).not.toMatch(/\{\{|administration\./u);
    }
  });
});

describe('its alert', () => {
  const error = refused(
    BLOCKED,
    ['lines.0.qty', 'qtyTooLarge', '4'],
    ['lines.1.qty', 'qtyTooLarge', '0'],
    ['stockIssueId', 'notPosted'],
  );

  it('says each on a line of its own, a line’s by its item, else by its number', () => {
    const itemName = (line: number): string | undefined => (line === 0 ? 'ورق تصوير' : undefined);
    expect(stockReturnRefusalAlert(error, 'ar', t, { itemName })).toBe(
      [
        t('administration.rfqs.refusals.onItem', {
          item: 'ورق تصوير',
          words: t(`${BACK}.lines.overReturnable`, { qty: formatNumber(4, 'ar') }),
        }),
        t('administration.purchaseRequests.refusals.onLine', {
          n: formatNumber(2, 'ar'),
          words: t(`${BACK}.refusals.qtyNone`),
        }),
        t(`${P}.refusals.notPosted`),
      ].join('\n'),
    );
  });

  it('leaves out what its screen says elsewhere (P6.W4b)', () => {
    const shown = ({ part }: StockReturnRefusalPlace): boolean => part === 'qty';
    expect(stockReturnRefusalAlert(error, 'ar', t, { shown })).toBe(t(`${P}.refusals.notPosted`));
  });

  it('says the code’s own words where nothing is worded, as of a store that takes no movement', () => {
    for (const unknown of [refused(BLOCKED, ['x', 'y']), refused(RETIRED)])
      expect(stockReturnRefusalAlert(unknown, 'ar', t)).toBe(errorMessage(unknown, 'ar'));
  });
});
