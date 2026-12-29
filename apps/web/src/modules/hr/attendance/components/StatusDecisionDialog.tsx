// «تحديد الموقف» — a status officer settling one employee-day (attendance-status-officers-design.md
// §4.5, §4.9).
//
// NOT `DayDecisionDialog`. That one is HR's and the managers': its «حاضر» sends no departure and
// places both times on the work date. An officer's departure may fall on the next day, up to 12:00
// (a night shift), and «إجازة» is a real leave the officer approves, from the employee's balance.
// The Cairo clock conversion is the one both dialogs share (`cairo-instant.ts`).
//
// NOTHING IS CHOSEN FOR THE OFFICER. No outcome is ticked when the dialog opens: the officer is the
// person the owner made responsible for the day, and a default would be a guess with their name on
// it. The reason is mandatory, as on every decision. «إجازة» is offered only inside the direct
// window; on an older day the note says, before anything is sent, that the outcome waits for HR, and so
// does the one under a «إجازة» recorded by the employee's manager.
//
// A REFUSAL IS SAID HERE, in the officer's words (`refusalText`), and once: the save hook keeps the
// global toast away. So the dialog stays open while a save runs — closed, it would take the answer
// with it, and a refusal would be said nowhere.
import { useState } from 'react';
import { type StatusOfficerDayDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button } from '../../../../shared/ui';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../../../shared/ui/form';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { formatDate, localized } from '../../../../shared/lib/format';
import {
  useRecordStatusOfficerOutcome,
  useStatusOfficerLeaveTypes,
} from '../api/attendance-queries';
import {
  EMPTY_STATUS_DECISION_FORM,
  fieldsFor,
  formProblems,
  hrNoteOf,
  outcomeBody,
  outcomesFor,
  refusalText,
  type StatusDecisionForm,
} from './status-decision-form';

