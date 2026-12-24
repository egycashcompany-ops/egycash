// «البديل في الإجازات» — a tab of «الإعدادات» (leave design §17): «دا خلينى أختار أنا الإدارات
// والمسميات الوظيفية اللى ممكن تعمل دا.. الباقي مش بيختار حد».
//
// Every active department of the company is a row, beside who in it names a substitute on regular
// and casual leave: nobody, everybody, or particular jobs. «تعديل» opens a small popup on one
// department, as «مسميات الوظائف لدى التأمينات» does on one job.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  LEAVE_SUBSTITUTE_CHOOSERS,
  type LeaveSubstituteChoosers,
  type LeaveSubstituteDepartmentDto,
  type Locale,
  type UpdateLeaveSubstituteDepartment,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  Field,
  SearchInput,
  toast,
} from '../../../../shared/ui';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { columnSearchMatches } from '../../../../shared/lib/column-filter';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import { useAppSelector } from '../../../../store';
import { SEARCH_FITS_TEXT } from '../../recruitment/job-offers/components/OfferFilters';
import {
  useLeaveSubstituteDepartments,
  useSaveLeaveSubstituteDepartment,
} from '../api/leave-queries';

/** Remembered across visits: this screen's search. */
const REMEMBERED_FILTERS = ['q'] as const;

/** The chosen jobs by name, in the order the department lists them. */
export const chosenJobs = (row: LeaveSubstituteDepartmentDto, locale: Locale): string[] =>
  row.jobs.filter((job) => row.jobTitleIds.includes(job.id)).map((job) => job.name[locale]);

/** Does the department hold every word searched — in its name or its chosen jobs? */
export const matchesSearch = (
  row: LeaveSubstituteDepartmentDto,
  locale: Locale,
  search: string,
): boolean => columnSearchMatches([row.name[locale], ...chosenJobs(row, locale)].join(' '), search);

/** The popup's request: the jobs go only with «مسميات وظيفية محددة». */
export const requestOf = (
  choosers: LeaveSubstituteChoosers,
  jobTitleIds: readonly string[],
): UpdateLeaveSubstituteDepartment => ({
  choosers,
  jobTitleIds: choosers === 'jobs' ? [...jobTitleIds] : [],
});

/** Has the popup changed what is kept, into something that can be saved? */
export const canSave = (
  row: LeaveSubstituteDepartmentDto,
  choosers: LeaveSubstituteChoosers,
  jobTitleIds: readonly string[],
): boolean => {
  const next = requestOf(choosers, jobTitleIds);
  if (next.choosers === 'jobs' && next.jobTitleIds.length === 0) return false;
  return (
    next.choosers !== row.choosers ||
    [...next.jobTitleIds].sort().join() !== [...row.jobTitleIds].sort().join()
  );
};

/** «تعديل» on one department: the department fixed, who names a substitute chosen. */
const EditDialog = ({
  row,
  onClose,
}: {
  row: LeaveSubstituteDepartmentDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const save = useSaveLeaveSubstituteDepartment();
  const [choosers, setChoosers] = useState<LeaveSubstituteChoosers>(row.choosers);
  const [jobTitleIds, setJobTitleIds] = useState<string[]>(row.jobTitleIds);
  const ready = canSave(row, choosers, jobTitleIds);

  const submit = async (): Promise<void> => {
    if (!ready) return;
    try {
      await save.mutateAsync({
        departmentCatalogId: row.departmentCatalogId,
        body: requestOf(choosers, jobTitleIds),
      });
      toast.success(t('leave.substitutes.saved'));
      onClose();
    } catch {
      // the error itself is surfaced globally
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      // Room for the open list of jobs, which the popup's edge would cut.
      tall={choosers === 'jobs'}
      title={t('leave.substitutes.editTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!ready} loading={save.isPending} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('leave.substitutes.department')}
          </p>
          <p className="mt-1 rounded-md bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
            {row.name[locale]}
          </p>
        </div>
        <Field label={t('leave.substitutes.who')}>
          {/* The Field's label is tied to no control, so the group carries the question itself. */}
          <div
            role="radiogroup"
            aria-label={t('leave.substitutes.who')}
            className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700 dark:text-slate-200"
          >
            {LEAVE_SUBSTITUTE_CHOOSERS.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="leave-substitute-choosers"
                  value={option}
                  checked={choosers === option}
                  onChange={() => setChoosers(option)}
                />
                {t(`leave.substitutes.choosers.${option}`)}
              </label>
            ))}
          </div>
        </Field>
        {choosers === 'jobs' && (
          <Field label={t('leave.substitutes.jobTitles')} required>
            <MultiSelect
              label={t('leave.substitutes.jobTitles')}
              options={row.jobs.map((job) => ({ value: job.id, label: job.name[locale] }))}
              value={jobTitleIds}
              onChange={setJobTitleIds}
              placeholder={t('common.select')}
              emptyText={t('leave.substitutes.noJobTitles')}
              showSelectedValues
              fullWidth
            />
          </Field>
        )}
      </div>
    </Dialog>
  );
};

export const LeaveSubstitutesPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, isLoading, isError, error, refetch } = useLeaveSubstituteDepartments();
  const [editing, setEditing] = useState<LeaveSubstituteDepartmentDto | null>(null);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  // Replaces rather than pushes: a search is a view of this screen, not a place to go Back to.
  const setSearch = (value: string): void => {
    const next = new URLSearchParams(sp);
    if (value === '') next.delete('q');
    else next.set('q', value);
    setSp(next, { replace: true });
  };
  const all = data?.rows ?? [];
  const rows = all.filter((row) => matchesSearch(row, locale, search));

  return (
    <PageContainer>
      <PageHeader
        title={t('hr.settings.tab.leave-substitutes')}
        breadcrumbs={[
          { label: t('hr.settings.title'), to: '/hr-settings' },
          { label: t('hr.settings.tab.leave-substitutes') },
        ]}
      />
      <Card>
        <CardHeader
          title={t('leave.substitutes.subtitle')}
          description={t('leave.substitutes.hint')}
        />
        <CardBody>
          {isLoading ? (
            <LoadingState />
          ) : isError ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <>
              <div className="mb-3 flex">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder={t('leave.substitutes.searchPlaceholder')}
                  className={SEARCH_FITS_TEXT}
                />
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 text-start font-semibold">
                        {t('leave.substitutes.department')}
                      </th>
                      <th className="px-3 py-2 text-start font-semibold">
                        {t('leave.substitutes.who')}
                      </th>
                      <th className="w-24 px-3 py-2" aria-label={t('common.edit')} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-6 text-center text-slate-500">
                          {t(
                            all.length === 0
                              ? 'leave.substitutes.empty'
                              : 'leave.substitutes.noMatch',
                          )}
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.departmentCatalogId}>
                          <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-100">
                            {row.name[locale]}
                          </td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                            {row.choosers === 'nobody' ? (
                              <span className="text-slate-400">—</span>
                            ) : row.choosers === 'everybody' ? (
                              t('leave.substitutes.choosers.everybody')
                            ) : (
                              chosenJobs(row, locale).join(locale === 'ar' ? '، ' : ', ')
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <Button size="sm" variant="secondary" onClick={() => setEditing(row)}>
                              {t('common.edit')}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardBody>
      </Card>
      {editing !== null && <EditDialog row={editing} onClose={() => setEditing(null)} />}
    </PageContainer>
  );
};
