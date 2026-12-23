// When the figures on the screen were counted — beside the title, because a page left open on a desk
// has to say how old it is.
import { type ExecutiveFiguresDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatBusinessDateTime } from '../../../shared/lib/format';

export const AsOf = ({ dto }: { dto: ExecutiveFiguresDto | undefined }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (dto === undefined) return null;
  return (
    <span className="text-sm text-slate-500 dark:text-slate-400" data-as-of="">
      {t('executive.asOf', { at: formatBusinessDateTime(dto.asOf, locale) })}
    </span>
  );
};
