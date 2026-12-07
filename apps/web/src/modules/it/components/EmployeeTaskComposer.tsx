// The comment box under a task's thread (docs/12-planning/it-employee-tasks-design.md §3.4, §3.5),
// for the people on the task only — its creator, its assignees and its managers (§1.3 item 16). On a
// closed task it is replaced by «المهمة مغلقة».
//
// A comment always has text, and up to six images: picked, dropped onto the box, or pasted from the
// clipboard (Ctrl+V). The comment is posted first; its images then go up one at a time, each with
// its own progress. If one fails the comment still stands, and «إضافة صورة» sends it again, under the
// same `clientFileId`, for 30 minutes after the comment was posted. The draft's `clientRequestId` is
// made once per comment, so a double press posts it once.
//
// WHILE A COMMENT IS ON ITS WAY — posting, or its images going up — the box takes nothing new: no
// typing, no pick, drop or paste, no Ctrl+Enter. While a pick is still being drawn small, typing and
// more images go on; only Send and Ctrl+Enter wait for it. A comment's images are the
// ones it was posted with, exactly; they are what is sent, and what is cleared once they are up. And
// while the box is on the page, a file let go outside it does nothing (the browser would otherwise
// open the file in the app's place, and the draft would be lost).
import { useEffect, useState } from 'react';
import {
  IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX,
  IT_EMPLOYEE_TASK_COMMENT_MAX,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Textarea } from '../../../shared/ui/form';
import { LockIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { useCommentOnEmployeeTask, useRefreshEmployeeTasks } from '../api/employee-tasks-api';
import { ignoreFileDrops, withinUploadWindow } from '../lib/employee-tasks';
import { newClientId } from '../lib/vehicle-check-form';
import {
  ImagePickButton,
  PendingImageList,
  useImageDropAndPaste,
  usePendingImages,
  type PendingImage,
} from './EmployeeTaskImages';

/** «المهمة مغلقة» — in the comment box's place on a confirmed or cancelled task. */
export const TaskClosedNotice = (): JSX.Element => {
  const t = useT();
  return (
    <p
      data-task-closed=""
      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
    >
      <LockIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {t('it.employeeTasks.closed')}
    </p>
  );
};

export const EmployeeTaskComposer = ({
  task,
}: {
  task: Pick<ItEmployeeTaskDto, 'id' | 'status' | 'abilities'>;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const comment = useCommentOnEmployeeTask();
  const refresh = useRefreshEmployeeTasks();
  const images = usePendingImages(IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX);
  const [body, setBody] = useState('');
  const [clientRequestId, setClientRequestId] = useState(newClientId);
  const [uploading, setUploading] = useState(false);
  /**
   * A comment posted whose images did not all go up: which, since when it may take them, and the
   * images it was posted with (their `clientFileId`s).
   */
  const [leftover, setLeftover] = useState<{
    commentId: string;
    at: string;
    imageIds: readonly string[];
  } | null>(null);
  const closed = isItEmployeeTaskClosed(task.status);
  /**
   * Set at the press itself: the mutation's own pending state reaches React a moment later, and the
   * box must lock — its images' removal included — from the very frame of the press.
   */
  const [posting, setPosting] = useState(false);
  /** A comment on its way: posting, or its images going up. */
  const sending = comment.isPending || uploading || posting;
  /** …or a pick still being drawn small: the comment cannot be sent yet. */
  const busy = sending || images.preparing;
  const drop = useImageDropAndPaste(
    (files) => void images.add(files),
    !closed && leftover === null && task.abilities.comment && !sending,
  );
  useEffect(() => ignoreFileDrops(window), []);

  if (closed) return <TaskClosedNotice />;
  if (!task.abilities.comment) return null;

  const failed = images.items.filter((image) => image.state === 'failed');
  const canRetry = leftover !== null && failed.length > 0 && withinUploadWindow(leftover.at);

  /** The comment's images are up, or given up on: they leave the box — those, and only those. */
  const finish = (imageIds: readonly string[]): void => {
    for (const clientFileId of imageIds) images.remove(clientFileId);
    setLeftover(null);
  };

  /** Send exactly `toSend`, of the images `imageIds` this comment was posted with. */
  const sendImages = async (
    commentId: string,
    at: string,
    imageIds: readonly string[],
    toSend: readonly PendingImage[],
  ): Promise<void> => {
    setUploading(true);
    try {
      const outcomes = await images.send(task.id, commentId, toSend);
      refresh();
      if (outcomes.every((outcome) => outcome.status === 'uploaded')) finish(imageIds);
      else setLeftover({ commentId, at, imageIds });
    } finally {
      setUploading(false);
    }
  };

  const post = async (): Promise<void> => {
    const text = body.trim();
    if (text === '' || busy) return;
    // The images this comment goes with: those in the box now — it takes no other until they are up.
    const attached = images.items.filter((image) => image.state === 'ready');
    setPosting(true);
    try {
      const entry = await comment.mutateAsync({
        id: task.id,
        body: { clientRequestId, body: text },
      });
      setBody('');
      setClientRequestId(newClientId());
      toast.success(t('it.employeeTasks.composer.sent'));
      if (attached.length > 0) {
        await sendImages(
          entry.id,
          entry.at,
          attached.map((image) => image.clientFileId),
          attached,
        );
      }
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setPosting(false);
    }
  };

  return (
    <section
      aria-label={t('it.employeeTasks.composer.label')}
      data-task-composer=""
      onDragOver={drop.handlers.onDragOver}
      onDragLeave={drop.handlers.onDragLeave}
      onDrop={drop.handlers.onDrop}
      className={cn(
        'space-y-2 rounded-lg border p-3 transition-colors',
        drop.over
          ? 'border-brand-400 bg-brand-50/60 dark:border-brand-600 dark:bg-brand-950/30'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
      )}
    >
      <Textarea
        rows={3}
        value={body}
        maxLength={IT_EMPLOYEE_TASK_COMMENT_MAX}
        disabled={leftover !== null || sending}
        aria-label={t('it.employeeTasks.composer.label')}
        placeholder={t('it.employeeTasks.composer.placeholder')}
        onChange={(event) => setBody(event.target.value)}
        onPaste={drop.handlers.onPaste}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void post();
          }
        }}
      />
      <PendingImageList images={images.items} onRemove={images.remove} locked={sending} />
      {leftover !== null && !uploading && (
        <p className="text-xs text-red-700 dark:text-red-300" data-composer-leftover="">
          {canRetry
            ? t('it.employeeTasks.composer.someFailed')
            : t('it.employeeTasks.images.windowClosed')}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {leftover === null ? (
          <>
            <div className="flex items-center gap-2">
              <ImagePickButton
                onFiles={(files) => void images.add(files)}
                disabled={sending || images.items.length >= IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX}
              />
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t('it.employeeTasks.composer.imagesHint', {
                  max: formatNumber(IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX, locale),
                })}
              </span>
            </div>
            <Button
              size="sm"
              loading={busy}
              disabled={body.trim() === ''}
              onClick={() => void post()}
              data-comment-submit=""
            >
              {t('it.employeeTasks.composer.send')}
            </Button>
          </>
        ) : (
          <>
            {canRetry ? (
              <Button
                size="sm"
                variant="secondary"
                loading={uploading}
                onClick={() =>
                  void sendImages(
                    leftover.commentId,
                    leftover.at,
                    leftover.imageIds,
                    images.items.filter(
                      (image) =>
                        leftover.imageIds.includes(image.clientFileId) &&
                        (image.state === 'ready' || image.state === 'failed'),
                    ),
                  )
                }
                data-retry-images=""
              >
                {t('it.employeeTasks.addImage')}
              </Button>
            ) : (
              <span />
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={uploading}
              onClick={() => finish(leftover.imageIds)}
            >
              {t('common.close')}
            </Button>
          </>
        )}
      </div>
    </section>
  );
};
