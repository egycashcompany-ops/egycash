// Which of the three lists did not answer (marketing-module-design §5.2): its rows are missing from
// what is shown, so the reader is told by name, and an empty table never reads as «all linked».
import { type ClientSourceKey, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';

export const UnavailableSources = ({
  sources,
}: {
  sources: readonly ClientSourceKey[];
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (sources.length === 0) return null;
  const names = sources
    .map((source) => t(`marketing.sources.${source}`))
    .join(locale === 'ar' ? '، ' : ', ');
  return (
    <p
      role="status"
      data-marketing-unavailable=""
      className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {t('marketing.linking.unavailable', { names })}
    </p>
  );
};
