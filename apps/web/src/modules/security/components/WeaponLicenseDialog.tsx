// File or correct a weapon licence «رخص السلاح» (SEC-3w).
//
// THE FORM IS THE HALVES RULE, made visible. A company-held licence carries «مؤمنة/مؤقتة» and an
// issue and renewal date; a personal one carries «إعفاء ق م» and «تم التجديد». The server refuses
// a field of the wrong half with a 400 — so this dialog shows only the half that applies, and
// switching ownership clears what no longer does rather than sending it and being told off.
//
// THE EXPIRY BELONGS TO BOTH, and that is the one place the owner's sheet is corrected: 123 of the
// 192 personal licences in the live data carry an expiry (ADR-042). It sits above the halves
// because it is the field the renewal queue reads, whichever half the licence is.
//
// «مؤقتة» then «مؤمنة» are two STAGES of one licence, so `kind` is edited on the row rather than
// a second licence being filed — which is why the edit offers it and the hint says so.
import { useEffect, useState } from 'react';
import {
  WEAPON_LICENSE_KINDS,
  WEAPON_LICENSE_OWNERSHIPS,
  type Locale,
  type SecurityWeaponLicenseDto,
  type WeaponLicenseKind,
  type WeaponLicenseOwnership,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Checkbox, Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { useCreateWeaponLicence, useUpdateWeaponLicence } from '../api/security-queries';

export interface FormState {
  employeeId: string;
  licenseNumber: string;
  ownership: WeaponLicenseOwnership;
  weaponRef: string;
  notes: string;
  expiresAt: string;
  // ── عهدة الشركة ──
  kind: '' | WeaponLicenseKind;
  issuedAt: string;
  renewedAt: string;
  // ── شخصى ──
  militaryExemption: boolean;
  renewed: boolean;
}

const EMPTY: FormState = {
  employeeId: '',
  licenseNumber: '',
  ownership: 'company',
  weaponRef: '',
  notes: '',
  expiresAt: '',
  kind: '',
  issuedAt: '',
  renewedAt: '',
  militaryExemption: false,
  renewed: false,
};

const fromLicence = (licence: SecurityWeaponLicenseDto | null, employeeId: string): FormState =>
  licence === null
    ? { ...EMPTY, employeeId }
    : {
        employeeId: licence.employeeId,
        licenseNumber: licence.licenseNumber ?? '',
        ownership: licence.ownership,
        weaponRef: licence.weaponRef ?? '',
        notes: licence.notes ?? '',
        expiresAt: licence.expiresAt ?? '',
        kind: licence.kind ?? '',
        issuedAt: licence.issuedAt ?? '',
        renewedAt: licence.renewedAt ?? '',
        militaryExemption: licence.militaryExemption ?? false,
        renewed: licence.renewed ?? false,
      };

/** `''` → omitted, so a blank date is "no date on file" rather than an invalid one. */
const dateOrOmit = (value: string): { v: string } | null => (value === '' ? null : { v: value });

/**
 * Switching ownership CLEARS the half that no longer applies — here rather than on the server's
 * refusal, so a clerk correcting a mis-filed licence sees the fields go instead of being told off
 * for sending them.
 *
 * THE EXPIRY SURVIVES THE SWITCH, because it belongs to both halves (ADR-042). That is the one
 * part of this rule the owner's sheet does not say, and the one a future edit is most likely to
 * get wrong, which is why it is a pure function with a spec rather than three lines in a setter.
 */
export const withOwnership = (form: FormState, next: WeaponLicenseOwnership): FormState => ({
  ...form,
  ownership: next,
  ...(next === 'company'
    ? { militaryExemption: false, renewed: false }
    : // `issuedAt` is NOT blanked: it belongs to both halves, as the expiry does. 33 of the owner's
      // weapon rows carry «إعفاء ق . م» and «تاريخ الاصدار» together, so a switch to personal that
      // threw the issue date away would throw his paper away with it.
      { kind: '' as const, renewedAt: '' }),
});

export const WeaponLicenseDialog = ({
  open,
  onClose,
  licence,
  employeeId = '',
  employeeLabel,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new licence. */
  licence: SecurityWeaponLicenseDto | null;
  /** A new licence is filed for this person; the holder never changes on an edit. */
  employeeId?: string | undefined;
  /** How the holder is named in the dialog — the code and name the caller already has. */
  employeeLabel?: string | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const creating = licence === null;
  const [form, setForm] = useState<FormState>(fromLicence(licence, employeeId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(fromLicence(licence, employeeId));
      setError(null);
    }
  }, [open, licence, employeeId]);

  const create = useCreateWeaponLicence();
  const update = useUpdateWeaponLicence();
  const busy = create.isPending || update.isPending;

  const set =
    <K extends keyof FormState>(key: K) =>
    (value: FormState[K]) =>
      setForm((prev) => ({ ...prev, [key]: value }));

  const switchOwnership = (next: WeaponLicenseOwnership): void =>
    setForm((prev) => withOwnership(prev, next));

  const company = form.ownership === 'company';
  const complete = form.employeeId !== '';

  const submit = async (): Promise<void> => {
    setError(null);
    const expiry = dateOrOmit(form.expiresAt);
    const half = company
      ? {
          ...(form.kind === '' ? {} : { kind: form.kind }),
          ...(dateOrOmit(form.renewedAt) === null ? {} : { renewedAt: form.renewedAt }),
        }
      : { militaryExemption: form.militaryExemption, renewed: form.renewed };
    const issued = dateOrOmit(form.issuedAt);
    const shared = {
      ownership: form.ownership,
      ...(form.licenseNumber.trim() === '' ? {} : { licenseNumber: form.licenseNumber.trim() }),
      ...(form.weaponRef.trim() === '' ? {} : { weaponRef: form.weaponRef.trim() }),
      ...(form.notes.trim() === '' ? {} : { notes: form.notes.trim() }),
      ...(expiry === null ? {} : { expiresAt: form.expiresAt }),
      // Both halves carry it, so it is sent on both — see `withOwnership` above.
      ...(issued === null ? {} : { issuedAt: form.issuedAt }),
      ...half,
    };
    try {
      if (licence === null) {
        await create.mutateAsync({ employeeId: form.employeeId, ...shared });
        toast.success(t('security.weaponLicenses.created'));
      } else {
        await update.mutateAsync({ id: licence.id, body: { ...shared, version: licence.version } });
        toast.success(t('security.weaponLicenses.updated'));
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={creating ? t('security.weaponLicenses.add') : t('security.weaponLicenses.edit')}
      description={t('security.weaponLicenses.dialogHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} disabled={!complete} onClick={() => void submit()}>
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
        <div className="sm:col-span-2">
          <Field label={t('security.weaponLicenses.columns.holder')} required>
            <Input value={employeeLabel ?? form.employeeId} readOnly disabled />
          </Field>
        </div>

        <Field label={t('security.weaponLicenses.columns.ownership')} required>
          <Select
            value={form.ownership}
            data-weapon-ownership
            onChange={(e) => switchOwnership(e.target.value as WeaponLicenseOwnership)}
          >
            {WEAPON_LICENSE_OWNERSHIPS.map((own) => (
              <option key={own} value={own}>
                {t(`security.weaponLicenses.ownership.${own}`)}
              </option>
            ))}
          </Select>
        </Field>

        {/* Both halves carry it — see the header. */}
        <Field
          label={t('security.weaponLicenses.columns.expiresAt')}
          hint={t('security.weaponLicenses.expiryHint')}
        >
          <Input
            type="date"
            value={form.expiresAt}
            onChange={(e) => set('expiresAt')(e.target.value)}
            dir="ltr"
          />
        </Field>

        {/* Both halves: every licence is issued on a day, whoever filed for it. */}
        <Field label={t('security.weaponLicenses.columns.issuedAt')}>
          <Input
            type="date"
            value={form.issuedAt}
            onChange={(e) => set('issuedAt')(e.target.value)}
            dir="ltr"
          />
        </Field>

        {company ? (
          <>
            <Field
              label={t('security.weaponLicenses.columns.kind')}
              hint={t('security.weaponLicenses.kindHint')}
            >
              <Select
                value={form.kind}
                data-weapon-kind
                onChange={(e) => set('kind')(e.target.value as '' | WeaponLicenseKind)}
              >
                <option value="">{t('security.weaponLicenses.noKind')}</option>
                {WEAPON_LICENSE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`security.weaponLicenses.kind.${kind}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('security.weaponLicenses.columns.renewedAt')}>
              <Input
                type="date"
                value={form.renewedAt}
                onChange={(e) => set('renewedAt')(e.target.value)}
                dir="ltr"
              />
            </Field>
          </>
        ) : (
          <div className="space-y-2 sm:col-span-2">
            <Checkbox
              label={t('security.weaponLicenses.militaryExemption')}
              checked={form.militaryExemption}
              onChange={(e) => set('militaryExemption')(e.target.checked)}
            />
            <Checkbox
              label={t('security.weaponLicenses.renewed')}
              checked={form.renewed}
              onChange={(e) => set('renewed')(e.target.checked)}
            />
          </div>
        )}

        <div className="sm:col-span-2">
          {/* The licence's own number — what the authority wrote on it, not the weapon's serial. */}
          <Field
            label={t('security.weaponLicenses.columns.licenseNumber')}
            hint={t('security.weaponLicenses.licenseNumberHint')}
          >
            <Input
              value={form.licenseNumber}
              data-licence-number
              dir="ltr"
              onChange={(e) => set('licenseNumber')(e.target.value)}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t('security.weaponLicenses.columns.weaponRef')}>
            <Input
              value={form.weaponRef}
              onChange={(e) => set('weaponRef')(e.target.value)}
              placeholder={t('security.weaponLicenses.weaponRefHint')}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t('security.weaponLicenses.columns.notes')}>
            <Textarea value={form.notes} rows={2} onChange={(e) => set('notes')(e.target.value)} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
};
