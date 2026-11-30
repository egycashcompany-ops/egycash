// «حذف الموبايل» — HR removes an employee's registered phone, with the reason for it.
//
// There is no approval step (owner, 2026-11-30: «هو يسجل بالموبايل واحنا نسجل موبايله وخلاص»):
// the first phone an employee registers is theirs at once, and a second one is refused while it
// stands. Removing it is therefore HR's one action on a phone — a new phone, a lost one — after
// which the employee registers the new phone from the welcome page on it, the same way.
//
// The reason is required: it is what the removed tab answers with when the employee asks why the
// old phone stopped working. The fingerprint device is not touched by any of this.
//
// This file also holds the pieces every surface of the phones screen draws a phone with — the
// employee, the phone itself, an instant in Cairo time — so the table and the dialog name a phone
// the same way.
import { useState, type FormEvent } from 'react';
import { type Locale, type MobileAttendanceDeviceDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Textarea } from '../../../../../shared/ui/form';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { AlertIcon, PhoneIcon } from '../../../../../shared/ui/icons';
import { errorMessage } from '../../../../../shared/lib/errors';
import { cn } from '../../../../../shared/lib/cn';
import { useRevokeMobileDevice } from '../mobile-attendance-api';

type Translate = ReturnType<typeof useT>;

/** The reason the server takes (RevokeMobileDeviceSchema): 1–300 characters, trimmed. */
export const DEVICE_REASON_MAX = 300;

// ── How a phone is named, everywhere on the screen ──────────────────────────

const intlLocale = (locale: Locale): string => (locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

// One formatter per language: a table of fifty rows writes three instants a row.
const DATE_TIME = new Map<Locale, Intl.DateTimeFormat>();

/** «29 نوفمبر 2026، 08:42» — Cairo's clock, whatever zone the reviewer's computer is in. */
export const deviceDateTime = (iso: string, locale: Locale): string => {
  let format = DATE_TIME.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(intlLocale(locale), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Africa/Cairo',
    });
    DATE_TIME.set(locale, format);
  }
  return format.format(new Date(iso));
};

/** The English name where there is one and the page is in English; the Arabic name otherwise. */
export const deviceEmployeeName = (
  employee: MobileAttendanceDeviceDto['employee'],
  locale: Locale,
): string =>
  locale === 'en' && employee.fullNameEn !== null && employee.fullNameEn.trim() !== ''
    ? employee.fullNameEn
    : employee.fullNameAr;

/** Literal keys, so the module's i18n scan can see every one of them. */
export const platformLabel = (
  platform: MobileAttendanceDeviceDto['platform'],
  t: Translate,
): string => {
  switch (platform) {
    case 'android':
      return t('attendance.mobileDevices.platform.android');
    case 'ios':
      return t('attendance.mobileDevices.platform.ios');
    default:
      return t('attendance.mobileDevices.platform.other');
  }
};

/** The employee: name, then the code and the department on a quieter line. */
export const DeviceEmployee = ({
  employee,
}: {
  employee: MobileAttendanceDeviceDto['employee'];
}): JSX.Element => {
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div className="min-w-0">
      <p className="truncate font-medium text-slate-900 dark:text-slate-100">
        <bdi>{deviceEmployeeName(employee, locale)}</bdi>
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
        <span dir="ltr" className="font-mono">
          {employee.code}
        </span>
        {employee.department !== null && employee.department.trim() !== '' && (
          <>
            <span aria-hidden="true">·</span>
            <bdi>{employee.department}</bdi>
          </>
        )}
      </p>
    </div>
  );
};

/**
 * The phone: what kind it is, then what the browser said it is. The label is the phone's own
 * words («Samsung SM-A546E · Chrome 131»), isolated so it keeps its order inside an Arabic line.
 */
export const DevicePhone = ({
  device,
}: {
  device: Pick<MobileAttendanceDeviceDto, 'label' | 'platform'>;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span
        className={cn(
          'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full',
          device.platform === 'android'
            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300'
            : device.platform === 'ios'
              ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
              : 'bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-300',
        )}
      >
        <PhoneIcon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {platformLabel(device.platform, t)}
        </p>
        <p className="break-words text-xs text-slate-500 dark:text-slate-400">
          <bdi>{device.label}</bdi>
        </p>
      </div>
    </div>
  );
};

/** Who and which phone, at the top of the dialog — HR must see what they remove, and since when. */
export const DeviceSummary = ({ device }: { device: MobileAttendanceDeviceDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/40">
      <div className="px-3 py-2.5">
        <DeviceEmployee employee={device.employee} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2.5">
        <DevicePhone device={device} />
        <p className="whitespace-nowrap pt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {t('attendance.mobileDevices.summary.registered', {
            when: deviceDateTime(device.registeredAt, locale),
          })}
        </p>
      </div>
    </div>
  );
};

/** A failure from the server, said where the reviewer is looking. */
export const DialogError = ({ message }: { message: string }): JSX.Element => (
  <p
    role="alert"
    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
    <span>{message}</span>
  </p>
);

// ── The removal ─────────────────────────────────────────────────────────────

export const RevokeDeviceDialog = ({
  device,
  onClose,
}: {
  device: MobileAttendanceDeviceDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const revoke = useRevokeMobileDevice();
  const [reason, setReason] = useState('');

  const trimmed = reason.trim();
  const valid = trimmed.length > 0 && trimmed.length <= DEVICE_REASON_MAX;
  const formId = `revoke-device-${device.id}`;

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    if (!valid || revoke.isPending) return;
    revoke.mutate(
      { id: device.id, body: { reason: trimmed } },
      {
        onSuccess: () => {
          toast.success(
            t('attendance.mobileDevices.revoke.done', {
              name: deviceEmployeeName(device.employee, locale),
            }),
          );
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('attendance.mobileDevices.revoke.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={revoke.isPending}>
            {t('attendance.mobileDevices.revoke.keep')}
          </Button>
          <Button
            variant="danger"
            type="submit"
            form={formId}
            loading={revoke.isPending}
            disabled={!valid}
          >
            {t('attendance.mobileDevices.revoke.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={submit} noValidate>
        <DeviceSummary device={device} />
        <p className="text-sm leading-6 text-slate-700 dark:text-slate-200">
          {t('attendance.mobileDevices.revoke.body')}
        </p>
        <Field
          label={t('attendance.mobileDevices.reason')}
          htmlFor={`${formId}-reason`}
          required
          hint={t('attendance.mobileDevices.reasonHint')}
        >
          <Textarea
            id={`${formId}-reason`}
            rows={3}
            autoFocus
            maxLength={DEVICE_REASON_MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (revoke.isError) revoke.reset();
            }}
            placeholder={t('attendance.mobileDevices.revoke.placeholder')}
          />
        </Field>
        {revoke.isError && <DialogError message={errorMessage(revoke.error, locale)} />}
      </form>
    </Dialog>
  );
};
