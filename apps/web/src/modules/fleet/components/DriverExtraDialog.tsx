// Record/edit one «إضافي» — a driver, the day he worked the extra shift, and its «التمام» (ATM,
// عمليات, احتياطي, or whatever «قوائم الحركة» holds under «تمام الإضافي»). Drawn in the vehicle
// form's design through `DesignDialog`, as the attendance form is.
//
// THE DRIVER CAN CHANGE ON AN EDIT, unlike an attendance record: an extra shift typed under the
// wrong driver is put right in place rather than deleted and typed again (the contract allows it).
//
// ONE A DAY (owner, 2026-12-08). The server's unique index refuses a second extra shift for the
// same driver on the same day; the refusal is said on the date, where the reader fixes it, not in
// a toast that has gone by the time he looks for what to change.
//
// An edit sends only what changed, plus the version. The duty most of all: a record whose duty
// was archived since keeps it, and resending the archived id would be refused as inactive.
import { useEffect, useState } from 'react';
import { type FleetDriverExtraDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { cn } from '../../../shared/lib/cn';
import { Input, Textarea } from '../../../shared/ui/form';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCreateDriverExtra, useUpdateDriverExtra } from '../api/fleet-queries';
import {
  driverExtraChanges,
  driverExtraForm,
  extraNotes,
  isDuplicateExtraDay,
  type DriverExtraForm,
} from '../lib/driver-extras';
import { CatalogSelect } from './CatalogSelect';
import { DriverPicker } from './DriverPerson';
import { DRIVER_BOX } from './OptionalDriverField';
import { DesignCancel, DesignDialog, DesignSave, DesignSection } from './DesignDialog';
import { DesignField, LOOK, MONO, boxTone } from './FuelCardDialog';
import { PATH } from './FuelCardBoard';
import { FILTER_ICON } from './FilterWithIcon';

/** The design's text box, and a date in it — the vehicle form's. */
const DATE_BOX = cn(boxTone(LOOK.add), MONO);

/** A `Textarea` in the design's box — it takes no `tone`, so the box is laid over its base. */
const NOTE_BOX = cn(
  '!rounded-xl !px-4 !py-3 !text-[15px] !font-medium shadow-inner transition-all',
  '!border-slate-200 !bg-slate-50 !text-slate-900 dark:!border-[#2b3b6b] dark:!bg-[#0a1233] dark:!text-white',
  'placeholder:!text-slate-500 dark:placeholder:!text-slate-400',
  'focus:!border-indigo-500 focus:!outline-none focus:!ring-1 focus:!ring-indigo-500',
);

/** The rose frame and glow of a required box Save found empty, laid over a control from outside. */
const MISSING_GLOW =
  'shadow-[0_0_0_1px_#ef4444,0_0_14px_-2px_rgba(239,68,68,0.3)] dark:!bg-[#0a1233]';

/** A `<select>` in the design's box — the maintenance form's catalogs, red while required and empty. */
const selectBox = (missing: boolean): string =>
  cn(
    '!h-auto w-full !rounded-xl !py-3 !ps-4 !text-[15px] !font-medium !text-slate-900 dark:!text-white focus:!border-indigo-500 focus:!ring-1 focus:!ring-indigo-500',
    missing
      ? cn('!border-rose-500/70 !bg-slate-50', MISSING_GLOW)
      : '!border-slate-200 !bg-slate-50 dark:!border-[#2b3b6b] dark:!bg-[#0a1233]',
  );

/** A driver this reader may not pick (no roster grant): the id's tail, in a box that cannot be typed in. */
const FIXED_BOX =
  'flex min-h-[3rem] items-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[15px] text-slate-900 shadow-inner dark:border-[#2b3b6b] dark:bg-[#0a1233]/60 dark:text-white';

/** A clock — the header tile of a form about time worked. */
const CLOCK = ['M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z'];

/** Two boxes to a row on a computer, one on a phone — the vehicle form's grid. */
const GRID = 'grid grid-cols-1 items-start gap-5 md:grid-cols-2';

