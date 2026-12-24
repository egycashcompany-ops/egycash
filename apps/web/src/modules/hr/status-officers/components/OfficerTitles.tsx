// A group's officers, as job titles (reporting lines design §4.7): «أنا عايز أحدد مسميات وظيفيه مش أشخاص».
//
// Under the list stands what a title means TODAY: who holds it, in which branch, and whether each has an
// active account. A title nobody holds is a group nobody works, and HR sees it here before an employee's
// day waits for nobody.
import { type Locale, type StatusOfficerJobTitleDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Badge } from '../../../../shared/ui/Badge';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { CloseIcon } from '../../../../shared/ui/icons';
import { localized } from '../../../../shared/lib/format';
import { OfficerBadge } from './PeoplePicker';

/**
 * The titles a pick leaves chosen, in the order they were picked; `null` when it is over the limit. One
 * chosen before and stopped since is on no list to pick from, and stays until it is removed.
 */
export const titlesPicked = (
  ids: readonly string[],
  offered: readonly StatusOfficerJobTitleDto[],
  chosen: readonly StatusOfficerJobTitleDto[],
  max: number,
): StatusOfficerJobTitleDto[] | null => {
  if (ids.length > max) return null;
  const known = new Map([...chosen, ...offered].map((title) => [title.jobTitleId, title]));
  return ids.flatMap((id) => known.get(id) ?? []);
};

const Holders = ({ title }: { title: StatusOfficerJobTitleDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (title.holderCount === 0) {
    return (
      <p className="text-xs text-amber-700 dark:text-amber-400">
        {t('hr.statusOfficers.titles.vacant')}
      </p>
    );
  }
  const more = title.holderCount - title.holders.length;
  return (
    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
      {title.holders.map((holder) => (
        <li key={holder.employeeId} className="flex flex-wrap items-center gap-1.5">
          <span>
            {localized(holder.name, locale)}
            {holder.branch !== null && ` — ${localized(holder.branch, locale)}`}
          </span>
          <OfficerBadge officer={holder} />
        </li>
      ))}
      {more > 0 && <li>{t('hr.statusOfficers.titles.more', { count: more })}</li>}
    </ul>
  );
};

export const OfficerTitles = ({
  value,
  offered,
  max,
  onChange,
}: {
  value: StatusOfficerJobTitleDto[];
  /** Every title of the company's list in use. */
  offered: readonly StatusOfficerJobTitleDto[];
  max: number;
  onChange: (next: StatusOfficerJobTitleDto[]) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const listed = new Set(offered.map((title) => title.jobTitleId));
  const options = [...offered, ...value.filter((title) => !listed.has(title.jobTitleId))];
  return (
    <div className="space-y-2">
      <MultiSelect
        label={t('hr.statusOfficers.field.titles')}
        options={options.map((title) => ({
          value: title.jobTitleId,
          label: localized(title.name, locale),
        }))}
        value={value.map((title) => title.jobTitleId)}
        onChange={(ids: string[]) => {
          const next = titlesPicked(ids, offered, value, max);
          if (next !== null) onChange(next);
        }}
      />
      {value.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t('hr.statusOfficers.field.officersNone')}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t('hr.statusOfficers.people.chosen')}>
          {value.map((title) => {
            const name = localized(title.name, locale);
            return (
              <li
                key={title.jobTitleId}
                className="space-y-1 rounded-lg border border-slate-200 py-2 pe-2 ps-3 dark:border-slate-700"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-100">
                    {name}
                    {!title.isActive && (
                      <Badge size="sm">{t('hr.statusOfficers.titles.stopped')}</Badge>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChange(value.filter((other) => other.jobTitleId !== title.jobTitleId))
                    }
                    aria-label={`${t('common.remove')} — ${name}`}
                    title={t('common.remove')}
                    className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Holders title={title} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
