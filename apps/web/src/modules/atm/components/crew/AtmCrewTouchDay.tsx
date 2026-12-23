// The day on the ATM crew board's phone and tablet view (docs/12-planning/atm-crew-board.md §23): the
// day before, the day — a tap opens the phone's own calendar — and the day after; and what the board
// says of a day, written out where the table keeps it in a mark's tip.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { formatDate, formatNumber } from '../../../../shared/lib/format';
import { ChevronEndIcon, ChevronStartIcon } from '../../../../shared/ui/icons';
import { DateBox } from '../../../fleet/components/DateBox';
import { shiftDay } from '../../../fleet/lib/roster-board';
import { dayText } from '../../../operations/components/SecuredDistributionParts';
import { TouchNote } from './AtmCrewTouch';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

export const TouchDay = ({
  day,
  locale,
  onChange,
}: {
  /** `YYYY-MM-DD`, or '' before the board has answered. */
  day: string;
  locale: Locale;
  onChange: (day: string) => void;
}): JSX.Element => {
  const t = useT();
  const label = t('operations.crewPlan.day');
  const words = (options: Intl.DateTimeFormatOptions): string =>
    day === '' ? '…' : formatDate(`${day}T00:00:00.000Z`, locale, { ...options, timeZone: 'UTC' });
  const step = (by: -1 | 1): JSX.Element => (
    <button
      type="button"
      aria-label={t(by === -1 ? 'atm.crew.touch.prevDay' : 'atm.crew.touch.nextDay')}
      data-touch-day-step={String(by)}
      disabled={day === ''}
      onClick={() => onChange(shiftDay(day, by))}
      className={cn(
        'flex h-full w-11 shrink-0 items-center justify-center rounded-xl text-brand-700 active:bg-brand-50 dark:text-brand-200 dark:active:bg-brand-500/15',
        FOCUS,
      )}
    >
      {by === -1 ? (
        <ChevronStartIcon className="h-5 w-5 rtl:-scale-x-100" />
      ) : (
        <ChevronEndIcon className="h-5 w-5 rtl:-scale-x-100" />
      )}
    </button>
  );
  return (
    <div
      data-touch-day={day}
      className="flex h-[3.25rem] shrink-0 items-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
    >
      {step(-1)}
      {/* The calendar is the whole box, laid over the words: a finger's tap is the phone's own date
          box, a mouse's click `DateBox`'s button, which opens the same calendar. */}
      <DateBox
        label={label}
        className="flex h-full min-w-[4.5rem] flex-col items-center justify-center rounded-lg text-center leading-5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500 [&>button]:w-full [&>button]:opacity-0 [@media(pointer:coarse)]:[&>button]:hidden"
      >
        <input
          type="date"
          aria-label={label}
          value={day}
          onChange={(event) => {
            if (event.target.value !== '') onChange(event.target.value);
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <span className="text-[13px] font-semibold text-slate-600 dark:text-slate-300">
          {words({ weekday: 'long' })}
        </span>
        <span className="text-[14.5px] font-bold text-slate-900 dark:text-white">
          {words({ day: 'numeric', month: 'long' })}
        </span>
      </DateBox>
      {step(1)}
    </div>
  );
};

/** «الطاقم الثابت» shown on a day never saved: why, and what was not carried, one line each. */
export const TouchStandingNote = ({
  hint,
  leftOff,
  locale,
}: {
  hint: string;
  leftOff: readonly string[];
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  return (
    <TouchNote tone="standing">
      {hint}
      {leftOff.length > 0 && (
        <details data-standing-left-off={String(leftOff.length)}>
          <summary className={cn('flex min-h-11 cursor-pointer items-center font-bold', FOCUS)}>
            {t('atm.crew.standing.leftOff', { count: formatNumber(leftOff.length, locale) })}
          </summary>
          <p className="font-bold">{t('atm.crew.standing.leftOffTitle')}</p>
          <ul className="list-disc ps-5">
            {leftOff.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </TouchNote>
  );
};

/** A past day, as it was saved: nothing to plan, and the way back to today. */
export const TouchRecordNote = ({
  day,
  lost,
  locale,
}: {
  day: string;
  /** Changes the day's end left unsaved. */
  lost: number;
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  return (
    <>
      <TouchNote tone="record">
        <span data-crew-record={day}>
          {t('operations.crewPlan.record.title', { day: dayText(`${day}T00:00:00.000Z`) })}
        </span>
      </TouchNote>
      {lost > 0 && (
        <TouchNote tone="warn">
          <span data-crew-record-lost={String(lost)}>
            {t('operations.crewPlan.record.unsaved', { count: formatNumber(lost, locale) })}
          </span>
        </TouchNote>
      )}
    </>
  );
};
