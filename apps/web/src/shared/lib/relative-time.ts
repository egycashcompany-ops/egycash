// «قبل 5 دقائق», «أمس», «in 2 hours» — how long ago (or until) an instant is, in the page's
// language and the reader's digits («الأرقام»: Latin unless the reader chose Arabic-Indic). The
// formatter itself is `formatRelativeTime`, cached once per tag in `shared/lib/format`.
import { type Locale } from '@ecms/contracts';
import { formatRelativeTime } from './format';

export const relativeTimeText = (at: number, now: number, locale: Locale): string => {
  const seconds = Math.round((at - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size)
      return formatRelativeTime(Math.round(seconds / size), unit, locale);
  }
  return formatRelativeTime(0, 'second', locale);
};
