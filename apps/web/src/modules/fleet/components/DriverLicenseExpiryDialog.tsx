// «يعدل تاريخ انتهاء الرخصه» (owner, 2026-12-22) — the one date a branch user outside the full-edit
// branch may change on a driver. One box, nothing else; it never empties the date (the server
// refuses a null), and a driver with no file yet gets one carrying this date alone.
//
// It sends to `PATCH /fleet/drivers/employee/:employeeId/license-expiry` the day and the version of
// the file the screen read (`null`: no file). A file changed since is refused (409) and said by the
// shared toast, as on the other Fleet forms. The suite has no DOM, so the dialog's face is drawn by
// `DriverLicenseExpiryDialogView` and its state lives in `DriverLicenseExpiryDialog`.
import { useEffect, useState } from 'react';
import {
  LICENCE_EXPIRY_FIRST_DAY,
  isLicenceExpiryInWindow,
  licenceExpiryLastDay,
  type FleetDriverProfileDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Input } from '../../../shared/ui/form';
import {
  MissingFieldsBanner,
  useRequiredFields,
  type RequiredField,
  type RequiredFields,
} from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { type DriverLicenseExpiryBody } from '../api/fleet-api';
import { useSetDriverLicenseExpiry } from '../api/fleet-queries';
import { DesignCancel, DesignDialog, DesignSave } from './DesignDialog';
import { DesignField, LOOK, MONO, boxTone } from './FuelCardDialog';
import { PATH } from './FuelCardBoard';
import { useEmployeeName } from './EmployeeName';

/** `2000-01-01` → `2000/01/01`, the way the Fleet boards write a day (Latin digits). */
const slashed = (ymd: string): string => ymd.replace(/-/gu, '/');

/** Why this day cannot be sent, or `null`. A date box gives `YYYY-MM-DD`, or '' until it is whole. */
export const licenceExpiryProblem = (
  day: string,
  now: Date = new Date(),
): 'missing' | 'outOfWindow' | null => {
  if (day === '') return 'missing';
  return /^\d{4}-\d{2}-\d{2}$/u.test(day) && isLicenceExpiryInWindow(day, now)
    ? null
    : 'outOfWindow';
};

/** What is sent: the day, and the version of the file the screen read — `null` when there is none. */
export const licenceExpiryBody = (
  day: string,
  profile: FleetDriverProfileDto | null,
): DriverLicenseExpiryBody => ({ licenseExpiresAt: day, version: profile?.version ?? null });

/** The day the box opens on: the file's own date, or empty. */
export const licenceExpiryStart = (profile: FleetDriverProfileDto | null): string =>
  profile?.licenseExpiresAt?.slice(0, 10) ?? '';

export interface DriverLicenseExpiryDialogViewProps {
  open: boolean;
  /** The driver's name, for the line under the title. */
  name: string;
  day: string;
  onDay: (day: string) => void;
  problem: 'missing' | 'outOfWindow' | null;
  /** What the banner names — empty until Save was pressed with the day missing or refused. */
  missing: readonly RequiredField[];
  attempt: number;
  /** Is the box marked after a press? */
  marked: boolean;
  busy: boolean;
  /** The form's guard: a press with the day missing or refused marks the form, and sends nothing. */
  required: Pick<RequiredFields, 'guard'>;
  onSubmit: () => unknown;
  onClose: () => void;
  now?: Date;
}

export const DriverLicenseExpiryDialogView = ({
  open,
  name,
  day,
  onDay,
  problem,
  missing,
  attempt,
  marked,
  busy,
  required,
  onSubmit,
  onClose,
  now = new Date(),
}: DriverLicenseExpiryDialogViewProps): JSX.Element | null => {
  const t = useT();
  const last = licenceExpiryLastDay(now);
  const label = t('fleet.drivers.fields.licenseExpiresAt');
  return (
    <DesignDialog
      open={open}
      onClose={onClose}
      title={t('fleet.drivers.licenseExpiry.title')}
      subtitle={t('fleet.drivers.licenseExpiry.subtitle', { name: name === '' ? '—' : name })}
      icon={PATH.edit}
      width="lg"
      panelProps={{ 'data-driver-licence-expiry-form': 'true' }}
      footer={
        <>
          <DesignSave
            data-driver-licence-expiry-save="true"
            busy={busy}
            onClick={required.guard(onSubmit)}
          />
          <DesignCancel onClick={onClose} />
        </>
      }
    >
      <MissingFieldsBanner missing={missing} attempt={attempt} />
      <DesignField
        label={label}
        required
        missing={marked}
        // A whole day outside the window says so in words; an empty box says «حقل مطلوب».
        error={
          marked && problem === 'outOfWindow'
            ? t('fleet.drivers.licenseExpiry.outOfWindow', {
                first: slashed(LICENCE_EXPIRY_FIRST_DAY),
                last: slashed(last),
              })
            : undefined
        }
        hint={t('fleet.drivers.licenseExpiry.window', {
          first: slashed(LICENCE_EXPIRY_FIRST_DAY),
          last: slashed(last),
        })}
        datePicker
      >
        <Input
          type="date"
          data-driver-licence-expiry-day="true"
          aria-label={label}
          min={LICENCE_EXPIRY_FIRST_DAY}
          max={last}
          value={day}
          onChange={(e) => onDay(e.target.value)}
          tone={cn(boxTone(LOOK.add), MONO)}
        />
      </DesignField>
    </DesignDialog>
  );
};

export const DriverLicenseExpiryDialog = ({
  open,
  onClose,
  employeeId,
  profile,
}: {
  open: boolean;
  onClose: () => void;
  /** The driver — the person, so a row with no file is reached the same way. */
  employeeId: string;
  /** His Fleet file, or `null`: the first date opens one. */
  profile: FleetDriverProfileDto | null;
}): JSX.Element | null => {
  const t = useT();
  const { name } = useEmployeeName(employeeId);
  const [day, setDay] = useState(() => licenceExpiryStart(profile));
  useEffect(() => {
    if (open) setDay(licenceExpiryStart(profile));
  }, [open, profile]);
  const save = useSetDriverLicenseExpiry();
  const problem = licenceExpiryProblem(day);
  // The date is never emptied, and never sent outside its window: a press names it and turns the
  // box red instead (`useRequiredFields`).
  const required = useRequiredFields(
    [
      {
        key: 'licenseExpiresAt',
        label: t('fleet.drivers.fields.licenseExpiresAt'),
        ok: problem === null,
      },
    ],
    open,
  );

  const submit = async (): Promise<void> => {
    try {
      await save.mutateAsync({ employeeId, body: licenceExpiryBody(day, profile) });
      toast.success(t('fleet.drivers.licenseExpiry.saved'));
      onClose();
    } catch {
      // A refusal (a file changed since it was read: 409) is said by the shared toast; the dialog
      // stays open on what was typed.
    }
  };

  return (
    <DriverLicenseExpiryDialogView
      open={open}
      name={name ?? ''}
      day={day}
      onDay={setDay}
      problem={problem}
      missing={required.missing}
      attempt={required.attempt}
      marked={required.isMissing('licenseExpiresAt')}
      busy={save.isPending}
      required={required}
      onSubmit={submit}
      onClose={onClose}
    />
  );
};
