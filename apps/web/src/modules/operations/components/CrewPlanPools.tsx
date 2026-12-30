// The two pools of «لوحة التشغيلة» — القادة and الأخصائيون — at the board's END: on the left in
// Arabic, as the legacy board had its two columns of names beside the table.
//
//   · القادة: green chips, and BLUE ones — the specialists ticked «قائد» too, the ONLY ones who may
//     take either a captain's or a specialist's slot («اقدر اوظفهم ك قائد او اخصائى»; since Round 23
//     nobody else may cross: «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى») —
//     listed AFTER the green ones, in the free part and the placed part alike («لو قائد واخصائى يبقى
//     فى القايمة بتاعت القائد بس يكونوا فى الاخر»; the order is `listPool`'s);
//   · الأخصائيون: red chips — never a blue one.
//
// The toolbar's legend of the colours is gone (Round 34 E and G: «واسمح الحاجات اللى فوق دى»): each
// pool's head names whom it holds, every chip wears its role's colour, and the person's card names
// the role. Each pool counts its people (and how many are still free), searches by name or code —
// folded, so «احمد» finds «أحمد» — and filters by the requirement icons (AND, as legacy's buttons). Somebody
// already on a row stays LISTED, after the free ones, dimmed, with where they sit: the pool answers
// «where is he», and dragging him from here moves him. Dropping a chip back onto either pool frees it.
//
// §20 (docs/12-planning/atm-crew-board.md) — the owner, 2026-12-06: «انت بقى المفروض تروح تشوف القادة
// والاخصائيين وتعلم عليهم فى الشاشة عشان يظهر». A pool holds the marked only (`listPool`), so a roster of
// people nobody has marked leaves a pool empty for a reason it cannot see: the page hands it
// `emptyHint` — why, and where to mark (`CrewPoolMarksHint` on cash transfer) — in place of its
// empty line.
import { type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { type OperationsCrewMemberDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { useAppSelector } from '../../../store';
import { NUM } from '../../fleet/components/FuelCardBoard';
import { StrokeIcon } from '../../../shared/ui/StrokeIcon';
import { PLAN_FLAGS, type PlanFlag, type PlanPool, type PlanPoolQuery } from '../lib/crew-plan';
import { CrewPlanChip } from './CrewPlanChip';
import { FLAG_PATH, useFlagTip } from './crew-plan-icons';
import { scopedKey, useCrewPlanScope } from './crew-plan-scope';
import { useCrewPlanExtraRole } from './crew-plan-tone';

/** The pool's colour along its top, as legacy's green and red columns. */
const ACCENT: Record<PlanPool, string> = {
  captains: 'border-t-emerald-500 dark:border-t-emerald-600',
  specialists: 'border-t-rose-500 dark:border-t-rose-600',
};

/**
 * One icon filter — its name in the tip on hover and on a keyboard focus (Round 22: «يبقى فشكل احسن
 * من كدا», the browser's `title` before), and in its `aria-label` with its pool's.
 */
const PoolFlagFilter = ({
  flag,
  on,
  label,
  quiet,
  onToggle,
}: {
  flag: PlanFlag;
  on: boolean;
  label: string;
  /** A chip is being dragged: no tip. */
  quiet: boolean;
  onToggle: () => void;
}): JSX.Element => {
  const tip = useFlagTip(flag, quiet);
  return (
    <>
      <button
        type="button"
        data-pool-flag={flag}
        aria-pressed={on}
        aria-label={label}
        {...tip.triggerProps}
        onClick={onToggle}
        className={cn(
          'flex h-6 min-w-0 items-center justify-center rounded-md border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50',
          on
            ? 'border-brand-500 bg-brand-500 text-white dark:border-brand-400 dark:bg-brand-500'
            : 'border-slate-300 bg-white text-slate-500 hover:border-brand-400 hover:text-brand-600 dark:border-slate-700 dark:bg-[#0a1233] dark:text-slate-400 dark:hover:text-brand-300',
        )}
      >
        <StrokeIcon d={FLAG_PATH[flag]} className="h-3.5 w-3.5" width={2} />
      </button>
      {tip.tip}
    </>
  );
};

export interface PoolChipHandlers {
  selected: string | null;
  dragging: string | null;
  canPlan: boolean;
  /** Where somebody sits — the row («213») and in words («213 · قائد الطاقم») — or null when free. */
  placedAt: (employeeId: string) => { short: string; long: string } | null;
  onSelect: (employeeId: string) => void;
  onDragStart: (employeeId: string, event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

export const CrewPlanPool = ({
  pool,
  listed,
  total,
  free,
  ready,
  query,
  onQueryChange,
  chips,
  drop,
  returnSelected,
  flagFilters = true,
  emptyHint,
  tail,
  className,
}: {
  pool: PlanPool;
  listed: readonly OperationsCrewMemberDto[];
  total: number;
  free: number;
  /** The roster has arrived: until then an empty list means «not known yet», not «nobody». */
  ready: boolean;
  query: PlanPoolQuery;
  onQueryChange: (next: PlanPoolQuery) => void;
  chips: PoolChipHandlers;
  /**
   * The pool is where a chip comes off the board — by drag, or by the button below. It only LIGHTS:
   * the board's frame takes every drop and finds the pool from `data-plan-pool` (Round 22), so the
   * whole pool, its header included, is the target.
   */
  drop: {
    armed: boolean;
    over: boolean;
  };
  /** A seated chip is picked up: the keyboard's way to send it back. */
  returnSelected: ReactNode;
  /**
   * The requirement icons as filters, under the search (P1, docs/12-planning/atm-crew-board.md
   * §10.4). The ATM board turns them off — «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة اللى تحت
   * السيرش شيله بس سيب السيرش» (A5) — and its search alone narrows the pool.
   */
  flagFilters?: boolean;
  /**
   * §20 — what the pool says IN PLACE of its empty line when it lists nobody and nothing narrows it:
   * the page passes it when the pool is empty because nobody is marked for it. Opt-in: without it,
   * the pool's own words, as before; under a search, «no match» as before.
   */
  emptyHint?: ReactNode;
  /**
   * P8 (§21, RT-10) — more people after `listed`, under a heading of their own: the ATM board's
   * reserves at the very end of «القادة» («الاحتياطى يظهر مكان القائد بس فى الاخر خالص»), their
   * chips with the pool's own handlers. The page passes it only while it lists somebody. Opt-in.
   */
  tail?: { heading: string; listed: readonly OperationsCrewMemberDto[] } | undefined;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const scope = useCrewPlanScope();
  const locale = useAppSelector((state) => state.locale.locale);
  const title = t(`operations.crewPlan.pools.${pool}`);
  const narrowed = query.search.trim() !== '' || (flagFilters && query.flags.length > 0);
  // P9 (§21): the tail heading's dot is the extra role's; without P9, no dot.
  const extra = useCrewPlanExtraRole();
  // The empty line and `emptyHint` only when the pool and its tail both list nobody.
  const nobody = listed.length === 0 && (tail?.listed.length ?? 0) === 0;

  const poolChip = (member: OperationsCrewMemberDto): JSX.Element => (
    <CrewPlanChip
      key={member.employeeId}
      member={member}
      variant="pool"
      selected={chips.selected === member.employeeId}
      dragging={chips.dragging === member.employeeId}
      canPlan={chips.canPlan}
      placedAt={chips.placedAt(member.employeeId)}
      dragActive={chips.dragging !== null}
      onSelect={() => chips.onSelect(member.employeeId)}
      onDragStart={(event) => chips.onDragStart(member.employeeId, event)}
      onDragEnd={chips.onDragEnd}
    />
  );

  const toggle = (flag: PlanFlag): void =>
    onQueryChange({
      ...query,
      flags: query.flags.includes(flag)
        ? query.flags.filter((f) => f !== flag)
        : [...query.flags, flag],
    });

  return (
    <section
      aria-label={title}
      data-plan-pool={pool}
      className={cn(
        'flex min-h-0 min-w-0 flex-col rounded-2xl border border-t-4 border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-[#0b1226]',
        ACCENT[pool],
        className,
      )}
    >
      {/* Kept short: on a laptop each pool has a third of the screen's height, and every pixel the
          header takes is a name the list cannot show. */}
      <header className="shrink-0 space-y-1 border-b border-slate-200 px-2 py-1.5 dark:border-slate-800">
        <h2 className="flex items-center gap-2">
          <span className="text-[15px] font-black text-slate-900 dark:text-white">{title}</span>
          <span
            data-pool-total={ready ? String(total) : undefined}
            className={cn(
              'rounded-full bg-slate-200/80 px-2 py-0.5 text-xs font-black text-slate-700 dark:bg-slate-700/60 dark:text-slate-200',
              NUM,
            )}
          >
            {ready ? formatNumber(total, locale) : '…'}
          </span>
          {ready && (
            <span className="ms-auto text-[11.5px] font-bold text-slate-500 dark:text-slate-400">
              {t('operations.crewPlan.pools.free', { count: formatNumber(free, locale) })}
            </span>
          )}
        </h2>
        <div className="relative">
          <svg
            viewBox="0 0 24 24"
            aria-hidden
            className="pointer-events-none absolute start-2 top-1.5 h-4 w-4 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            aria-label={`${title} — ${t(scopedKey(scope, 'operations.crewPlan.pools.search'))}`}
            placeholder={t(scopedKey(scope, 'operations.crewPlan.pools.search'))}
            value={query.search}
            onChange={(event) => onQueryChange({ ...query, search: event.target.value })}
            className="h-7 w-full rounded-lg border border-slate-300 bg-white pe-2 ps-8 text-[12.5px] font-bold text-slate-900 placeholder:font-semibold placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/25 dark:border-slate-700/80 dark:bg-[#080C14] dark:text-slate-100"
          />
        </div>
        {/* The icons as filters — each named WITH its pool: the page has two of every filter. One
            row whatever the pool's width: eight equal cells. */}
        {flagFilters && (
          <div
            className="grid grid-cols-8 gap-0.5"
            role="group"
            aria-label={t('operations.crewPlan.pools.filters')}
          >
            {PLAN_FLAGS.map((flag) => (
              <PoolFlagFilter
                key={flag}
                flag={flag}
                on={query.flags.includes(flag)}
                label={`${t(`operations.crew.flag.${flag}`)} — ${title}`}
                quiet={chips.dragging !== null}
                onToggle={() => toggle(flag)}
              />
            ))}
          </div>
        )}
      </header>

      <div
        data-pool-drop={pool}
        data-drop-over={drop.over ? 'true' : undefined}
        className={cn(
          'min-h-[8rem] flex-1 space-y-1 overflow-y-auto rounded-b-2xl p-1.5 transition-colors',
          drop.armed &&
            'outline-dashed outline-2 -outline-offset-4 outline-brand-300 dark:outline-brand-500/50',
          drop.over && 'bg-brand-50 outline-brand-500 dark:bg-brand-500/10 dark:outline-brand-400',
        )}
      >
        {returnSelected}
        {drop.armed && (
          <p className="py-1 text-center text-[11.5px] font-bold text-brand-600 dark:text-brand-300">
            {t(scopedKey(scope, 'operations.crewPlan.pools.dropBack'))}
          </p>
        )}
        {ready && nobody && (narrowed || emptyHint == null) && (
          <p className="px-1 py-3 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
            {narrowed
              ? t('operations.crewPlan.pools.noMatch')
              : t(scopedKey(scope, `operations.crewPlan.pools.empty.${pool}`))}
          </p>
        )}
        {ready && nobody && !narrowed && emptyHint != null && emptyHint}
        {listed.map((member) => poolChip(member))}
        {tail !== undefined && tail.listed.length > 0 && (
          <>
            <p
              data-plan-pool-tail="true"
              className="flex items-center gap-1.5 px-1 pt-1.5 text-[11.5px] font-black text-slate-600 dark:text-slate-300"
            >
              {extra !== null && (
                <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', extra.look.dot)} />
              )}
              {tail.heading}
            </p>
            {tail.listed.map((member) => poolChip(member))}
          </>
        )}
      </div>
    </section>
  );
};

/**
 * §20 — the cash-transfer pools' `emptyHint`: nobody on the roster is ticked for this pool on «كشف
 * الأطقم» — «قائد» for القادة, «أخصائي» without «قائد» for الأخصائيون — said with the way there (the
 * words and link of the board's first pools, `operations.crew.pools.*`).
 */
export const CrewPoolMarksHint = ({ pool }: { pool: PlanPool }): JSX.Element => {
  const t = useT();
  return (
    <p
      data-crew-pool-hint={pool}
      className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200"
    >
      {t(
        pool === 'captains'
          ? 'operations.crew.pools.noCaptainsFlagged'
          : 'operations.crew.pools.noSpecialistsFlagged',
      )}{' '}
      <Link to="/operations/requirements" className="font-medium underline">
        {t(
          pool === 'captains'
            ? 'operations.crew.pools.flagCaptains'
            : 'operations.crew.pools.flagSpecialists',
        )}
      </Link>
    </p>
  );
};
