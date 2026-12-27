// The server's «no», in the reader's words.
//
// A rule's refusal (422 `BUSINESS_RULE_VIOLATION`) carries an English sentence for a log and no code
// of its own; on these screens it always means the same thing — what was on the screen is no longer
// so — and the page has already read itself again behind the dialog. A purchase request, an order, a stock
// adjustment or a contract says it by codes of its own, whose words send the reader of its record to load it
// again: here there is none to load, and a dialog opened before the list was read asks about a version that
// is gone.
import { ErrorCodes, type Locale } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { type Translate } from './figure-view';

/** A request that has left the decision it was shown for, in its own module's words. */
const NOT_WAITING: ReadonlySet<string> = new Set([
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  ErrorCodes.MARKETING_INVALID_TRANSITION,
]);

export const refusalText = (
  t: Translate,
  locale: Locale,
  error: unknown,
  moved: 'executive.decide.moved' | 'executive.followUp.departmentGone',
): string => {
  if (!(error instanceof ApiError)) return errorMessage(error, locale);
  if (error.code === ErrorCodes.BUSINESS_RULE_VIOLATION) return t(moved);
  if (NOT_WAITING.has(error.code)) return t(moved);
  return error.code === ErrorCodes.STALE_DOCUMENT && moved === 'executive.decide.moved'
    ? t('executive.decide.changed')
    : errorMessage(error, locale);
};
