// The server's «no», in the reader's words.
//
// A rule's refusal (422 `BUSINESS_RULE_VIOLATION`) carries an English sentence for a log and no code
// of its own; on these screens it always means the same thing — what was on the screen is no longer
// so — and the page has already read itself again behind the dialog.
import { ErrorCodes, type Locale } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { type Translate } from './figure-view';

export const refusalText = (
  t: Translate,
  locale: Locale,
  error: unknown,
  moved: 'executive.decide.moved' | 'executive.followUp.departmentGone',
): string =>
  error instanceof ApiError && error.code === ErrorCodes.BUSINESS_RULE_VIOLATION
    ? t(moved)
    : errorMessage(error, locale);
