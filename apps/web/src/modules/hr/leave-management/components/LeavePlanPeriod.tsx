// One period of a leave proposal in words: «3 – 7 يناير», «28 يناير – 2 فبراير», one day alone.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatDate } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { type PlanPeriod } from '../lib/leave-plan';

/** The leave year opens and closes in December, so December alone needs its year to be told apart. */
const dayMonth = (date: string, locale: Locale): string =>
  formatDate(date, locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    ...(date.slice(5, 7) === '12' ? { year: 'numeric' } : {}),
  });

export const usePlanWords = (): {
  span: (period: PlanPeriod) => string;
  days: (count: number) => string;
} => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return {
    span: ({ from, to }) => {
      if (from === to) return dayMonth(from, locale);
      const start =
        locale === 'ar' && from.slice(0, 7) === to.slice(0, 7)
          ? formatDate(from, locale, { day: 'numeric', timeZone: 'UTC' })
          : dayMonth(from, locale);
      return t('leave.plan.span', { from: start, to: dayMonth(to, locale) });
    },
    days: (count) => t(pluralKey('leave.plan.days', locale, count), { count }),
  };
};
