// `/it/employee-tasks` — «مهمات الموظفين» (FR-23, docs/12-planning/it-employee-tasks-design.md §3).
//
// The owner, 2026-12-07: «يقدر يدى Tasks للأشخاص التابعين ليه .. حاجة زى Trello كدا .. والشخص يدى
// موقفه خلصها ولا لأ .. بس فى النهاية لازم المدير او المسئول يقول فعلاً هى خلصت ولا لأ».
//
// THE HEADER: the title, the IT breadcrumb and «مهمة جديدة» for a holder of the assign key. Under it
// the three views — «المسندة إليّ», «التي أسندتها», «كل المهام» — which only narrow what the server
// already allows; «كل المهام» is the default for an assigner, so a stand-in manager sees «بانتظار
// تأكيدك» without switching, and «المسندة إليّ» for everyone else. Then the filters: a search in the
// title or the code (2 characters at least), the program, the assignee (off «المسندة إليّ») and
// «عرض الملغاة». The program and assignee lists come from the cards the board returned, so neither
// needs a software or people grant. The view and the filters live in the URL and are remembered.
//
// THE BOARD: six columns, each with the server's count (right even when the 500 cards are cut
// short); «ملغاة» a seventh at the end with «عرض الملغاة». It scrolls sideways on a narrow screen,
// and on a phone (under 640 px) the columns stack.
//
// DRAG AND DROP (§3.3), as `operations/lib/crew-drag.ts` does it: the dragged card's id is kept in a
// ref, never in React state; the whole board accepts our drag; what the drop does is decided at the
// drop, from the column under the pointer and the card's `abilities` (`resolveTaskDrop`); nothing is
// gated on the drag's custom type. A refused drop is said, in words. Every move is also a button.
//
// LIVE BY POLLING: the board reads again every 30 seconds while the tab is visible, and on focus.
import { useEffect, useMemo, useRef, useState, type DragEvent, type HTMLAttributes } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  cairoYmd,
  type ItEmployeeTaskCardDto,
  type ItEmployeeTaskReportableStep,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskView,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { FilterBar, filterResetTone } from '../../../shared/ui/FilterBar';
import { FilterField } from '../../../shared/ui/FilterField';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Checkbox, Select } from '../../../shared/ui/form';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { AlertIcon, BriefcaseIcon, PlusIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useEmployeeTaskBoard, useReportEmployeeTaskStep } from '../api/employee-tasks-api';
import {
  TASK_DRAG_TYPE,
  acceptsTaskDragOver,
  beginTaskDrag,
  boardColumns,
  boardFilterOptions,
  boardQuery,
  cardsByColumn,
  columnFromMark,
  defaultView,
  droppedTask,
  offeredViews,
  readView,
  resolveTaskDrop,
  stepNeedsDialog,
  waitsOnOthers,
  type TaskDrop,
} from '../lib/employee-tasks';
import { EmployeeTaskCard } from '../components/EmployeeTaskCard';
import { usePersonPhotoPageView } from '../components/PersonFace';
import { EmployeeTaskDialog } from '../components/EmployeeTaskDialog';
import { STATUS_BAR } from '../components/EmployeeTaskBadges';
import {
  ConfirmTaskDialog,
  ReturnTaskDialog,
  StepNoteDialog,
  type ActionTask,
} from '../components/EmployeeTaskActionDialogs';

/** The URL names of the view, the search, the program, the assignee and «عرض الملغاة» (§3.1). */
const REMEMBERED_FILTERS = ['assignee', 'cancelled', 'program', 'q', 'view'] as const;

/** The column a drop lands in: the nearest `data-task-column` mark around what is under the pointer. */
const columnAt = (
  target: EventTarget | null,
  columns: readonly ItEmployeeTaskStatus[],
): ItEmployeeTaskStatus | null =>
  target instanceof Element
    ? columnFromMark(
        target.closest('[data-task-column]')?.getAttribute('data-task-column'),
        columns,
      )
    : null;

