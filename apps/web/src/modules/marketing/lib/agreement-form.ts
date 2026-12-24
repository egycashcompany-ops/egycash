// What the forms of a contract and of an annex say alike: a day that does not fit, in the reader's words.
import { type MarketingDateProblem } from '@ecms/contracts';

/** The catalog key of what is wrong with a day: its box, then why. */
export const dayProblemKey = (field: string, problem: string): string =>
  `marketing.agreements.days.${field}.${problem}`;

/** Its words' key when the problem, or a refusal, is about this box; undefined for another box. */
export const dayProblemOf = (
  field: string,
  problem: MarketingDateProblem | { field: string; problem: string } | null,
): string | undefined =>
  problem === null || problem.field !== field ? undefined : dayProblemKey(field, problem.problem);
