// «طلبات أخرى لهذا الشخص» — every other application by this person, where each one ended, and HR's
// answer on the ones the system cannot be sure of.
//
// Each application is one box that answers the same four questions in the same place — at which
// stage, why, who decided, and when — whether it came from ECMS or from the old file. What the old
// file never recorded (who refused, and when) is said to be missing rather than left blank.
//
// Nothing is drawn for somebody who never applied before. A row from the old sheet is found by name
// only, so it says «محتمل» until a person holding `applicant.edit` says it is, or is not, the same.
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  type ApplicationHistoryItemDto,
  type ApplicationStageDto,
  type ImportedApplicationDto,
  type SystemApplicationDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { Badge } from '../../../../../shared/ui/Badge';
import { Button } from '../../../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { formatDate, formatDateTime, localized } from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../../applicants/components/ApplicantStatusBadge';
import { useApplicationHistory, useDecidePastApplication } from '../api/past-application-queries';
import { PastOutcome, PastPhases } from './PastApplicationFacts';

/** A stage in the reader's words: the round or the phase by its own name, else the stage's. */
export const useStageLabel = (): ((stage: ApplicationStageDto) => string) => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (stage) =>
    stage.name === null ? t(`recruitment.step.${stage.kind}`) : localized(stage.name, locale);
};

const MatchBadge = ({ item }: { item: ApplicationHistoryItemDto }): JSX.Element => {
  const t = useT();
  return (
    <Badge tone={item.certain ? 'brand' : 'warning'} size="sm">
      {t(`pastApplications.match.${item.matchedBy}`)}
    </Badge>
  );
};

/** One answer in the box; a missing one is said in grey, never left out. */
const Fact = ({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}): JSX.Element => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">{children}</dd>
  </div>
);

const Missing = ({ children }: { children: ReactNode }): JSX.Element => (
  <span className="text-slate-400 dark:text-slate-500">{children}</span>
);

/** The box: a red edge when it ended in a refusal, so a rejection is seen before it is read. */
const Box = ({
  rejected,
  source,
  title,
  badges,
  facts,
  footer,
}: {
  rejected: boolean;
  source: string;
  title: ReactNode;
  badges: ReactNode;
  facts: ReactNode;
  footer?: ReactNode;
}): JSX.Element => (
  <article
    className={[
      'rounded-lg border bg-white p-4 dark:bg-slate-900',
      rejected
        ? 'border-red-200 border-s-4 border-s-red-500 dark:border-red-900/60'
        : 'border-slate-200 dark:border-slate-800',
    ].join(' ')}
  >
    <header className="flex flex-wrap items-center gap-2">
      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {source}
      </span>
      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</span>
      {badges}
    </header>
    <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">{facts}</dl>
    {footer}
  </article>
);

