// «طلبات أخرى لهذا الشخص» — every other application by this person, one short line each: where it
// came from, how it ended and at which stage. «عرض التفاصيل» opens everything else — the reason, who
// decided, when, every phase — in a side panel.
//
// Nothing is drawn for somebody who never applied before. A row from the old sheet is found by name
// only, so it says «محتمل» until a person holding `applicant.edit` says it is, or is not, the same;
// that question is asked in the panel, and the line says it is waiting.
import { useState } from 'react';
import { type ApplicationHistoryItemDto, type ImportedApplicationDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { Badge } from '../../../../../shared/ui/Badge';
import { Button } from '../../../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { formatDate } from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../../applicants/components/ApplicantStatusBadge';
import { useApplicationHistory, useDecidePastApplication } from '../api/past-application-queries';
import {
  DetailsPanel,
  PastRecordDetails,
  SystemApplicationDetails,
  formatDay,
} from './ApplicationDetails';
import { PastOutcome } from './PastApplicationFacts';
import { useStageLabel } from './stage-label';

export { useStageLabel } from './stage-label';

const MatchBadge = ({ item }: { item: ApplicationHistoryItemDto }): JSX.Element => {
  const t = useT();
  return (
    <Badge tone={item.certain ? 'brand' : 'warning'} size="sm">
      {t(`pastApplications.match.${item.matchedBy}`)}
    </Badge>
  );
};

export const SamePersonAnswer = ({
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
    <div className="w-full space-y-2">
      <p className="text-sm text-amber-900 dark:text-amber-200">
        {t('pastApplications.decide.question')}
      </p>
      <div className="flex gap-2">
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
      </div>
    </div>
  );
};

/** One application on one line, and the button that opens the rest. */
const Row = ({
  item,
  applicantId,
}: {
  item: ApplicationHistoryItemDto;
  applicantId: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const stageLabel = useStageLabel();
  const [open, setOpen] = useState(false);
  const system = item.source === 'system' ? item : null;
  const imported = item.source === 'imported' ? item : null;
  const name = system?.fullName ?? imported?.record.fullName ?? '';
  const rejected =
    system !== null ? system.status === 'rejected' : imported?.record.outcome === 'rejected';
  const stage =
    system !== null
      ? system.stage === null
        ? null
        : stageLabel(system.stage)
      : imported?.record.rejectedAt === null || imported === null
        ? null
        : t(`pastApplications.phase.${imported.record.rejectedAt}`);
  const when =
    system !== null
      ? formatDate(system.endedAt ?? system.appliedAt, locale)
      : imported?.record.examinedOn === null || imported === null
        ? null
        : formatDay(imported.record.examinedOn, locale);
  const waiting = imported !== null && !imported.certain;
  return (
    <li
      className={[
        'flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3',
        rejected ? 'border-s-4 border-s-red-500' : 'border-s-4 border-s-transparent',
      ].join(' ')}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {t(
              system !== null
                ? 'pastApplications.history.source.system'
                : 'pastApplications.history.source.sheet',
            )}
          </span>
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{name}</span>
          {system !== null ? (
            <ApplicantStatusBadge status={system.status} />
          ) : (
            imported !== null && <PastOutcome outcome={imported.record.outcome} rejectedAt={null} />
          )}
          <MatchBadge item={item} />
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {stage !== null &&
            t(rejected ? 'pastApplications.rejectedAt' : 'pastApplications.history.reached', {
              phase: stage,
            })}
          {stage !== null && when !== null && ' · '}
          {when}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('pastApplications.history.details')}
      </Button>
      {waiting && (
        <Can permission="applicant.edit">
          <span className="w-full text-xs text-amber-700 dark:text-amber-300">
            {t('pastApplications.history.waiting')}
          </span>
        </Can>
      )}
      {open && (
        <DetailsPanel
          title={name}
          description={t(
            system !== null
              ? 'pastApplications.history.source.system'
              : 'pastApplications.history.source.sheet',
          )}
          onClose={() => setOpen(false)}
          footer={
            imported !== null ? (
              <Can permission="applicant.edit">
                <SamePersonAnswer item={imported} applicantId={applicantId} />
              </Can>
            ) : undefined
          }
        >
          {system !== null ? (
            <SystemApplicationDetails item={system} />
          ) : (
            imported !== null && <PastRecordDetails record={imported.record} />
          )}
        </DetailsPanel>
      )}
    </li>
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
            <Row
              key={item.source === 'system' ? item.code : item.record.id}
              item={item}
              applicantId={applicantId}
            />
          ))}
        </ul>
      </CardBody>
    </Card>
  );
};
