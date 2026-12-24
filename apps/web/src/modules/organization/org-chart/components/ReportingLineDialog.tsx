// «يتبع» — which job this one answers to (P-ORG-4 §4.8, docs/12-planning/reporting-lines-design.md).
//
// «أحدد تبعيه كل مسمي لغيره من خلال زر فى نهاية مربع كل مسمي». One choice for the whole company, a
// different one for a branch where that is needed, and under them who the job's people would answer to
// by name: a line names jobs, and the names are how somebody sees they chose the right one. The
// preview is the server's, asked with the draft, so it also says beforehand what the save would refuse.
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ErrorCodes,
  REPORTING_EXCEPTIONS_MAX,
  type Locale,
  type OrgChartBoxDto,
  type OrgChartDepartmentDto,
  type OrgChartDto,
  type OrgChartJobDto,
  type OrgChartJobPlaceDto,
  type PreviewReportingLine,
  type ReportingPeopleDto,
  type ReportingPreviewDto,
  type ReportingPreviewGroupDto,
  type SetReportingLine,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { type ApiError } from '../../../../shared/lib/api-client';
import { cn } from '../../../../shared/lib/cn';
import { errorMessage, jobsInError } from '../../../../shared/lib/errors';
import { localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { useSettled } from '../../../../shared/lib/useSettled';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Select } from '../../../../shared/ui/form';
import { SearchableSelect, type SearchableOption } from '../../../../shared/ui/SearchableSelect';
import { Spinner } from '../../../../shared/ui/Spinner';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { boxChoices, boxLabel } from '../lib/chart-model';
import { isRefusal, useClearPersonalLines, useReportingPreview } from '../org-chart-queries';

/** The choice «أعلى الهيكل», beside the boxes' ids. */
const TOP = 'top';

interface ExceptionRow {
  branchId: string;
  toPlaceId: string;
}

