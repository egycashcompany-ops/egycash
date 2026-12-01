// Taking a licence one step along its chain «نقل الرخصة خطوة» (SEC-2).
//
// The dialog offers ONLY the steps this licence may actually take (`stepsFrom`, derived from the
// contract's transition map), so a clerk is never offered a move the server would refuse with a
// 422. The reason box appears for the two moves that must say why — the station's refusal, and a
// correction walking back a step — before anything is pressed, rather than after a 400.
import { useEffect, useState } from 'react';
import {
  type Locale,
  type ProfessionalLicenceStatus,
  type SecurityProfessionalLicenceDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Field, Select, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { useMoveProfessionalLicence } from '../api/security-queries';
import { nextStepOf, stepNeedsReason, stepsFrom } from '../lib/licence-steps';

export const LicenceStepDialog = ({
  open,
  onClose,
  licence,
}: {
  open: boolean;
  onClose: () => void;
  /** null → the dialog is closed; it is always about one licence. */
  licence: SecurityProfessionalLicenceDto | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const move = useMoveProfessionalLicence();
  const [status, setStatus] = useState<ProfessionalLicenceStatus | ''>('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && licence !== null) {
      // Opens on the step the chain would take next, which is what a clerk presses nine times out
      // of ten; the other steps are in the list beside it.
      // At the end of a cycle there is no forward step, so the undo is what the dialog shows.
      setStatus(nextStepOf(licence.status) ?? stepsFrom(licence.status)[0] ?? '');
      setReason('');
      setError(null);
    }
  }, [open, licence]);

  const steps = licence === null ? [] : stepsFrom(licence.status);
  const needsReason = licence !== null && status !== '' && stepNeedsReason(licence.status, status);
  const complete = status !== '' && (!needsReason || reason.trim() !== '');

  const submit = async (): Promise<void> => {
    if (licence === null || status === '') return;
    setError(null);
    try {
      await move.mutateAsync({
        id: licence.id,
        body: {
          status,
          version: licence.version,
          ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
        },
      });
      toast.success(t('security.professionalLicences.moved'));
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('security.professionalLicences.move')}
      description={
        licence === null
          ? ''
          : `${licence.employeeCode} — ${t(`security.professionalLicences.status.${licence.status}`)}`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={move.isPending} disabled={!complete} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {error !== null && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <div className="space-y-4">
        <Field label={t('security.professionalLicences.columns.status')} required>
          <Select
            value={status}
            data-licence-step
            onChange={(e) => setStatus(e.target.value as ProfessionalLicenceStatus)}
          >
            {steps.map((step) => (
              <option key={step} value={step}>
                {t(`security.professionalLicences.status.${step}`)}
              </option>
            ))}
          </Select>
        </Field>

        {needsReason && (
          <Field
            label={t('security.professionalLicences.reason')}
            hint={t(
              status === 'rejected'
                ? 'security.professionalLicences.reasonRejectedHint'
                : 'security.professionalLicences.reasonBackHint',
            )}
            required
          >
            <Textarea value={reason} rows={3} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Dialog>
  );
};