const SystemItem = ({ item }: { item: SystemApplicationDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const stageLabel = useStageLabel();
  const rejected = item.status === 'rejected';
  const where = [item.position, item.branch].filter((part) => part !== null).join(' · ');
  return (
    <Box
      rejected={rejected}
      source={t('pastApplications.history.source.system')}
      title={
        item.applicantId === null ? (
          item.fullName
        ) : (
          <Link to={`/applicants/${item.applicantId}`} className="text-brand-600 hover:underline">
            {item.fullName}
          </Link>
        )
      }
      badges={
        <>
          <ApplicantStatusBadge status={item.status} />
          <MatchBadge item={item} />
        </>
      }
      facts={
        <>
          <Fact
            label={t(
              rejected
                ? 'pastApplications.history.rejectedStage'
                : 'pastApplications.history.stage',
            )}
          >
            {item.stage === null ? (
              <Missing>{t('pastApplications.history.unknown')}</Missing>
            ) : (
              <span className={rejected ? 'font-medium text-red-700 dark:text-red-300' : undefined}>
                {stageLabel(item.stage)}
              </span>
            )}
          </Fact>
          <Fact label={t('pastApplications.history.applied')}>
            {formatDate(item.appliedAt, locale)}
            {where !== '' && <span className="text-slate-500 dark:text-slate-400"> · {where}</span>}
          </Fact>
          {item.endedAt !== null && (
            <>
              <Fact label={t('pastApplications.history.decidedBy')}>
                {item.decidedBy === null ? (
                  <Missing>{t('pastApplications.history.unknown')}</Missing>
                ) : (
                  localized(item.decidedBy, locale)
                )}
              </Fact>
              <Fact label={t('pastApplications.history.when')}>
                {formatDateTime(item.endedAt, locale)}
              </Fact>
            </>
          )}
          {item.status !== 'new' && item.status !== 'hired' && (
            <Fact label={t('pastApplications.history.reason')} wide>
              {item.reason === null ? (
                <Missing>{t('pastApplications.history.noReason')}</Missing>
              ) : (
                <span dir="auto" className="whitespace-pre-line">
                  {item.reason}
                </span>
              )}
            </Fact>
          )}
        </>
      }
    />
  );
};

const SamePersonAnswer = ({
  item,
  applicantId,
}: {
  item: ImportedApplicationDto;
  applicantId: string;
}): JSX.Element => {
  const t = useT();
  const decide = useDecidePastApplication(applicantId);
  const answer = (samePerson: boolean | null): void =>
    decide.mutate({ recordId: item.record.id, samePerson });
  if (item.certain) {
    return (
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="ghost" loading={decide.isPending} onClick={() => answer(null)}>
          {t('pastApplications.decide.undo')}
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-2 dark:bg-amber-950/30">
      <span className="text-sm text-amber-900 dark:text-amber-200">
        {t('pastApplications.decide.question')}
      </span>
      <span className="flex gap-2">
        <Button size="sm" loading={decide.isPending} onClick={() => answer(true)}>
          {t('pastApplications.decide.same')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={decide.isPending}
          onClick={() => answer(false)}
        >
          {t('pastApplications.decide.notSame')}
        </Button>
      </span>
    </div>
  );
};

const ImportedItem = ({
  item,
  applicantId,
}: {
  item: ImportedApplicationDto;
  applicantId: string;
}): JSX.Element => {
  const t = useT();
  const { record } = item;
  const notInSheet = <Missing>{t('pastApplications.history.notInSheet')}</Missing>;
  const job = [record.jobTitle, record.site].filter((part) => part !== null).join(' · ');
  const others = [
    [t('pastApplications.columns.hiring'), record.hiringText],
    [t('pastApplications.columns.armament'), record.armamentText],
  ].filter((pair): pair is [string, string] => pair[1] !== null);
  return (
    <Box
      rejected={record.outcome === 'rejected'}
      source={t('pastApplications.history.source.sheet')}
      title={record.fullName}
      badges={
        <>
          <PastOutcome outcome={record.outcome} rejectedAt={null} />
          <MatchBadge item={item} />
        </>
      }
      facts={
        <>
          <Fact
            label={t(
              record.rejectedAt === null
                ? 'pastApplications.history.stage'
                : 'pastApplications.history.rejectedStage',
            )}
          >
            {record.rejectedAt === null ? (
              <Missing>{t('pastApplications.history.notRejected')}</Missing>
            ) : (
              <span className="font-medium text-red-700 dark:text-red-300">
                {t(`pastApplications.phase.${record.rejectedAt}`)}
              </span>
            )}
          </Fact>
          <Fact label={t('pastApplications.history.job')}>{job === '' ? notInSheet : job}</Fact>
          <Fact label={t('pastApplications.history.decidedBy')}>{notInSheet}</Fact>
          <Fact label={t('pastApplications.history.when')}>{notInSheet}</Fact>
          <Fact label={t('pastApplications.history.reason')} wide>
            {record.notes === null ? (
              <Missing>{t('pastApplications.history.noReason')}</Missing>
            ) : (
              <span dir="auto" className="whitespace-pre-line">
                {record.notes}
              </span>
            )}
          </Fact>
          {record.phases.length > 0 && (
            <Fact label={t('pastApplications.columns.phases')} wide>
              <PastPhases record={record} />
            </Fact>
          )}
          {others.map(([label, value]) => (
            <Fact key={label} label={label}>
              <span dir="auto">{value}</span>
            </Fact>
          ))}
        </>
      }
      footer={
        <Can permission="applicant.edit">
          <SamePersonAnswer item={item} applicantId={applicantId} />
        </Can>
      }
    />
  );
};

export const ApplicationHistoryCard = ({
  applicantId,
}: {
  applicantId: string;
}): JSX.Element | null => {
  const t = useT();
  const { data } = useApplicationHistory(applicantId);
  if (data === undefined || data.items.length === 0) return null;
  return (
    <Card className="mb-4">
      <CardHeader
        title={t('pastApplications.history.title')}
        description={t('pastApplications.history.hint')}
      />
      <CardBody>
        <div className="space-y-3">
          {data.items.map((item) =>
            item.source === 'system' ? (
              <SystemItem key={item.code} item={item} />
            ) : (
              <ImportedItem key={item.record.id} item={item} applicantId={applicantId} />
            ),
          )}
        </div>
      </CardBody>
    </Card>
  );
};