/** The names, «أو» between them, and how many are not named. */
const Names = ({
  people,
  branch,
  locale,
}: {
  people: ReportingPeopleDto;
  /** The branch the line is about: a manager who works elsewhere is shown with theirs. */
  branch: string;
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  const names = people.named.map((person) => {
    const elsewhere = person.branch === null ? '' : localized(person.branch, locale);
    const about = [
      person.jobTitle === null ? '' : localized(person.jobTitle, locale),
      elsewhere === branch ? '' : elsewhere,
    ].filter((part) => part !== '');
    return about.length === 0 ? person.name : `${person.name} (${about.join(' · ')})`;
  });
  const more = people.count - people.named.length;
  return (
    <>
      {names.join(` ${t('organization.chart.reporting.or')} `)}
      {more > 0 &&
        ` ${t(pluralKey('organization.chart.reporting.more', locale, more), { n: more })}`}
    </>
  );
};

const PreviewGroup = ({
  group,
  locale,
}: {
  group: ReportingPreviewGroupDto;
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  const branch = localized(group.branch, locale);
  const { managers, handledBy } = group;
  return (
    <li>
      <span className="font-medium text-slate-700 dark:text-slate-200">
        {t(pluralKey('organization.chart.reporting.inBranch', locale, group.employeeCount), {
          n: group.employeeCount,
          branch,
        })}
      </span>{' '}
      {managers.count > 0 ? (
        <Names people={managers} branch={branch} locale={locale} />
      ) : (
        t(
          group.gap === 'vacant'
            ? 'organization.chart.reporting.vacant'
            : 'organization.chart.reporting.noManager',
        )
      )}
      {managers.count > 1 && handledBy === null && (
        <> {t('organization.chart.reporting.anyDecides')}</>
      )}
      {handledBy !== null && (
        <span className="block text-xs text-slate-500 dark:text-slate-400">
          {handledBy.count === 0 ? (
            t('organization.chart.reporting.requestsToHr')
          ) : (
            <>
              {t('organization.chart.reporting.requestsTo')}{' '}
              <Names people={handledBy} branch={branch} locale={locale} />
            </>
          )}
        </span>
      )}
    </li>
  );
};

/** Who the box's people would answer to, a line per branch and set of managers. */
export const ReportingPreview = ({
  preview,
  locale,
  clearing = false,
  onClearPersonal,
}: {
  preview: ReportingPreviewDto;
  locale: Locale;
  clearing?: boolean;
  /** «إعادتهم إلى الشجرة», for the people whose manager was named for them alone. */
  onClearPersonal?: () => void;
}): JSX.Element => {
  const t = useT();
  if (preview.employeeCount === 0) return <p>{t('organization.chart.reporting.nobody')}</p>;
  return (
    <>
      <p className="font-medium text-slate-800 dark:text-slate-100">
        {t(pluralKey('organization.chart.reporting.after', locale, preview.employeeCount), {
          n: preview.employeeCount,
        })}
      </p>
      <ul className="space-y-1.5">
        {preview.groups.map((group, index) => (
          <PreviewGroup key={index} group={group} locale={locale} />
        ))}
      </ul>
      {preview.personalCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
          <span>
            {t(pluralKey('organization.chart.reporting.personal', locale, preview.personalCount), {
              n: preview.personalCount,
            })}
          </span>
          {onClearPersonal !== undefined && (
            <Button size="sm" variant="secondary" loading={clearing} onClick={onClearPersonal}>
              {t('organization.chart.reporting.clearPersonal')}
            </Button>
          )}
        </div>
      )}
    </>
  );
};

export const ReportingLineDialog = ({
  chart,
  department,
  job,
  place,
  locale,
  pending,
  onClose,
  onStale,
  onSubmit,
}: {
  chart: OrgChartDto;
  department: OrgChartDepartmentDto;
  job: OrgChartJobDto;
  /** The job's box as the chart had it when the dialog was opened. */
  place: OrgChartJobPlaceDto;
  locale: Locale;
  pending: boolean;
  onClose: () => void;
  /** The line was changed by somebody else since the chart was read: the page says so and reads it. */
  onStale: (error: ApiError) => void;
  onSubmit: (line: SetReportingLine) => void;
}): JSX.Element => {
  const t = useT();
  const stored = place.reporting;
  const clearPersonal = useClearPersonalLines();
  const [to, setTo] = useState(stored?.isTop === true ? TOP : (stored?.to?.placeId ?? ''));
  const [exceptions, setExceptions] = useState<ExceptionRow[]>(
    () =>
      stored?.exceptions.map((exception) => ({
        branchId: exception.branchId,
        // A target that is gone leaves its branch to be chosen again, or removed.
        toPlaceId: exception.to?.placeId ?? '',
      })) ?? [],
  );

  const options = useMemo((): SearchableOption[] => {
    const shown = boxChoices(
      chart,
      { placeId: place.id, departmentCatalogId: place.departmentCatalogId },
      locale,
    ).map((box) => ({ value: box.placeId, label: box.label }));
    const listed = new Set(shown.map((option) => option.value));
    // A box this line already names, stopped since: kept while the line keeps it.
    const kept = [stored?.to ?? null, ...(stored?.exceptions ?? []).map(({ to: box }) => box)]
      .filter((box): box is OrgChartBoxDto => box !== null && !listed.has(box.placeId))
      .filter((box, index, all) => all.findIndex((b) => b.placeId === box.placeId) === index)
      .map((box) => ({
        value: box.placeId,
        label: t('organization.chart.reporting.stoppedJob', { job: boxLabel(box, locale) }),
      }));
    return [...shown, ...kept];
  }, [chart, place, stored, locale, t]);

  const isTop = to === TOP;
  const rows = isTop ? [] : exceptions;
  const complete = rows.every((row) => row.branchId !== '' && row.toPlaceId !== '');
  const line: SetReportingLine = {
    toPlaceId: isTop || to === '' ? null : to,
    isTop,
    exceptions: rows,
    basedOn: stored?.version ?? 0,
  };
  // Compared by content: the draft is a new object on every render.
  const lineJson = JSON.stringify(line);
  const settledJson = useSettled(lineJson, 300);
  const draft = useMemo((): PreviewReportingLine | null => {
    const settled = JSON.parse(settledJson) as SetReportingLine;
    const ready = settled.exceptions.every((row) => row.branchId !== '' && row.toPlaceId !== '');
    return ready ? { placeId: place.id, ...settled } : null;
  }, [settledJson, place.id]);
  // Not while it is being saved: the answer would be judged against the version the save replaces.
  const preview = useReportingPreview(pending ? null : draft);
  const refusal = isRefusal(preview.error) ? preview.error : null;
  const stale = refusal?.code === ErrorCodes.STALE_DOCUMENT ? refusal : null;
  useEffect(() => {
    if (stale !== null) onStale(stale);
    // Once per refusal: the page's callback is a new function on every render.
  }, [stale]);

  // The department's branches, the ones the line already names, and any other the job's people work
  // in: somebody seconded to a branch without this department follows that branch's exception too.
  const branches = useMemo(() => {
    const byId = new Map(department.branches.map((branch) => [branch.id, branch.name]));
    for (const { branchId, branch } of [
      ...(stored?.exceptions ?? []),
      ...(preview.data?.groups ?? []),
    ]) {
      if (!byId.has(branchId)) byId.set(branchId, branch);
    }
    return [...byId].map(([id, name]) => ({ id, name: localized(name, locale) }));
  }, [department, stored, preview.data, locale]);
  const unchanged =
    lineJson ===
    JSON.stringify({
      toPlaceId: stored?.to?.placeId ?? null,
      isTop: stored?.isTop ?? false,
      exceptions: (stored?.exceptions ?? []).map((exception) => ({
        branchId: exception.branchId,
        toPlaceId: exception.to?.placeId ?? '',
      })),
      basedOn: stored?.version ?? 0,
    } satisfies SetReportingLine);
  const blocked = !complete || unchanged || (refusal !== null && settledJson === lineJson);

  const freeBranch = (row: ExceptionRow, id: string): boolean =>
    row.branchId === id || !exceptions.some((other) => other.branchId === id);
  const change = (index: number, patch: Partial<ExceptionRow>): void =>
    setExceptions((now) => now.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const section =
    place.sectionCatalogId === null
      ? null
      : department.sections.find((s) => s.sectionCatalogId === place.sectionCatalogId);

  return (
    <Dialog
      open
      tall
      size="lg"
      dismissOnOutsideClick={false}
      onClose={onClose}
      title={t('organization.chart.reporting.title', { job: localized(job.name, locale) })}
      description={[
        localized(department.name, locale),
        ...(section == null ? [] : [localized(section.name, locale)]),
      ].join(' › ')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={pending}
            disabled={blocked}
            onClick={() => {
              if (!blocked) onSubmit(line);
            }}
          >
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Field
          label={t('organization.chart.reporting.job')}
          hint={t('organization.chart.reporting.jobHint')}
        >
          <SearchableSelect
            value={to}
            onChange={setTo}
            ariaLabel={t('organization.chart.reporting.job')}
            options={[
              { value: TOP, label: t('organization.chart.reporting.topChoice') },
              ...options,
            ]}
            placeholder={t('organization.chart.reporting.none')}
          />
        </Field>

        {!isTop && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('organization.chart.reporting.exceptions')}
            </legend>
            {exceptions.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <div className="w-full sm:w-48 sm:shrink-0">
                  <Select
                    aria-label={t('organization.chart.reporting.branch')}
                    value={row.branchId}
                    onChange={(e) => change(index, { branchId: e.target.value })}
                  >
                    <option value="">{t('organization.chart.reporting.branch')}</option>
                    {branches
                      .filter((branch) => freeBranch(row, branch.id))
                      .map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name}
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="min-w-0 flex-1">
                  <SearchableSelect
                    ariaLabel={t('organization.chart.reporting.job')}
                    value={row.toPlaceId}
                    onChange={(toPlaceId) => change(index, { toPlaceId })}
                    options={options}
                    placeholder={t('organization.chart.reporting.job')}
                  />
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t('organization.chart.reporting.removeException')}
                  title={t('organization.chart.reporting.removeException')}
                  onClick={() => setExceptions((now) => now.filter((_, i) => i !== index))}
                >
                  ✕
                </Button>
              </div>
            ))}
            {exceptions.length < Math.min(branches.length, REPORTING_EXCEPTIONS_MAX) && (
              <Button
                size="sm"
                variant="ghost-brand"
                onClick={() => setExceptions((now) => [...now, { branchId: '', toPlaceId: '' }])}
              >
                + {t('organization.chart.reporting.addException')}
              </Button>
            )}
          </fieldset>
        )}

        <section
          aria-live="polite"
          className={cn(
            'space-y-2 rounded-lg border p-4 text-sm text-slate-600 dark:text-slate-300',
            refusal === null
              ? 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/40'
              : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950',
          )}
        >
          {!complete ? (
            <p>{t('organization.chart.reporting.finishException')}</p>
          ) : preview.error !== null ? (
            <>
              <p className="font-medium text-amber-800 dark:text-amber-200">
                {refusal === null
                  ? t('organization.chart.reporting.previewFailed')
                  : errorMessage(refusal, locale)}
              </p>
              {refusal?.code === ErrorCodes.REPORTING_LOOP && (
                <p>
                  {jobsInError(refusal, locale).map((job, index) => (
                    <Fragment key={index}>
                      {index > 0 && (locale === 'ar' ? ' ← ' : ' → ')}
                      <bdi>{job}</bdi>
                    </Fragment>
                  ))}
                </p>
              )}
            </>
          ) : preview.data === undefined ? (
            <Spinner />
          ) : (
            <ReportingPreview
              preview={preview.data}
              locale={locale}
              clearing={clearPersonal.isPending}
              onClearPersonal={() =>
                clearPersonal.mutate(place.id, {
                  onSuccess: () => toast.success(t('organization.chart.reporting.personalCleared')),
                })
              }
            />
          )}
        </section>
      </div>
    </Dialog>
  );
};
