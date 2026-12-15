// «مهمة جديدة» and «تعديل» (docs/12-planning/it-employee-tasks-design.md §3.5, §5.3, §5.4).
//
// THE CREATE DIALOG holds the title and the description; the assignees (`TaskPeoplePicker`, searched
// on the server, each with their employee code); the program (IT's `SoftwareProductPicker`, which
// the assign key opens without a software grant); the due date (a native date input); and up to ten
// images for the post, picked, dropped or pasted. The form makes ONE `clientRequestId` when it
// opens, so a double tap creates one task.
//
// THE IMAGES GO UP AFTER THE TASK IS SAVED, one at a time, each with its own progress. If one fails
// the task still stands: the dialog says which, and offers «إضافة صورة» to try again for 30 minutes
// after the task was made — the server's own window for the post's images.
//
// AN EDIT changes the text, the program, the due date and the assignees — never the images: a later
// image goes in a comment. It carries the `version` the form was opened on; if someone changed the
// task since, the page reads it again and «تغيّرت المهمة — أُعيد تحميلها» is said. The form is rebased
// on the fresh task (`rebaseTaskEdit`): what this user changed is kept, every other field takes the
// fresh value, so the next press saves this user's changes and never undoes the other one's.
//
// While the dialog is open, a file let go outside its drop zone does nothing (`ignoreFileDrops`):
// the browser would otherwise open the file in the app's place, and the form would be lost.
import { useEffect, useState } from 'react';
import {
  IT_EMPLOYEE_TASK_DESCRIPTION_MAX,
  IT_EMPLOYEE_TASK_POST_IMAGES_MAX,
  IT_EMPLOYEE_TASK_TITLE_MAX,
  type ItEmployeeTaskDto,
  type Locale,
  type UpdateItEmployeeTask,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ApiError, unansweredAs } from '../../../shared/lib/api-client';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import {
  useCreateEmployeeTask,
  useRefreshEmployeeTasks,
  useUpdateEmployeeTask,
} from '../api/employee-tasks-api';
import {
  ignoreFileDrops,
  notItStaffIds,
  personName,
  rebaseTaskEdit,
  withinUploadWindow,
} from '../lib/employee-tasks';
import { newClientId } from '../lib/vehicle-check-form';
import { SoftwareProductPicker } from './SoftwareProductPicker';
import { TaskPeoplePicker, type TaskPerson } from './TaskPeoplePicker';
import {
  ImagePickButton,
  PendingImageList,
  useImageDropAndPaste,
  usePendingImages,
} from './EmployeeTaskImages';

/** The edit's fields as the form holds them — and as the task held them when the form opened. */
interface TaskForm {
  title: string;
  description: string;
  people: TaskPerson[];
  programId: string;
  dueDate: string;
}

const formOf = (task: ItEmployeeTaskDto | null): TaskForm => ({
  title: task?.title ?? '',
  description: task?.description ?? '',
  people:
    task?.assignees.map((assignee) => ({
      userId: assignee.userId,
      name: assignee.name,
      code: assignee.code,
      suspended: !assignee.loginActive,
    })) ?? [],
  programId: task?.program?.id ?? '',
  dueDate: task?.dueDate ?? '',
});

const sameIds = (a: readonly TaskPerson[], b: readonly TaskPerson[]): boolean =>
  a.length === b.length && a.every((person, index) => person.userId === b[index]?.userId);

/** What an edit sends: only what changed, on the version the form holds. */
export const editBody = (
  before: TaskForm,
  after: TaskForm,
  version: number,
): UpdateItEmployeeTask => {
  const body: UpdateItEmployeeTask = { version };
  if (after.title.trim() !== before.title.trim()) body.title = after.title.trim();
  if (after.description.trim() !== before.description.trim()) {
    body.description = after.description.trim() === '' ? null : after.description.trim();
  }
  if (!sameIds(before.people, after.people)) {
    body.assigneeUserIds = after.people.map((person) => person.userId);
  }
  // A program sent is checked and snapshotted again; one left out is not (§7.1).
  if (after.programId !== before.programId)
    body.programId = after.programId === '' ? null : after.programId;
  if (after.dueDate !== before.dueDate) body.dueDate = after.dueDate === '' ? null : after.dueDate;
  return body;
};