export const EmployeeTasksPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const userId = me?.id ?? null;
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  // A page view: a photo that failed to be read earlier is read once more (§13.2).
  usePersonPhotoPageView('board');

  const canAssign = can('itEmployeeTask.assign');
  const viewScope = me?.permissions['itEmployeeTask.view'];
  const viewAboveOwn = viewScope !== undefined && viewScope !== 'own';
  const fallback = defaultView(canAssign);
  const rawView = sp.get('view');
  const view = readView(
    rawView,
    offeredViews({ canAssign, viewAboveOwn, createdSome: rawView === 'createdByMe' }),
    fallback,
  );
  const search = sp.get('q') ?? '';
  const programId = sp.get('program') ?? '';
  const assigneeUserId = sp.get('assignee') ?? '';
  const includeCancelled = sp.get('cancelled') === 'true';

  const query = useMemo(
    () => boardQuery({ view, search, programId, assigneeUserId, includeCancelled }),
    [view, search, programId, assigneeUserId, includeCancelled],
  );
  const board = useEmployeeTaskBoard(query);
  const cards = useMemo(() => board.data?.cards ?? [], [board.data]);
  const columns = boardColumns(includeCancelled);
  const grouped = cardsByColumn(cards, columns);
  const byId = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const today = cairoYmd(new Date());

  // The views offered: «التي أسندتها» also to someone the board shows a task they created.
  const createdSome =
    rawView === 'createdByMe' || cards.some((card) => card.createdBy.userId === userId);
  const views = offeredViews({ canAssign, viewAboveOwn, createdSome });

  // The filters' options, from the cards — keeping the names already seen, so the option a filter
  // narrowed to stays listed when the board then holds no card that names it.
  const seen = useRef<{ programs: Map<string, string>; people: Map<string, LocalizedString> }>({
    programs: new Map(),
    people: new Map(),
  });
  const options = boardFilterOptions(cards, locale, seen.current);
  useEffect(() => {
    for (const card of cards) {
      if (card.program !== null) seen.current.programs.set(card.program.id, card.program.name);
      for (const assignee of card.assignees)
        seen.current.people.set(assignee.userId, assignee.name);
    }
  }, [cards]);

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setSp(next);
  };
  const pickView = (next: ItEmployeeTaskView): void =>
    patch({
      // The default stays off the URL, so a bare arrival still means what it always meant.
      view: next === fallback ? null : next,
      assignee: next === 'assignedToMe' ? null : assigneeUserId || null,
    });
  const filtered =
    search.trim() !== '' || programId !== '' || assigneeUserId !== '' || includeCancelled;

  // ── The acts: a button, or a drop ────────────────────────────────────────────────────────────
  const [creating, setCreating] = useState(false);
  const [stepDialog, setStepDialog] = useState<{
    task: ActionTask;
    step: 'postponed' | 'finished';
  } | null>(null);
  const [confirming, setConfirming] = useState<ActionTask | null>(null);
  const [returning, setReturning] = useState<ActionTask | null>(null);
  const report = useReportEmployeeTaskStep();
  const [steppingId, setSteppingId] = useState<string | null>(null);

  const runStep = async (
    card: ItEmployeeTaskCardDto,
    step: ItEmployeeTaskReportableStep,
  ): Promise<void> => {
    const dialog = stepNeedsDialog(step);
    if (dialog !== null) {
      setStepDialog({ task: card, step: step === 'postponed' ? 'postponed' : 'finished' });
      return;
    }
    setSteppingId(card.id);
    try {
      const saved = await report.mutateAsync({ id: card.id, body: { step } });
      toast.success(
        waitsOnOthers(step, saved)
          ? t('it.employeeTasks.waitingOthers')
          : t('it.employeeTasks.actions.done.step'),
      );
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setSteppingId(null);
    }
  };

  const act = (decision: TaskDrop, card: ItEmployeeTaskCardDto): void => {
    switch (decision.kind) {
      case 'step':
        void runStep(card, decision.step);
        return;
      case 'confirm':
        setConfirming(card);
        return;
      case 'return':
        setReturning(card);
        return;
      case 'refuse':
        toast.warning(t(`it.employeeTasks.drop.${decision.reason}`));
        return;
      case 'stay':
        return;
    }
  };

  // ── Dragging (crew-drag.ts, Round 22) ───────────────────────────────────────────────────────
  // WHO is dragged is `dragRef`, set by the card's own dragstart; `dragging` is for the drawing only.
  const dragRef = useRef<string | null>(null);
  const overRef = useRef<ItEmployeeTaskStatus | null>(null);
  const drawnRef = useRef(false);
  const dragTimer = useRef<number | undefined>(undefined);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<ItEmployeeTaskStatus | null>(null);

  const settleDrag = (): void => {
    window.clearTimeout(dragTimer.current);
    dragRef.current = null;
    overRef.current = null;
    setDragging(null);
    setOver(null);
  };
  const startDrag = (taskId: string, event: DragEvent<HTMLElement>): void => {
    // The drag's data and who it is — no state: a re-render here can cost a slow PC its drag.
    beginTaskDrag(event.dataTransfer, taskId);
    window.clearTimeout(dragTimer.current);
    dragRef.current = taskId;
    drawnRef.current = false;
  };
  /** Draw the drag one task AFTER the browser's first dragover answer, never before. */
  const drawDrag = (taskId: string): void => {
    if (drawnRef.current) return;
    drawnRef.current = true;
    dragTimer.current = window.setTimeout(() => {
      if (dragRef.current === taskId) setDragging(taskId);
    }, 0);
  };
  const endDrag = (): void => {
    if (dragRef.current !== null) settleDrag();
  };
  const endDragRef = useRef(endDrag);
  useEffect(() => {
    endDragRef.current = endDrag;
  });
  // A card gone from the board mid-drag (the board read again) never delivers its `dragend`. The
  // browser sends no pointer events during a drag, so a pointer moving with no button held means
  // the drag is over, whatever the board still believes.
  useEffect(() => {
    const moved = (event: PointerEvent): void => {
      if (event.buttons === 0 && dragRef.current !== null) endDragRef.current();
    };
    window.addEventListener('pointermove', moved, { passive: true });
    return () => window.removeEventListener('pointermove', moved);
  }, []);

  const overDrag = (event: DragEvent<HTMLElement>): void => {
    const taskId = dragRef.current;
    if (!acceptsTaskDragOver(taskId)) return;
    event.preventDefault();
    drawDrag(taskId);
    const column = columnAt(event.target, columns);
    if (overRef.current !== column) {
      overRef.current = column;
      setOver(column);
    }
  };
  /** THE BOARD IS ONE DROP TARGET: it takes every event of our drag, and the drop finds the column. */
  const boardDrop: Pick<
    HTMLAttributes<HTMLElement>,
    'onDragOver' | 'onDragEnter' | 'onDragLeave' | 'onDrop'
  > = {
    onDragEnter: overDrag,
    onDragOver: overDrag,
    onDragLeave: (event) => {
      if (dragRef.current === null) return;
      const to = event.relatedTarget;
      if (to instanceof Node && event.currentTarget.contains(to)) return;
      overRef.current = null;
      setOver(null);
    },
    onDrop: (event) => {
      const own = dragRef.current;
      const custom = event.dataTransfer.getData(TASK_DRAG_TYPE);
      // Not a drag of ours — a file or a text dropped on the page: the browser's own drop.
      if (own === null && custom === '') return;
      event.preventDefault();
      const text = event.dataTransfer.getData('text/plain');
      const taskId = droppedTask({ own, custom, text }, (id) => byId.has(id));
      const column = columnAt(event.target, columns);
      settleDrag();
      const card = taskId === null ? undefined : byId.get(taskId);
      if (card === undefined || column === null) return;
      act(resolveTaskDrop(card, column, userId), card);
    },
  };
  const draggedCard = dragging === null ? undefined : byId.get(dragging);
  const overDecision =
    draggedCard === undefined || over === null ? null : resolveTaskDrop(draggedCard, over, userId);

  const counts = board.data?.counts;
  const empty = board.data !== undefined && cards.length === 0 && !filtered && view !== 'all';

  return (
    <PageContainer>
      <PageHeader
        title={t('it.employeeTasks.title')}
        breadcrumbs={[
          { label: t('it.module.title'), to: '/it' },
          { label: t('it.employeeTasks.title') },
        ]}
        {...(canAssign
          ? {
              actions: (
                <Button
                  leftIcon={<PlusIcon className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setCreating(true)}
                  data-new-task=""
                >
                  {t('it.employeeTasks.new')}
                </Button>
              ),
            }
          : {})}
      />

      <div className="space-y-4">
        <div
          role="group"
          aria-label={t('it.employeeTasks.filters.views')}
          className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-700"
          data-task-views=""
        >
          {views.map((option) => {
            const on = option === view;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={on}
                data-task-view={option}
                onClick={() => pickView(option)}
                className={cn(
                  'whitespace-nowrap px-4 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40',
                  on
                    ? 'bg-brand-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
                )}
              >
                {t(`it.employeeTasks.view.${option}`)}
              </button>
            );
          })}
        </div>

        <FilterBar>
          <FilterField
            label={t('it.employeeTasks.filters.search')}
            active={search.trim().length >= 2}
            className="w-full sm:w-64"
          >
            <SearchInput
              value={search}
              ariaLabel={t('it.employeeTasks.filters.search')}
              placeholder={t('it.employeeTasks.filters.searchPlaceholder')}
              onChange={(value) => patch({ q: value === '' ? null : value })}
            />
          </FilterField>
          <FilterField
            label={t('it.employeeTasks.fields.program')}
            active={programId !== ''}
            className="w-full sm:w-52"
          >
            <Select
              aria-label={t('it.employeeTasks.fields.program')}
              value={programId}
              onChange={(event) => patch({ program: event.target.value || null })}
            >
              <option value="">{t('it.employeeTasks.filters.allPrograms')}</option>
              {options.programs.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </Select>
          </FilterField>
          {view !== 'assignedToMe' && (
            <FilterField
              label={t('it.employeeTasks.filters.assignee')}
              active={assigneeUserId !== ''}
              className="w-full sm:w-52"
            >
              <Select
                aria-label={t('it.employeeTasks.filters.assignee')}
                value={assigneeUserId}
                onChange={(event) => patch({ assignee: event.target.value || null })}
              >
                <option value="">{t('it.employeeTasks.filters.allAssignees')}</option>
                {options.assignees.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.name}
                  </option>
                ))}
              </Select>
            </FilterField>
          )}
          <div className="flex h-9 items-center self-end rounded-lg border border-slate-200 px-3 dark:border-slate-700">
            <Checkbox
              label={t('it.employeeTasks.filters.showCancelled')}
              checked={includeCancelled}
              data-show-cancelled=""
              onChange={(event) => patch({ cancelled: event.target.checked ? 'true' : null })}
            />
          </div>
          {filtered && (
            <button
              type="button"
              onClick={() => patch({ q: null, program: null, assignee: null, cancelled: null })}
              data-clear-filters=""
              className={cn(
                'inline-flex h-9 shrink-0 items-center self-end rounded-lg border px-3 text-sm font-medium transition-colors focus:outline-none focus:ring-2',
                filterResetTone('red'),
              )}
            >
              {t('it.dashboard.clearFilters')}
            </button>
          )}
        </FilterBar>

        {board.data?.truncated === true && (
          <p
            data-task-truncated=""
            className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('it.employeeTasks.board.truncated', {
              count: formatNumber(board.data.cards.length, locale),
            })}
          </p>
        )}

        {board.isPending ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            {columns.map((column) => (
              <Skeleton key={column} className="h-48 w-full sm:w-72 sm:shrink-0" />
            ))}
          </div>
        ) : board.data === undefined ? (
          // Only with no board to show: a failed poll keeps the board on screen (the global
          // handling reports it), and the next read draws it afresh.
          <ErrorState error={board.error} onRetry={() => void board.refetch()} />
        ) : empty ? (
          <EmptyState
            icon={<BriefcaseIcon className="h-6 w-6" aria-hidden="true" />}
            title={
              view === 'assignedToMe'
                ? t('it.employeeTasks.empty.assignedToMe')
                : t('it.employeeTasks.empty.createdByMe')
            }
          />
        ) : (
          <div
            data-task-board=""
            aria-label={t('it.employeeTasks.board.label')}
            role="region"
            className="flex flex-col gap-3 sm:flex-row sm:items-start sm:overflow-x-auto sm:pb-3"
            {...boardDrop}
          >
            {columns.map((column) => {
              const list = grouped.get(column) ?? [];
              const count = counts?.[column] ?? list.length;
              const label = t(`it.employeeTasks.status.${column}`);
              const armed = over === column && overDecision !== null;
              return (
                <section
                  key={column}
                  data-task-column={column}
                  aria-label={t('it.employeeTasks.board.column', {
                    status: label,
                    count: formatNumber(count, locale),
                  })}
                  className={cn(
                    'flex w-full flex-col overflow-hidden rounded-xl border bg-slate-50 dark:bg-slate-900/60 sm:w-72 sm:shrink-0',
                    armed && overDecision.kind === 'refuse'
                      ? 'border-red-300 ring-2 ring-red-300 dark:border-red-800 dark:ring-red-800'
                      : armed && overDecision.kind !== 'stay'
                        ? 'border-brand-300 ring-2 ring-brand-300 dark:border-brand-700 dark:ring-brand-700'
                        : 'border-slate-200 dark:border-slate-800',
                  )}
                >
                  <div className={cn('h-1', STATUS_BAR[column])} aria-hidden="true" />
                  <header className="flex items-center justify-between gap-2 px-3 py-2">
                    <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {label}
                    </h2>
                    <span
                      data-column-count={column}
                      className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300"
                    >
                      {formatNumber(count, locale)}
                    </span>
                  </header>
                  <div className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                    {list.map((card) => (
                      <EmployeeTaskCard
                        key={card.id}
                        card={card}
                        userId={userId}
                        today={today}
                        dragging={dragging === card.id}
                        stepping={steppingId === card.id}
                        onDragStart={startDrag}
                        onDragEnd={endDrag}
                        onNextStep={(target, step) => void runStep(target, step)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      <EmployeeTaskDialog open={creating} onClose={() => setCreating(false)} />
      <StepNoteDialog
        task={stepDialog?.task ?? null}
        step={stepDialog?.step ?? 'postponed'}
        onClose={() => setStepDialog(null)}
      />
      <ConfirmTaskDialog task={confirming} onClose={() => setConfirming(null)} />
      <ReturnTaskDialog task={returning} onClose={() => setReturning(null)} />
    </PageContainer>
  );
};
