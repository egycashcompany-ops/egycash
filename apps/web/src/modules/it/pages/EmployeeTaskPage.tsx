// `/it/employee-tasks/:id` — one task, read as a post and its thread
// (docs/12-planning/it-employee-tasks-design.md §3.4). The owner: «وعايز الـ Task تبقى شبه Post كدا
// وتحتها Comments ويقدر يرفع Screen shots وهكذا — وكل Task يبقى فيها خطوات».
//
// Top to bottom:
//   1. THE POST — who posted it and when; the code, the title, the description, the program and the
//      due date; its images as thumbnails, each opening full size. Its creator may still add images
//      for 30 minutes after posting («إضافة صورة»).
//   2. THE PEOPLE — each assignee with their step, its time and its note; «الحساب موقوف» marks a login
//      no longer active, so a manager knows to remove that person before confirming.
//   3. THE READER'S ACTIONS, by the `abilities` the server worked out — an assignee's step buttons; a
//      manager's «تأكيد الإنجاز», «لم تنتهِ — إعادة», «تعديل» and «إلغاء المهمة».
//   4. THE THREAD, oldest first: comments, and one line for everything else that happened.
//   5. THE COMMENT BOX, for the people on the task only; «المهمة مغلقة» on a closed task.
//
// Every person's round icon — the post's author, each assignee, each comment's author — is their
// photo when they have one, and their initials otherwise (§13.2).
//
// A task the reader may no longer open — one they were removed from, say, reached from an earlier
// notification — answers 404, and the page says «هذه المهمة لم تعد متاحة لك»; it does so even with
// the task on screen, since a 404 on a later read means the reader lost it. A 403 on a later read —
// the reader lost both task keys — takes the task off the page too, for the error. Either way the
// page stops asking (`taskReadIsLost`), and only a read that answers brings the task back — a later
// failure of another kind fails as the loss (`keepTaskLoss`). A thread read lost the same way asks for the task
// at once, so the page leaves without waiting for its turn. Any other failed read with the task or its thread on screen
// leaves the page as it is — a typed comment, its images, an open image and an open dialog with
// it — and the global handling reports the failure; the next read draws it afresh.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  IT_EMPLOYEE_TASK_POST_IMAGES_MAX,
  cairoYmd,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskClosingDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskImageDto,
  type ItEmployeeTaskReportableStep,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { BriefcaseIcon, CheckIcon, CloseIcon, EditIcon, ResetIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import {
  useEmployeeTask,
  useEmployeeTaskThread,
  useRefreshEmployeeTasks,
  useRemoveEmployeeTaskImage,
  useReportEmployeeTaskStep,
} from '../api/employee-tasks-api';
import {
  isOverdue,
  myAssignee,
  personName,
  stepChoices,
  stepNeedsDialog,
  taskReadIsLost,
  waitsOnOthers,
} from '../lib/employee-tasks';
import { formatYmd } from '../lib/vehicle-check-dashboard';
import { EmployeeTaskStatusBadge, EmployeeTaskStepBadge } from '../components/EmployeeTaskBadges';
import { EmployeeTaskDialog } from '../components/EmployeeTaskDialog';
import { EmployeeTaskThread, mayRemoveImage } from '../components/EmployeeTaskThread';
import { EmployeeTaskComposer } from '../components/EmployeeTaskComposer';
import { PersonFace, usePersonPhotoPageView } from '../components/PersonFace';
import {
  ImagePickButton,
  PendingImageList,
  RemoveImageDialog,
  TaskImageThumbs,
  usePendingImages,
  useTaskImageUrls,
} from '../components/EmployeeTaskImages';
import {
  CancelTaskDialog,
  ConfirmTaskDialog,
  ReturnTaskDialog,
  StepNoteDialog,
} from '../components/EmployeeTaskActionDialogs';

type Dialogs = 'edit' | 'postponed' | 'finished' | 'confirm' | 'return' | 'cancel';

/** One label/value pair of the post. */
const Fact = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div>
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">{children}</dd>
  </div>
);

