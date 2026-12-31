// «مقترح الإجازات السنوية»: the leave year as a calendar the employee marks the days on. What is left
// goes down with each day marked, and only here: a proposal reserves nothing and files nothing. Days
// nobody works, days that have passed and days of a leave already filed cannot be marked.
import { useMemo, useState } from 'react';
import {
  addDaysYmd,
  cairoYmd,
  ErrorCodes,
  type LeavePlanDto,
  type Locale,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button, Dialog, ErrorState, LoadingState } from '../../../../shared/ui';
import { CloseIcon } from '../../../../shared/ui/icons';
import { cn } from '../../../../shared/lib/cn';
import { ApiError } from '../../../../shared/lib/api-client';
import { readerDateTimeFormat } from '../../../../shared/lib/format';
import { useReaderNumeral } from '../../../../shared/lib/figure-scope';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { useMyLeavePlan, useSaveLeavePlan, useWorkCalendar } from '../api/leave-queries';
import { isoWeekday, monthsBetween, planPeriods } from '../lib/leave-plan';
import { usePlanWords } from './LeavePlanPeriod';

type DayKind = 'free' | 'picked' | 'taken' | 'holiday' | 'weekend' | 'past';

const DAY_LOOK: Record<DayKind, string> = {
  free: 'text-slate-700 hover:bg-brand-50 dark:text-slate-200 dark:hover:bg-brand-950',
  picked: 'bg-brand-600 font-semibold text-white hover:bg-brand-700',
  taken: 'bg-emerald-100 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  holiday: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  weekend: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
  past: 'text-slate-300 dark:text-slate-600',
};

const LEGEND: readonly DayKind[] = ['picked', 'taken', 'holiday', 'weekend'];

const Figure = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'after' | 'short';
}): JSX.Element => (
  <div className="px-2 py-3 text-center">
    <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
    <p
      className={cn(
        'mt-1 text-2xl font-semibold tabular-nums',
        tone === 'after' && 'text-brand-700 dark:text-brand-300',
        tone === 'short' && 'text-red-600 dark:text-red-400',
      )}
    >
      {value}
    </p>
  </div>
);

