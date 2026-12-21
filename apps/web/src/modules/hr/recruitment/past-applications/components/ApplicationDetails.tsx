// Everything known about one earlier application, opened from a «عرض التفاصيل» button: at which
// stage it ended, why, who decided, when, and every phase. The same answers in the same places for
// an ECMS application and for a row of the old file; what the old file never recorded is said to be
// missing rather than left out.
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { type PastApplicationDto, type SystemApplicationDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { SideLayer } from '../../../../../shared/ui/SideLayer';
import { StatusBadge, type Tone } from '../../../../../shared/ui/Badge';
import { formatDate, formatDateTime, localized } from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../../applicants/components/ApplicantStatusBadge';
import { useStageLabel } from './stage-label';
import { PastOutcome } from './PastApplicationFacts';

/** A `YYYY-MM-DD` day in the reader's language, read as that day wherever the reader is. */
export const formatDay = (day: string, locale: Parameters<typeof formatDate>[1]): string =>
  formatDate(`${day}T12:00:00`, locale);

const Fact = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="border-b border-slate-100 py-3 last:border-b-0 dark:border-slate-800">
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">{children}</dd>
  </div>
);

const Missing = ({ children }: { children: ReactNode }): JSX.Element => (
  <span className="text-slate-400 dark:text-slate-500">{children}</span>
);

const Reason = ({ text }: { text: string | null }): JSX.Element => {
  const t = useT();
  return text === null ? (
    <Missing>{t('pastApplications.history.noReason')}</Missing>
  ) : (
    <span
      dir="auto"
      className="block whitespace-pre-line rounded-md bg-slate-50 px-3 py-2 dark:bg-slate-800/60"
    >
      {text}
    </span>
  );
};

const RESULT_TONE: Record<PastApplicationDto['phases'][number]['result'], Tone> = {
  passed: 'success',
  rejected: 'danger',
  other: 'neutral',
};

/** One row of the old file, read out in full. */
export const PastRecordDetails = ({ record }: { record: PastApplicationDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const notInSheet = <Missing>{t('pastApplications.history.notInSheet')}</Missing>;
  const job = [record.jobTitle, record.site].filter((part) => part !== null).join(' · ');
  return (
    <dl>
      <Fact label={t('pastApplications.columns.oldResult')}>
        <PastOutcome outcome={record.outcome} rejectedAt={null} />
      </Fact>
      <Fact label={t('pastApplications.history.rejectedStage')}>
        {record.rejectedAt === null ? (
          <Missing>{t('pastApplications.history.notRejected')}</Missing>
        ) : (
          <span className="font-semibold text-red-700 dark:text-red-300">
            {t(`pastApplications.phase.${record.rejectedAt}`)}
          </span>
        )}
      </Fact>
      <Fact label={t('pastApplications.history.reason')}>
        <Reason text={record.notes} />
      </Fact>
      <Fact label={t('pastApplications.history.examinedOn')}>
        {record.examinedOn === null ? notInSheet : formatDay(record.examinedOn, locale)}
      </Fact>
      <Fact label={t('pastApplications.history.decidedBy')}>{notInSheet}</Fact>
      <Fact label={t('pastApplications.history.job')}>{job === '' ? notInSheet : job}</Fact>
      <Fact label={t('pastApplications.columns.phases')}>
        {record.phases.length === 0 ? (
          notInSheet
        ) : (
          <ul className="space-y-1.5">
            {record.phases.map(({ phase, result, text }) => (
              <li key={phase} className="flex items-center justify-between gap-3">
                <span>{t(`pastApplications.phase.${phase}`)}</span>
                <StatusBadge tone={RESULT_TONE[result]} label={text} />
              </li>
            ))}
          </ul>
        )}
      </Fact>
      {record.hiringText !== null && (
        <Fact label={t('pastApplications.columns.hiring')}>
          <span dir="auto">{record.hiringText}</span>
        </Fact>
      )}
      {record.armamentText !== null && (
        <Fact label={t('pastApplications.columns.armament')}>
          <span dir="auto">{record.armamentText}</span>
        </Fact>
      )}
      <Fact label={t('pastApplications.history.file')}>
        <span dir="auto">{record.fileName}</span>
        <span className="text-slate-500 dark:text-slate-400">
          {' · '}
          {t('pastApplications.history.importedOn', {
            date: formatDate(record.importedAt, locale),
          })}
        </span>
      </Fact>
    </dl>
  );
};

/** One ECMS application, read out in full. */
export const SystemApplicationDetails = ({ item }: { item: SystemApplicationDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const stageLabel = useStageLabel();
  const rejected = item.status === 'rejected';
  const unknown = <Missing>{t('pastApplications.history.unknown')}</Missing>;
  const where = [item.position, item.branch].filter((part) => part !== null).join(' · ');
  return (
    <dl>
      <Fact label={t('pastApplications.history.status')}>
        <ApplicantStatusBadge status={item.status} />
      </Fact>
      <Fact
        label={t(
          rejected ? 'pastApplications.history.rejectedStage' : 'pastApplications.history.stage',
        )}
      >
        {item.stage === null ? (
          unknown
        ) : (
          <span className={rejected ? 'font-semibold text-red-700 dark:text-red-300' : undefined}>
            {stageLabel(item.stage)}
          </span>
        )}
      </Fact>
      {item.status !== 'new' && item.status !== 'hired' && (
        <Fact label={t('pastApplications.history.reason')}>
          <Reason text={item.reason} />
        </Fact>
      )}
      {item.endedAt !== null && (
        <>
          <Fact label={t('pastApplications.history.decidedBy')}>
            {item.decidedBy === null ? unknown : localized(item.decidedBy, locale)}
          </Fact>
          <Fact label={t('pastApplications.history.when')}>
            {formatDateTime(item.endedAt, locale)}
          </Fact>
        </>
      )}
      <Fact label={t('pastApplications.history.applied')}>
        {formatDate(item.appliedAt, locale)}
      </Fact>
      {where !== '' && <Fact label={t('pastApplications.history.job')}>{where}</Fact>}
      <Fact label={t('pastApplications.history.applicationFile')}>
        {item.applicantId === null ? (
          item.code
        ) : (
          <Link to={`/applicants/${item.applicantId}`} className="text-brand-600 hover:underline">
            {item.code}
          </Link>
        )}
      </Fact>
    </dl>
  );
};

/** The side panel the details open in. */
export const DetailsPanel = ({
  title,
  description,
  onClose,
  footer,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}): JSX.Element => (
  <SideLayer open onClose={onClose} title={title} description={description} footer={footer}>
    {children}
  </SideLayer>
);
