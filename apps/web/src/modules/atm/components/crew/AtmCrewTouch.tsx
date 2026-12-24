// The ATM crew board and its standing crew on a phone and a tablet (docs/12-planning/atm-crew-board.md
// §23). The owner, 2026-12-23: «الديزاين بتاع التشغيلة والطاقم الثابت الاتنين على الموبايل، مع اللي
// هيستخدمهم مش هيعرف يستخدمهم بنسبة كبيرة، فأنا عايز ديزاين أحسن من ده», «ينفع للموبايل والتابلت» — then,
// on the sample shown to him, «نفّذ التصميم». Below the table's width (`ATM_CREW_TABLE_FROM`):
//
//   · the two pages as two tabs, «الفرع» and the day pinned to the top, one search box for the van, the
//     people and the line, and the types as chips;
//   · a card a row (`AtmCrewTouchCard`), in one column, or two where they fit; every part of it opens a
//     list of its own (`AtmCrewTouchSheets`). Nothing scrolls sideways but the types;
//   · «تراجع», «متاح N» and «حفظ» at the foot. Where the width allows, the people stay beside the cards
//     and «متاح» goes.
//
// It draws `AtmCrewPlanBody`'s draft through its model and holds no plan of its own. The widths are the
// board's own box's (container queries), not the screen's: the menu beside it takes from a tablet's.
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { formatNumber } from '../../../../shared/lib/format';
import { CheckIcon, CloseIcon, PlusIcon, UndoIcon, UsersIcon } from '../../../../shared/ui/icons';
import { Spinner } from '../../../../shared/ui/Spinner';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { BoardIcon, NUM, PATH } from '../../../fleet/components/FuelCardBoard';
import { PLAN_ICON } from '../../../operations/components/crew-plan-icons';
import { ShiftTypeDot, shiftTypeName } from '../../../operations/components/shift-type-look';
import { NO_SHIFT_TYPE, type ShiftTypeFilter } from '../../../operations/lib/crew-plan';
import { AtmCrewTouchCard } from './AtmCrewTouchCard';
import { TouchPeople, TouchSearch, TouchSheets } from './AtmCrewTouchSheets';
import { type AtmCrewTouchModel, type TouchSheet } from './atm-crew-touch-model';

/** The page the view is drawn for: its tab, its name for a screen reader, its line of explanation. */
export interface AtmCrewTouchPage {
  tab: 'board' | 'standing';
  title: string;
  note?: string;
}

const TABS = { board: '/atm/crew-board', standing: '/atm/standing-crew' } as const;
/** `PageContainer`'s sides, taken back by what runs edge to edge. */
const BLEED = '-mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8';
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
const SURFACE = 'border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';

/** A line over the cards: what the day or the page is, or what is missing. */
export const TouchNote = ({
  tone = 'plain',
  children,
}: {
  tone?: 'plain' | 'standing' | 'record' | 'warn';
  children: ReactNode;
}): JSX.Element => (
  <div
    data-touch-note={tone}
    className={cn(
      'rounded-xl px-3 py-2 text-[13.5px] font-semibold leading-5',
      {
        plain: 'bg-slate-100 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200',
        standing: 'bg-violet-50 text-violet-900 dark:bg-violet-400/10 dark:text-violet-100',
        record: 'bg-sky-50 text-sky-900 dark:bg-sky-400/10 dark:text-sky-100',
        warn: 'bg-amber-50 text-amber-900 dark:bg-amber-400/10 dark:text-amber-100',
      }[tone],
    )}
  >
    {children}
  </div>
);

