// What the station told us about a licence «بيانات الرخصة» (SEC-2).
//
// The dates, the stage of the licence itself («مؤمنة» / «مؤقتة»), the station it was filed at, and
// the notes. NOT the status — moving along the chain is its own dialog, because it is the one field
// with a rule about what may follow what.
//
// «مؤقتة» AND «مؤمنة» ARE TWO STAGES OF ONE LICENCE (§9 Q6): the temporary one is issued first and
// the secured one replaces it, so this field is edited on the row rather than a second licence
// being opened. The hint on it says so, because the obvious reading is the wrong one.
import { useEffect, useState } from 'react';
import {
  PROFESSIONAL_LICENCE_KINDS,
  type Locale,
  type ProfessionalLicenceKind,
  type SecurityProfessionalLicenceDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { useUpdateProfessionalLicence } from '../api/security-queries';

export interface LicenceFormState {
  licenceNumber: string;
  kind: '' | ProfessionalLicenceKind;
  issuedAt: string;
  renewedAt: string;
  expiresAt: string;
  policeStation: string;
  notes: string;
}

const fromLicence = (licence: SecurityProfessionalLicenceDto | null): LicenceFormState => ({
  licenceNumber: licence?.licenceNumber ?? '',
  kind: licence?.kind ?? '',
  issuedAt: licence?.issuedAt ?? '',
  renewedAt: licence?.renewedAt ?? '',
  expiresAt: licence?.expiresAt ?? '',
  policeStation: licence?.policeStation ?? '',
  notes: licence?.notes ?? '',
});

/** `''` → null, so clearing a field a clerk typed by mistake removes it rather than keeping it. */
const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export const LicenceEditDialog = ({
  open,
  onClose,
  licence,
}: {
  open: boolean;
  onClose: () => void;
  licence: SecurityProfessionalLicenceDto | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const update = useUpdateProfessionalLicence();
  const [form, setForm] = useState<LicenceFormState>(fromLicence(licence));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(fromLicence(licence));
      setError(null);
    }
  }, [open, licence]);

  const set =
    <K extends keyof LicenceFormState>(key: K) =>
    (value: LicenceFormState[K]) =>
      setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (): Promise<void> => {
    if (licence === null) return;
    setError(null);
    try {
      await update.mutateAsync({
        id: licence.id,
        body: {
          licenceNumber: orNull(form.licenceNumber),
          kind: form.kind === '' ? null : form.kind,
          issuedAt: orNull(form.issuedAt),
          renewedAt: orNull(form.renewedAt),
          expiresAt: orNull(form.expiresAt),
          policeStation: orNull(form.policeStation),
          notes: orNull(form.notes),
          version: licence.version,
        },
      });
      toast.success(t('security.professionalLicences.updated'));
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('security.professionalLicences.edit')}
      description={
        licence === null ? '' : `${licence.employeeCode} — ${licence.employeeNameAr ?? ''}`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={update.isPending} onClick={() => void submit()}>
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
      <div className="grid gap-4 sm:grid-cols-2">
        {/* First: it is what the station wrote on the paper in front of the clerk. */}
        <Field
          label={t('security.professionalLicences.columns.licenceNumber')}
          hint={t('security.professionalLicences.licenceNumberHint')}
        >
          <Input
            value={form.licenceNumber}
            data-licence-number
            dir="ltr"
            onChange={(e) => set('licenceNumber')(e.target.value)}
          />
        </Field>
        <Field
          label={t('security.professionalLicences.columns.kind')}
          hint={t('security.professionalLicences.kindHint')}
        >
          <Select
            value={form.kind}
            data-licence-kind
            onChange={(e) => set('kind')(e.target.value as '' | ProfessionalLicenceKind)}
          >
            <option value="">{t('security.professionalLicences.noKind')}</option>
            {PROFESSIONAL_LICENCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`security.professionalLicences.kind.${kind}`)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('security.professionalLicences.columns.policeStation')}>
          <Input
            value={form.policeStation}
            onChange={(e) => set('policeStation')(e.target.value)}
            placeholder={t('security.professionalLicences.policeStationHint')}
          />
        </Field>

        <Field label={t('security.professionalLicences.columns.issuedAt')}>
          <Input
            type="date"
            value={form.issuedAt}
            onChange={(e) => set('issuedAt')(e.target.value)}
            dir="ltr"
          />
        </Field>
        <Field label={t('security.professionalLicences.columns.renewedAt')}>
          <Input
            type="date"
            value={form.renewedAt}
            onChange={(e) => set('renewedAt')(e.target.value)}
            dir="ltr"
          />
        </Field>
        <Field
          label={t('security.professionalLicences.columns.expiresAt')}
          hint={t('security.professionalLicences.expiryHint')}
        >
          <Input
            type="date"
            value={form.expiresAt}
            onChange={(e) => set('expiresAt')(e.target.value)}
            dir="ltr"
          />
        </Field>

        <div className="sm:col-span-2">
          <Field label={t('security.professionalLicences.columns.notes')}>
            <Textarea value={form.notes} rows={2} onChange={(e) => set('notes')(e.target.value)} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
};
