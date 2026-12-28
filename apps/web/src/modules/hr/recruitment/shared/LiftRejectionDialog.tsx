// Change the decision that rejected a candidate, from wherever they are shown as rejected: their own
// page, the stage's page, or the interview board. The decision becomes an approval, and the server
// brings the candidate back to the stage it leads to.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type StageRejectionDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Textarea } from '../../../../shared/ui/form';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { useDecideEvaluation } from '../evaluations/api/evaluation-queries';
import { useRedecideInterview } from '../interviews/api/interview-queries';
import { useStageLabel } from '../past-applications/components/stage-label';
import { useRedecideScreening } from '../screening/api/screening-queries';
import { useWorkflowState } from './useWorkflowMutation';
import { refreshAfterLift } from './workflow-cache';

export type LiftedRejection = Pick<StageRejectionDto, 'kind' | 'recordId' | 'version' | 'name'>;

/** What each stage's own decision endpoint asks for. */
export const liftPermission = (kind: StageRejectionDto['kind']): string =>
  kind === 'screening'
    ? 'screening.decide'
    : kind === 'interview'
      ? 'interview.decide'
      : 'evaluation.manage';

type RejectedStage = Pick<StageRejectionDto, 'kind' | 'name'>;

/** What lifting a rejection does: bring them back, unless another stage has rejected them too. */
export const useLiftNote = (): ((stage: RejectedStage, other?: RejectedStage) => string) => {
  const t = useT();
  const stageLabel = useStageLabel();
  return (stage, other) =>
    other === undefined
      ? t('recruitment.rejection.body', { stage: stageLabel(stage) })
      : t('recruitment.rejection.alsoAt', { stage: stageLabel(stage), other: stageLabel(other) });
};

export const LiftRejectionDialog = ({
  applicantId,
  applicantName,
  rejection,
  onClose,
}: {
  applicantId: string;
  /** Where the page does not already say whose decision this is. */
  applicantName?: string;
  rejection: LiftedRejection;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const liftNote = useLiftNote();
  const qc = useQueryClient();
  const screening = useRedecideScreening(rejection.recordId);
  const interview = useRedecideInterview(rejection.recordId);
  const evaluation = useDecideEvaluation(rejection.recordId);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  // Rejected at another stage as well: this decision alone does not bring them back.
  const other = useWorkflowState(applicantId)?.rejections.find(
    (r) => r.recordId !== rejection.recordId,
  );

  const submit = async (): Promise<void> => {
    const { kind, version } = rejection;
    const why = reason.trim();
    setSaving(true);
    try {
      if (kind === 'screening') {
        await screening.mutateAsync({ outcome: 'accepted', reason: why, version });
      } else if (kind === 'interview') {
        await interview.mutateAsync({ outcome: 'passed', notes: why, version });
      } else {
        await evaluation.mutateAsync({ decision: 'approved', reason: why, version });
      }
      const back = refreshAfterLift(qc, applicantId);
      toast.success(t(back ? 'recruitment.rejection.done' : 'evaluations.decide.done'));
      onClose();
    } catch {
      // surfaced globally
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        applicantName === undefined
          ? t('recruitment.rejection.title')
          : t('recruitment.rejection.titleFor', { name: applicantName })
      }
      description={liftNote(rejection, other)}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={saving} disabled={reason.trim() === ''} onClick={() => void submit()}>
            {t('recruitment.rejection.submit')}
          </Button>
        </>
      }
    >
      <Field label={t('bulk.reason.title')} required>
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={500}
        />
      </Field>
    </Dialog>
  );
};