export const AtmCrewTouch = ({
  m,
  page,
  branch,
  day,
  notes,
  prompt,
}: {
  m: AtmCrewTouchModel;
  page: AtmCrewTouchPage;
  /** «الفرع». */
  branch: ReactNode;
  /** The day's stepper; nothing on the standing crew, which has no day. */
  day: ReactNode;
  /** The page's marks and the board's notices. */
  notes: ReactNode;
  /** No branch is shown: why, in place of the cards. */
  prompt: ReactNode;
}): JSX.Element => {
  const t = useT();
  const { locale } = m;
  const [sheet, setSheet] = useState<TouchSheet | null>(null);
  const [side, setSide] = useState('');
  // The row the sheet is for went (another desk's save), or the day became a record: the sheet goes
  // with it, for good — not hidden, to open by itself once the row is back.
  if (
    sheet !== null &&
    sheet.kind !== 'people' &&
    (!m.canPlan || !m.rows.some((row) => row.key === sheet.key))
  ) {
    setSheet(null);
  }
  /** What opened the sheet: the focus goes back to it. */
  const opener = useRef<HTMLElement | null>(null);
  const open = (next: TouchSheet): void => {
    if (sheet === null && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    setSheet(next);
  };
  const close = (): void => {
    // Where the row stands: a row binned, or merged into its van's, leaves the focus to the card in
    // its place.
    const place =
      sheet === null || sheet.kind === 'people'
        ? -1
        : m.shown.findIndex((row) => row.key === sheet.key);
    setSheet(null);
    requestAnimationFrame(() => {
      const menus = document.querySelectorAll<HTMLElement>('[data-touch-more]');
      const back =
        opener.current?.isConnected === true
          ? opener.current
          : menus[Math.min(Math.max(place, 0), menus.length - 1)];
      back?.focus({ preventScroll: true });
    });
  };

  const chip = (
    filter: ShiftTypeFilter,
    name: string,
    count: number,
    dot: ReactNode,
  ): JSX.Element => {
    const on = m.typeFilter === filter;
    return (
      <button
        key={filter || 'all'}
        type="button"
        aria-pressed={on}
        data-type-count={filter || 'all'}
        onClick={() => m.onTypeFilter(on ? '' : filter)}
        className={cn(
          'flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[14.5px] font-bold',
          FOCUS,
          on
            ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/20 dark:text-brand-50'
            : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
        )}
      >
        {dot}
        {name}
        <span className={cn(NUM, 'font-black')}>{formatNumber(count, locale)}</span>
      </button>
    );
  };

  const free = m.poolOf('captains', '').free + m.poolOf('specialists', '').free;
  const cards = (
    <div className="grid items-start gap-3 [@container(min-width:38rem)]:grid-cols-2">
      {m.shown.map((row) => (
        <AtmCrewTouchCard key={row.key} row={row} m={m} onOpen={open} />
      ))}
      {m.addRow !== null && m.canPlan && (
        <button
          type="button"
          data-add-loose-row="true"
          onClick={m.addRow}
          className={cn(
            'flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 text-[15px] font-bold text-brand-700 dark:border-slate-600 dark:text-brand-200',
            FOCUS,
          )}
        >
          <PlusIcon className="h-5 w-5" />
          {t('operations.crewPlan.addRow')}
        </button>
      )}
    </div>
  );

  return (
    // `-mb-6`: the foot is the screen's, not the container's 24px above it. The container is at least
    // the screen's height, so the bar sits at the foot over two cards as over twenty.
    <div
      data-atm-crew-touch={page.tab}
      data-nav-strip-fit="true"
      className="-mb-6 -mt-3 flex flex-1 flex-col [container-type:inline-size] lg:-mb-8 lg:-mt-5"
    >
      <h1 className="sr-only">{page.title}</h1>
      {/* Pinned: the branch and the day — on a phone the tabs over them scroll away (the negative top
          is their height). A phone held sideways has no height to spare: nothing is pinned. */}
      <header
        className={cn(
          'sticky -top-[3.75rem] z-20 flex flex-col gap-2 border-b border-slate-200 bg-slate-50 pb-2 pt-2 [@container(min-width:38rem)]:top-0 [@container(min-width:38rem)]:flex-row [@media(max-height:499px)]:static dark:border-slate-800 dark:bg-slate-950',
          BLEED,
        )}
      >
        <nav
          aria-label={page.title}
          className={cn(
            'grid h-[3.25rem] shrink-0 grid-cols-2 gap-1 rounded-xl p-[3px] [@container(min-width:38rem)]:w-72',
            SURFACE,
          )}
        >
          {(['board', 'standing'] as const).map((tab) => {
            const look = 'flex items-center justify-center rounded-lg text-[15px] font-bold';
            // The open page's own is no link: it would open the board again without its day.
            return tab === page.tab ? (
              <span
                key={tab}
                aria-current="page"
                data-touch-tab={tab}
                className={cn(look, 'bg-brand-600 text-white')}
              >
                {t(`atm.crew.touch.tab.${tab}`)}
              </span>
            ) : (
              <Link
                key={tab}
                to={{
                  pathname: TABS[tab],
                  search: m.branchId === null ? '' : `?branch=${encodeURIComponent(m.branchId)}`,
                }}
                data-touch-tab={tab}
                className={cn(
                  look,
                  'text-slate-600 active:bg-slate-100 dark:text-slate-300 dark:active:bg-slate-800',
                  FOCUS,
                )}
              >
                {t(`atm.crew.touch.tab.${tab}`)}
              </Link>
            );
          })}
        </nav>
        {/* On the narrowest phones the branch has a line of its own, for its name. */}
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          <div className="min-w-[9.5rem] flex-1">{branch}</div>
          {day}
        </div>
      </header>

      <div className="grid gap-2.5 pb-3 pt-3">
        {page.note !== undefined && <TouchNote>{page.note}</TouchNote>}
        {notes}
        {prompt !== null ? (
          prompt
        ) : (
          <>
            {/* A phone gives «تحميل الطاقم الثابت» a line of its own; a tablet has room beside the search. */}
            <div className="flex flex-wrap gap-2">
              <div className="min-w-0 flex-1 [@container(min-width:38rem)]:max-w-md">
                <TouchSearch
                  mark="cards"
                  label={t('atm.crew.touch.search')}
                  hint={t('atm.crew.touch.searchHint')}
                  value={m.search}
                  onChange={m.onSearch}
                />
              </div>
              {m.loadStanding !== null && (
                <button
                  type="button"
                  data-standing-load="true"
                  disabled={m.saving || m.loadingStanding}
                  aria-busy={m.loadingStanding}
                  onClick={m.loadStanding}
                  className={cn(
                    'order-last flex min-h-12 basis-full items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-bold text-brand-700 disabled:opacity-60 [@container(min-width:38rem)]:order-none [@container(min-width:38rem)]:basis-auto dark:text-brand-200',
                    SURFACE,
                    FOCUS,
                  )}
                >
                  {m.loadingStanding ? (
                    <Spinner className="h-5 w-5" />
                  ) : (
                    <BoardIcon d={PLAN_ICON.layers} className="h-5 w-5" />
                  )}
                  {t('atm.crew.standing.load.act')}
                </button>
              )}
              <button
                type="button"
                aria-label="Excel"
                title="Excel"
                data-crew-plan-excel="true"
                disabled={m.rows.length === 0}
                onClick={m.exportExcel}
                className={cn(
                  'ms-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-emerald-700 disabled:opacity-50 dark:text-emerald-300',
                  SURFACE,
                  FOCUS,
                )}
              >
                <BoardIcon d={PATH.excel} className="h-5 w-5" />
              </button>
            </div>
            <div
              role="group"
              aria-label={t('operations.crewPlan.counts')}
              data-type-counts="true"
              className={cn(
                'flex gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                BLEED,
              )}
            >
              {chip('', t('operations.crewPlan.total'), m.strip.total, null)}
              {m.strip.chips.map(({ type, count }) =>
                chip(
                  type.id,
                  type.isActive
                    ? shiftTypeName(type, locale)
                    : t('atm.crew.sector.archived', { name: shiftTypeName(type, locale) }),
                  count,
                  <ShiftTypeDot colour={type.colour} />,
                ),
              )}
              {m.strip.none > 0 &&
                chip(
                  NO_SHIFT_TYPE,
                  t('operations.crewPlan.type.untyped'),
                  m.strip.none,
                  <ShiftTypeDot colour={null} />,
                )}
            </div>
            {m.filtering && (
              <div className="flex items-center gap-2" data-crew-plan-filtered="true">
                <span
                  role="status"
                  className="text-[14px] font-bold text-slate-700 dark:text-slate-200"
                >
                  {t('operations.crewPlan.filter.shown', {
                    shown: formatNumber(m.shown.length, locale),
                    total: formatNumber(m.rows.length, locale),
                  })}
                </span>
                <button
                  type="button"
                  data-crew-plan-clear-filters="true"
                  onClick={m.clearFilters}
                  className={cn(
                    'flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-[14px] font-bold text-rose-700 dark:text-rose-300',
                    FOCUS,
                  )}
                >
                  <CloseIcon className="h-4 w-4" />
                  {t('operations.crewPlan.filter.clear')}
                </button>
              </div>
            )}

            <div className="grid items-start gap-4 [@container(min-width:56rem)]:grid-cols-[minmax(0,1fr)_17.5rem]">
              <div className="min-w-0">
                {m.error !== null && m.error !== undefined ? (
                  <ErrorState error={m.error} onRetry={m.onRetry} />
                ) : m.loading ? (
                  <LoadingState />
                ) : (
                  <>
                    {m.shown.length === 0 && (
                      <p
                        role="status"
                        className="py-10 text-center text-[15px] font-semibold text-slate-600 dark:text-slate-300"
                      >
                        {m.rows.length === 0
                          ? m.noRows
                          : t(
                              m.search.trim() === ''
                                ? 'operations.crewPlan.noneOfType'
                                : 'atm.crew.touch.noMatch',
                            )}
                      </p>
                    )}
                    {cards}
                  </>
                )}
              </div>
              <aside
                aria-label={t('atm.crew.touch.available')}
                data-touch-side="true"
                className={cn(
                  'sticky top-20 hidden max-h-[calc(100dvh-14rem)] flex-col overflow-hidden rounded-2xl [@container(min-width:56rem)]:flex',
                  SURFACE,
                )}
              >
                <div className="shrink-0 p-3 pb-1">
                  <TouchSearch
                    mark="side"
                    label={t('operations.crewPlan.pools.search')}
                    value={side}
                    onChange={setSide}
                  />
                </div>
                <div className="grid min-h-0 content-start gap-2 overflow-y-auto p-3 pt-0">
                  <TouchPeople m={m} search={side} />
                </div>
              </aside>
            </div>
          </>
        )}
      </div>

      {prompt === null && (
        <div
          className={cn(
            'pointer-events-none sticky bottom-0 z-20 mt-auto',
            BLEED,
            !m.canPlan && '[@container(min-width:56rem)]:hidden',
          )}
        >
          <div aria-live="polite" className="flex justify-center">
            {m.picked !== null && (
              <button
                type="button"
                data-crew-picked="true"
                onClick={m.onCancelPick}
                className={cn(
                  'pointer-events-auto mb-2 flex min-h-12 max-w-full items-center gap-2 rounded-xl bg-slate-900 px-4 text-[15px] font-bold text-white shadow-elevated dark:bg-white dark:text-slate-900',
                  FOCUS,
                )}
              >
                <CloseIcon className="h-5 w-5 shrink-0" />
                <span className="min-w-0 break-words">
                  {t('atm.crew.touch.placing', { name: m.picked.name })}
                </span>
                <span className="sr-only"> — {t('operations.crewPlan.cancelPick')}</span>
              </button>
            )}
          </div>
          <div
            data-touch-bar="true"
            className={cn(
              'pointer-events-auto flex gap-2 border-t border-slate-200 bg-white pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 dark:border-slate-700 dark:bg-slate-900',
              BLEED,
            )}
          >
            {m.canPlan && (
              <button
                type="button"
                data-crew-plan-undo="true"
                disabled={m.undoWords === null}
                aria-label={
                  m.undoWords === null
                    ? t('operations.crewPlan.undo.none')
                    : t('operations.crewPlan.undo.title', { what: m.undoWords })
                }
                onClick={m.undo}
                className={cn(
                  'flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-xl text-slate-800 disabled:opacity-45 dark:text-slate-100',
                  SURFACE,
                  FOCUS,
                )}
              >
                <UndoIcon className="h-6 w-6" />
              </button>
            )}
            <button
              type="button"
              aria-haspopup="dialog"
              data-touch-people="true"
              onClick={() => open({ kind: 'people' })}
              className={cn(
                'flex h-[52px] items-center justify-center gap-2 rounded-xl px-3.5 text-[15.5px] font-bold text-slate-800 [@container(min-width:56rem)]:hidden dark:text-slate-100',
                m.canPlan ? 'shrink-0' : 'flex-1',
                SURFACE,
                FOCUS,
              )}
            >
              <UsersIcon className="h-6 w-6" />
              {t('operations.crewPlan.pools.free', {
                count: m.ready ? formatNumber(free, locale) : '…',
              })}
            </button>
            {m.canPlan && (
              <button
                type="button"
                data-crew-plan-save={String(m.pending)}
                disabled={!m.canSave || m.saving}
                aria-busy={m.saving}
                onClick={m.save}
                className={cn(
                  'flex h-[52px] min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-[17px] font-bold text-white disabled:opacity-45 [@container(min-width:38rem)]:ms-auto [@container(min-width:38rem)]:max-w-[17.5rem]',
                  FOCUS,
                  'focus-visible:ring-offset-2',
                )}
              >
                {m.saving ? <Spinner className="h-5 w-5" /> : <CheckIcon className="h-6 w-6" />}
                {m.pending > 0
                  ? t('operations.crewPlan.saveCount', { count: formatNumber(m.pending, locale) })
                  : t('common.save')}
              </button>
            )}
          </div>
        </div>
      )}
      {sheet !== null && (
        <TouchSheets
          m={m}
          sheet={sheet}
          onOpen={open}
          onClose={close}
          onLeave={() => {
            // The window takes the focus from here, and gives it back here.
            opener.current?.focus({ preventScroll: true });
            setSheet(null);
          }}
        />
      )}
    </div>
  );
};
