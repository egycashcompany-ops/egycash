// Which day an open board shows — by the WORK day of the open time, 06:00 Cairo to 06:00 the next
// morning (the owner, 2026-12-09: the end of the night shift, not midnight). Today by default, then
// tomorrow and everything ahead; a row whose work day has passed is on no view at all — «مش عايز
// "أيام سابقة لم تُغلق" … متظهرش خلاص» — and an old `?day=earlier` link reads as today.
import { describe, expect, it } from 'vitest';
import { isPastAtmWorkDay } from '@ecms/contracts';
import {
  BOARD_DAY_VIEWS,
  dayViewCounts,
  dayViewRange,
  isInDayView,
  readBoardDayView,
  rowsInDayView,
  shownOnBoard,
} from './board-day';

// 10:00 Cairo on 9 December 2026 (UTC+2 in winter).
const NOW = new Date('2026-12-09T08:00:00.000Z');
// The night that follows: 02:00 Cairo on the 10th, the last instant before 06:00, and 06:00.
const TWO_AM = new Date('2026-12-10T00:00:00.000Z');
const LAST_INSTANT = new Date('2026-12-10T03:59:59.999Z');
const SIX_AM = new Date('2026-12-10T04:00:00.000Z');
const at = (iso: string) => ({ openedAt: iso });

describe('readBoardDayView', () => {
  it('reads the three views, and anything else as today — an old ?day=earlier link included', () => {
    expect(BOARD_DAY_VIEWS).toEqual(['today', 'tomorrow', 'upcoming']);
    expect(readBoardDayView('tomorrow')).toBe('tomorrow');
    expect(readBoardDayView('upcoming')).toBe('upcoming');
    expect(readBoardDayView('earlier')).toBe('today');
    expect(readBoardDayView(null)).toBe('today');
    expect(readBoardDayView('yesterday')).toBe('today');
  });
});

describe('the 06:00 rollover', () => {
  // 20:00 Cairo on the 9th: the evening shift's replenishment, still open in the night.
  const evening = '2026-12-09T18:00:00.000Z';

  it('keeps a row opened at 20:00 on today’s board through the night, until 06:00', () => {
    for (const now of [TWO_AM, LAST_INSTANT]) {
      expect(isInDayView(evening, 'today', now)).toBe(true);
      expect(dayViewCounts([at(evening)], now)).toEqual({ today: 1, tomorrow: 0, upcoming: 0 });
      expect(shownOnBoard([at(evening)], now)).toEqual([at(evening)]);
    }
  });

  it('shows it on no view from 06:00 — hidden, counted nowhere', () => {
    for (const view of BOARD_DAY_VIEWS) expect(isInDayView(evening, view, SIX_AM)).toBe(false);
    expect(dayViewCounts([at(evening)], SIX_AM)).toEqual({ today: 0, tomorrow: 0, upcoming: 0 });
    expect(shownOnBoard([at(evening)], SIX_AM)).toEqual([]);
  });

  it('puts an open time before 06:00 on the work day that began the morning before', () => {
    // 05:00 Cairo on the 10th is still the 9th's work day…
    expect(isInDayView('2026-12-10T03:00:00.000Z', 'today', NOW)).toBe(true);
    expect(isInDayView('2026-12-10T03:00:00.000Z', 'tomorrow', NOW)).toBe(false);
    // …and 06:00 on the 10th — where a force date for the 10th opens — is tomorrow's first instant.
    expect(isInDayView('2026-12-10T04:00:00.000Z', 'tomorrow', NOW)).toBe(true);
    expect(isInDayView('2026-12-10T04:00:00.000Z', 'today', NOW)).toBe(false);
  });

  it('turns at 06:00 on the Cairo clock in summer too — 03:00Z in July', () => {
    const fiveFiftyNine = '2026-07-15T02:59:00.000Z';
    expect(isInDayView(fiveFiftyNine, 'today', new Date('2026-07-15T02:59:30.000Z'))).toBe(true);
    const summerSix = new Date('2026-07-15T03:00:00.000Z');
    expect(shownOnBoard([at(fiveFiftyNine)], summerSix)).toEqual([]);
    expect(isInDayView('2026-07-15T03:00:00.000Z', 'today', summerSix)).toBe(true);
  });
});

