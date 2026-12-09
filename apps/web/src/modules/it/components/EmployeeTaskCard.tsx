// One card on «مهمات الموظفين»'s board (docs/12-planning/it-employee-tasks-design.md §3.2): the code
// and the title; the program as a chip; the due date, red once its Cairo day has passed and the task
// is not closed; up to three assignees, each as their photo (or initials) with a dot in their step's
// colour and their first name beside it (§13.2), then «+N»; «مؤجلة» when anyone postponed; the
// number of comments and of images; «بانتظار تأكيدك» when the reader may confirm it; and, for an
// assignee, the small button for their next step.
//
// The card is DRAGGED (§3.3), but it decides nothing: its `dragstart` writes the card's id and hands
// it to the page, which keeps it in a ref and decides the move at the drop (`lib/employee-tasks.ts`).
// Every move is also a button — the next step here, every step and every manager's act on the task
// page — for the keyboard and for phones.
import { type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskReportableStep,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { CalendarIcon, ChatIcon, ImageIcon } from '../../../shared/ui/icons';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { firstNameOf, isOverdue, nextStepFor, personName, STEP_DOT } from '../lib/employee-tasks';
import { formatYmd } from '../lib/vehicle-check-dashboard';
import { PersonFace } from './PersonFace';

/** The people shown, each with a first name, before «+N» (§13.2). */
export const CARD_FACES = 3;

export const EmployeeTaskCard = ({
  card,
  userId,
  today,
  dragging = false,
  stepping = false,
  onDragStart,
  onDragEnd,
  onNextStep,
}: {
  card: ItEmployeeTaskCardDto;
  userId: string | null;
  /** The Cairo day (YYYY-MM-DD) the due dates are read against. */
  today: string;
  dragging?: boolean;
  /** A step of this card's is on its way. */
  stepping?: boolean;
  onDragStart: (taskId: string, event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onNextStep: (card: ItEmployeeTaskCardDto, step: ItEmployeeTaskReportableStep) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const next = nextStepFor(card, userId);
  const overdue = isOverdue(card, today);
  const postponed = card.assignees.some((assignee) => assignee.step === 'postponed');
  const faces = card.assignees.slice(0, CARD_FACES);
  const more = card.assignees.length - faces.length;
  const to = `/it/employee-tasks/${card.id}`;

  return (
    <article
      data-task-card={card.id}
      draggable
      onDragStart={(event) => onDragStart(card.id, event)}
      onDragEnd={onDragEnd}
      aria-label={`${card.code} — ${card.title}`}
      className={cn(
        // `relative`: the card's screen-reader text is placed absolutely, and must stay inside the
        // board's own sideways scroll rather than widen the page.
        'relative cursor-grab space-y-2 rounded-lg border bg-white p-3 shadow-card transition-opacity active:cursor-grabbing dark:bg-slate-900',
        card.abilities.confirm
          ? 'border-violet-300 dark:border-violet-800'
          : 'border-slate-200 dark:border-slate-800',
        dragging && 'opacity-50',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          to={to}
          draggable={false}
          className="font-mono text-xs text-slate-500 hover:text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-slate-400 dark:hover:text-brand-300"
          dir="ltr"
        >
          {card.code}
        </Link>
        {card.abilities.confirm && (
          <span
            data-awaiting-you=""
            className="whitespace-nowrap rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-200"
          >
            {t('it.employeeTasks.awaitingYou')}
          </span>
        )}
      </div>

      <Link
        to={to}
        draggable={false}
        className="block break-words text-sm font-semibold text-slate-900 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-white dark:hover:text-brand-300"
      >
        {card.title}
      </Link>

      {(card.program !== null || postponed || card.dueDate !== null) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {card.program !== null && (
            <span
              data-task-program={card.program.id}
              className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {card.program.name}
            </span>
          )}
          {postponed && (
            <span
              data-task-postponed=""
              className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              {t('it.employeeTasks.step.postponed')}
            </span>
          )}
          {card.dueDate !== null && (
            <span
              data-task-due={overdue ? 'overdue' : 'due'}
              title={
                overdue ? t('it.employeeTasks.card.overdue') : t('it.employeeTasks.fields.dueDate')
              }
              className={cn(
                'inline-flex items-center gap-1 text-[11px] font-medium',
                overdue ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400',
              )}
            >
              <CalendarIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {formatYmd(card.dueDate, locale)}
            </span>
          )}
        </div>
      )}

      <div className="flex items-end justify-between gap-2">
        {/* The chips wrap inside the card, never widen it; a long first name is cut. */}
        <ul
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
          aria-label={t('it.employeeTasks.fields.assignees')}
        >
          {faces.map((assignee) => {
            const name = personName(assignee.name, locale);
            const label = `${name} — ${t(`it.employeeTasks.step.${assignee.step}`)}`;
            return (
              <li
                key={assignee.userId}
                className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-slate-100 py-0.5 pe-2 ps-0.5 dark:bg-slate-800"
                title={label}
                data-card-assignee={assignee.step}
              >
                <span className="sr-only">{label}</span>
                <span aria-hidden="true" className="relative shrink-0">
                  <PersonFace
                    userId={assignee.userId}
                    name={name}
                    className="h-6 w-6 bg-slate-200 text-[9px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-100"
                  />
                  <span
                    className={cn(
                      'absolute -bottom-0.5 end-0 h-2.5 w-2.5 rounded-full border-2 border-slate-100 dark:border-slate-800',
                      STEP_DOT[assignee.step],
                    )}
                  />
                </span>
                <span
                  aria-hidden="true"
                  data-card-first-name=""
                  className="min-w-0 max-w-[6rem] truncate text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  {firstNameOf(name)}
                </span>
              </li>
            );
          })}
          {more > 0 && (
            <li
              data-card-more=""
              title={t('it.employeeTasks.card.moreAssignees', {
                count: formatNumber(more, locale),
              })}
              className="grid h-7 min-w-7 place-items-center rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              <span className="sr-only">
                {t('it.employeeTasks.card.moreAssignees', { count: formatNumber(more, locale) })}
              </span>
              <span aria-hidden="true">+{formatNumber(more, locale)}</span>
            </li>
          )}
        </ul>
        <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span
            className="inline-flex items-center gap-1"
            title={t('it.employeeTasks.card.comments', {
              count: formatNumber(card.commentCount, locale),
            })}
          >
            <ChatIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">
              {t('it.employeeTasks.card.comments', {
                count: formatNumber(card.commentCount, locale),
              })}
            </span>
            <span aria-hidden="true">{formatNumber(card.commentCount, locale)}</span>
          </span>
          <span
            className="inline-flex items-center gap-1"
            title={t('it.employeeTasks.card.images', {
              count: formatNumber(card.imageCount, locale),
            })}
          >
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">
              {t('it.employeeTasks.card.images', { count: formatNumber(card.imageCount, locale) })}
            </span>
            <span aria-hidden="true">{formatNumber(card.imageCount, locale)}</span>
          </span>
        </div>
      </div>

      {next !== null && (
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          loading={stepping}
          data-next-step={next}
          onClick={() => onNextStep(card, next)}
        >
          {t(`it.employeeTasks.stepAction.${next}`)}
        </Button>
      )}
    </article>
  );
};
