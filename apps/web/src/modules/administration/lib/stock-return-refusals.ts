// What the server refuses of a stock return, worded (P6 plan §4.4, §7.7; P6.W4a, P6.W4b): of its posting, and
// of a save among it, for the posting asks the issue again all that a save does. Of the whole return: that it
// has no line, that its issue is not posted, and, of a save, a top bar on another branch, in the words every
// document of a warehouse says it with. Of a line: that it is not its issue's own or stands twice, more than
// may still come back of it, the reason «other» without its words, and a unit that changed since. That the
// store takes no movement is said in the code's own words.
//
// Its alert says each thing refused on a line of its own, and names a line by its item, as the other
// documents of the warehouses do.
import {
  ErrorCodes,
  type AdministrationStockReturnPostProblem,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber } from '../../../shared/lib/format';
import { carriedNumber, stockRefusalAlert, type StockAlertOptions } from './refusals';
import { REASON_WORDS_MISSING, overReturnableMark } from './stock-return-view';

const P = 'administration.stockReturns';
const OUT_OF_REACH_WORDS = 'administration.stockAdjustments.refusals.branchOutOfReach';

type LinePart = 'issueLineId' | 'itemId' | 'qty' | 'reason';

/** Where one detail is said: on a part of a line, by its place among those the return has. */
export interface StockReturnRefusalPlace {
  line: number;
  part: LinePart;
}

export interface StockReturnRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole return. */
  place: StockReturnRefusalPlace | null;
  /** What may still come back of the line, which the words name. */
  left?: number;
}

const NO_LINES = 'noLines' satisfies AdministrationStockReturnPostProblem;
const NOT_POSTED = 'notPosted' satisfies AdministrationStockReturnPostProblem;
const OVER_RETURNABLE = 'qtyTooLarge' satisfies AdministrationStockReturnPostProblem;
const REASON_WORDS = 'required' satisfies AdministrationStockReturnPostProblem;
const LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationStockReturnPostProblem[];
/** The ledger's word, not the return's own. */
const UNIT_CHANGED = 'unitChanged';

const LINE_DETAIL = /^lines\.(\d+)\.(issueLineId|itemId|qty|reason)$/u;

/** More than may still come back of a line: the server's words and the form's own, before it is asked. */
export const overReturnableWord = (
  left: number,
  place: StockReturnRefusalPlace | null = null,
): StockReturnRefusalWord => {
  const { key, qty } = overReturnableMark(left);
  return { key, place, ...(qty === undefined ? {} : { left: qty }) };
};

const wording = (code: string, detail: ApiErrorDetail): StockReturnRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = LINE_DETAIL.exec(field);
  const place = at === null ? null : { line: Number(at[1]), part: at[2] as LinePart };
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      if (place === null) {
        if (is('lines', NO_LINES)) return { key: `${P}.refusals.noLines`, place };
        return is('stockIssueId', NOT_POSTED) ? { key: `${P}.refusals.notPosted`, place } : null;
      }
      if (place.part === 'issueLineId') {
        const problem = LINE_IDS.find((one) => one === detail.code);
        return problem === undefined ? null : { key: `${P}.refusals.${problem}`, place };
      }
      if (place.part === 'reason') {
        return detail.code === REASON_WORDS ? { key: REASON_WORDS_MISSING, place } : null;
      }
      if (place.part !== 'qty' || detail.code !== OVER_RETURNABLE) return null;
      const left = carriedNumber(detail);
      return left === null ? null : overReturnableWord(left, place);
    }
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return place?.part === 'itemId' && detail.code === UNIT_CHANGED
        ? { key: `${P}.lines.unitChanged`, place }
        : null;
    // The create files a return on its issue's store, under the top bar's choice (ADR-028).
    case ErrorCodes.VALIDATION_FAILED:
      return is('branchId', 'OUT_OF_REACH') ? { key: OUT_OF_REACH_WORDS, place: null } : null;
    default:
      return null;
  }
};

/** Every detail of its refusal this module words, each with its place, in the order sent. */
export const stockReturnRefusalWords = (error: unknown): StockReturnRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => wording(error.code, detail) ?? []);
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** One detail in words: what may still come back of its line stands inside its sentence. */
export const stockReturnRefusalSentence = (
  { key, left }: StockReturnRefusalWord,
  locale: Locale,
  t: Translate,
): string => t(key, left === undefined ? {} : { qty: formatNumber(left, locale) });

/** The first detail placed there, for the box that draws it. */
export const stockReturnRefusalAt = (
  words: readonly StockReturnRefusalWord[],
  at: StockReturnRefusalPlace,
): StockReturnRefusalWord | undefined =>
  words.find(({ place }) => place !== null && place.line === at.line && place.part === at.part);

/** The alert's sentence for its refusal. */
export const stockReturnRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  options: StockAlertOptions<StockReturnRefusalPlace> = {},
): string =>
  stockRefusalAlert(
    error,
    stockReturnRefusalWords(error),
    (word) => stockReturnRefusalSentence(word, locale, t),
    locale,
    t,
    options,
  );

/** Every catalog key `stockReturnRefusalWords` answers: what the module's i18n spec checks. */
export const STOCK_RETURN_REFUSAL_KEYS: readonly string[] = [
  `${P}.refusals.noLines`,
  `${P}.refusals.notPosted`,
  ...LINE_IDS.map((problem) => `${P}.refusals.${problem}`),
  overReturnableMark(0).key,
  overReturnableMark(1).key,
  REASON_WORDS_MISSING,
  `${P}.lines.unitChanged`,
  OUT_OF_REACH_WORDS,
];
