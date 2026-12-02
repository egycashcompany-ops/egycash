import { describe, expect, it } from 'vitest';
import { cairoDateString, cairoDayRange, cairoShiftWindow, cairoWallClockUtc } from './cairo-time';

// Egypt is UTC+2 in winter and UTC+3 under DST (re-adopted 2023; last Friday of April → last
// Thursday of October). The fixtures below pin one date on each side.

describe('cairoWallClockUtc', () => {
  it('resolves 06:00 Cairo to 04:00 UTC in winter', () => {
    expect(cairoWallClockUtc('2026-01-15', 6).toISOString()).toBe('2026-01-15T04:00:00.000Z');
  });

  it('resolves 06:00 Cairo to 03:00 UTC under DST', () => {
    expect(cairoWallClockUtc('2026-07-15', 6).toISOString()).toBe('2026-07-15T03:00:00.000Z');
  });
});

describe('cairoDateString / cairoDayRange', () => {
  it('names the Cairo day, not the UTC day, near midnight', () => {
    // 23:30 UTC on the 14th is 01:30 Cairo on the 15th (winter, UTC+2).
    expect(cairoDateString(new Date('2026-01-14T23:30:00.000Z'))).toBe('2026-01-15');
  });

  it('spans exactly one Cairo day', () => {
    const { start, end } = cairoDayRange('2026-01-15');
    expect(start.toISOString()).toBe('2026-01-14T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-01-15T22:00:00.000Z');
  });
});

describe('cairoShiftWindow — the leader-cascade selector (contad_app.js:854-868)', () => {
  it('an open time inside 06:00–16:00 selects the day-shift window of its day', () => {
    const openedAt = new Date('2026-01-15T08:00:00.000Z'); // 10:00 Cairo
    const { start, end } = cairoShiftWindow(openedAt);
    expect(start.toISOString()).toBe('2026-01-15T04:00:00.000Z'); // 06:00 Cairo
    expect(end.toISOString()).toBe('2026-01-15T14:00:00.000Z'); // 16:00 Cairo
  });

  it('an open time after 16:00 selects 16:00 that day → 06:00 the next', () => {
    const openedAt = new Date('2026-01-15T16:30:00.000Z'); // 18:30 Cairo
    const { start, end } = cairoShiftWindow(openedAt);
    expect(start.toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(end.toISOString()).toBe('2026-01-16T04:00:00.000Z');
  });

  it('an open time before 06:00 selects the night shift that began at 16:00 the DAY BEFORE', () => {
    // 03:00 Cairo on the 15th belongs to the shift that started at 16:00 on the 14th. The legacy
    // built this window from the open time's own date (contad_app.js:815-817) and so selected
    // 16:00 on the 15th → 06:00 on the 16th — a window that does not contain the open time, and
    // in practice contained nothing: the cascade wrote the leader onto no row at all. The port
    // kept that verbatim and this spec pinned it; both were wrong. See cairo-time.ts.
    const openedAt = new Date('2026-01-15T01:00:00.000Z'); // 03:00 Cairo
    const { start, end } = cairoShiftWindow(openedAt);
    expect(start.toISOString()).toBe('2026-01-14T14:00:00.000Z'); // 16:00 Cairo, the 14th
    expect(end.toISOString()).toBe('2026-01-15T04:00:00.000Z'); // 06:00 Cairo, the 15th
  });

  it('contains its own open time at every hour of the day, winter and summer', () => {
    // The invariant the cascade rests on: `AtmMaintenanceService.update` writes the edited row's
    // leader through the cascade and nowhere else, so a window that excludes the time it was
    // computed from is a leader edit that silently does nothing. For six hours a day it did.
    // Both DST sides, because the window's ends are resolved per date.
    for (const day of ['2026-01-15', '2026-07-15']) {
      for (let hour = 0; hour < 24; hour += 1) {
        const openedAt = new Date(`${day}T${String(hour).padStart(2, '0')}:30:00.000Z`);
        const { start, end } = cairoShiftWindow(openedAt);
        const label = openedAt.toISOString();
        expect(openedAt.getTime(), label).toBeGreaterThanOrEqual(start.getTime());
        expect(openedAt.getTime(), label).toBeLessThan(end.getTime());
        // And it is one shift long — ten hours of day, fourteen of night.
        const hours = (end.getTime() - start.getTime()) / 3_600_000;
        expect([10, 14], label).toContain(hours);
      }
    }
  });
});
