// What the server refuses of a stock issue's save, worded (P6 plan §4.4, §6.6; P6.W3b). Of its request: that
// nothing is issued on it any more, a line that is not its own or stands twice, and more than is left of a
// line, in the words the record marks a draft's line with. Of its recipient: that they have left. And a top
// bar on another branch, in the words every document of a warehouse says it with. What the store holds is no
// save's to refuse: the posting asks for it.
//
// Its alert says each thing refused on a line of its own, and names a line by its item, as the other
// documents of the warehouses do.
import {
  ErrorCodes,
  type AdministrationStockIssueDraftProblem,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber } from '../../../shared/lib/format';
import { carriedNumber, stockRefusalAlert, type StockAlertOptions } from './refusals';

const P = 'administration.stockIssues';
const OUT_OF_REACH_WORDS = 'administration.stockAdjustments.refusals.branchOutOfReach';

/** Where one detail is said: on a line, by its place among those that were sent, or on the recipient. */
export type IssueRefusalPlace = { line: number; part: 'mrLineId' | 'qty' } | { recipient: true };

export interface IssueRefusalWord {
  /** The catalog key that words it. */
  key: string;
  /** Its place, or null for the whole issue. */
  place: IssueRefusalPlace | null;
  /** What is left to issue of the line, which the words name. */
  left?: number;
}

const NOT_ISSUABLE = 'notIssuable' satisfies AdministrationStockIssueDraftProblem;
const OVER_LEFT = 'qtyTooLarge' satisfies AdministrationStockIssueDraftProblem;
const LINE_IDS = [
  'unknownLine',
  'duplicateLine',
] as const satisfies readonly AdministrationStockIssueDraftProblem[];

const LINE_DETAIL = /^lines\.(\d+)\.(mrLineId|qty)$/u;

/** More than is left of a line: the server's words and the form's own, before it is asked. */
export const overIssuableWord = (
  left: number,
  place: IssueRefusalPlace | null = null,
): IssueRefusalWord =>
  left === 0 ? { key: `${P}.lines.leftNone`, place } : { key: `${P}.lines.overLeft`, place, left };

const wording = (code: string, detail: ApiErrorDetail): IssueRefusalWord | null => {
  const field = detail.field ?? '';
  const is = (at: string, problem: string): boolean => field === at && detail.code === problem;
  switch (code) {
    case ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED: {
      if (is('materialRequestId', NOT_ISSUABLE)) {
        return { key: `${P}.reasons.${NOT_ISSUABLE}`, place: null };
      }
      const at = LINE_DETAIL.exec(field);
      if (at === null) return null;
      const line = Number(at[1]);
      if (at[2] === 'mrLineId') {
        const problem = LINE_IDS.find((one) => one === detail.code);
        return problem === undefined
          ? null
          : { key: `${P}.refusals.${problem}`, place: { line, part: 'mrLineId' } };
      }
      const left = detail.code === OVER_LEFT ? carriedNumber(detail) : null;
      return left === null ? null : overIssuableWord(left, { line, part: 'qty' });
    }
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

/** One detail in words: what is left of its line stands inside its sentence. */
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
  `${P}.reasons.${NOT_ISSUABLE}`,
  ...LINE_IDS.map((problem) => `${P}.refusals.${problem}`),
  `${P}.lines.overLeft`,
  `${P}.lines.leftNone`,
  `${P}.refusals.recipientExited`,
  OUT_OF_REACH_WORDS,
];
