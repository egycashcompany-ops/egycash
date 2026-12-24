// The two standing crews of a branch, as they are chosen (docs/12-planning/atm-crew-board.md §26). The
// owner, 2026-12-24: «يبقى فى اتنين طقم ثابت مش واحد و برضو فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد
// او اتنين».
//
//   · `StandingTabs` — which of the two «الطاقم الثابت للصراف الآلي» shows, in the look of the ATM pages'
//     own tabs («القطاعات والخطوط»), or under a finger, of the cards' two;
//   · `StandingLoad` — «تحميل الطاقم الثابت» on the day's board, a press for each: no list to open first.
import { ATM_STANDING_ORDINALS, type AtmStandingOrdinal } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { Spinner } from '../../../../shared/ui/Spinner';
import { BoardIcon } from '../../../fleet/components/FuelCardBoard';
import { PLAN_ICON } from '../../../operations/components/crew-plan-icons';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

export const StandingTabs = ({
  ordinal,
  touch,
  onChange,
}: {
  ordinal: AtmStandingOrdinal;
  touch: boolean;
  onChange: (ordinal: AtmStandingOrdinal) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="tablist"
      aria-label={t('atm.standingCrew.title')}
      className={
        touch
          ? 'grid h-[3.25rem] min-w-[13.5rem] flex-1 grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-[3px] dark:border-slate-700 dark:bg-slate-900'
          : 'inline-flex max-w-full flex-wrap rounded-lg border border-slate-200 p-0.5 dark:border-slate-700'
      }
    >
      {ATM_STANDING_ORDINALS.map((one) => {
        const on = one === ordinal;
        return (
          <button
            key={one}
            type="button"
            role="tab"
            aria-selected={on}
            data-standing-tab={one}
            onClick={() => {
              if (!on) onChange(one);
            }}
            className={cn(
              FOCUS,
              touch
                ? 'rounded-lg px-2 text-[15px] font-bold'
                : 'rounded-md px-3 py-1 text-xs font-medium',
              on
                ? 'bg-brand-600 text-white'
                : touch
                  ? 'text-slate-600 active:bg-slate-100 dark:text-slate-300 dark:active:bg-slate-800'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400',
            )}
          >
            {t(`atm.standingCrew.tab.${one}`)}
          </button>
        );
      })}
    </div>
  );
};

export const StandingLoad = ({
  touch,
  disabled,
  busy,
  wordClass,
  onLoad,
}: {
  touch: boolean;
  disabled: boolean;
  /** A load is on its way: both wait for it. */
  busy: boolean;
  /** The widths at which the table's toolbar has no room for the words. */
  wordClass?: string;
  onLoad: (ordinal: AtmStandingOrdinal) => void;
}): JSX.Element => {
  const t = useT();
  const act = t('atm.crew.standing.load.act');
  const icon = touch ? 'h-5 w-5 shrink-0' : 'h-3.5 w-3.5 shrink-0';
  return (
    <span
      role="group"
      aria-label={act}
      aria-busy={busy}
      data-standing-load="true"
      title={`${act} — ${t('atm.crew.standing.load.hint')}`}
      className={
        touch
          ? 'order-last flex min-h-12 basis-full items-center gap-2 rounded-xl border border-slate-200 bg-white py-0.5 pe-0.5 ps-3 text-[15px] font-bold text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-brand-200 [@container(min-width:38rem)]:order-none [@container(min-width:38rem)]:basis-auto'
          : 'inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-brand-500/50 bg-brand-500/15 pe-[3px] ps-2 text-xs font-bold text-brand-700 dark:text-brand-200'
      }
    >
      {busy ? <Spinner className={icon} /> : <BoardIcon d={PLAN_ICON.layers} className={icon} />}
      <span className={cn(touch && 'min-w-0 flex-1 leading-5', wordClass)}>{act}</span>
      {ATM_STANDING_ORDINALS.map((ordinal) => (
        <button
          key={ordinal}
          type="button"
          data-standing-load-ordinal={ordinal}
          disabled={disabled}
          aria-label={t('atm.crew.standing.load.one', {
            which: t(`atm.standingCrew.ordinal.${ordinal}`),
          })}
          onClick={() => onLoad(ordinal)}
          className={cn(
            FOCUS,
            'font-black transition disabled:cursor-not-allowed disabled:opacity-50',
            touch
              ? 'min-h-11 min-w-[4.25rem] rounded-[10px] bg-brand-50 px-3 text-brand-800 active:bg-brand-100 dark:bg-brand-500/20 dark:text-brand-50 dark:active:bg-brand-500/30'
              : 'h-[26px] rounded-md bg-white/80 px-2 hover:bg-white active:scale-95 dark:bg-slate-900/60 dark:hover:bg-slate-900',
          )}
        >
          {t(`atm.standingCrew.ordinal.${ordinal}`)}
        </button>
      ))}
    </span>
  );
};
