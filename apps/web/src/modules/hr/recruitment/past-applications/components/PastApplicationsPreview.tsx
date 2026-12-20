// What the old applicants' sheet holds, before anything is saved: one sentence first, then what will
// be written, how their applications ended, where the refused were refused, the lines worth knowing
// about, and the people in it who are already ECMS applicants with where they stand.
import { Link } from 'react-router-dom';
import {
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  type PastApplicationOutcome,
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

const COUNT_TONE = {
  brand:
    'border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200',
  amber:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  slate:
    'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200',
} as const;

export const Count = ({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: number;
  tone?: keyof typeof COUNT_TONE;
}): JSX.Element => {
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div className={`rounded-lg border px-3 py-2 ${COUNT_TONE[tone]}`}>
      <dt className="text-xs opacity-80">{label}</dt>
      <dd className="text-xl font-semibold">{formatNumber(value, locale)}</dd>
    </div>
  );
};

const BAR_TONE: Record<PastApplicationOutcome | 'phase', string> = {
  rejected: 'bg-red-500',
  hired: 'bg-emerald-500',
  readyToHire: 'bg-sky-500',
  notHired: 'bg-slate-400',
  phase: 'bg-red-400',
};

/** A labelled line whose length is its share of the whole — read at a glance, no sums needed. */
const Bars = ({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { key: string; label: string; value: number; tone: string }[];
  total: number;
}): JSX.Element => {
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <h4 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h4>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key} className="text-sm">
            <div className="flex justify-between gap-2 text-slate-700 dark:text-slate-200">
              <span>{row.label}</span>
              <span className="font-medium tabular-nums">{formatNumber(row.value, locale)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full ${row.tone}`}
                style={{
                  width: `${total === 0 || row.value === 0 ? 0 : Math.max(2, (row.value / total) * 100)}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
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
    <details className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <summary className="cursor-pointer font-medium">
        {t('pastApplications.upload.remarksTitle', { count: n(remarks.length) })}
      </summary>
      <ul className="mt-2 list-disc space-y-1 ps-5">
        {remarks.map((remark) => (
          <li key={remark}>{remark}</li>
        ))}
      </ul>
    </details>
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
  const locale = useAppSelector((state) => state.locale.locale);
  const n = (count: number): string => formatNumber(count, locale);
  const rejected = preview.outcomes.rejected;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-700 dark:text-slate-200">
        {t('pastApplications.upload.summary', {
          people: n(preview.people),
          rejected: n(rejected),
        })}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        <Count tone="brand" label={t('pastApplications.upload.added')} value={preview.added} />
        <Count tone="amber" label={t('pastApplications.upload.updated')} value={preview.updated} />
        <Count label={t('pastApplications.upload.unchanged')} value={preview.unchanged} />
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <Bars
          title={t('pastApplications.upload.outcomesTitle')}
          total={preview.people}
          rows={PAST_APPLICATION_OUTCOMES.map((outcome) => ({
            key: outcome,
            label: t(`pastApplications.outcome.${outcome}`),
            value: preview.outcomes[outcome],
            tone: BAR_TONE[outcome],
          }))}
        />
        <Bars
          title={t('pastApplications.upload.rejectedTitle')}
          total={rejected}
          rows={PAST_APPLICATION_PHASES.map((phase) => ({
            key: phase,
            label: t(`pastApplications.phase.${phase}`),
            value: preview.rejectedAt[phase],
            tone: BAR_TONE.phase,
          }))}
        />
      </div>
      <Remarks preview={preview} />
      <Matches preview={preview} />
    </div>
  );
};