const Planner = ({
  plan,
  work,
  days,
  onChange,
}: {
  plan: LeavePlanDto;
  work: WorkCalendarDto;
  days: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
}): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  const words = usePlanWords();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [full, setFull] = useState(false);
  const today = cairoYmd(new Date());
  const months = useMemo(() => monthsBetween(plan.from, plan.to), [plan.from, plan.to]);
  const holidays = useMemo(
    () => new Map(work.holidays.map((h) => [h.date, h.name[locale]])),
    [work, locale],
  );
  const taken = useMemo(() => new Set(plan.taken), [plan.taken]);
  const rest = work.weekendDays;
  const isOff = (date: string): boolean => holidays.has(date) || rest.includes(isoWeekday(date));
  const kindOf = (date: string): DayKind => {
    if (days.has(date)) return 'picked';
    if (taken.has(date)) return 'taken';
    if (holidays.has(date)) return 'holiday';
    if (rest.includes(isoWeekday(date))) return 'weekend';
    return date < today ? 'past' : 'free';
  };
  const periods = planPeriods(days, isOff);
  const left = plan.available - days.size;
  const notice =
    days.size > 0 && left < 0 ? 'over' : !full ? null : days.size > 0 ? 'full' : 'none';

  const toggle = (date: string): void => {
    const next = new Set(days);
    if (next.delete(date)) setFull(false);
    else if (left < 1) {
      setFull(true);
      return;
    } else next.add(date);
    onChange(next);
  };
  const drop = (from: string, to: string): void => {
    setFull(false);
    onChange(new Set([...days].filter((d) => d < from || d > to)));
  };

  const monthName = readerDateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const weekdayName = readerDateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const dayName = readerDateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  // 2 January 2027 is a Saturday, the week's first day.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    weekdayName.format(new Date(addDaysYmd('2027-01-02', i))),
  );

  return (
    <>
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 mb-4 border-b border-slate-100 bg-white px-5 pb-3 pt-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg border border-slate-200 rtl:divide-x-reverse dark:divide-slate-700 dark:border-slate-700">
          <Figure label={t('leave.plan.available')} value={numeral(plan.available)} />
          <Figure label={t('leave.plan.proposed')} value={numeral(days.size)} />
          <Figure
            label={t('leave.plan.after')}
            value={numeral(left)}
            tone={left < 0 ? 'short' : 'after'}
          />
        </div>
        {notice !== null && (
          <p role="alert" className="mt-2 text-sm text-amber-700 dark:text-amber-400">
            {t(`leave.plan.${notice}`)}
          </p>
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <aside className="space-y-4 lg:sticky lg:top-28 lg:order-last lg:self-start">
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
            {LEGEND.map((kind) => (
              <li key={kind} className="flex items-center gap-1.5">
                <span className={cn('h-4 w-4 rounded', DAY_LOOK[kind])} />
                {t(`leave.plan.day.${kind}`)}
              </li>
            ))}
          </ul>
          <section>
            <h3 className="text-sm font-semibold">{t('leave.plan.periods')}</h3>
            {periods.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {t('leave.plan.hint')}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {periods.map((p) => (
                  <li key={p.from} className="flex items-center justify-between gap-2 py-2">
                    <span className="text-sm">
                      {words.span(p)}
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        {words.days(p.days)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('leave.plan.remove', { period: words.span(p) })}
                      onClick={() => drop(p.from, p.to)}
                    >
                      <CloseIcon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
        <div className="grid gap-6 sm:grid-cols-2">
          {months.map((month) => (
            <section key={month.key} aria-label={monthName.format(new Date(month.days[0]!))}>
              <h3 className="mb-2 text-sm font-semibold">
                {monthName.format(new Date(month.days[0]!))}
              </h3>
              <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[11px] text-slate-500 dark:text-slate-400">
                {weekdays.map((name) => (
                  <span key={name}>{name}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: month.pad }, (_, i) => (
                  <span key={`pad-${String(i)}`} aria-hidden="true" />
                ))}
                {month.days.map((date) => {
                  const kind = kindOf(date);
                  const said = holidays.get(date) ?? t(`leave.plan.day.${kind}`);
                  return (
                    <button
                      key={date}
                      type="button"
                      aria-pressed={kind === 'picked'}
                      aria-label={`${dayName.format(new Date(date))} · ${said}`}
                      title={kind === 'free' || kind === 'past' ? undefined : said}
                      disabled={kind !== 'free' && kind !== 'picked'}
                      onClick={() => toggle(date)}
                      className={cn(
                        'flex aspect-square items-center justify-center rounded-lg text-sm tabular-nums transition-colors',
                        DAY_LOOK[kind],
                        date === today && 'ring-1 ring-inset ring-brand-500',
                      )}
                    >
                      {numeral(Number(date.slice(8)))}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
};

export const LeavePlanDialog = ({ onClose }: { onClose: () => void }): JSX.Element => {
  const t = useT();
  const plan = useMyLeavePlan();
  // Drawn only with its holidays in hand: without them a holiday would look like a day to propose.
  const work = useWorkCalendar(plan.data?.from ?? '', plan.data?.to ?? '', plan.data !== undefined);
  const failed = plan.isError ? plan : work.isError ? work : null;
  const save = useSaveLeavePlan();
  const [edited, setEdited] = useState<ReadonlySet<string> | null>(null);
  const days = edited ?? new Set(plan.data?.dates ?? []);
  /** The days the server named as closed leave the calendar; the rest wait to be saved again. */
  const dropClosed = (error: unknown): void => {
    if (!(error instanceof ApiError) || error.code !== ErrorCodes.LEAVE_PLAN_DAY_CLOSED) return;
    const closed = new Set((error.details ?? []).map((detail) => detail.message));
    setEdited((now) => new Set([...(now ?? days)].filter((day) => !closed.has(day))));
  };

  return (
    <Dialog
      open
      onClose={save.isPending ? () => undefined : onClose}
      title={t('leave.plan.title')}
      description={t('leave.plan.subtitle')}
      size="xl"
      tall
      dismissOnOutsideClick={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={edited === null || days.size > Math.max(0, plan.data?.available ?? 0)}
            loading={save.isPending}
            onClick={() =>
              save.mutate(
                { dates: [...days].sort() },
                {
                  onSuccess: () => {
                    toast.success(t('leave.plan.saved'));
                    onClose();
                  },
                  onError: dropClosed,
                },
              )
            }
          >
            {t('leave.plan.save')}
          </Button>
        </>
      }
    >
      {plan.data !== undefined && work.data !== undefined ? (
        // Held while it saves: a day marked then would be on screen and in no proposal.
        <fieldset disabled={save.isPending} className="min-w-0">
          <Planner plan={plan.data} work={work.data} days={days} onChange={setEdited} />
        </fieldset>
      ) : failed !== null ? (
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      ) : (
        <LoadingState />
      )}
    </Dialog>
  );
};