export const DriverExtraDialog = ({
  open,
  onClose,
  record,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new record. */
  record: FleetDriverExtraDto | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const [form, setForm] = useState<DriverExtraForm>(() => driverExtraForm(record, new Date()));
  // The day the server refused as a second extra shift — the message stays until the driver or
  // the day is changed, since either one can be what was wrong.
  const [duplicate, setDuplicate] = useState(false);
  useEffect(() => {
    if (open) {
      setForm(driverExtraForm(record, new Date()));
      setDuplicate(false);
    }
  }, [open, record]);
  const set = (next: Partial<DriverExtraForm>): void => {
    setForm((prev) => ({ ...prev, ...next }));
    if ('employeeId' in next || 'date' in next) setDuplicate(false);
  };

  const create = useCreateDriverExtra();
  const update = useUpdateDriverExtra();
  const busy = create.isPending || update.isPending;
  // An edit with nothing changed has nothing to send; a new record always has.
  const anyDirty = record === null || Object.keys(driverExtraChanges(record, form)).length > 0;

  // Save stays pressable: pressing it with any of these empty names them and turns their boxes red.
  const required = useRequiredFields(
    [
      { key: 'driver', label: t('fleet.driverExtras.fields.driver'), ok: form.employeeId !== '' },
      { key: 'date', label: t('fleet.driverExtras.fields.date'), ok: form.date !== '' },
      { key: 'duty', label: t('fleet.driverExtras.fields.duty'), ok: form.dutyId !== '' },
    ],
    open,
  );

  const submit = async (): Promise<void> => {
    try {
      if (record === null) {
        await create.mutateAsync({
          employeeId: form.employeeId,
          date: new Date(form.date),
          dutyId: form.dutyId,
          notes: extraNotes(form.notes),
        });
        toast.success(t('fleet.driverExtras.created'));
      } else {
        await update.mutateAsync({
          id: record.id,
          body: { ...driverExtraChanges(record, form), version: record.version },
        });
        toast.success(t('fleet.driverExtras.updated'));
      }
      onClose();
    } catch (error) {
      // The one refusal this form words; the hook has already toasted every other.
      if (isDuplicateExtraDay(error)) setDuplicate(true);
    }
  };

  const mayPick = can('fleetDriver.view');

  return (
    <DesignDialog
      open={open}
      onClose={onClose}
      title={record === null ? t('fleet.driverExtras.add') : t('fleet.driverExtras.edit')}
      subtitle={t('fleet.driverExtras.subtitle')}
      icon={CLOCK}
      panelProps={{ 'data-driver-extra-form': record === null ? 'create' : 'edit' }}
      footer={
        <>
          <DesignSave
            data-driver-extra-save="true"
            busy={busy}
            disabled={!anyDirty}
            onClick={required.guard(submit)}
          />
          <DesignCancel onClick={onClose} />
        </>
      }
    >
      <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
      <DesignSection title={t('fleet.driverExtras.form.sections.shift')} icon={FILTER_ICON.person}>
        <DesignField
          label={t('fleet.driverExtras.fields.driver')}
          required
          missing={required.isMissing('driver')}
        >
          {/* Fleet's roster is read under the drivers' view grant (`fleetDriver.view`), not this
              screen's own keys: without it the picker names THAT grant rather than opening an
              empty list that silently finds nobody — and an edit keeps the driver it has. The
              page does not offer a new record to such a reader at all. */}
          {mayPick ? (
            <DriverPicker
              value={form.employeeId}
              onChange={(employeeId) => set({ employeeId })}
              className={DRIVER_BOX}
              testId="driver-extra-driver"
            />
          ) : record === null ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('fleet.driverExtras.pickerNeedsRoster')}
            </p>
          ) : (
            <div className={FIXED_BOX} data-driver-extra-driver="fixed">
              <span className="font-figures text-xs text-slate-400" dir="ltr">
                {record.employeeId.slice(-8)}
              </span>
            </div>
          )}
        </DesignField>
        <div className={GRID}>
          <DesignField
            label={t('fleet.driverExtras.fields.date')}
            required
            missing={required.isMissing('date') || duplicate}
            error={duplicate ? t('fleet.driverExtras.duplicateDay') : undefined}
            datePicker
          >
            <Input
              type="date"
              value={form.date}
              onChange={(e) => set({ date: e.target.value })}
              tone={DATE_BOX}
            />
          </DesignField>
          <DesignField
            label={t('fleet.driverExtras.fields.duty')}
            required
            missing={required.isMissing('duty')}
          >
            <CatalogSelect
              kind="extraShiftDuty"
              value={form.dutyId}
              onChange={(dutyId) => set({ dutyId })}
              requireChoice
              ariaLabel={t('fleet.driverExtras.fields.duty')}
              className={selectBox(required.isMissing('duty'))}
            />
          </DesignField>
        </div>
      </DesignSection>
      <DesignSection title={t('fleet.driverExtras.form.sections.details')} icon={PATH.edit}>
        <DesignField label={t('fleet.driverExtras.fields.notes')}>
          <Textarea
            rows={2}
            maxLength={500}
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
            className={NOTE_BOX}
          />
        </DesignField>
      </DesignSection>
    </DesignDialog>
  );
};
