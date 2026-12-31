// The offer lifecycle action dialogs — send, accept, reject, withdraw. All version-checked; errors
// surface via the global handler (STALE_DOCUMENT etc.), matching the rest of the module.
import { useState } from 'react';
import { type JobOfferDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Textarea } from '../../../../../shared/ui/form';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../../../store';
import { SEARCH_FROM, SearchableSelect } from '../../../../../shared/ui/SearchableSelect';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { localized } from '../../../../../shared/lib/format';
import {
  useBranchOptions,
  useDepartmentReferenceOptions,
  useJobTitleReferenceOptions,
} from '../../../../organization/shared/references';
import {
  useAcceptJobOffer,
  useOfferDefaults,
  useRejectJobOffer,
  useSendJobOffer,
  useWithdrawJobOffer,
} from '../api/job-offer-queries';

interface ActionProps {
  onClose: () => void;
  offerId: string;
  version: number;
}

export const SendOfferDialog = ({ onClose, offerId, version }: ActionProps): JSX.Element => {
  const t = useT();
  const send = useSendJobOffer(offerId);
  const submit = async (): Promise<void> => {
    try {
      await send.mutateAsync({ version });
      toast.success(t('offers.send.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('offers.send.title')}
      description={t('offers.send.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button loading={send.isPending} onClick={() => void submit()}>{t('offers.actions.send')}</Button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('offers.send.confirm')}</p>
    </Dialog>
  );
};

export const AcceptOfferDialog = ({ onClose, offerId, version }: ActionProps): JSX.Element => {
  const t = useT();
  const accept = useAcceptJobOffer(offerId);
  const [note, setNote] = useState('');
  const submit = async (): Promise<void> => {
    try {
      await accept.mutateAsync({ version, ...(note.trim() === '' ? {} : { note: note.trim() }) });
      toast.success(t('offers.accept.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('offers.accept.title')}
      description={t('offers.accept.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button loading={accept.isPending} onClick={() => void submit()}>{t('offers.actions.accept')}</Button>
        </>
      }
    >
      <Field label={t('offers.accept.note')} hint={t('offers.accept.noteHint')}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} />
      </Field>
    </Dialog>
  );
};

/**
 * «قبول» on an offer nobody wrote. The server writes it from the candidate's own data as it accepts
 * it; what that data does not name — the job, the branch or the department, which the hire and the
 * employee code need — is asked for here, and nothing else is.
 */
export const AcceptUnwrittenOfferDialog = ({
  offer,
  onClose,
}: {
  offer: JobOfferDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const accept = useAcceptJobOffer(offer.id);
  const { data: known, isError, error, refetch } = useOfferDefaults(offer.applicantId);
  const branches = useBranchOptions();
  const departments = useDepartmentReferenceOptions();
  const jobTitles = useJobTitleReferenceOptions();
  const [jobTitleId, setJobTitleId] = useState('');
  const [branchPicked, setBranchPicked] = useState('');
  const [departmentId, setDepartmentId] = useState('');

  // A department belongs to one branch, so a known department answers for the branch too.
  const branchId =
    known?.branchId ?? departments.data?.find((d) => d.id === known?.departmentId)?.parentId ?? branchPicked;
  const departmentsInBranch = (departments.data ?? []).filter((d) => d.parentId === branchId);
  const missing = {
    job: known?.jobTitleId === null,
    branch: known?.branchId === null && known.departmentId === null,
    department: known?.departmentId === null,
  };
  const ready =
    known !== undefined &&
    (!missing.job || jobTitleId !== '') &&
    branchId !== '' &&
    (!missing.department || departmentId !== '');

  const submit = async (): Promise<void> => {
    if (!ready) return;
    try {
      await accept.mutateAsync({
        version: offer.version,
        placement: {
          branchId,
          ...(missing.job ? { jobTitleId } : {}),
          ...(missing.department ? { departmentId } : {}),
        },
      });
      toast.success(t('offers.accept.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      // A list long enough to be searched opens inside the dialog's body, which must leave it room.
      tall={(missing.branch || missing.department) && (branches.data ?? []).length >= SEARCH_FROM}
      title={t('offers.accept.title')}
      description={t('offers.accept.unwritten', { name: offer.applicantName })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button loading={accept.isPending} disabled={!ready} onClick={() => void submit()}>
            {t('offers.actions.accept')}
          </Button>
        </>
      }
    >
      {isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : known === undefined ? (
        <LoadingState />
      ) : (
        <div className="space-y-4">
          {(missing.job || missing.branch || missing.department) && (
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('offers.accept.missing')}</p>
          )}
          {missing.job && (
            <Field label={t('offers.form.jobTitle')} required>
              <SearchableSelect
                value={jobTitleId}
                onChange={setJobTitleId}
                options={(jobTitles.data ?? []).map((j) => ({ value: j.id, label: localized(j.name, locale) }))}
                placeholder={t('offers.form.selectRef')}
                loading={jobTitles.isLoading}
                ariaLabel={t('offers.form.jobTitle')}
              />
            </Field>
          )}
          {missing.branch && (
            <Field label={t('offers.form.branch')} required>
              <SearchableSelect
                value={branchPicked}
                onChange={(next) => {
                  if (next === branchPicked) return;
                  setBranchPicked(next);
                  setDepartmentId('');
                }}
                options={(branches.data ?? []).map((b) => ({ value: b.id, label: localized(b.name, locale) }))}
                placeholder={t('offers.form.selectRef')}
                loading={branches.isLoading}
                ariaLabel={t('offers.form.branch')}
              />
            </Field>
          )}
          {missing.department && (
            <Field label={t('offers.form.department')} required>
              <SearchableSelect
                value={departmentId}
                onChange={setDepartmentId}
                options={departmentsInBranch.map((d) => ({ value: d.id, label: localized(d.name, locale) }))}
                placeholder={t('offers.form.selectRef')}
                loading={departments.isLoading}
                ariaLabel={t('offers.form.department')}
              />
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
};

export const RejectOfferDialog = ({ onClose, offerId, version }: ActionProps): JSX.Element => {
  const t = useT();
  const reject = useRejectJobOffer(offerId);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const submit = async (): Promise<void> => {
    if (reason.trim() === '') return;
    try {
      await reject.mutateAsync({
        reason: reason.trim(),
        version,
        ...(note.trim() === '' ? {} : { note: note.trim() }),
      });
      toast.success(t('offers.reject.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('offers.reject.title')}
      description={t('offers.reject.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={reject.isPending} disabled={reason.trim() === ''} onClick={() => void submit()}>
            {t('offers.actions.reject')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('offers.reject.reason')} required>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
        </Field>
        <Field label={t('offers.reject.note')} hint={t('offers.accept.noteHint')}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
        </Field>
      </div>
    </Dialog>
  );
};

export const WithdrawOfferDialog = ({ onClose, offerId, version }: ActionProps): JSX.Element => {
  const t = useT();
  const withdraw = useWithdrawJobOffer(offerId);
  const [reason, setReason] = useState('');
  const submit = async (): Promise<void> => {
    if (reason.trim() === '') return;
    try {
      await withdraw.mutateAsync({ reason: reason.trim(), version });
      toast.success(t('offers.withdraw.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('offers.withdraw.title')}
      description={t('offers.withdraw.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={withdraw.isPending} disabled={reason.trim() === ''} onClick={() => void submit()}>
            {t('offers.actions.withdraw')}
          </Button>
        </>
      }
    >
      <Field label={t('offers.withdraw.reason')} required>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
      </Field>
    </Dialog>
  );
};
