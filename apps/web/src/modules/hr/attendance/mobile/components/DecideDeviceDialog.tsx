// «رفض» a phone waiting for approval, or «إلغاء الاعتماد» of one already approved — the two
// decisions that end a phone's binding, each with the reason HR gives for it.
//
// Both are refusals the employee will ask about («لماذا لا يقبل الموبايل حضوري؟»), so the reason
// is required: it is what the history tab answers with. The server keeps it on the binding; the
// employee keeps the fingerprint device, which this decision does not touch.
//
// This file also holds the pieces every surface of the devices screen draws a phone with — the
// employee, the phone itself, an instant in Cairo time — so the table and both dialogs name a
// phone the same way.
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
import { useRejectMobileDevice, useRevokeMobileDevice } from '../mobile-attendance-api';

type Translate = ReturnType<typeof useT>;

/** The reason the server takes (DecideMobileDeviceSchema): 1–300 characters, trimmed. */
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

/** A count, with the digits the rest of the screen uses. */
export const deviceCount = (n: number, locale: Locale): string =>
  new Intl.NumberFormat(intlLocale(locale)).format(n);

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

/**
 * Who and which phone, at the top of a decision — the reviewer must see what they decide on. An
 * approved phone says when it was approved; one still waiting says when it was asked for.
 */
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
          {device.status === 'active' && device.decidedAt !== null
            ? t('attendance.mobileDevices.summary.approved', {
                when: deviceDateTime(device.decidedAt, locale),
              })
            : t('attendance.mobileDevices.summary.requested', {
                when: deviceDateTime(device.requestedAt, locale),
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

// ── The decision ────────────────────────────────────────────────────────────

export type DeviceDecision = 'reject' | 'revoke';

export const DecideDeviceDialog = ({
  device,
  decision,
  onClose,
}: {
  device: MobileAttendanceDeviceDto;
  decision: DeviceDecision;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const reject = useRejectMobileDevice();
  const revoke = useRevokeMobileDevice();
  const mutation = decision === 'reject' ? reject : revoke;
  const [reason, setReason] = useState('');

  const trimmed = reason.trim();
  const valid = trimmed.length > 0 && trimmed.length <= DEVICE_REASON_MAX;
  const name = deviceEmployeeName(device.employee, locale);

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    if (!valid || mutation.isPending) return;
    mutation.mutate(
      { id: device.id, body: { reason: trimmed } },
      {
        onSuccess: () => {
          toast.success(
            decision === 'reject'
              ? t('attendance.mobileDevices.reject.done', { name })
              : t('attendance.mobileDevices.revoke.done', { name }),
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
      title={
        decision === 'reject'
          ? t('attendance.mobileDevices.reject.title')
          : t('attendance.mobileDevices.revoke.title')
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {decision === 'reject' ? t('common.cancel') : t('attendance.mobileDevices.revoke.keep')}
          </Button>
          <Button
            variant="danger"
            type="submit"
            form={`decide-device-${device.id}`}
            loading={mutation.isPending}
            disabled={!valid}
          >
            {decision === 'reject'
              ? t('attendance.mobileDevices.reject.submit')
              : t('attendance.mobileDevices.revoke.submit')}
          </Button>
        </>
      }
    >
      <form id={`decide-device-${device.id}`} className="space-y-4" onSubmit={submit} noValidate>
        <DeviceSummary device={device} />
        <p className="text-sm leading-6 text-slate-700 dark:text-slate-200">
          {decision === 'reject'
            ? t('attendance.mobileDevices.reject.body')
            : t('attendance.mobileDevices.revoke.body')}
        </p>
        <Field
          label={t('attendance.mobileDevices.reason')}
          htmlFor={`decide-device-reason-${device.id}`}
          required
          hint={t('attendance.mobileDevices.reasonHint')}
        >
          <Textarea
            id={`decide-device-reason-${device.id}`}
            rows={3}
            autoFocus
            maxLength={DEVICE_REASON_MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (mutation.isError) mutation.reset();
            }}
            placeholder={
              decision === 'reject'
                ? t('attendance.mobileDevices.reject.placeholder')
                : t('attendance.mobileDevices.revoke.placeholder')
            }
          />
        </Field>
        {mutation.isError && <DialogError message={errorMessage(mutation.error, locale)} />}
      </form>
    </Dialog>
  );
};
