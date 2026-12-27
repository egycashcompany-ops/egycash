// A distance in the reader's words — shared by the refused attempts, which HR reads, and the
// attendance card, which the employee does, so one distance is written one way. Apart from the
// attempt dialog, which holds a map: the card opens with the home page and needs none.
import { type Locale } from '@ecms/contracts';
import { type useT } from '../../../../../platform/localization/useT';
import { readerNumberFormat } from '../../../../../shared/lib/format';

type Translate = ReturnType<typeof useT>;

/** The reader's digits («الأرقام»): Latin unless the reader chose Arabic-Indic. */
const numberFormat = (locale: Locale, fractionDigits: 0 | 1): Intl.NumberFormat =>
  readerNumberFormat(locale, { maximumFractionDigits: fractionDigits });

/** «350 م» under a kilometre, «12.4 كم» from one up — a home across the city reads as one. */
export const attemptDistanceText = (meters: number, locale: Locale, t: Translate): string => {
  const whole = Math.round(Math.max(0, meters));
  return whole < 1000
    ? t('attendance.attempts.meters', { n: numberFormat(locale, 0).format(whole) })
    : t('attendance.attempts.kilometers', { n: numberFormat(locale, 1).format(whole / 1000) });
};
