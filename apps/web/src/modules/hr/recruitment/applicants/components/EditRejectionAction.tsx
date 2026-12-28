// «تعديل القرار» on a rejected candidate's own page: the decision that keeps them out, changed from
// here instead of being looked for in the stage that took it. Nothing for anybody else.
import { useState } from 'react';
import { type ApplicantDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Can } from '../../../../../platform/rbac/Can';
import { Button } from '../../../../../shared/ui/Button';
import {
  LiftRejectionDialog,
  liftPermission,
  type LiftedRejection,
} from '../../shared/LiftRejectionDialog';
import { useWorkflowState } from '../../shared/useWorkflowMutation';

export const EditRejectionAction = ({
  applicant,
}: {
  applicant: ApplicantDto;
}): JSX.Element | null => {
  const t = useT();
  const state = useWorkflowState(applicant.status === 'rejected' ? applicant.id : '');
  const [open, setOpen] = useState<LiftedRejection | null>(null);
  const rejection = state?.rejections[0];

  return (
    <>
      {rejection !== undefined && (
        <Can permission={liftPermission(rejection.kind)}>
          <Button size="sm" variant="secondary" onClick={() => setOpen(rejection)}>
            {t('screening.actions.editDecision')}
          </Button>
        </Can>
      )}
      {open !== null && (
        <LiftRejectionDialog
          applicantId={applicant.id}
          rejection={open}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
};
