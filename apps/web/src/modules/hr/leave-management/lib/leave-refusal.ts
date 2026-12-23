// What a leave refusal says to the reader, in the form, on the request's page and in the status
// officer's dialog.
import { ErrorCodes, type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';

/**
 * A refusal in the reader's words.
 *
 *  · A leave rule broken (`BUSINESS_RULE_VIOLATION`) names each rule in its details, worded as the
 *    leave form words them (`leave.rule.<rule>`), several joined as `errorMessage` joins names. The
 *    shared table keys `BUSINESS_RULE`, so without this the reader would get the server's English.
 *  · Every other refusal — the status officer's own codes among them,
 *    `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED` whose details are reasons rather than leave rules —
 *    through the shared `errorMessage`.
 */
export const leaveRefusalText = (error: unknown, locale: Locale): string => {
  if (error instanceof ApiError && error.code === ErrorCodes.BUSINESS_RULE_VIOLATION) {
    const rules = [...new Set((error.details ?? []).map((detail) => detail.code))].flatMap(
      (rule) => {
        const key = `leave.rule.${rule}`;
        const words = translate(locale, key);
        return words === key ? [] : [words];
      },
    );
    if (rules.length > 0) return rules.join(locale === 'ar' ? '، ' : ', ');
  }
  return errorMessage(error, locale);
};
