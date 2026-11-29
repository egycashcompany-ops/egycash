// «اعتماد» — HR approves an employee's phone by typing the code that phone shows.
//
// The code is the whole point of the step: the browser cannot prove which phone it runs on, so the
// approval is made to need the phone itself, in front of HR. The employee opens the welcome page,
// the card shows the six digits, HR types them here, and only then does the binding become active.
// A wrong code is refused by the server and said in place, under the box it was typed into.
//
// One active phone per person: approving a second one revokes the first. The dialog looks that up
// and says so before HR presses the button, rather than letting the replacement be discovered when
// the old phone stops working.
import { useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { MOBILE_DEVICE_MATCH_CODE_LENGTH, type MobileAttendanceDeviceDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { AlertIcon, PhoneIcon } from '../../../../../shared/ui/icons';
import { ApiError } from '../../../../../shared/lib/api-client';
import { errorMessage } from '../../../../../shared/lib/errors';
import { asciiDigits } from '../../../../../shared/lib/format';
import { cn } from '../../../../../shared/lib/cn';
import { useApproveMobileDevice, useMobileDevices } from '../mobile-attendance-api';
import {
  DeviceSummary,
  DialogError,
  deviceDateTime,
  deviceEmployeeName,
} from './DecideDeviceDialog';

/** What the server answers a code that is not the one the phone shows. */
export const MATCH_CODE_MISMATCH = 'MATCH_CODE_MISMATCH';

/**
 * The digits of what was typed or pasted, at most six. An Arabic keyboard types «٤٨٢», a code read
 * aloud is often pasted as «482 913»: both are the code, so neither is refused.
 */
export const normalizeMatchCode = (raw: string): string =>
  asciiDigits(raw).replace(/\D/g, '').slice(0, MOBILE_DEVICE_MATCH_CODE_LENGTH);

/** The code's own refusal, whether the server put it in the envelope's code or in its details. */
export const isMatchCodeMismatch = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.code === MATCH_CODE_MISMATCH ||
    (error.details ?? []).some((detail) => detail.code === MATCH_CODE_MISMATCH));

/** The phone this person may punch from today, if it is not the one being approved. */
const useCurrentPhone = (device: MobileAttendanceDeviceDto): MobileAttendanceDeviceDto | null => {
  const active = useMobileDevices({
    status: 'active',
    employeeId: device.employee.id,
    page: 1,
    pageSize: 1,
  });
  const current = active.data?.items[0];
  return current === undefined ||
    current.id === device.id ||
    current.status !== 'active' ||
    current.employee.id !== device.employee.id
    ? null
    : current;
};

/** «سيُلغى اعتماد الموبايل السابق» — said before the press, never discovered after it. */
const ReplacesWarning = ({ current }: { current: MobileAttendanceDeviceDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <div
      role="note"
      data-replaces-phone="true"
      className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{t('attendance.mobileDevices.approve.replacesTitle')}</p>
        <p className="leading-6">{t('attendance.mobileDevices.approve.replacesBody')}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-amber-800 dark:text-amber-300">
          <PhoneIcon className="h-3.5 w-3.5 shrink-0" />
          <bdi className="font-medium">{current.label}</bdi>
          {current.decidedAt !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {t('attendance.mobileDevices.approve.replacesSince', {
                  date: deviceDateTime(current.decidedAt, locale),
                })}
              </span>
            </>
          )}
        </p>
      </div>
    </div>
  );
};

export const ApproveDeviceDialog = ({
  device,
  onClose,
}: {
  device: MobileAttendanceDeviceDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const approve = useApproveMobileDevice();
  const current = useCurrentPhone(device);
  const [code, setCode] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const complete = code.length === MOBILE_DEVICE_MATCH_CODE_LENGTH;
  const mismatch = approve.isError && isMatchCodeMismatch(approve.error);
  const formId = `approve-device-${device.id}`;
  const errorId = `${formId}-error`;
  const hintId = `${formId}-hint`;

  const change = (raw: string): void => {
    setCode(normalizeMatchCode(raw));
    // The refusal was about the code that was there; a new one deserves a fresh answer.
    if (approve.isError) approve.reset();
  };

  const paste = (event: ClipboardEvent<HTMLInputElement>): void => {
    event.preventDefault();
    change(event.clipboardData.getData('text'));
  };

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    if (!complete || approve.isPending) return;
    approve.mutate(
      { id: device.id, body: { matchCode: code } },
      {
        onSuccess: () => {
          toast.success(
            t('attendance.mobileDevices.approve.done', {
              name: deviceEmployeeName(device.employee, locale),
            }),
          );
          onClose();
        },
        onError: (error) => {
          // A wrong code is retyped, not edited: select it so the next digit replaces it.
          if (isMatchCodeMismatch(error)) input.current?.select();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('attendance.mobileDevices.approve.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={approve.isPending} disabled={!complete}>
            {t('attendance.mobileDevices.approve.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={submit} noValidate>
        <DeviceSummary device={device} />

        {current !== null && <ReplacesWarning current={current} />}

        <div className="flex items-start gap-3 rounded-lg bg-brand-50 px-3 py-3 text-brand-900 dark:bg-brand-950/50 dark:text-brand-100">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600 dark:bg-brand-900 dark:text-brand-300">
            <PhoneIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium leading-6">
              {t('attendance.mobileDevices.approve.instruction')}
            </p>
            <p className="text-xs leading-5 text-brand-800/80 dark:text-brand-200/80">
              {t('attendance.mobileDevices.approve.why')}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`${formId}-code`}
            className="block text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            {t('attendance.mobileDevices.approve.code')}
            <span className="text-red-500"> *</span>
          </label>
          {/*
            A box of its own rather than the kit's `Input`: the code is read off a phone across a
            desk and typed by someone looking back and forth, so it is set large, spaced, and left
            to right in both languages — the digits are the phone's order, not the page's.
          */}
          <input
            ref={input}
            id={`${formId}-code`}
            name="matchCode"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            dir="ltr"
            autoFocus
            maxLength={MOBILE_DEVICE_MATCH_CODE_LENGTH}
            value={code}
            onChange={(e) => change(e.target.value)}
            onPaste={paste}
            placeholder={'•'.repeat(MOBILE_DEVICE_MATCH_CODE_LENGTH)}
            aria-invalid={mismatch ? true : undefined}
            aria-describedby={approve.isError ? errorId : hintId}
            data-match-code-input="true"
            className={cn(
              'block h-16 w-full rounded-xl border-2 bg-white text-center font-mono text-3xl font-semibold tabular-nums tracking-[0.5em] text-slate-900 placeholder:text-slate-300 focus:outline-none dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600',
              // `tracking` spaces AFTER each digit, the last one too: the same space before the
              // first keeps the six visually centred in the box.
              'ps-[0.5em]',
              mismatch
                ? 'border-red-400 focus:border-red-500 dark:border-red-700'
                : 'border-slate-300 focus:border-brand-500 dark:border-slate-700 dark:focus:border-brand-400',
            )}
          />
          {!approve.isError && (
            <p id={hintId} className="text-xs text-slate-500 dark:text-slate-400">
              {t('attendance.mobileDevices.approve.codeHint', {
                count: MOBILE_DEVICE_MATCH_CODE_LENGTH,
              })}
            </p>
          )}
        </div>

        {approve.isError && (
          <div id={errorId}>
            <DialogError
              message={
                mismatch
                  ? t('attendance.mobileDevices.approve.mismatch')
                  : errorMessage(approve.error, locale)
              }
            />
          </div>
        )}
      </form>
    </Dialog>
  );
};
