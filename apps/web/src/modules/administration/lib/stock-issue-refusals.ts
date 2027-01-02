// What the server refuses of a stock issue, worded (P6 plan §4.4, §6.6; P6.W3b, P6.W5a): of its posting, and of
// a save among it, for the posting asks the request again all that a save does. Of the request: that nothing is
// issued on it any more, a line that is not its own or stands twice, and more than is left of a line, in the
// words the record marks a draft's line with. Of its recipient: that they have left. Of a save alone: a top bar
// on another branch, in the words every document of a warehouse says it with. Of a posting alone: no line, more
// than the store holds, an item that no store keeps now, and a unit that changed since. That the store takes no
// movement is said in the code's own words.
//
// Its alert says each thing refused on a line of its own, and names a line by its item, as the other
// documents of the warehouses do.
import {
  ErrorCodes,
  type AdministrationStockIssuePostProblem,
  type AdministrationStockLegProblem,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber } from '../../../shared/lib/format';
import { carriedNumber, stockRefusalAlert, type StockAlertOptions } from './refusals';
import { shortMark } from './stock-issue-view';

const P = 'administration.stockIssues';
const OUT_OF_REACH_WORDS = 'administration.stockAdjustments.refusals.branchOutOfReach';

type LinePart = 'itemId' | 'mrLineId' | 'qty';

/** Where one detail is said: on a line, by its place among those the issue has, or on the recipient. */
export type IssueRefusalPlace = { line: number; part: LinePart } | { recipient: true };

export interface IssueRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole issue. */
  place: IssueRefusalPlace | null;
  /** What is left to issue of the line, or on hand of its item, which the words name. */
  left?: number;
}

const NO_LINES = 'noLines' satisfies AdministrationStockIssuePostProblem;
const NOT_ISSUABLE = 'notIssuable' satisfies AdministrationStockIssuePostProblem;
const OVER_LEFT = 'qtyTooLarge' satisfies AdministrationStockIssuePostProblem;
const LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationStockIssuePostProblem[];
/** The ledger's words, not the issue's own. */
const INSUFFICIENT = 'insufficientStock' satisfies AdministrationStockLegProblem;
const UNIT_CHANGED = 'unitChanged' satisfies AdministrationStockLegProblem;
const NOT_STOCKED = 'notStocked' satisfies AdministrationStockLegProblem;

const LINE_DETAIL = /^lines\.(\d+)\.(itemId|mrLineId|qty)$/u;

/** More than is left of a line: the server's words and the form's own, before it is asked. */
export const overIssuableWord = (
  left: number,
  place: IssueRefusalPlace | null = null,
): IssueRefusalWord =>
  left === 0 ? { key: `${P}.lines.leftNone`, place } : { key: `${P}.lines.overLeft`, place, left };

/** More than there is of a line's item, in the words that mark it on the record. */
const shortWord = (there: number, place: IssueRefusalPlace): IssueRefusalWord => {
  const { key, qty } = shortMark(there);
  return { key, place, ...(qty === undefined ? {} : { left: qty }) };
};

const wording = (code: string, detail: ApiErrorDetail): IssueRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  const at = LINE_DETAIL.exec(field);
  const place = at === null ? null : { line: Number(at[1]), part: at[2] as LinePart };
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      if (place === null) {
        if (is('lines', NO_LINES)) return { key: `${P}.refusals.noLines`, place };
        return is('materialRequestId', NOT_ISSUABLE)
          ? { key: `${P}.reasons.${NOT_ISSUABLE}`, place }
          : null;
      }
      if (place.part === 'mrLineId') {
        const problem = LINE_IDS.find((one) => one === detail.code);
        return problem === undefined ? null : { key: `${P}.refusals.${problem}`, place };
      }
      if (place.part === 'itemId') {
        return detail.code === NOT_STOCKED ? { key: `${P}.lines.notStocked`, place } : null;
      }
      if (detail.code !== OVER_LEFT) return null;
      const left = carriedNumber(detail);
      return left === null ? null : overIssuableWord(left, place);
    }
    case ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK: {
      const there = carriedNumber(detail);
      return there !== null && place?.part === 'qty' && detail.code === INSUFFICIENT
        ? shortWord(there, place)
        : null;
    }
    case ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED:
      return place?.part === 'itemId' && detail.code === UNIT_CHANGED
        ? { key: `${P}.lines.unitChanged`, place }
        : null;
    case ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED:
      return is('recipientEmployeeId', 'exited')
        ? { key: `${P}.refusals.recipientExited`, place: { recipient: true } }
        : null;
    // The create files an issue on its request's store, under the top bar's choice (ADR-028).
    case ErrorCodes.VALIDATION_FAILED:
      return is('branchId', 'OUT_OF_REACH') ? { key: OUT_OF_REACH_WORDS, place: null } : null;
    default:
      return null;
  }
};

/** Every detail of its refusal this module words, each with its place, in the order sent. */
export const issueRefusalWords = (error: unknown): IssueRefusalWord[] => {
  if (!(error instanceof ApiError)) return [];
  return (error.details ?? []).flatMap((detail) => wording(error.code, detail) ?? []);
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** One detail in words: what is left of its line, or on hand of its item, stands inside its sentence. */
export const issueRefusalSentence = (
  { key, left }: IssueRefusalWord,
  locale: Locale,
  t: Translate,
): string => t(key, left === undefined ? {} : { qty: formatNumber(left, locale) });

/** The first detail placed there, for the box that draws it. */
export const issueRefusalAt = (
  words: readonly IssueRefusalWord[],
  at: IssueRefusalPlace,
): IssueRefusalWord | undefined =>
  words.find(({ place }) => {
    if (place === null) return false;
    if ('recipient' in at) return 'recipient' in place;
    return 'line' in place && place.line === at.line && place.part === at.part;
  });

/** The alert's sentence for its refusal. */
export const issueRefusalAlert = (
  error: unknown,
  locale: Locale,
  t: Translate,
  options: StockAlertOptions<IssueRefusalPlace> = {},
): string =>
  stockRefusalAlert(
    error,
    issueRefusalWords(error),
    (word) => issueRefusalSentence(word, locale, t),
    locale,
    t,
    options,
  );

/** Every catalog key `issueRefusalWords` answers: what the module's i18n spec checks. */
export const ISSUE_REFUSAL_KEYS: readonly string[] = [
  `${P}.refusals.noLines`,
  `${P}.reasons.${NOT_ISSUABLE}`,
  ...LINE_IDS.map((problem) => `${P}.refusals.${problem}`),
  `${P}.lines.overLeft`,
  `${P}.lines.leftNone`,
  `${P}.refusals.recipientExited`,
  shortMark(0).key,
  shortMark(1).key,
  `${P}.lines.unitChanged`,
  `${P}.lines.notStocked`,
  OUT_OF_REACH_WORDS,
];