export const StatusDecisionDialog = ({
  row,
  onClose,
}: {
  row: StatusOfficerDayDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const record = useRecordStatusOfficerOutcome();
  const [form, setForm] = useState<StatusDecisionForm>(EMPTY_STATUS_DECISION_FORM);

  const fields = fieldsFor(form.outcome);
  // Asked only once «إجازة» is chosen: the list depends on the employee and the day, and most
  // days are settled with another outcome.
  const leaveTypes = useStatusOfficerLeaveTypes(row.employeeId, row.date, form.outcome === 'leave');
  const types = leaveTypes.data ?? [];
  const problems = formProblems(form, row);
  const hrNote = hrNoteOf(form.outcome, row);
  const sameDay = problems.includes('substituteSameDay');
  const tooLate = problems.includes('outTooLate');
  // «أخرى» says nothing by itself: what is written here is the answer, and the field is named so.
  const reasonLabel = t(
    form.outcome === 'other'
      ? 'attendance.statusDecisions.dialog.comment'
      : 'attendance.decision.reason',
  );

  const edit = (changes: Partial<StatusDecisionForm>): void => {
    setForm((current) => ({ ...current, ...changes }));
    // A refusal answers the form that was sent; an edited form is another one.
    if (record.isError) record.reset();
  };

  const submit = (): void => {
    const body = outcomeBody(form, row);
    if (body === null || problems.length > 0 || record.isPending) return;
    record.mutate(body, {
      onSuccess: (result) => {
        toast.success(
          result.outcome === 'leave'
            ? t(
                result.awaitsHr
                  ? 'attendance.statusDecisions.savedLeaveForHr'
                  : 'attendance.statusDecisions.savedLeave',
              )
            : result.decision.status === 'pendingHr'
              ? t('attendance.statusDecisions.savedForHr')
              : t('attendance.statusDecisions.saved'),
        );
        onClose();
      },
    });
  };

  // Held while the save runs: its answer, a refusal or the success toast, is said by this dialog.
  const close = record.isPending ? () => undefined : onClose;

  return (
    <Dialog
      open
      onClose={close}
      title={t('attendance.statusDecisions.dialog.title')}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={record.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={record.isPending} disabled={problems.length > 0}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {/* The fields too are held while the save runs: what is sent is what the dialog shows, and a
          refusal answers the form on screen. */}
      <fieldset disabled={record.isPending} className="min-w-0 space-y-4">
        {/* The date isolated, never `dir="ltr"`: an Arabic date's right-to-left marks reorder there. */}
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {row.employeeName}{' '}
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
            {row.employeeCode}
          </span>{' '}
          — <bdi>{formatDate(row.date, locale)}</bdi>
        </p>

        <Field label={t('attendance.statusDecisions.dialog.outcome')} required>
          {/* The Field's label is tied to no control, so the group carries the question itself. */}
          <div
            role="radiogroup"
            aria-label={t('attendance.statusDecisions.dialog.outcome')}
            className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700 dark:text-slate-200"
          >
            {outcomesFor(row).map((outcome) => (
              <label key={outcome} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="status-decision-outcome"
                  value={outcome}
                  checked={form.outcome === outcome}
                  onChange={() => edit({ outcome })}
                />
                {t(`attendance.statusDecisions.outcome.${outcome}`)}
              </label>
            ))}
          </div>
        </Field>

        {fields.includes('inTime') && (
          <Field label={t('attendance.decision.inAt')} required>
            <Input
              type="time"
              value={form.inTime}
              onChange={(e) => edit({ inTime: e.target.value })}
              aria-label={t('attendance.decision.inAt')}
              dir="ltr"
            />
          </Field>
        )}
        {fields.includes('outTime') && (
          <Field
            label={t('attendance.decision.outAt')}
            hint={t('attendance.statusDecisions.dialog.outAtHint')}
            error={tooLate ? t('attendance.statusDecisions.dialog.outTooLate') : undefined}
          >
            <Input
              type="time"
              value={form.outTime}
              onChange={(e) => edit({ outTime: e.target.value })}
              aria-label={t('attendance.decision.outAt')}
              dir="ltr"
              error={tooLate}
            />
          </Field>
        )}
        {fields.includes('substituteFor') && (
          <Field
            label={t('attendance.decision.substituteFor')}
            required
            hint={t('attendance.decision.substituteForHint')}
            error={sameDay ? t('attendance.decision.substituteForSameDay') : undefined}
          >
            <Input
              type="date"
              value={form.substituteFor}
              onChange={(e) => edit({ substituteFor: e.target.value })}
              aria-label={t('attendance.decision.substituteFor')}
              dir="ltr"
              error={sameDay}
            />
          </Field>
        )}
        {fields.includes('leaveTypeId') && (
          <Field
            label={t('leave.request.type')}
            required
            error={leaveTypes.isError ? refusalText(leaveTypes.error, locale) : undefined}
          >
            {leaveTypes.isSuccess && types.length === 0 ? (
              // Said in words rather than as an empty list: there is nothing to pick, and Save
              // stays off until another outcome is chosen.
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('attendance.statusDecisions.dialog.noLeaveTypes')}
              </p>
            ) : (
              <Select
                value={form.leaveTypeId}
                onChange={(e) => edit({ leaveTypeId: e.target.value })}
                aria-label={t('leave.request.type')}
                disabled={leaveTypes.isLoading || leaveTypes.isError}
              >
                <option value="">
                  {leaveTypes.isLoading ? t('common.loading') : t('leave.request.selectType')}
                </option>
                {types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {localized(type.name, locale)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}

        <Field label={reasonLabel} required>
          <Textarea
            value={form.reason}
            onChange={(e) => edit({ reason: e.target.value })}
            rows={3}
            aria-label={reasonLabel}
          />
        </Field>
        {hrNote !== null && (
          <p className="text-xs text-slate-500 dark:text-slate-400">{t(hrNote)}</p>
        )}

        {record.isError && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {refusalText(record.error, locale)}
          </p>
        )}
      </fieldset>
    </Dialog>
  );
};