export const EmployeeTaskDialog = ({
  open,
  onClose,
  task = null,
  reload,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** The task to edit; none for «مهمة جديدة». */
  task?: ItEmployeeTaskDto | null;
  /** An edit refused as stale: read the task again and hand it back. */
  reload?: () => Promise<ItEmployeeTaskDto | undefined>;
  onCreated?: (task: ItEmployeeTaskDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const editing = task !== null;
  const me = useAppSelector((state) => state.auth.me?.id ?? null);
  const create = useCreateEmployeeTask();
  const update = useUpdateEmployeeTask();
  const refresh = useRefreshEmployeeTasks();
  const images = usePendingImages(IT_EMPLOYEE_TASK_POST_IMAGES_MAX);

  const [form, setForm] = useState<TaskForm>(() => formOf(task));
  const [opened, setOpened] = useState<TaskForm>(() => formOf(task));
  const [version, setVersion] = useState(task?.version ?? 0);
  const [clientRequestId, setClientRequestId] = useState(newClientId);
  const [tried, setTried] = useState(false);
  /** The task just made, while its images go up or some of them did not. */
  const [saved, setSaved] = useState<ItEmployeeTaskDto | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const start = formOf(task);
    setForm(start);
    setOpened(start);
    setVersion(task?.version ?? 0);
    setClientRequestId(newClientId());
    setTried(false);
    setSaved(null);
    images.clear();
    // Opened afresh only: a refetch of the same task while the form is open keeps what was typed.
  }, [open, task?.id]);

  useEffect(() => (open ? ignoreFileDrops(window) : undefined), [open]);

  const drop = useImageDropAndPaste(
    (files) => void images.add(files),
    open && !editing && saved === null,
  );
  const missingTitle = tried && form.title.trim() === '';
  const missingPeople = tried && form.people.length === 0;
  const busy = create.isPending || update.isPending || uploading || images.preparing;
  const set = <K extends keyof TaskForm>(key: K, value: TaskForm[K]): void =>
    setForm((now) => ({ ...now, [key]: value }));

  const failedImages = images.items.filter((image) => image.state === 'failed');
  const refusedImages = images.items.filter((image) => image.state === 'refused');
  const canRetry = saved !== null && failedImages.length > 0 && withinUploadWindow(saved.createdAt);

  const sendImages = async (made: ItEmployeeTaskDto): Promise<void> => {
    setUploading(true);
    try {
      const outcomes = await images.send(made.id, null);
      refresh();
      if (outcomes.every((outcome) => outcome.status === 'uploaded')) {
        toast.success(t('it.employeeTasks.dialog.created'));
        onCreated?.(made);
        onClose();
      }
    } finally {
      setUploading(false);
    }
  };

  /**
   * A save refused, said in full: a toast's title is one line, so the reason goes beneath a short
   * title, and a `NOT_IT_STAFF` refusal names who is not IT staff (§13.1) — a department can be
   * unticked between the pick and the press. A save that met no answer once it had left may have
   * been made (ADR-044 decision 2): never «not saved», a warning under a neutral title, and the
   * board is read again (the mutation's own `onError`). Pressing again is safe — the create's
   * request id makes it the same task, and an edit carries its version.
   */
  const sayNotSaved = (error: unknown): void => {
    if (unansweredAs(error) === 'outcomeUnknown') {
      toast.warning(t('it.employeeTasks.dialog.noAnswer'), errorMessage(error, locale));
      return;
    }
    const names = notItStaffIds(error)
      .map((userId) => form.people.find((person) => person.userId === userId))
      .filter((person): person is TaskPerson => person !== undefined)
      .map((person) => personName(person.name, locale));
    const reason = errorMessage(error, locale);
    toast.error(
      t('it.employeeTasks.dialog.notSaved'),
      names.length === 0
        ? reason
        : `${t('it.employeeTasks.dialog.notItStaff', { names: names.join(locale === 'ar' ? '، ' : ', ') })} ${reason}`,
    );
  };

  const submitCreate = async (): Promise<void> => {
    try {
      const made = await create.mutateAsync({
        clientRequestId,
        title: form.title.trim(),
        description: form.description.trim() === '' ? null : form.description.trim(),
        assigneeUserIds: form.people.map((person) => person.userId),
        programId: form.programId === '' ? null : form.programId,
        dueDate: form.dueDate === '' ? null : form.dueDate,
      });
      if (images.items.length === 0) {
        toast.success(t('it.employeeTasks.dialog.created'));
        onCreated?.(made);
        onClose();
        return;
      }
      setSaved(made);
      await sendImages(made);
    } catch (error) {
      sayNotSaved(error);
    }
  };

  const submitEdit = async (): Promise<void> => {
    if (task === null) return;
    const body = editBody(opened, form, version);
    if (Object.keys(body).length === 1) {
      onClose();
      return;
    }
    try {
      await update.mutateAsync({ id: task.id, body });
      toast.success(t('it.employeeTasks.dialog.updated'));
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'STALE_DOCUMENT' && reload !== undefined) {
        const fresh = await reload();
        if (fresh !== undefined) {
          // What this user changed is kept; every other field takes the task as it is now, which
          // is also what the next save is compared with.
          const now = formOf(fresh);
          setForm((typed) => rebaseTaskEdit(opened, typed, now));
          setOpened(now);
          setVersion(fresh.version);
        }
        toast.warning(t('it.employeeTasks.stale'));
        return;
      }
      sayNotSaved(error);
    }
  };

  const submit = (): void => {
    setTried(true);
    if (form.title.trim() === '' || form.people.length === 0) return;
    void (editing ? submitEdit() : submitCreate());
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="lg"
      tall
      dismissOnOutsideClick={false}
      title={editing ? t('it.employeeTasks.dialog.editTitle') : t('it.employeeTasks.new')}
      footer={
        saved !== null ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={uploading}>
              {t('common.close')}
            </Button>
            {canRetry && (
              <Button
                loading={uploading}
                onClick={() => void sendImages(saved)}
                data-retry-images=""
              >
                {t('it.employeeTasks.addImage')}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button loading={busy} onClick={submit} data-task-submit="">
              {editing ? t('common.save') : t('it.employeeTasks.dialog.give')}
            </Button>
          </>
        )
      }
    >
      {saved !== null ? (
        <div className="space-y-3" data-task-uploads="">
          <p className="text-sm text-slate-700 dark:text-slate-200">
            {uploading
              ? t('it.employeeTasks.dialog.uploading')
              : failedImages.length > 0 || refusedImages.length > 0
                ? t('it.employeeTasks.dialog.someFailed')
                : t('it.employeeTasks.dialog.created')}
          </p>
          {/* The post's images, already sent with it: none is taken back here. */}
          <PendingImageList images={images.items} onRemove={images.remove} locked />
          {!uploading && failedImages.length > 0 && !canRetry && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {t('it.employeeTasks.images.windowClosed')}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4" onPaste={drop.handlers.onPaste}>
          <Field label={t('it.employeeTasks.fields.title')} required missing={missingTitle}>
            <Input
              value={form.title}
              maxLength={IT_EMPLOYEE_TASK_TITLE_MAX}
              aria-label={t('it.employeeTasks.fields.title')}
              onChange={(event) => set('title', event.target.value)}
            />
          </Field>
          <Field label={t('it.employeeTasks.fields.description')}>
            <Textarea
              rows={4}
              value={form.description}
              maxLength={IT_EMPLOYEE_TASK_DESCRIPTION_MAX}
              aria-label={t('it.employeeTasks.fields.description')}
              onChange={(event) => set('description', event.target.value)}
            />
          </Field>
          <Field label={t('it.employeeTasks.fields.assignees')} required missing={missingPeople}>
            <TaskPeoplePicker
              value={form.people}
              onChange={(people) => set('people', people)}
              invalid={missingPeople}
              offerSelf={task === null || task.createdBy.userId === me}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('it.employeeTasks.fields.program')}>
              <SoftwareProductPicker
                value={form.programId}
                onChange={(programId) => set('programId', programId)}
                ariaLabel={t('it.employeeTasks.fields.program')}
              />
            </Field>
            <Field label={t('it.employeeTasks.fields.dueDate')}>
              <Input
                type="date"
                value={form.dueDate}
                aria-label={t('it.employeeTasks.fields.dueDate')}
                onChange={(event) => set('dueDate', event.target.value)}
                dir="ltr"
              />
            </Field>
          </div>
          {editing ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              {t('it.employeeTasks.dialog.imagesLater')}
            </p>
          ) : (
            <section
              aria-label={t('it.employeeTasks.fields.images')}
              data-task-image-drop=""
              onDragOver={drop.handlers.onDragOver}
              onDragLeave={drop.handlers.onDragLeave}
              onDrop={drop.handlers.onDrop}
              className={cn(
                'space-y-2 rounded-lg border border-dashed p-3 transition-colors',
                drop.over
                  ? 'border-brand-400 bg-brand-50/60 dark:border-brand-600 dark:bg-brand-950/30'
                  : 'border-slate-300 dark:border-slate-700',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {t('it.employeeTasks.fields.images')}
                </span>
                <ImagePickButton
                  onFiles={(files) => void images.add(files)}
                  disabled={images.items.length >= IT_EMPLOYEE_TASK_POST_IMAGES_MAX}
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('it.employeeTasks.dialog.imagesHint', {
                  max: formatNumber(IT_EMPLOYEE_TASK_POST_IMAGES_MAX, locale),
                })}
              </p>
              <PendingImageList
                images={images.items}
                onRemove={images.remove}
                locked={create.isPending || update.isPending}
              />
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
};
