// What a leave refusal says to the reader, in the form, on the request's page and in the status
// officer's dialog.
import { ErrorCodes, type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { panelMessage } from '../../../../shared/ui/states/ErrorState';

/**
 * The leave rules a refusal names in its details, worded as the leave form words them
 * (`leave.rule.<rule>`), several joined as `errorMessage` joins names; null for any other refusal.
 * The shared table keys `BUSINESS_RULE`, so without this the reader would get the server's English.
 */
export const leaveRuleWords = (error: unknown, locale: Locale): string | null => {
  if (!(error instanceof ApiError) || error.code !== ErrorCodes.BUSINESS_RULE_VIOLATION)
    return null;
  const rules = [...new Set((error.details ?? []).map((detail) => detail.code))].flatMap((rule) => {
    const key = `leave.rule.${rule}`;
    const words = translate(locale, key);
    return words === key ? [] : [words];
  });
  return rules.length === 0 ? null : rules.join(locale === 'ar' ? '، ' : ', ');
};

/** A refusal on the leave screens: the rules it names, or a line that is never English in Arabic. */
export const leaveRefusalText = (error: unknown, locale: Locale): string =>
  leaveRuleWords(error, locale) ?? panelMessage(error, locale);
