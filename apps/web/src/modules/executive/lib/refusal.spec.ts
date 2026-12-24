// What a refused decision says on senior management's page: the page's own words, since a purchase
// request's, an order's and a contract's send the reader to load again a record that is not on it.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { type Translate } from './figure-view';
import { refusalText } from './refusal';

const t: Translate = (key, params) => translate('ar', key, params);
const refused = (code: string): ApiError => new ApiError(code, 'server english', 422);
const deciding = (error: unknown): string => refusalText(t, 'ar', error, 'executive.decide.moved');

describe('a refused decision', () => {
  it.each([
    ErrorCodes.BUSINESS_RULE_VIOLATION,
    ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
    ErrorCodes.MARKETING_INVALID_TRANSITION,
  ])('on a request no longer waiting says the list has been refreshed: %s', (code) => {
    expect(deciding(refused(code))).toBe(t('executive.decide.moved'));
  });

  it('on a request sent again meanwhile sends the reader to its new row', () => {
    expect(deciding(refused(ErrorCodes.STALE_DOCUMENT))).toBe(t('executive.decide.changed'));
  });

  it('is anything else’s own words', () => {
    for (const error of [refused(ErrorCodes.FORBIDDEN), new TypeError('offline')])
      expect(deciding(error)).toBe(errorMessage(error, 'ar'));
  });

  it('leaves a follow-up the words of its own page', () => {
    const stale = refused(ErrorCodes.STALE_DOCUMENT);
    expect(refusalText(t, 'ar', stale, 'executive.followUp.departmentGone')).toBe(
      errorMessage(stale, 'ar'),
    );
  });
});
