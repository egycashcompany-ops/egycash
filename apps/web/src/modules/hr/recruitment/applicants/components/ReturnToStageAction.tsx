// The way back into «إرجاع إلى مرحلة سابقة» — and, as much as the dialog itself, a decision about
// WHERE a dangerous button may stand.
//
// IT IS NOT IN THE PAGE'S ACTION ROW, and that is the whole point of this file. It used to be, one
// button away from «تعديل», and that is how it came to be pressed by people who had opened the
// candidate to fix a typo: the hand goes to the right-hand cluster, and the two buttons looked
// alike. The mechanism was never the problem — the dialog asks for a target, shows the server's own
// preview of the consequences and demands a written reason before it will commit — so the fix is
// placement, not another warning. It now sits ON the stage bar, where a reader is already looking
// at which stage the candidate is in, and nowhere near the ordinary edit.
//
// AND MOST PEOPLE NEVER SEE IT. `applicantReturn.execute` is break-glass, granted to no role by
// default; without it this component renders nothing at all, exactly as `PurgeApplicantAction` does.
import { useState } from 'react';
import { type ApplicantDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useCan } from '../../../../../platform/rbac/Can';
import { Button } from '../../../../../shared/ui/Button';
import { HistoryIcon } from '../../../../../shared/ui/icons';
import { ReturnToStageDialog } from './ReturnToStageDialog';

export const ReturnToStageAction = ({ applicant }: { applicant: ApplicantDto }): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const [open, setOpen] = useState(false);

  // Break-glass: for almost every reader this renders nothing at all.
  if (!can('applicantReturn.execute')) return null;

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        leftIcon={<HistoryIcon className="h-4 w-4" />}
        onClick={() => setOpen(true)}
      >
        {t('applicants.returnToStage.title')}
      </Button>
      {open && <ReturnToStageDialog applicant={applicant} open onClose={() => setOpen(false)} />}
    </>
  );
};
