// «طلبات أخرى لهذا الشخص» — every other application by this person, where each one ended, and HR's
// answer on the ones the system cannot be sure of.
//
// Nothing is drawn for somebody who never applied before. A row from the old sheet is found by name
// only, so it says «محتمل» until a person holding `applicant.edit` says it is, or is not, the same.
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
import { formatDate, localized } from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../../applicants/components/ApplicantStatusBadge';
import { useApplicationHistory, useDecidePastApplication } from '../api/past-application-queries';
import { PastOutcome, PastPhases, PastRemarks } from './PastApplicationFacts';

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

const SystemItem = ({ item }: { item: SystemApplicationDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const stageLabel = useStageLabel();
  const facts = [
    t(
      item.earlier ? 'pastApplications.history.appliedOn' : 'pastApplications.history.appliedLater',
      {
        date: formatDate(item.appliedAt, locale),
      },
    ),
    item.endedAt === null
      ? null
      : t('pastApplications.history.endedOn', { date: formatDate(item.endedAt, locale) }),
    item.position,
    item.branch,
  ];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {item.applicantId === null ? (
          <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
            {item.fullName}
          </span>
        ) : (
          <Link
            to={`/applicants/${item.applicantId}`}
            className="text-sm font-medium text-brand-600 hover:underline"
          >
            {item.fullName}
          </Link>
        )}
        <ApplicantStatusBadge status={item.status} />
        {item.stage !== null && (
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {t(
              item.status === 'rejected'
                ? 'pastApplications.rejectedAt'
                : 'pastApplications.history.reached',
              { phase: stageLabel(item.stage) },
            )}
          </span>
        )}
        <MatchBadge item={item} />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {facts.filter((fact) => fact !== null).join(' · ')}
      </p>
      {item.reason !== null && (
        <p className="text-xs text-slate-600 dark:text-slate-300">
          <span className="text-slate-400 dark:text-slate-500">
            {t('pastApplications.history.reason')}:{' '}
          </span>
          <span dir="auto">{item.reason}</span>
        </p>
      )}
    </div>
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
      <Button size="sm" variant="ghost" loading={decide.isPending} onClick={() => answer(null)}>
        {t('pastApplications.decide.undo')}
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {t('pastApplications.decide.question')}
      </span>
      <Button size="sm" variant="secondary" loading={decide.isPending} onClick={() => answer(true)}>
        {t('pastApplications.decide.same')}
      </Button>
      <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => answer(false)}>
        {t('pastApplications.decide.notSame')}
      </Button>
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
  const facts = [t('pastApplications.history.fromSheet'), record.jobTitle, record.site];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {record.fullName}
        </span>
        <PastOutcome outcome={record.outcome} rejectedAt={record.rejectedAt} />
        <MatchBadge item={item} />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {facts.filter((fact) => fact !== null).join(' · ')}
      </p>
      <PastPhases record={record} />
      <PastRemarks record={record} />
      <Can permission="applicant.edit">
        <SamePersonAnswer item={item} applicantId={applicantId} />
      </Can>
    </div>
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
      <CardBody padded={false}>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.items.map((item) => (
            <li key={item.source === 'system' ? item.code : item.record.id} className="px-5 py-3">
              {item.source === 'system' ? (
                <SystemItem item={item} />
              ) : (
                <ImportedItem item={item} applicantId={applicantId} />
              )}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
};
