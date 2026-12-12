// «تظهر النهارده» (the owner, 2026-12-09): nothing is opened or moved onto a work day (06:00 Cairo
// to 06:00) that has passed — it would be born hidden. These pin the floor the open forms and the
// edit dialogs put on what is typed, before anything is sent.
import { describe, expect, it } from 'vitest';
import {
  changedOpenTime,
  editOpenTimeMin,
  forceDateMin,
  forceDateToSend,
  isPastForceDate,
  isPastOpenTime,
  isPastOpenTimeMove,
  openTimeMin,
  toLocalInputValue,
} from './open-time-input';

// 10:00 Cairo on 9 December 2026 (UTC+2), then 02:00 and 06:00 on the 10th.
const NOW = new Date('2026-12-09T08:00:00.000Z');
const TWO_AM = new Date('2026-12-10T00:00:00.000Z');
const SIX_AM = new Date('2026-12-10T04:00:00.000Z');

describe('the force date', () => {
  it('may not come before the current work day — today, or a day ahead, opens', () => {
    expect(forceDateMin(NOW)).toBe('2026-12-09');
    expect(isPastForceDate('2026-12-08', NOW)).toBe(true);
    expect(isPastForceDate('2026-12-09', NOW)).toBe(false);
    expect(isPastForceDate('2026-12-10', NOW)).toBe(false);
    // An empty box opens now.
    expect(isPastForceDate('', NOW)).toBe(false);
  });

  it('keeps yesterday’s date open through the night, until 06:00', () => {
    // At 02:00 on the 10th the 9th's work day is still running: its 06:00 is on today's board.
    expect(forceDateMin(TWO_AM)).toBe('2026-12-09');
    expect(isPastForceDate('2026-12-09', TWO_AM)).toBe(false);
    expect(forceDateMin(SIX_AM)).toBe('2026-12-10');
    expect(isPastForceDate('2026-12-09', SIX_AM)).toBe(true);
  });
});

describe('the force date the open form sends', () => {
  it('sends none — now — until the reader picks a date, or once they clear the box', () => {
    // The untouched box SHOWS the current work day (`forceDateMin`), which opens now.
    expect(forceDateToSend(null)).toBeNull();
    expect(forceDateToSend('')).toBeNull();
    expect(forceDateToSend('2026-12-10')).toBe('2026-12-10');
  });
});

describe('a typed open time', () => {
  // The box reads its value on the browser's clock; the cases are written on that same clock.
  const box = (iso: string): string => toLocalInputValue(iso);

  it('may not fall in a work day that has passed — 05:59 on the 9th is the 8th’s', () => {
    expect(isPastOpenTime(box('2026-12-09T03:59:00.000Z'), NOW)).toBe(true);
    expect(isPastOpenTime(box('2026-12-09T04:00:00.000Z'), NOW)).toBe(false);
    expect(isPastOpenTime(box('2026-12-12T09:30:00.000Z'), NOW)).toBe(false);
    // An empty box opens now.
    expect(isPastOpenTime('', NOW)).toBe(false);
  });

  it('keeps 20:00 yesterday open at 02:00, and refuses it at 06:00', () => {
    const evening = box('2026-12-09T18:00:00.000Z');
    expect(isPastOpenTime(evening, TWO_AM)).toBe(false);
    expect(isPastOpenTime(evening, SIX_AM)).toBe(true);
  });

  it('puts the box’s min at the current work day’s 06:00, on the box’s clock', () => {
    expect(openTimeMin(NOW)).toBe(box('2026-12-09T04:00:00.000Z'));
    expect(openTimeMin(TWO_AM)).toBe(box('2026-12-09T04:00:00.000Z'));
    expect(openTimeMin(SIX_AM)).toBe(box('2026-12-10T04:00:00.000Z'));
    // The min itself is not past: the work day's first minute opens.
    expect(isPastOpenTime(openTimeMin(NOW), NOW)).toBe(false);
  });
});

describe('the edit dialogs’ open time', () => {
  const box = (iso: string): string => toLocalInputValue(iso);
  // Opened by the system at 20:00:17 on the 9th: the box shows 20:00.
  const own = box('2026-12-09T18:00:17.250Z');

  it('refuses only a MOVE onto a past work day — the row’s own time left as it is is none', () => {
    // At 06:00 on the 10th the 9th's work day has passed; the dialog was opened before it.
    expect(isPastOpenTimeMove(own, own, SIX_AM)).toBe(false);
    expect(isPastOpenTimeMove(box('2026-12-09T19:00:00.000Z'), own, SIX_AM)).toBe(true);
    expect(isPastOpenTimeMove(box('2026-12-10T04:00:00.000Z'), own, SIX_AM)).toBe(false);
    // Before 06:00 nothing of the 9th is past, moved or not.
    expect(isPastOpenTimeMove(box('2026-12-09T19:00:00.000Z'), own, TWO_AM)).toBe(false);
    // A checked set's box starts empty: any time typed in it is a move.
    expect(isPastOpenTimeMove(box('2026-12-09T19:00:00.000Z'), '', SIX_AM)).toBe(true);
    expect(isPastOpenTimeMove('', '', SIX_AM)).toBe(false);
  });

  it('sends the open time only when the reader changed it — never the untouched box', () => {
    // The box holds no seconds: sent back, 20:00:17 came back as 20:00 — read by the server as a
    // move, which kept a new leader from being written under «الوردية».
    expect(changedOpenTime(own, own)).toEqual({});
    expect(changedOpenTime('', own)).toEqual({});
    const moved = box('2026-12-09T19:00:00.000Z');
    expect(changedOpenTime(moved, own)).toEqual({ openedAt: '2026-12-09T19:00:00.000Z' });
    // The same minute typed again is no change either.
    expect(changedOpenTime(box('2026-12-09T18:00:00.000Z'), own)).toEqual({});
  });

  it('puts the min at the work day’s 06:00 — down to the row’s own time when that is earlier', () => {
    expect(editOpenTimeMin(own, TWO_AM)).toBe(openTimeMin(TWO_AM));
    expect(editOpenTimeMin(own, SIX_AM)).toBe(own);
    expect(editOpenTimeMin('', SIX_AM)).toBe(openTimeMin(SIX_AM));
    expect(editOpenTimeMin(box('2026-12-10T08:00:00.000Z'), SIX_AM)).toBe(openTimeMin(SIX_AM));
  });
});