/** «أكّد إنجازها …» / «ألغاها …» — who closed the task, when, and their note. */
const Closing = ({
  closing,
  kind,
}: {
  closing: ItEmployeeTaskClosingDto;
  kind: 'confirmed' | 'cancelled';
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const words = {
    name: personName(closing.name, locale),
    time: formatBusinessDateTime(closing.at, locale),
  };
  return (
    <div
      data-task-closing={kind}
      className={cn(
        'rounded-lg px-3 py-2 text-sm',
        kind === 'confirmed'
          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
          : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200',
      )}
    >
      <p className="font-medium">
        {kind === 'confirmed'
          ? t('it.employeeTasks.page.confirmedBy', words)
          : t('it.employeeTasks.page.cancelledBy', words)}
      </p>
      {closing.note !== null && closing.note !== '' && (
        <p className="mt-1 whitespace-pre-wrap" dir="auto">
          {closing.note}
        </p>
      )}
    </div>
  );
};

const TaskBody = ({ task }: { task: ItEmployeeTaskDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const taskQuery = useEmployeeTask(task.id);
  const thread = useEmployeeTaskThread(task.id, true);
  // The thread refused for good (403, 404): the task is likely lost too — ask for it now, so the page
  // leaves without waiting for its turn. The thread keeps polling, so a passing refusal mends itself.
  const threadLost = taskReadIsLost(thread.error);
  const { refetch: refetchTask } = taskQuery;
  useEffect(() => {
    if (threadLost) void refetchTask();
  }, [threadLost, refetchTask]);
  const report = useReportEmployeeTaskStep();
  const removeImage = useRemoveEmployeeTaskImage();
  const refresh = useRefreshEmployeeTasks();
  const postImages = usePendingImages(IT_EMPLOYEE_TASK_POST_IMAGES_MAX);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const [removing, setRemoving] = useState<ItEmployeeTaskImageDto | null>(null);
  /** The post's sends under way: counted, so one ending never unlocks the images of another. */
  const [postSends, setPostSends] = useState(0);
  const uploadingPost = postSends > 0;

  const { urls, retry: retryImage } = useTaskImageUrls(
    task.id,
    task.images.filter((image) => !image.removed).map((image) => image.fileId),
  );
  const closed = isItEmployeeTaskClosed(task.status);
  const mine = myAssignee(task, userId);
  const { abilities } = task;
  const postImagesStored = task.images.filter((image) => image.commentId === null);
  // The server counts every image ever added to the post, a removed one included.
  const postRoom =
    IT_EMPLOYEE_TASK_POST_IMAGES_MAX -
    postImagesStored.length -
    postImages.items.filter((image) => image.state !== 'uploaded').length;

  const runStep = async (step: ItEmployeeTaskReportableStep): Promise<void> => {
    const needs = stepNeedsDialog(step);
    if (needs !== null) {
      setDialog(step === 'postponed' ? 'postponed' : 'finished');
      return;
    }
    try {
      const saved = await report.mutateAsync({ id: task.id, body: { step } });
      toast.success(
        waitsOnOthers(step, saved)
          ? t('it.employeeTasks.waitingOthers')
          : t('it.employeeTasks.actions.done.step'),
      );
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  const addPostImages = async (files: File[]): Promise<void> => {
    const added = await postImages.add(files, postRoom);
    if (added.length === 0) return;
    setPostSends((n) => n + 1);
    try {
      await postImages.send(task.id, null, added);
      refresh();
    } finally {
      setPostSends((n) => n - 1);
    }
  };

  const retryPostImages = async (): Promise<void> => {
    setPostSends((n) => n + 1);
    try {
      await postImages.send(task.id, null);
      refresh();
    } finally {
      setPostSends((n) => n - 1);
    }
  };

  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    try {
      await removeImage.mutateAsync({ id: task.id, fileId: removing.fileId });
      toast.success(t('it.employeeTasks.imageRemoved'));
      setRemoving(null);
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  const creator = personName(task.createdBy.name, locale);
  const overdue = isOverdue(task, cairoYmd(new Date()));
  const showManager = abilities.manage && !closed;
  const showSteps = abilities.report && !closed && mine !== null;

  return (
    <>
      <PageHeader
        title={task.title}
        breadcrumbs={[
          { label: t('it.module.title'), to: '/it' },
          { label: t('it.employeeTasks.title'), to: '/it/employee-tasks' },
          { label: task.code },
        ]}
      />

      {/* Top to bottom on a phone: the post, the people, the actions, the thread. From `lg` the
          people and the actions sit beside the post and the thread. */}
      <div className="grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:items-start">
        <div className="lg:col-span-2">
          {/* 1. The post */}
          <Card>
            <CardBody>
              <article className="space-y-4" data-task-post={task.id}>
                <header className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <PersonFace
                      userId={task.createdBy.userId}
                      name={creator}
                      className="h-10 w-10 bg-brand-100 text-sm font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200"
                    />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {creator}
                      </p>
                      <time
                        dateTime={task.createdAt}
                        className="text-xs text-slate-500 dark:text-slate-400"
                      >
                        {formatBusinessDateTime(task.createdAt, locale)}
                      </time>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="font-mono text-xs text-slate-500 dark:text-slate-400"
                      dir="ltr"
                    >
                      {task.code}
                    </span>
                    <EmployeeTaskStatusBadge status={task.status} />
                  </div>
                </header>
                <h2 className="break-words text-lg font-semibold text-slate-900 dark:text-white">
                  {task.title}
                </h2>
                {task.description === null || task.description === '' ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {t('it.employeeTasks.page.noDescription')}
                  </p>
                ) : (
                  <p
                    className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100"
                    dir="auto"
                  >
                    {task.description}
                  </p>
                )}
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Fact label={t('it.employeeTasks.fields.program')}>
                    {task.program === null ? (
                      '—'
                    ) : (
                      <>
                        {task.program.name}
                        {task.program.publisher !== null && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {' · '}
                            {task.program.publisher}
                          </span>
                        )}
                      </>
                    )}
                  </Fact>
                  <Fact label={t('it.employeeTasks.fields.dueDate')}>
                    {task.dueDate === null ? (
                      '—'
                    ) : (
                      <span
                        data-task-due={overdue ? 'overdue' : 'due'}
                        className={cn(overdue && 'font-semibold text-red-600 dark:text-red-400')}
                      >
                        {formatYmd(task.dueDate, locale)}
                        {overdue && ` · ${t('it.employeeTasks.card.overdue')}`}
                      </span>
                    )}
                  </Fact>
                </dl>
                <TaskImageThumbs
                  images={postImagesStored}
                  urls={urls}
                  onRetry={retryImage}
                  canRemove={(image) => mayRemoveImage(task, image, userId)}
                  onRemove={setRemoving}
                  removing={removeImage.isPending ? (removing?.fileId ?? null) : null}
                />
                {abilities.addPostImages && !closed && (
                  <div className="space-y-2" data-post-images-add="">
                    <div className="flex flex-wrap items-center gap-2">
                      <ImagePickButton
                        onFiles={(files) => void addPostImages(files)}
                        disabled={uploadingPost || postImages.preparing || postRoom <= 0}
                      />
                      {/* One that did not go up, sent again under its own `clientFileId`. */}
                      {postImages.items.some((image) => image.state === 'failed') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={uploadingPost}
                          disabled={postImages.preparing}
                          data-retry-images=""
                          onClick={() => void retryPostImages()}
                        >
                          {t('common.retry')}
                        </Button>
                      )}
                    </div>
                    <PendingImageList
                      images={postImages.items}
                      onRemove={postImages.remove}
                      locked={uploadingPost}
                    />
                  </div>
                )}
                {task.confirmed !== null && <Closing closing={task.confirmed} kind="confirmed" />}
                {task.cancelled !== null && <Closing closing={task.cancelled} kind="cancelled" />}
              </article>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
          {/* 2. The people */}
          <Card>
            <CardHeader title={t('it.employeeTasks.fields.assignees')} />
            <CardBody>
              <ul
                className="divide-y divide-slate-100 dark:divide-slate-800"
                data-task-assignees=""
              >
                {task.assignees.map((assignee) => {
                  const name = personName(assignee.name, locale);
                  return (
                    <li
                      key={assignee.userId}
                      className="py-2.5"
                      data-task-assignee={assignee.userId}
                    >
                      <div className="flex items-start gap-2.5">
                        <PersonFace
                          userId={assignee.userId}
                          name={name}
                          className="h-8 w-8 bg-slate-200 text-xs font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-100"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {name}
                            </span>
                            {assignee.code !== null && (
                              <span
                                className="font-mono text-xs text-slate-500 dark:text-slate-400"
                                dir="ltr"
                              >
                                {assignee.code}
                              </span>
                            )}
                            {!assignee.loginActive && (
                              <Badge size="sm" tone="danger">
                                {t('it.employeeTasks.suspended')}
                              </Badge>
                            )}
                          </p>
                          <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                            <EmployeeTaskStepBadge step={assignee.step} />
                            {assignee.stepAt !== null && (
                              <time dateTime={assignee.stepAt}>
                                {formatBusinessDateTime(assignee.stepAt, locale)}
                              </time>
                            )}
                          </p>
                          {assignee.note !== null && assignee.note !== '' && (
                            <p
                              className="whitespace-pre-wrap break-words text-xs text-slate-600 dark:text-slate-300"
                              dir="auto"
                            >
                              «{assignee.note}»
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>

          {/* 3. The reader's actions */}
          {(showSteps || showManager) && (
            <Card>
              <CardHeader title={t('it.employeeTasks.page.actions')} />
              <CardBody>
                <div className="space-y-3" data-task-actions="">
                  {showSteps && (
                    <div className="space-y-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('it.employeeTasks.page.yourStep')}{' '}
                        <EmployeeTaskStepBadge step={mine.step} />
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {stepChoices(mine.step).map((step) => (
                          <Button
                            key={step}
                            size="sm"
                            variant={step === 'postponed' ? 'secondary' : 'primary'}
                            loading={report.isPending && report.variables?.body.step === step}
                            data-step-button={step}
                            onClick={() => void runStep(step)}
                          >
                            {t(`it.employeeTasks.stepAction.${step}`)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                  {showManager && (
                    <div className="flex flex-wrap gap-2" data-manager-actions="">
                      <Button
                        size="sm"
                        leftIcon={<CheckIcon className="h-4 w-4" aria-hidden="true" />}
                        disabled={!abilities.confirm}
                        data-confirm-task=""
                        onClick={() => setDialog('confirm')}
                      >
                        {t('it.employeeTasks.confirm')}
                      </Button>
                      {task.status === 'awaitingConfirmation' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          leftIcon={<ResetIcon className="h-4 w-4" aria-hidden="true" />}
                          data-return-task=""
                          onClick={() => setDialog('return')}
                        >
                          {t('it.employeeTasks.return')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<EditIcon className="h-4 w-4" aria-hidden="true" />}
                        data-edit-task=""
                        onClick={() => setDialog('edit')}
                      >
                        {t('it.employeeTasks.edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost-danger"
                        leftIcon={<CloseIcon className="h-4 w-4" aria-hidden="true" />}
                        data-cancel-task=""
                        onClick={() => setDialog('cancel')}
                      >
                        {t('it.employeeTasks.cancel')}
                      </Button>
                    </div>
                  )}
                </div>
              </CardBody>
            </Card>
          )}
        </div>

        <div className="lg:col-span-2">
          {/* 4. The thread, and 5. the comment box */}
          <Card>
            <CardHeader title={t('it.employeeTasks.page.thread')} />
            <CardBody>
              <div className="space-y-4">
                {thread.data !== undefined ? (
                  <EmployeeTaskThread
                    task={task}
                    entries={thread.data}
                    urls={urls}
                    onRetryImage={retryImage}
                    userId={userId}
                    onRemoveImage={setRemoving}
                    removing={removeImage.isPending ? (removing?.fileId ?? null) : null}
                  />
                ) : thread.isPending ? (
                  <Skeleton className="h-24 w-full" />
                ) : (
                  <ErrorState error={thread.error} onRetry={() => void thread.refetch()} />
                )}
                <EmployeeTaskComposer task={task} />
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      <EmployeeTaskDialog
        open={dialog === 'edit'}
        task={task}
        onClose={() => setDialog(null)}
        reload={async () => (await taskQuery.refetch()).data}
      />
      <StepNoteDialog
        task={dialog === 'postponed' || dialog === 'finished' ? task : null}
        step={dialog === 'finished' ? 'finished' : 'postponed'}
        onClose={() => setDialog(null)}
      />
      <ConfirmTaskDialog
        task={dialog === 'confirm' ? task : null}
        onClose={() => setDialog(null)}
      />
      <ReturnTaskDialog task={dialog === 'return' ? task : null} onClose={() => setDialog(null)} />
      <CancelTaskDialog task={dialog === 'cancel' ? task : null} onClose={() => setDialog(null)} />
      <RemoveImageDialog
        image={removing}
        pending={removeImage.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
      />
    </>
  );
};

export const EmployeeTaskPage = (): JSX.Element => {
  const t = useT();
  const { id = '' } = useParams();
  const task = useEmployeeTask(id);
  // A page view: a photo that failed to be read earlier is read once more (§13.2).
  usePersonPhotoPageView(`task:${id}`);

  // A task lost before, read again (the page opened on it once more, or Retry): wait for the answer
  // rather than say the old loss first.
  if (task.isPending || (taskReadIsLost(task.error) && task.isFetching)) {
    return (
      <PageContainer>
        <div className="space-y-4" data-task-checking="">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-48 w-full" />
        </div>
      </PageContainer>
    );
  }
  // 404, never 403: a task the reader may not open is not disclosed — nor one they were removed from.
  // A 403 is the reader losing the task keys altogether: the error says so.
  const gone = task.error instanceof ApiError && task.error.status === 404;
  if (task.data === undefined || taskReadIsLost(task.error)) {
    return (
      <PageContainer>
        {gone ? (
          <EmptyState
            icon={<BriefcaseIcon className="h-6 w-6" aria-hidden="true" />}
            title={t('it.employeeTasks.unavailable')}
            action={
              <Link
                to="/it/employee-tasks"
                className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                {t('it.employeeTasks.title')}
              </Link>
            }
          />
        ) : (
          <ErrorState error={task.error} onRetry={() => void task.refetch()} />
        )}
      </PageContainer>
    );
  }
  return (
    <PageContainer>
      <TaskBody task={task.data} />
    </PageContainer>
  );
};
