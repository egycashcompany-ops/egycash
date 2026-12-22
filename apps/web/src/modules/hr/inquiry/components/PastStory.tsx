// An application from before ECMS, off the old sheet: each phase with the word typed for it.
import { type PastApplicationDto, type PastApplicationPhaseResult } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatDay } from '../../recruitment/past-applications/components/ApplicationDetails';
import { PastRemarks } from '../../recruitment/past-applications/components/PastApplicationFacts';
import { type Standing } from './journey';
import { Chapter } from './Road';

const TONE: Record<PastApplicationPhaseResult, Standing> = {
  passed: 'ok',
  rejected: 'bad',
  other: 'off',
};

export const PastStory = ({ record }: { record: PastApplicationDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const hasRemarks = [record.hiringText, record.armamentText, record.notes].some((v) => v !== null);
  return (
    <Chapter
      of="past"
      where={[
        record.jobTitle,
        record.site,
        record.examinedOn === null ? null : formatDay(record.examinedOn, locale),
      ]}
      stops={[
        ...record.phases.map(({ phase, result, text }) => ({
          id: phase,
          title: t(`pastApplications.phase.${phase}`),
          tone: TONE[result],
          result: text,
        })),
        ...(record.outcome === 'rejected'
          ? []
          : [
              {
                id: 'outcome',
                title: t(`pastApplications.outcome.${record.outcome}`),
                tone: record.outcome === 'notHired' ? ('off' as const) : ('ok' as const),
              },
            ]),
      ]}
    >
      {hasRemarks && (
        <div className="iq-body space-y-1 border-t border-slate-200 dark:border-slate-700">
          <PastRemarks record={record} />
        </div>
      )}
    </Chapter>
  );
};
