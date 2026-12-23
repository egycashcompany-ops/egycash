// «وقت نزول التشغيلة» in words (docs/12-planning/atm-crew-board.md §25): what the board says of its
// day, what a time being chosen would mean for it, and when a day is due — one way on the desk's
// board and on a crew member's own card. Pure: the clock is passed in.
import {
  MY_ATM_CREW_NIGHT_ENDS_HOUR,
  addDaysYmd,
  atmCrewReleaseAt,
  atmShiftCovers,
  cairoWallClockInstant,
  cairoYmd,
  type AtmCrewDayReleaseDto,
  type AtmCrewReleaseSetting,
  type Locale,
  type MyAtmCrewDayDto,
} from '@ecms/contracts';
import { formatDate } from '../../../shared/lib/format';
import { formatTime12 } from './settlement-dates';

type Translate = (key: string, params?: Record<string, string>) => string;

/**
 * `unset` — the branch chose no time; `waiting` — before it; `going` — its time came on a saved day,
 * and the minute's task takes it; `late` — its time came and the day is not saved; `out` — it went out.
 */
export type CrewReleaseState = 'unset' | 'waiting' | 'going' | 'late' | 'out';

export const crewReleaseState = (
  release: AtmCrewDayReleaseDto,
  saved: boolean,
  now: Date,
): CrewReleaseState => {
  if (release.releasedAt !== null) return 'out';
  if (release.dueAt === null) return 'unset';
  if (new Date(release.dueAt) > now) return 'waiting';
  return saved ? 'going' : 'late';
};

const cairoClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** A calendar day in words: «الخميس 24 ديسمبر». */
export const crewDayWords = (day: string, locale: Locale): string =>
  formatDate(`${day}T00:00:00.000Z`, locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

/** «اليوم», «غدًا», «أمس» — or null for any other day. */
export const crewNearDay = (day: string, today: string, t: Translate): string | null =>
  day === today
    ? t('atm.crew.release.day.today')
    : day === addDaysYmd(today, 1)
      ? t('atm.crew.release.day.tomorrow')
      : day === addDaysYmd(today, -1)
        ? t('atm.crew.release.day.yesterday')
        : null;

/** An instant as Cairo reads it: «اليوم 8:00 م», «الأربعاء 23 ديسمبر 8:00 م». */
export const crewWhenWords = (
  at: string | Date,
  now: Date,
  locale: Locale,
  t: Translate,
): string => {
  const instant = typeof at === 'string' ? new Date(at) : at;
  const day = cairoYmd(instant);
  return t('atm.crew.release.when', {
    day: crewNearDay(day, cairoYmd(now), t) ?? crewDayWords(day, locale),
    time: formatTime12(cairoClock.format(instant), locale),
  });
};

/**
 * The days of an answer that are still days on the clock that reads it: an app left open past midnight,
 * or without a signal, holds yesterday's answer. The server's own rule for the night just gone.
 */
export const myCrewDaysOn = (days: readonly MyAtmCrewDayDto[], now: Date): MyAtmCrewDayDto[] => {
  const today = cairoYmd(now);
  const nightOver = now >= cairoWallClockInstant(today, MY_ATM_CREW_NIGHT_ENDS_HOUR);
  return days.flatMap((day) => {
    if (day.date >= today) return [day];
    if (nightOver || day.date < addDaysYmd(today, -1)) return [];
    const rows = day.rows.filter((row) => atmShiftCovers(row.shift).includes('evening'));
    return rows.length === 0 ? [] : [{ ...day, rows }];
  });
};

/**
 * What a time being chosen would do, said before it is saved: to the day on the board; and to
 * tomorrow's, when that is another day whose own time would already be past — it goes at once too.
 */
export const crewReleasePreview = (
  chosen: AtmCrewReleaseSetting,
  board: { day: string; saved: boolean; release: AtmCrewDayReleaseDto },
  now: Date,
  locale: Locale,
  t: Translate,
): string[] => {
  const dueAt = atmCrewReleaseAt(chosen, board.day);
  if (dueAt === null) return [];
  const today = cairoYmd(now);
  const day = crewDayWords(board.day, locale);
  const own = (): string => {
    if (board.release.releasedAt !== null) return t('atm.crew.release.preview.out', { day });
    // The server's own rule: a branch's first time does not send the plan being worked today.
    if (board.release.time === null && board.day === today && board.saved) {
      return t('atm.crew.release.preview.today');
    }
    if (dueAt > now) {
      const when = crewWhenWords(dueAt, now, locale, t);
      return t('atm.crew.release.preview.waiting', { day, when });
    }
    return t(`atm.crew.release.preview.${board.saved ? 'now' : 'late'}`, { day });
  };
  const tomorrow = addDaysYmd(today, 1);
  const tomorrowAt = atmCrewReleaseAt(chosen, tomorrow);
  const tomorrowToo = board.day !== tomorrow && tomorrowAt !== null && tomorrowAt <= now;
  return [own(), ...(tomorrowToo ? [t('atm.crew.release.preview.tomorrowToo')] : [])];
};
