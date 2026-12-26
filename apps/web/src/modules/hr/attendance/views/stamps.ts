// What a day has to say for itself, in a word or two: on a card as a stamp, on a row as its state.
import { clock, shortDuration } from './view-format';
import { useViewLabels } from './view-labels';
import type { ViewLabels } from './view-labels';
import type { SheetRow, TimeSpan, ViewStatus } from './view-types';

export interface Stamp {
  text: string;
  /** On a card, where there is room for less. */
  short?: string;
  tone: 'warn' | 'bad' | 'calm';
  /** Beside the time it is about, so it never covers one; across the card when there is none. */
  at?: 'in' | 'out';
}

/** A day's state in a word. Once it is over, whoever never checked out was present all the same. */
export const stateWord = (
  state: ViewStatus,
  { t, status }: Pick<ViewLabels, 't' | 'status'>,
  live: boolean,
): string => {
  if (state === 'incomplete') {
    return live ? status(state) : `${status('present')} · ${t('noCheckOut')}`;
  }
  return state === 'checkedOutOnly' ? t('noCheckIn') : status(state);
};

/** «تأخير 0:20», and that the shift was completed when it was. */
export const lateWord = (
  day: { lateMinutes: number | null; completedShift: boolean },
  { t }: Pick<ViewLabels, 't'>,
): string =>
  t(day.completedShift ? 'lateDoneBy' : 'lateBy', { time: shortDuration(day.lateMinutes ?? 0) });

/** For somebody late who completed the shift: when they left, and when they were due to. */
export const shiftDone = (
  day: {
    lateMinutes: number | null;
    completedShift: boolean;
    outAt: number | null;
    expected: TimeSpan | null;
  },
  { t }: Pick<ViewLabels, 't'>,
): string | null =>
  (day.lateMinutes ?? 0) > 0 && day.completedShift && day.outAt !== null && day.expected !== null
    ? t('shiftDone', { time: clock(day.outAt), due: clock(day.expected.end) })
    : null;

/** What is stamped on somebody; nothing on a day that went as it should. */
export const useStamps = (live: boolean): ((r: SheetRow) => Stamp[]) => {
  const { t, status } = useViewLabels();
  return (r) => {
    const early: Stamp = {
      text: t('earlyBy', { time: shortDuration(r.earlyLeaveMinutes ?? 0) }),
      tone: 'warn',
      at: 'out',
    };
    const noCheckOut: Stamp = { text: t('noCheckOut'), tone: 'warn', at: 'out' };
    switch (r.bucket ?? 'onTime') {
      case 'onTime':
        if (r.status === 'mission') return [{ text: status(r.status), tone: 'calm' }];
        return r.status === 'incomplete' && !live ? [noCheckOut] : [];
      case 'late':
      case 'lateDone':
        return [
          {
            text: lateWord(r, { t }),
            short: t('lateBy', { time: shortDuration(r.lateMinutes ?? 0) }),
            tone: 'warn',
            at: 'in',
          },
          ...(r.status === 'lateAndEarly' ? [early] : []),
          ...(r.status === 'incomplete' && !live ? [noCheckOut] : []),
        ];
      case 'earlyLeaveCol':
        return [early];
      case 'noCheckIn':
        return [{ text: t('noCheckIn'), tone: 'warn', at: 'in' }];
      case 'absent':
        return [{ text: status(r.status), tone: 'bad' }];
      default:
        return [{ text: status(r.status), tone: 'calm' }];
    }
  };
};

/** How somebody's day stands, in one line: that they were there first, then what is missing from it. */
export const useDayState = (live: boolean): ((r: SheetRow) => string) => {
  const { t, status } = useViewLabels();
  const stamps = useStamps(live);
  return (r) => {
    const bucket = r.bucket ?? 'onTime';
    const there =
      bucket === 'onTime' && r.status !== 'mission'
        ? [r.expected === null ? status('present') : t('onTime')]
        : [];
    return [...there, ...stamps(r).map((stamp) => stamp.text)].join(' · ');
  };
};
