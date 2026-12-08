// «مهمات الموظفين» — the acts that carry a note (docs/12-planning/it-employee-tasks-design.md §2.2,
// §5.3): an assignee's «تأجيل» (a reason, 1–500) and «أنهيتها» (an optional note); a manager's
// «تأكيد الإنجاز» (an optional note), «لم تنتهِ — إعادة» (a note, and who goes back — by default every
// finished assignee) and «إلغاء المهمة» (a reason). The board's drop and the task page's buttons open
// the same dialogs, so a move by drag and a move by button are one act.
//
// Each dialog is thin: the SERVER owns every rule, so these shape a payload and say the verdict in
// the reader's language. Confirmed and cancelled are final, and the dialog says so before the press.
import { useEffect, useState } from 'react';
import {
  IT_EMPLOYEE_TASK_NOTE_MAX,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskStep,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Checkbox, Field, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import {
  useCancelEmployeeTask,
  useConfirmEmployeeTask,
  useReportEmployeeTaskStep,
  useReturnEmployeeTask,
} from '../api/employee-tasks-api';
import { personName, waitsOnOthers } from '../lib/employee-tasks';

/** What every dialog needs of a task — a board card carries it, and so does the task page. */
export interface ActionTask {
  id: string;
  code: string;
  title: string;
  assignees: readonly { userId: string; name: LocalizedString; step: ItEmployeeTaskStep }[];
}

const NoteField = ({
  label,
  value,
  onChange,
  required,
  missing,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required: boolean;
  missing: boolean;
}): JSX.Element => (
  <Field label={label} required={required} missing={missing}>
    <Textarea
      rows={3}
      value={value}
      maxLength={IT_EMPLOYEE_TASK_NOTE_MAX}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
    />
  </Field>
);

/** The heading line every dialog opens with: the task's code and title. */
const TaskLine = ({ task }: { task: ActionTask }): JSX.Element => (
  <p className="text-sm text-slate-600 dark:text-slate-300">
    <span className="font-mono text-xs" dir="ltr">
      {task.code}
    </span>{' '}
    · <span className="font-medium text-slate-800 dark:text-slate-100">{task.title}</span>
  </p>
);

// ── An assignee's step that carries a note ──────────────────────────────────────────────────

/** «تأجيل» asks for the reason; «أنهيتها» offers the note. */
export const StepNoteDialog = ({
  task,
  step,
  onClose,
  onDone,
}: {
  task: ActionTask | null;
  step: 'postponed' | 'finished';
  onClose: () => void;
  onDone?: (task: ItEmployeeTaskDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const report = useReportEmployeeTaskStep();
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const open = task !== null;
  useEffect(() => {
    if (open) {
      setNote('');
      setMissing(false);
    }
  }, [open, step]);
  const needsReason = step === 'postponed';

  const submit = async (): Promise<void> => {
    if (task === null) return;
    const text = note.trim();
    if (needsReason && text === '') {
      setMissing(true);
      return;
    }
    try {
      const saved = await report.mutateAsync({
        id: task.id,
        body: text === '' ? { step } : { step, note: text },
      });
      toast.success(
        waitsOnOthers(step, saved)
          ? t('it.employeeTasks.waitingOthers')
          : t('it.employeeTasks.actions.done.step'),
      );
      onDone?.(saved);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={
        needsReason
          ? t('it.employeeTasks.actions.postponeTitle')
          : t('it.employeeTasks.actions.finishTitle')
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={report.isPending}>
            {t('common.cancel')}
          </Button>
          <Button loading={report.isPending} onClick={() => void submit()} data-step-submit={step}>
            {t(`it.employeeTasks.stepAction.${step}`)}
          </Button>
        </>
      }
    >
      {task !== null && (
        <div className="space-y-4">
          <TaskLine task={task} />
          <NoteField
            label={
              needsReason
                ? t('it.employeeTasks.actions.postponeReason')
                : t('it.employeeTasks.actions.optionalNote')
            }
            value={note}
            onChange={(value) => {
              setNote(value);
              if (value.trim() !== '') setMissing(false);
            }}
            required={needsReason}
            missing={missing}
          />
        </div>
      )}
    </Dialog>
  );
};

// ── A manager's acts ────────────────────────────────────────────────────────────────────────

export const ConfirmTaskDialog = ({
  task,
  onClose,
  onDone,
}: {
  task: ActionTask | null;
  onClose: () => void;
  onDone?: (task: ItEmployeeTaskDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const confirm = useConfirmEmployeeTask();
  const [note, setNote] = useState('');
  const open = task !== null;
  useEffect(() => {
    if (open) setNote('');
  }, [open]);

  const submit = async (): Promise<void> => {
    if (task === null) return;
    const text = note.trim();
    try {
      const saved = await confirm.mutateAsync({
        id: task.id,
        body: text === '' ? {} : { note: text },
      });
      toast.success(t('it.employeeTasks.actions.done.confirmed'));
      onDone?.(saved);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('it.employeeTasks.actions.confirmTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirm.isPending}>
            {t('common.cancel')}
          </Button>
          <Button loading={confirm.isPending} onClick={() => void submit()} data-confirm-submit="">
            {t('it.employeeTasks.confirm')}
          </Button>
        </>
      }
    >
      {task !== null && (
        <div className="space-y-4">
          <TaskLine task={task} />
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {t('it.employeeTasks.actions.confirmWarning')}
          </p>
          <NoteField
            label={t('it.employeeTasks.actions.optionalNote')}
            value={note}
            onChange={setNote}
            required={false}
            missing={false}
          />
        </div>
      )}
    </Dialog>
  );
};

/** «لم تنتهِ — إعادة»: the note, and who goes back to «جارٍ العمل عليها» — every finished one by default. */
export const ReturnTaskDialog = ({
  task,
  onClose,
  onDone,
}: {
  task: ActionTask | null;
  onClose: () => void;
  onDone?: (task: ItEmployeeTaskDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const sendBack = useReturnEmployeeTask();
  const finished = (task?.assignees ?? []).filter((assignee) => assignee.step === 'finished');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const [who, setWho] = useState<ReadonlySet<string>>(new Set());
  const open = task !== null;
  const finishedKey = finished.map((assignee) => assignee.userId).join(',');
  useEffect(() => {
    if (!open) return;
    setNote('');
    setMissing(false);
    setWho(new Set(finishedKey === '' ? [] : finishedKey.split(',')));
  }, [open, finishedKey]);

  const submit = async (): Promise<void> => {
    if (task === null) return;
    const text = note.trim();
    if (text === '' || who.size === 0) {
      setMissing(text === '');
      return;
    }
    // Everyone finished chosen: the server's default, so the list is left out.
    const everyone = who.size === finished.length;
    try {
      const saved = await sendBack.mutateAsync({
        id: task.id,
        body: everyone ? { note: text } : { note: text, assigneeUserIds: [...who] },
      });
      toast.success(t('it.employeeTasks.actions.done.returned'));
      onDone?.(saved);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('it.employeeTasks.actions.returnTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={sendBack.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={sendBack.isPending}
            disabled={who.size === 0}
            onClick={() => void submit()}
            data-return-submit=""
          >
            {t('it.employeeTasks.return')}
          </Button>
        </>
      }
    >
      {task !== null && (
        <div className="space-y-4">
          <TaskLine task={task} />
          <NoteField
            label={t('it.employeeTasks.actions.returnNote')}
            value={note}
            onChange={(value) => {
              setNote(value);
              if (value.trim() !== '') setMissing(false);
            }}
            required
            missing={missing}
          />
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('it.employeeTasks.actions.returnWho')}
            </legend>
            {finished.map((assignee) => (
              <Checkbox
                key={assignee.userId}
                label={personName(assignee.name, locale)}
                checked={who.has(assignee.userId)}
                data-return-who={assignee.userId}
                onChange={(event) => {
                  const next = new Set(who);
                  if (event.target.checked) next.add(assignee.userId);
                  else next.delete(assignee.userId);
                  setWho(next);
                }}
              />
            ))}
          </fieldset>
        </div>
      )}
    </Dialog>
  );
};

export const CancelTaskDialog = ({
  task,
  onClose,
  onDone,
}: {
  task: ActionTask | null;
  onClose: () => void;
  onDone?: (task: ItEmployeeTaskDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelEmployeeTask();
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const open = task !== null;
  useEffect(() => {
    if (open) {
      setNote('');
      setMissing(false);
    }
  }, [open]);

  const submit = async (): Promise<void> => {
    if (task === null) return;
    const text = note.trim();
    if (text === '') {
      setMissing(true);
      return;
    }
    try {
      const saved = await cancel.mutateAsync({ id: task.id, body: { note: text } });
      toast.success(t('it.employeeTasks.actions.done.cancelled'));
      onDone?.(saved);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissOnOutsideClick={false}
      title={t('it.employeeTasks.actions.cancelTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={cancel.isPending}>
            {t('common.close')}
          </Button>
          <Button
            variant="danger"
            loading={cancel.isPending}
            onClick={() => void submit()}
            data-cancel-submit=""
          >
            {t('it.employeeTasks.cancel')}
          </Button>
        </>
      }
    >
      {task !== null && (
        <div className="space-y-4">
          <TaskLine task={task} />
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
            {t('it.employeeTasks.actions.cancelWarning')}
          </p>
          <NoteField
            label={t('it.employeeTasks.actions.cancelReason')}
            value={note}
            onChange={(value) => {
              setNote(value);
              if (value.trim() !== '') setMissing(false);
            }}
            required
            missing={missing}
          />
        </div>
      )}
    </Dialog>
  );
};
