// The thread under a task's post, oldest first (docs/12-planning/it-employee-tasks-design.md §3.4):
// the comments, each with its author, its time, its text and its images; and between them, one line
// for every step, edit, return, confirmation, cancellation and removed image — «أحمد علي: جارٍ العمل
// عليها · 10:42». A removed assignee is named from the row itself, since they are no longer on the
// task; a comment's images are the task's own (`images[].commentId`), which the page already holds.
// A comment's round icon is its author's photo, or their initials (§13.2).
import {
  isItEmployeeTaskClosed,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskImageDto,
  type ItEmployeeTaskThreadEntryDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { cn } from '../../../shared/lib/cn';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { personName, STEP_DOT } from '../lib/employee-tasks';
import { TaskImageThumbs } from './EmployeeTaskImages';
import { PersonFace } from './PersonFace';

/** May this reader remove this image: its poster while the task is open, or a manager at any time. */
export const mayRemoveImage = (
  task: Pick<ItEmployeeTaskDto, 'status' | 'abilities'>,
  image: Pick<ItEmployeeTaskImageDto, 'uploadedBy' | 'removed'>,
  userId: string | null,
): boolean =>
  !image.removed &&
  (task.abilities.manage ||
    (!isItEmployeeTaskClosed(task.status) && userId !== null && image.uploadedBy === userId));

export const EmployeeTaskThread = ({
  task,
  entries,
  urls,
  onRetryImage,
  userId,
  onRemoveImage,
  removing,
}: {
  task: ItEmployeeTaskDto;
  entries: readonly ItEmployeeTaskThreadEntryDto[];
  urls: ReadonlyMap<string, string | null>;
  /** A click on an image that could not be shown: read it again at once. */
  onRetryImage: (fileId: string) => void;
  userId: string | null;
  onRemoveImage: (image: ItEmployeeTaskImageDto) => void;
  removing: string | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);

  if (entries.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400" data-thread-empty="">
        {t('it.employeeTasks.page.noThread')}
      </p>
    );
  }

  const nameOf = (person: ItEmployeeTaskThreadEntryDto['actor']): string =>
    person === null ? '—' : personName(person.name, locale);

  /** What one line says happened, after the actor's name. */
  const what = (entry: ItEmployeeTaskThreadEntryDto): string => {
    const who = nameOf(entry.assignee);
    switch (entry.type) {
      case 'stepReported':
        return entry.toStep === null
          ? t('it.employeeTasks.event.stepReported')
          : t(`it.employeeTasks.step.${entry.toStep}`);
      case 'assigneeAdded':
      case 'assigneeRemoved':
      case 'returned':
        return t(`it.employeeTasks.event.${entry.type}`, { name: who });
      default:
        return t(`it.employeeTasks.event.${entry.type}`);
    }
  };

  return (
    <ol className="space-y-3" data-thread="">
      {entries.map((entry) => {
        const at = formatBusinessDateTime(entry.at, locale);
        if (entry.type === 'commented') {
          const author = nameOf(entry.actor);
          const images = task.images.filter((image) => image.commentId === entry.id);
          return (
            <li
              key={entry.id}
              data-thread-comment={entry.id}
              className="flex gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <PersonFace
                userId={entry.actor?.userId ?? null}
                name={author}
                className="h-8 w-8 bg-brand-100 text-xs font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold text-slate-900 dark:text-white">{author}</span>
                  <time dateTime={entry.at} className="text-xs text-slate-500 dark:text-slate-400">
                    {at}
                  </time>
                </p>
                {entry.body !== null && (
                  <p
                    className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100"
                    dir="auto"
                  >
                    {entry.body}
                  </p>
                )}
                <TaskImageThumbs
                  images={images}
                  urls={urls}
                  onRetry={onRetryImage}
                  canRemove={(image) => mayRemoveImage(task, image, userId)}
                  onRemove={onRemoveImage}
                  removing={removing}
                />
              </div>
            </li>
          );
        }
        const dot =
          entry.type === 'stepReported' && entry.toStep !== null
            ? STEP_DOT[entry.toStep]
            : entry.type === 'confirmed'
              ? 'bg-emerald-500'
              : entry.type === 'cancelled' || entry.type === 'returned'
                ? 'bg-red-400 dark:bg-red-500'
                : 'bg-slate-300 dark:bg-slate-600';
        return (
          <li
            key={entry.id}
            data-thread-line={entry.type}
            className="flex items-start gap-2 px-1 text-xs text-slate-600 dark:text-slate-300"
          >
            <span aria-hidden="true" className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', dot)} />
            <span className="min-w-0 break-words">
              <span className="font-medium text-slate-800 dark:text-slate-100">
                {nameOf(entry.actor)}
              </span>
              {': '}
              {what(entry)}
              {entry.note !== null && entry.note !== '' && (
                <span className="text-slate-500 dark:text-slate-400">
                  {/* Isolated: a note in the other language must not reorder the line around it. */}
                  {' — '}«<bdi>{entry.note}</bdi>»
                </span>
              )}
              {' · '}
              <time dateTime={entry.at} className="text-slate-500 dark:text-slate-400">
                {at}
              </time>
            </span>
          </li>
        );
      })}
    </ol>
  );
};
