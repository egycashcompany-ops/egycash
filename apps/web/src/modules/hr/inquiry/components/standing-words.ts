// Where somebody stands, in one line: «مرفوض في المقابلة».
import { type InquiryRowDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useStageLabel } from '../../recruitment/past-applications/components/stage-label';

export const useStandingWords = (): ((row: InquiryRowDto) => string) => {
  const t = useT();
  const stageLabel = useStageLabel();
  return (row) => {
    if (row.group === 'employees') return t(`employees.status.${row.status}`);
    if (row.group === 'past') {
      return row.outcome === 'rejected' && row.rejectedAt !== null
        ? t('pastApplications.rejectedAt', { phase: t(`pastApplications.phase.${row.rejectedAt}`) })
        : t(`pastApplications.outcome.${row.outcome}`);
    }
    const status = t(`applicants.status.${row.status}`);
    if (row.stage === null || row.status === 'hired') return status;
    const phase = stageLabel(row.stage);
    if (row.status === 'rejected') return t('pastApplications.rejectedAt', { phase });
    return row.status === 'new' ? t('inquiry.nowAt', { phase }) : `${status} · ${phase}`;
  };
};