describe('isInDayView', () => {
  it('tomorrow is one work day, upcoming every work day after today; a past one is in none', () => {
    const tomorrow = '2026-12-10T04:00:00.000Z';
    const nextWeek = '2026-12-16T04:00:00.000Z';
    const lastWeek = '2026-12-02T08:00:00.000Z';
    expect(isInDayView(tomorrow, 'tomorrow', NOW)).toBe(true);
    expect(isInDayView(tomorrow, 'upcoming', NOW)).toBe(true);
    expect(isInDayView(nextWeek, 'tomorrow', NOW)).toBe(false);
    expect(isInDayView(nextWeek, 'upcoming', NOW)).toBe(true);
    for (const view of BOARD_DAY_VIEWS) expect(isInDayView(lastWeek, view, NOW)).toBe(false);
  });
});

describe('the views over one board', () => {
  const rows = [
    at('2026-12-09T08:00:00.000Z'), // today, 10:00
    at('2026-12-09T18:00:00.000Z'), // today, 20:00
    at('2026-12-10T04:00:00.000Z'), // tomorrow, 06:00
    at('2026-12-14T04:00:00.000Z'), // the 14th
    at('2026-12-07T08:00:00.000Z'), // a work day that has passed
    at('2026-12-09T03:59:00.000Z'), // 05:59 on the 9th — the 8th's work day, passed
  ];

  it('shows only the rows whose work day has not passed — the contract’s own rule, exactly', () => {
    expect(shownOnBoard(rows, NOW)).toEqual(rows.slice(0, 4));
    expect(shownOnBoard(rows, SIX_AM)).toEqual(rows.slice(2, 4));
    for (const now of [NOW, TWO_AM, LAST_INSTANT, SIX_AM, new Date('2026-12-09T04:00:00.000Z')]) {
      expect(shownOnBoard(rows, now)).toEqual(
        rows.filter((row) => !isPastAtmWorkDay(new Date(row.openedAt), now)),
      );
    }
  });

  it('counts each view, tomorrow inside upcoming, a past work day nowhere', () => {
    expect(dayViewCounts(rows, NOW)).toEqual({ today: 2, tomorrow: 1, upcoming: 2 });
    // At 06:00 on the 10th the 10th is today, the 14th ahead; the 9th's rows are gone.
    expect(dayViewCounts(rows, SIX_AM)).toEqual({ today: 1, tomorrow: 0, upcoming: 1 });
  });

  it('keeps the board’s own order inside a view', () => {
    expect(rowsInDayView(rows, 'today', NOW)).toEqual([rows[0], rows[1]]);
    expect(rowsInDayView(rows, 'upcoming', NOW)).toEqual([rows[2], rows[3]]);
  });

  it('names the work day — or the work days the rows span — a statement is «عن»', () => {
    expect(dayViewRange('today', rows, NOW)).toEqual({ from: '2026-12-09', to: '2026-12-09' });
    // At 02:00 on the 10th the statement is still about the 9th.
    expect(dayViewRange('today', rows, TWO_AM)).toEqual({ from: '2026-12-09', to: '2026-12-09' });
    expect(dayViewRange('tomorrow', [], NOW)).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(dayViewRange('upcoming', rowsInDayView(rows, 'upcoming', NOW), NOW)).toEqual({
      from: '2026-12-10',
      to: '2026-12-14',
    });
    expect(dayViewRange('upcoming', [], NOW)).toEqual({ from: '2026-12-10', to: '2026-12-10' });
  });

  it('reads a row’s open time as it is now, not as it was first read', () => {
    const row = at('2026-12-07T08:00:00.000Z');
    expect(shownOnBoard([row], NOW)).toEqual([]);
    row.openedAt = '2026-12-09T08:00:00.000Z';
    expect(shownOnBoard([row], NOW)).toEqual([row]);
    expect(dayViewCounts([row], NOW).today).toBe(1);
  });
});
