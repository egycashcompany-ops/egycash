// What the old applicants' sheet holds, before anything is saved: the counts, the lines worth
// knowing about, and the people in it who are already ECMS applicants with where they stand.
import { Link } from 'react-router-dom';
import {
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  type PastApplicationsImportMatchDto,
  type PastApplicationsImportPreviewDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { formatDate, formatNumber } from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../../applicants/components/ApplicantStatusBadge';
import { useStageLabel } from './ApplicationHistoryCard';
import { PastOutcome } from './PastApplicationFacts';

type Preview = PastApplicationsImportPreviewDto;
type Match = PastApplicationsImportMatchDto;

export const Count = ({ label, value }: { label: string; value: number }): JSX.Element => {
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-lg font-semibold text-slate-900 dark:text-slate-100">
        {formatNumber(value, locale)}
      </dd>
    </div>
  );
};

/** The lines a reader should know of before pressing the button; nothing when there are none. */
const Remarks = ({ preview }: { preview: Preview }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const n = (count: number): string => formatNumber(count, locale);
  const { repeatedLines, namelessLines } = preview;
  const remarks = [
    repeatedLines > 0 && t('pastApplications.upload.repeatedLines', { count: n(repeatedLines) }),
    namelessLines > 0 && t('pastApplications.upload.namelessLines', { count: n(namelessLines) }),
    ...preview.unknownResults.map((u) =>
      t('pastApplications.upload.unknownResult', {
        text: u.text,
        phase: t(`pastApplications.phase.${u.phase}`),
        count: n(u.count),
      }),
    ),
    ...preview.unknownSites.map((u) =>
      t('pastApplications.upload.unknownSite', { site: u.site, count: n(u.count) }),
    ),
  ].filter((remark) => remark !== false);
  if (remarks.length === 0) return null;
  return (
    <ul className="list-disc space-y-1 rounded-lg bg-amber-50 py-2 pe-3 ps-7 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
      {remarks.map((remark) => (
        <li key={remark}>{remark}</li>
      ))}
    </ul>
  );
};

const useMatchColumns = (): Column<Match>[] => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const stageLabel = useStageLabel();
  return [
    {
      key: 'row',
      header: t('pastApplications.columns.row'),
      render: (m) => formatNumber(m.row, locale),
    },
    { key: 'name', header: t('pastApplications.columns.sheetName'), render: (m) => m.fullName },
    {
      key: 'outcome',
      header: t('pastApplications.columns.oldResult'),
      render: (m) => <PastOutcome outcome={m.outcome} rejectedAt={m.rejectedAt} />,
    },
    {
      key: 'applicant',
      header: t('pastApplications.columns.inEcms'),
      render: ({ applicant }) =>
        applicant.id === null ? (
          applicant.fullName
        ) : (
          // In another tab: opening it here would drop the sheet that was just checked.
          <Link
            to={`/applicants/${applicant.id}`}
            target="_blank"
            rel="noreferrer"
            className="text-brand-600 hover:underline"
          >
            {applicant.fullName}
          </Link>
        ),
    },
    {
      key: 'stands',
      header: t('pastApplications.columns.stands'),
      render: ({ applicant }) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <ApplicantStatusBadge status={applicant.status} />
          {applicant.stage !== null && (
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {stageLabel(applicant.stage)}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'appliedAt',
      header: t('applicants.columns.created'),
      render: (m) => formatDate(m.applicant.appliedAt, locale),
    },
  ];
};

const Matches = ({ preview }: { preview: Preview }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const columns = useMatchColumns();
  const { matches, matchesTotal } = preview;
  const shown = t('pastApplications.upload.matchesShown', {
    count: formatNumber(matches.length, locale),
  });
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
        {t('pastApplications.upload.matchesTitle', { count: formatNumber(matchesTotal, locale) })}
      </h4>
      {matchesTotal === 0 ? (
        <p className="text-sm text-slate-500">{t('pastApplications.upload.noMatches')}</p>
      ) : (
        <>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('pastApplications.upload.matchesHint')}
            {matchesTotal > matches.length && ` ${shown}`}
          </p>
          <div className="max-h-72 overflow-y-auto">
            <DataTable
              columns={columns}
              rows={matches}
              rowKey={(m) => `${String(m.row)}-${m.applicant.code}`}
            />
          </div>
        </>
      )}
    </section>
  );
};

export const PastApplicationsPreview = ({ preview }: { preview: Preview }): JSX.Element => {
  const t = useT();
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Count label={t('pastApplications.upload.people')} value={preview.people} />
        <Count label={t('pastApplications.upload.added')} value={preview.added} />
        <Count label={t('pastApplications.upload.updated')} value={preview.updated} />
        <Count label={t('pastApplications.upload.unchanged')} value={preview.unchanged} />
        {PAST_APPLICATION_OUTCOMES.map((outcome) => (
          <Count
            key={outcome}
            label={t(`pastApplications.outcome.${outcome}`)}
            value={preview.outcomes[outcome]}
          />
        ))}
        {PAST_APPLICATION_PHASES.filter((phase) => preview.rejectedAt[phase] > 0).map((phase) => (
          <Count
            key={phase}
            label={t('pastApplications.rejectedAt', {
              phase: t(`pastApplications.phase.${phase}`),
            })}
            value={preview.rejectedAt[phase]}
          />
        ))}
      </dl>
      <Remarks preview={preview} />
      <Matches preview={preview} />
    </div>
  );
};
