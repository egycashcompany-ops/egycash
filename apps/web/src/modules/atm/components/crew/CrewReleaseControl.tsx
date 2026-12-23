// «وقت نزول التشغيلة» on the ATM crew board (docs/12-planning/atm-crew-board.md §25).
//
// THE OWNER, 2026-12-23: «يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة تروح فيه للقادة
// والاخصائيين … والوقت دا بختاره مره واحده واقدر اعدل عليه بس ادام اخترت يفضل موجود». One button, over
// the table and over the cards: it reads what the day's going out stands at, and opens the window that
// sets the branch's time. A viewer reads the same words, on no button.
import { useId, useRef, useState } from 'react';
import { type AtmCrewDayReleaseDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { BoardIcon } from '../../../fleet/components/FuelCardBoard';
import { DesignCancel, DesignDialog, DesignSave } from '../../../fleet/components/DesignDialog';
import { PLAN_ICON } from '../../../operations/components/crew-plan-icons';
import { SHIPMENT_PATH } from '../../../operations/components/shipment-icons';
import { useFocusTrap } from '../../../operations/components/use-focus-trap';
import { useSetAtmCrewRelease } from '../../api/crew-queries';
import {
  crewReleasePreview,
  crewReleaseState,
  crewWhenWords,
  type CrewReleaseState,
} from '../../lib/crew-release';
import { useNowTick } from '../LiveTimer';

const TONE: Record<CrewReleaseState, string> = {
  unset:
    'border-slate-200 bg-white text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-brand-200',
  waiting:
    'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-100',
  going:
    'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-100',
  late: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-100',
  out: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-100',
};
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
const FIELD =
  'h-12 rounded-xl border border-slate-300 bg-white px-3 text-[17px] font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:[color-scheme:dark]';

export interface CrewReleaseBoard {
  branchId: string;
  branchName: string;
  /** 'YYYY-MM-DD' — the day on the screen. */
  day: string;
  /** The day was saved at least once. */
  saved: boolean;
  release: AtmCrewDayReleaseDto;
}

export const CrewReleaseControl = ({
  board,
  canSet,
  touch,
  locale,
}: {
  board: CrewReleaseBoard;
  /** The branch's own plan rule: who plans it says when it goes out. */
  canSet: boolean;
  touch: boolean;
  locale: Locale;
}): JSX.Element | null => {
  const t = useT();
  const now = useNowTick(20_000);
  const [open, setOpen] = useState(false);
  const state = crewReleaseState(board.release, board.saved, now);
  const at = state === 'out' ? board.release.releasedAt : board.release.dueAt;
  const words = t(`atm.crew.release.state.${state}`, {
    when: at === null ? '' : crewWhenWords(at, now, locale, t),
  });
  const inside = (
    <>
      <BoardIcon
        d={state === 'out' ? SHIPMENT_PATH.check : PLAN_ICON.clock}
        className={touch ? 'h-5 w-5 shrink-0' : 'h-3.5 w-3.5 shrink-0'}
      />
      <span className="min-w-0">{words}</span>
    </>
  );
  const look = cn(
    'inline-flex items-center border font-black',
    touch
      ? 'min-h-12 w-full justify-center gap-2 rounded-xl px-4 py-2 text-center text-[15px] leading-5'
      : 'gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs',
    TONE[state],
  );
  if (!canSet) {
    return state === 'unset' ? null : (
      <span data-crew-release={state} className={look}>
        {inside}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        data-crew-release={state}
        aria-haspopup="dialog"
        title={touch ? undefined : `${words} — ${t('atm.crew.release.hint')}`}
        onClick={() => setOpen(true)}
        className={cn(
          look,
          FOCUS,
          'transition-colors hover:brightness-95 dark:hover:brightness-125',
        )}
      >
        {inside}
      </button>
      {open && (
        <ReleaseWindow board={board} now={now} locale={locale} onClose={() => setOpen(false)} />
      )}
    </>
  );
};

const ReleaseWindow = ({
  board,
  now,
  locale,
  onClose,
}: {
  board: CrewReleaseBoard;
  now: Date;
  locale: Locale;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const timeId = useId();
  const dayName = useId();
  const { release } = board;
  const [time, setTime] = useState(release.time ?? '');
  const [dayBefore, setDayBefore] = useState(release.dayBefore);
  const save = useSetAtmCrewRelease();
  const chosen = { time: time === '' ? null : time, dayBefore };
  const send = (setting: typeof chosen): void => {
    save.mutate(
      { branchId: board.branchId, ...setting },
      {
        onSuccess: () => {
          toast.success(
            t(setting.time === null ? 'atm.crew.release.stopped' : 'atm.crew.release.saved'),
          );
          onClose();
        },
      },
    );
  };
  const preview = crewReleasePreview(chosen, board, now, locale, t);
  const inside = useRef<HTMLDivElement>(null);
  const timeBox = useRef<HTMLInputElement>(null);
  useFocusTrap(inside, () => timeBox.current);
  return (
    <DesignDialog
      open
      onClose={onClose}
      title={t('atm.crew.release.title')}
      subtitle={board.branchName}
      icon={PLAN_ICON.clock}
      width="lg"
      panelProps={{ 'data-crew-release-window': 'true' }}
      footer={
        <>
          <DesignSave
            onClick={() => send(chosen)}
            busy={save.isPending}
            {...(time === '' ? { why: t('atm.crew.release.timeFirst') } : {})}
          />
          <DesignCancel onClick={onClose} />
        </>
      }
    >
      <div
        ref={inside}
        className="grid gap-4 text-[15px] font-semibold leading-7 text-slate-700 dark:text-slate-200"
      >
        <p>{t('atm.crew.release.about')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={timeId} className="font-bold text-slate-900 dark:text-white">
            {t('atm.crew.release.time')}
          </label>
          <input
            ref={timeBox}
            id={timeId}
            type="time"
            dir="ltr"
            data-crew-release-time="true"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className={cn(FIELD, FOCUS)}
          />
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 font-bold text-slate-900 dark:text-white">
            {t('atm.crew.release.which')}
          </legend>
          {([true, false] as const).map((before) => (
            <label
              key={String(before)}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 font-bold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500',
                before === dayBefore
                  ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/20 dark:text-brand-50'
                  : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
              )}
            >
              <input
                type="radio"
                name={dayName}
                data-crew-release-day={before ? 'before' : 'same'}
                checked={before === dayBefore}
                onChange={() => setDayBefore(before)}
                className="h-4 w-4 shrink-0 accent-brand-600"
              />
              {t(before ? 'atm.crew.release.dayBefore' : 'atm.crew.release.sameDay')}
            </label>
          ))}
        </fieldset>
        {preview.length > 0 && (
          <div
            role="status"
            data-crew-release-preview="true"
            className="grid gap-1 rounded-xl bg-sky-50 px-3.5 py-2.5 font-bold text-sky-900 dark:bg-sky-400/10 dark:text-sky-100"
          >
            {preview.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        <p className="text-[14px] leading-6 text-slate-600 dark:text-slate-300">
          {t('atm.crew.release.onlySaved')}
        </p>
        {release.time !== null && (
          <button
            type="button"
            data-crew-release-stop="true"
            disabled={save.isPending}
            onClick={() => send({ time: null, dayBefore })}
            className={cn(
              'min-h-11 justify-self-start rounded-xl px-3 font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60 dark:text-rose-300 dark:hover:bg-rose-500/10',
              FOCUS,
            )}
          >
            {t('atm.crew.release.stop')}
          </button>
        )}
      </div>
    </DesignDialog>
  );
};
