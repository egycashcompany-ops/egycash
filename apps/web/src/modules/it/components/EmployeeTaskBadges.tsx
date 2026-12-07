// «مهمات الموظفين» — a task's status and an assignee's step, each in words and in its colour
// (docs/12-planning/it-employee-tasks-design.md §2.2). The status is also the board's column, so the
// column heads wear the same colour as the chip.
import { type ItEmployeeTaskStatus, type ItEmployeeTaskStep } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';
import { STEP_DOT } from '../lib/employee-tasks';

/** Each status's chip — light and dark, as the neighbouring IT chips are drawn. */
export const STATUS_CHIP: Readonly<Record<ItEmployeeTaskStatus, string>> = {
  new: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  received: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  inProgress: 'bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200',
  postponed: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  awaitingConfirmation: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  confirmed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
};

/** The thin bar over each board column, in its status's colour. */
export const STATUS_BAR: Readonly<Record<ItEmployeeTaskStatus, string>> = {
  new: 'bg-slate-300 dark:bg-slate-600',
  received: 'bg-sky-400 dark:bg-sky-500',
  inProgress: 'bg-brand-500',
  postponed: 'bg-amber-400 dark:bg-amber-500',
  awaitingConfirmation: 'bg-violet-500',
  confirmed: 'bg-emerald-500',
  cancelled: 'bg-red-400 dark:bg-red-500',
};

export const EmployeeTaskStatusBadge = ({
  status,
  className,
}: {
  status: ItEmployeeTaskStatus;
  className?: string;
}): JSX.Element => {
  const t = useT();
  return (
    <span
      data-task-status={status}
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        STATUS_CHIP[status],
        className,
      )}
    >
      {t(`it.employeeTasks.status.${status}`)}
    </span>
  );
};

/** A step's dot and its words — «لم تُستلم بعد», «تم الاستلام», … — as shown about anyone. */
export const EmployeeTaskStepBadge = ({
  step,
  className,
}: {
  step: ItEmployeeTaskStep;
  className?: string;
}): JSX.Element => {
  const t = useT();
  return (
    <span
      data-task-step={step}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-700 dark:text-slate-200',
        className,
      )}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', STEP_DOT[step])} aria-hidden="true" />
      {t(`it.employeeTasks.step.${step}`)}
    </span>
  );
};
