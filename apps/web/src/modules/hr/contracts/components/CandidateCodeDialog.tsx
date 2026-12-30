// «كود الموظف» from «جاهزون للتعيين» — the box of «عقد جديد» in a popup. It opens and saves the same
// record that page does, so a code typed on either is the code on both.
import { useState } from 'react';
import {
  EMPLOYEE_CODE_PATTERN,
  employeeCodeBranchPrefix,
  type CandidateDraftDto,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { toast } from '../../../../shared/ui/toast/toast-store';
import {
  useCandidateCodeCheck,
  useCandidateDraft,
  useUpdateCandidate,
} from '../api/contract-queries';
import { CandidateCodeField } from './CandidateCodeField';

/** Pure: may what is in the box be saved? Emptied is allowed — the code is taken at the print then. */
export const codeMayBeSaved = (
  code: string,
  draft: Pick<CandidateDraftDto, 'employeeCode' | 'employeeId' | 'branch'>,
  use: { takenBy: string | null; keptForAnother: boolean } | undefined,
): boolean => {
  if (draft.employeeId !== null || code === (draft.employeeCode ?? '')) return false;
  if (code === '') return true;
  if (!EMPLOYEE_CODE_PATTERN.test(code) || employeeCodeBranchPrefix(code) !== draft.branch.code)
    return false;
  // Not answered yet: the server checks again as it saves.
  return use === undefined || (use.takenBy === null && !use.keptForAnother);
};

const CodeDialog = ({
  offerId,
  applicantName,
  onClose,
}: {
  offerId: string;
  applicantName: string;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const { data: draft, isError, refetch } = useCandidateDraft(offerId);
  const update = useUpdateCandidate(offerId);
  const [typed, setTyped] = useState<string | null>(null);
  const code = typed ?? draft?.employeeCode ?? '';
  const check = useCandidateCodeCheck(
    offerId,
    draft !== undefined && code !== draft.employeeCode ? code : '',
  );
  const use = check.data?.code === code ? check.data : undefined;
  const ready = draft !== undefined && !update.isPending && codeMayBeSaved(code, draft, use);

  const save = async (): Promise<void> => {
    if (!ready) return;
    try {
      await update.mutateAsync({ employeeCode: code === '' ? null : code, version: draft.version });
      toast.success(t('employees.ready.codeSaved'));
      onClose();
    } catch {
      // The reason is surfaced globally; the record is read again, in case somebody else changed it.
      void refetch();
    }
  };

  return (
    <Dialog
      open
      dismissOnOutsideClick={false}
      onClose={onClose}
      title={t('contracts.candidate.employeeCode')}
      description={applicantName}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={update.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={!ready} data-save-code="true">
            {t('common.save')}
          </Button>
        </>
      }
    >
      {isError ? (
        <p className="text-sm text-red-600">{t('contracts.candidate.loadFailed')}</p>
      ) : draft === undefined ? (
        <p className="text-sm text-slate-500">{t('common.loading')}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {/* Saved by the button, not as the box is left: leaving it may be on the way to «إلغاء». */}
          <CandidateCodeField
            offerId={offerId}
            draft={draft}
            disabled={draft.employeeId !== null}
            onType={setTyped}
            onSave={() => undefined}
          />
          {draft.printedAt !== null && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {t('employees.ready.codePrinted')}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
};

/** Mounted per person, so one person's typed code never opens in another's box. */
export const CandidateCodeDialog = ({
  person,
  onClose,
}: {
  person: { offerId: string; applicantName: string } | null;
  onClose: () => void;
}): JSX.Element | null =>
  person === null ? null : <CodeDialog key={person.offerId} {...person} onClose={onClose} />;
