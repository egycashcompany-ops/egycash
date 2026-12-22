// One application as a road: when they applied, each phase with who decided it, when and why, and
// how it ended.
import { Link } from 'react-router-dom';
import { type InquiryApplicationDto, type InquiryStepResult } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatDate, localized } from '../../../../shared/lib/format';
import { useStageLabel } from '../../recruitment/past-applications/components/stage-label';
import { type Standing } from './journey';
import { Chapter, type Stop } from './Road';

const TONE: Record<InquiryStepResult, Standing> = {
  passed: 'ok',
  rejected: 'bad',
  open: 'go',
  declined: 'warn',
  closed: 'off',
};

export const ApplicationStory = ({
  application: { applicant, steps, ending },
  reasonSaid = false,
}: {
  application: InquiryApplicationDto;
  /** The refusal is already read out at the top of the page; it is not said twice. */
  reasonSaid?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const stageLabel = useStageLabel();
  const day = (at: string | null): string | null => (at === null ? null : formatDate(at, locale));
  const rejected = applicant.status === 'rejected' && ending !== null;
  const refusedAt = rejected ? steps.findLast((s) => s.result === 'rejected')?.id : undefined;
  const why =
    !rejected || reasonSaid ? null : (ending.reason ?? t('pastApplications.history.noReason'));

  const stops: Stop[] = [
    { id: 'applied', title: t('inquiry.applied'), tone: 'ok', at: day(applicant.createdAt) },
    ...steps.map((step): Stop => ({
      id: step.id,
      title: stageLabel(step.stage),
      tone: TONE[step.result],
      result: t(`inquiry.step.${step.result}`),
      by: step.by === null ? null : localized(step.by, locale),
      at: day(step.at),
      reason: step.id === refusedAt ? why : step.reason,
    })),
    // A refusal is told where it happened; any other ending is a stop of its own.
    ...(ending === null || refusedAt !== undefined
      ? []
      : [
          {
            id: 'ending',
            title: t(`applicants.status.${applicant.status}`),
            tone: rejected
              ? ('bad' as const)
              : applicant.status === 'hired'
                ? ('ok' as const)
                : ('off' as const),
            by: ending.by === null ? null : localized(ending.by, locale),
            at: day(ending.at),
            reason: rejected ? why : ending.reason,
          },
        ]),
  ];

  return (
    <Chapter
      of="applicants"
      where={[applicant.placementLabel.position, applicant.placementLabel.branch]}
      actions={
        <Link to={`/applicants/${applicant.id}`} className="iq-link">
          {t('inquiry.openFile')}
        </Link>
      }
      stops={stops}
    />
  );
};
