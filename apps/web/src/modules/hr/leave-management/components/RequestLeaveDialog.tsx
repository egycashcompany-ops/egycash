// The request wizard (frozen design §11): type → dates (live day count + balance-after via the
// eligibility preflight) → reason → submit. Used self-service (employeeId = my own) and by HR
// on-behalf (employeeId prop). Soft violations show as warnings (they block self-service
// server-side; HR on-behalf overrides them — L8); hard violations disable submission. A type that
// needs a document (sick leave's medical certificate) offers it here: it is attached once the
// request is filed, and a failed upload leaves the request filed, to be completed from its page.
// «البديل»: where HR asks this employee for a substitute (leave design §17) the preflight lists the
// colleagues available on those days, and the form offers them once the dates are chosen.
import { useEffect, useMemo, useState } from 'react';
import {
  isPastPeriodLeave,
  isRequestableLeaveType,
  LEAVE_ATTACHMENT_MAX_MB,
  LEAVE_ATTACHMENT_MIMES,
  type LeaveTypeDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { errorMessage } from '../../../../shared/lib/errors';
import { useAppSelector } from '../../../../store';
import { Button, Dialog, EmptyState } from '../../../../shared/ui';
import { FileUpload } from '../../../../shared/ui/FileUpload';
import { Field, Input, Textarea, Checkbox } from '../../../../shared/ui/form';
import { SearchableSelect } from '../../../../shared/ui/SearchableSelect';
import { toast } from '../../../../shared/ui/toast/toast-store';
import {
  useAttachToLeaveRequest,
  useLeaveEligibility,
  useLeaveTypes,
  useSubmitLeaveRequest,
} from '../api/leave-queries';
import { useReaderNumeral } from '../../../../shared/lib/figure-scope';
import { leaveRefusalText } from '../lib/leave-refusal';
import { candidateOptions, substituteStep } from '../lib/leave-substitute';

/** A leave file's type as the server takes it: `accept` filters the file browser, not a drop. */
export const leaveFileAllowed = (file: Pick<File, 'type'>): boolean =>
  (LEAVE_ATTACHMENT_MIMES as readonly string[]).includes(file.type);

export const RequestLeaveDialog = ({
  open,
  onClose,
  employeeId,
  onBehalf = false,
}: {
  open: boolean;
  onClose: () => void;
  /** The subject employee (the caller's own for self-service). */
  employeeId: string;
  onBehalf?: boolean;
}): JSX.Element | null => {
  const t = useT();
  const numeral = useReaderNumeral();
  const { data: types } = useLeaveTypes();
  const [typeId, setTypeId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [halfDayStart, setHalfDayStart] = useState(false);
  const [halfDayEnd, setHalfDayEnd] = useState(false);
  const [reason, setReason] = useState('');
  const [substituteId, setSubstituteId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  // The picker keeps its own list: a fresh one per type, and after a refused file, so it never
  // lists what will not be attached.
  const [picking, setPicking] = useState(0);
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const submit = useSubmitLeaveRequest();
  const attach = useAttachToLeaveRequest();
  // The picker is not drawn while the dialog is closed, so a file kept across a close is not shown.
  useEffect(() => {
    if (open) return;
    setFile(null);
    setWrongType(false);
  }, [open]);
  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    if (picked !== null && !leaveFileAllowed(picked)) {
      setFile(null);
      setWrongType(true);
      setPicking((n) => n + 1);
      return;
    }
    setWrongType(false);
    setFile(picked);
  };

  const activeTypes = useMemo(
    () => (types ?? []).filter((x) => x.active && isRequestableLeaveType(x)),
    [types],
  );
  const type: LeaveTypeDto | undefined = activeTypes.find((x) => x.id === typeId);
  const ready = typeId !== '' && start !== '' && end !== '' && start <= end;

  const preflight = useLeaveEligibility(
    employeeId,
    { typeId, start, end, halfDayStart, halfDayEnd },
    open && ready,
  );
  const eligibility = preflight.data;
  const hard = (eligibility?.violations ?? []).filter((v) => v.severity === 'hard');
  const soft = (eligibility?.violations ?? []).filter((v) => v.severity === 'soft');
  const substitute = substituteStep({ type, preflight, chosenId: substituteId, onBehalf });
  const blocked =
    !ready || hard.length > 0 || (!onBehalf && soft.length > 0) || substitute.blocks;
  const supportingFile = type?.requiresAttachment === true ? file : null;
  const busy = submit.isPending || attach.isPending;
  // Held while the request is sent: a refusal is said by this dialog alone.
  const close = busy ? () => undefined : onClose;

  const doSubmit = (): void => {
    if (blocked || busy) return;
    submit.mutate(
      {
        ...(onBehalf ? { employeeId } : {}),
        typeId,
        startDate: new Date(start),
        endDate: new Date(end),
        halfDayStart,
        halfDayEnd,
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
        ...(substitute.chosen === undefined
          ? {}
          : { substituteEmployeeId: substitute.chosen.employeeId }),
      },
      {
        onSuccess: (filed) => {
          if (supportingFile === null) {
            onClose();
            return;
          }
          attach.mutate(
            { id: filed.id, file: supportingFile },
            {
              // The dialog closes either way — the request is filed — so the reason goes with the
              // toast.
              onError: (error) =>
                toast.error(
                  t('leave.request.attachFailedTitle'),
                  `${errorMessage(error, locale)} ${t('leave.request.attachFailed')}`,
                ),
              onSettled: onClose,
            },
          );
        },
      },
    );
  };

  if (!open) return null;
  return (
    <Dialog open={open} onClose={close} title={t('leave.request.title')} size="lg">
      <div className="space-y-4">
        <Field label={t('leave.request.type')}>
          <SearchableSelect
            value={typeId}
            onChange={(next) => {
              setTypeId(next);
              setFile(null);
              setWrongType(false);
            }}
            options={activeTypes.map((x) => ({ value: x.id, label: `${x.name.ar} (${x.code})` }))}
            placeholder={t('leave.request.selectType')}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('leave.request.startDate')}>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label={t('leave.request.endDate')}>
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        {type?.allowHalfDay === true && (
          <div className="flex gap-6">
            <Checkbox
              checked={halfDayStart}
              onChange={(e) => setHalfDayStart(e.target.checked)}
              label={t('leave.request.halfDayStart')}
            />
            <Checkbox
              checked={halfDayEnd}
              onChange={(e) => setHalfDayEnd(e.target.checked)}
              label={t('leave.request.halfDayEnd')}
            />
          </div>
        )}
        {substitute.failed && (
          <Field label={t('leave.request.substitute')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="alert" className="text-sm text-red-600">
                {preflight.error === null ? '' : leaveRefusalText(preflight.error, locale)}
              </p>
              <Button
                size="sm"
                variant="secondary"
                loading={preflight.isFetching}
                onClick={() => void preflight.refetch()}
              >
                {t('common.retry')}
              </Button>
            </div>
          </Field>
        )}
        {substitute.candidates !== null && (
          <Field
            label={t('leave.request.substitute')}
            hint={
              substitute.candidates.length === 0
                ? undefined
                : t(
                    onBehalf
                      ? 'leave.request.substituteOnBehalfHint'
                      : 'leave.request.substituteHint',
                  )
            }
          >
            {substitute.candidates.length === 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t('leave.request.noSubstitute')}
              </p>
            ) : (
              <SearchableSelect
                value={substitute.chosen?.employeeId ?? ''}
                onChange={(id) => {
                  setSubstituteId(id);
                  // A refusal answers the colleague that was sent; this is another one.
                  if (submit.isError) submit.reset();
                }}
                options={candidateOptions(substitute.candidates, locale)}
                placeholder={t('leave.request.selectSubstitute')}
              />
            )}
          </Field>
        )}
        <Field label={t('leave.request.reason')}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {type?.requiresAttachment === true && (
          <Field
            label={t('leave.request.attachment')}
            hint={t('leave.request.attachmentHint')}
            error={wrongType ? t('leave.request.wrongType') : undefined}
          >
            <FileUpload
              key={`${typeId}-${String(picking)}`}
              accept={LEAVE_ATTACHMENT_MIMES.join(',')}
              maxSizeMb={LEAVE_ATTACHMENT_MAX_MB}
              onFiles={pick}
              disabled={busy}
            />
          </Field>
        )}

        {ready && eligibility !== undefined && (
          <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <div className="flex flex-wrap gap-4">
              <span>
                {t('leave.request.days')}: <strong>{numeral(eligibility.days)}</strong>
              </span>
              {eligibility.available !== null && (
                <>
                  <span>
                    {t('leave.request.available')}: <strong>{numeral(eligibility.available)}</strong>
                  </span>
                  <span>
                    {t('leave.request.balanceAfter')}:{' '}
                    <strong className={eligibility.balanceAfter !== null && eligibility.balanceAfter < 0 ? 'text-red-600' : ''}>
                      {eligibility.balanceAfter === null ? null : numeral(eligibility.balanceAfter)}
                    </strong>
                  </span>
                </>
              )}
            </div>
            {isPastPeriodLeave({ startDate: start, filedAt: new Date().toISOString() }) && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {t('leave.request.pastPeriodHint')}
              </p>
            )}
            {hard.length > 0 && (
              <ul className="mt-2 list-disc ps-5 text-red-600">
                {hard.map((v) => (
                  <li key={v.rule}>{t(`leave.rule.${v.rule}`)}{v.detail === null ? '' : ` — ${v.detail}`}</li>
                ))}
              </ul>
            )}
            {soft.length > 0 && (
              <ul className="mt-2 list-disc ps-5 text-amber-600">
                {soft.map((v) => (
                  <li key={v.rule}>
                    {t(`leave.rule.${v.rule}`)}
                    {v.detail === null ? '' : ` — ${v.detail}`}
                    {onBehalf ? ` (${t('leave.request.softOverride')})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {activeTypes.length === 0 && <EmptyState title={t('leave.request.noTypes')} />}
        {submit.isError && (
          <p role="alert" className="text-sm text-red-600">
            {leaveRefusalText(submit.error, locale)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={doSubmit} disabled={blocked} loading={busy}>
            {t('leave.request.submit')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
