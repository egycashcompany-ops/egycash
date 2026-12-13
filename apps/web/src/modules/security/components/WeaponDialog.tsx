// Entering a weapon into «عهدة السلاح», and correcting one (SEC-7).
//
// THE SERIAL IS WRITTEN ONCE. On an edit the box is read-only, because the contract does not carry
// it and the service would ignore it: a changed serial is a different weapon, and the handovers,
// licences and audit entries already hanging off the row would silently follow the new number. A
// mistyped serial is withdrawn and entered again — which is exactly why withdrawing frees it.
//
// «البيان» IS A FREE BOX WITH SUGGESTIONS, not a list. The company owns two models today and the
// next purchase makes three; a fixed list would mean a weapon that exists cannot be entered until
// somebody ships code. The models already in the register are offered through a `datalist`, so the
// common case is one click and the uncommon one is still possible.
import { useEffect, useState } from 'react';
import { type Locale, type SecurityWeaponDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import {
  useCreateWeapon,
  useSecurityBranchOptions,
  useUpdateWeapon,
} from '../api/security-queries';

interface FormState {
  serial: string;
  model: string;
  branchId: string;
  notes: string;
}

const EMPTY: FormState = { serial: '', model: '', branchId: '', notes: '' };

const fromWeapon = (weapon: SecurityWeaponDto | null): FormState =>
  weapon === null
    ? EMPTY
    : {
        serial: weapon.serial,
        model: weapon.model,
        branchId: weapon.branchId ?? '',
        notes: weapon.notes ?? '',
      };

export const WeaponDialog = ({
  open,
  weapon,
  models,
  onClose,
}: {
  open: boolean;
  /** Null to enter a new weapon; a row to correct it. */
  weapon: SecurityWeaponDto | null;
  /** The models already in the register — suggestions, never a closed list. */
  models: string[];
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [form, setForm] = useState<FormState>(fromWeapon(weapon));
  const [error, setError] = useState<string | null>(null);
  const branches = useSecurityBranchOptions();
  const create = useCreateWeapon();
  const update = useUpdateWeapon();

  useEffect(() => {
    if (open) {
      setForm(fromWeapon(weapon));
      setError(null);
    }
  }, [open, weapon]);

  const editing = weapon !== null;
  const complete = form.serial.trim() !== '' && form.model.trim().length >= 2;

  const submit = async (): Promise<void> => {
    setError(null);
    const shared = {
      model: form.model.trim(),
      branchId: form.branchId === '' ? null : form.branchId,
      notes: form.notes.trim() === '' ? null : form.notes.trim(),
    };
    try {
      if (weapon === null) {
        await create.mutateAsync({ serial: form.serial.trim(), ...shared });
        toast.success(t('security.weapons.created'));
      } else {
        await update.mutateAsync({ id: weapon.id, body: { ...shared, version: weapon.version } });
        toast.success(t('security.weapons.updated'));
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
      title={editing ? t('security.weapons.edit') : t('security.weapons.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={create.isPending || update.isPending}
            disabled={!complete}
            onClick={() => void submit()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.columns.serial')}
          </span>
          <Input
            value={form.serial}
            dir="ltr"
            readOnly={editing}
            disabled={editing}
            onChange={(e) => setForm({ ...form, serial: e.target.value })}
          />
          {editing && (
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {t('security.weapons.serialFrozen')}
            </span>
          )}
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.columns.model')}
          </span>
          <Input
            value={form.model}
            list="weapon-models"
            onChange={(e) => setForm({ ...form, model: e.target.value })}
          />
          <datalist id="weapon-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.columns.branch')}
          </span>
          <Select
            value={form.branchId}
            onChange={(e) => setForm({ ...form, branchId: e.target.value })}
          >
            <option value="">{t('security.weapons.noBranch')}</option>
            {(branches.data ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.columns.notes')}
          </span>
          <Input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {error !== null && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  );
};
