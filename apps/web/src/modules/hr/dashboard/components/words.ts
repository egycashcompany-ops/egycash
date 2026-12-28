// The HR home page's wording of counts, shares and ages, in the reader's language and digits.
import { type LocalizedString, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber, formatPercent, localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { daysSince } from '../lib/hr-dashboard';

export interface Words {
  t: ReturnType<typeof useT>;
  locale: Locale;
  n: (value: number) => string;
  /** A share of 0–100, a dash where there is nothing it is a share of. */
  pct: (value: number | null) => string;
  name: (value: LocalizedString | null) => string;
  /** «411 موظفًا». */
  people: (count: number) => string;
  /** «الأقدم منذ 12 يومًا». */
  oldest: (at: string) => string;
}

export const useWords = (): Words => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const n = (value: number): string => formatNumber(value, locale);
  return {
    t,
    locale,
    n,
    pct: (value) => formatPercent(value, locale),
    name: (value) => (value === null ? '—' : localized(value, locale)),
    people: (count) => t(pluralKey('hrDashboard.people', locale, count), { count: n(count) }),
    oldest: (at) => {
      const days = daysSince(at, new Date());
      return days === 0
        ? t('hrDashboard.oldestToday')
        : t('hrDashboard.oldest', {
            days: t(pluralKey('hrDashboard.days', locale, days), { count: n(days) }),
          });
    },
  };
};
