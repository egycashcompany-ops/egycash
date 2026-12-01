// The ATM domain's business clock is Africa/Cairo — every legacy time rule is written against
// the Cairo wall clock (the day boundary the "today" grouping uses, the 06:00 force-date opening,
// the 06:00/16:00 shift windows the leader cascade selects by). Storage is real UTC instants,
// which is itself the port's one time normalization: the legacy replenishment path composed
// "now" as a Cairo-local string LABELED UTC (contad_app.js:644-650) while its close wrote a true
// UTC instant (:782) — the +3h display kludge in atm_replenishment_done.ejs:471-478 exists to
// bridge that. With honest instants the kludge dies (port doc quirk T1).
//
// Pure date arithmetic over Intl (the hr business-date technique) — modules cannot import hr's
// helpers and must not grow a timezone dependency for four functions.
const CAIRO_TZ = 'Africa/Cairo';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const offsetFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TZ,
  timeZoneName: 'longOffset',
});

/** The zone's UTC offset in minutes at a given instant (Egypt has re-adopted DST). */
const cairoOffsetMinutes = (instant: Date): number => {
  const name =
    offsetFormatter.formatToParts(instant).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (match === null) return 0; // "GMT" exactly — offset zero
  const sign = match[1] === '-' ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
};

/** `YYYY-MM-DD` of the Cairo calendar day an instant falls on. */
export const cairoDateString = (instant: Date): string => dateFormatter.format(instant);

/**
 * The UTC instant of a Cairo wall-clock time `HH:00` on a calendar day (`YYYY-MM-DD`).
 * Resolved via the offset in force at that moment, so a DST edge day still lands on the wall
 * clock the rule names.
 */
export const cairoWallClockUtc = (dateString: string, hour: number): Date => {
  const [y, m, d] = dateString.split('-').map(Number) as [number, number, number];
  // First guess with the offset "now-ish" at that date, then correct once — the correction
  // converges because offsets are stable within a day except at the transition instant itself.
  const guess = new Date(Date.UTC(y, m - 1, d, hour));
  const corrected = new Date(guess.getTime() - cairoOffsetMinutes(guess) * 60_000);
  return new Date(guess.getTime() - cairoOffsetMinutes(corrected) * 60_000);
};

/**
 * Re-read an instant's UTC CLOCK FACE as a Cairo wall clock, and return the instant that really
 * was — the T1 repair, and the only reason it exists.
 *
 * The legacy replenishment create composed "now" from LOCAL date parts and stamped `+00:00` on it
 * (contad_app.js:644-650), so a row opened at 10:00 in Cairo is stored as 10:00Z — two or three
 * hours ahead of the instant it names. Reading those parts back as Cairo and converting gives the
 * true instant. Applied ONLY by the legacy importer, and only to the fields whose deployment is
 * known to have written them that way.
 */
export const reinterpretUtcPartsAsCairo = (stored: Date): Date => {
  const guess = new Date(stored.getTime() - cairoOffsetMinutes(stored) * 60_000);
  return new Date(stored.getTime() - cairoOffsetMinutes(guess) * 60_000);
};

/** [start, end) UTC instants of one Cairo calendar day. */
export const cairoDayRange = (dateString: string): { start: Date; end: Date } => {
  const start = cairoWallClockUtc(dateString, 0);
  const [y, m, d] = dateString.split('-').map(Number) as [number, number, number];
  const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
  const end = cairoWallClockUtc(nextDay.toISOString().slice(0, 10), 0);
  return { start, end };
};

/** The Cairo calendar day `delta` days from `dateString`, over month and year ends. */
const cairoDayPlus = (dateString: string, delta: number): string => {
  const [y, m, d] = dateString.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
};

/**
 * The shift window an operation's open time falls into — the selector of the leader cascade
 * (contad_app.js:854-868 for replenishment, :2019-2032 for maintenance):
 *
 *   day shift    06:00 ≤ t < 16:00  →  [06:00, 16:00) of that Cairo day
 *   night shift  16:00 ≤ t          →  [16:00 of that day, 06:00 of the next)
 *   night shift  t < 06:00         →  [16:00 of the DAY BEFORE, 06:00 of that day)
 *
 * The legacy computed this over its stored clock strings; over honest instants the same wall-
 * clock rule selects the same rows.
 *
 * THE WINDOW ALWAYS CONTAINS ITS OWN OPEN TIME, and the third line is what buys that. The legacy
 * built the night window from the open time's own calendar date whatever the hour
 * (contad_app.js:815-817, :2008-2010), so a row opened at 03:00 selected [16:00 that day, 06:00
 * the next) — a window ending nineteen hours before it began to apply, and containing no row at
 * all, least of all its own. The port preserved that verbatim, and `cairo-time.spec.ts` pinned it
 * as a quirk.
 *
 * It is not a quirk, it is a dead cascade: between midnight and 06:00 Cairo — a quarter of the
 * day, and the half of the night shift the ATM crews actually work — ticking «الوردية» on a
 * leader edit wrote the leader onto nothing, not even the row the supervisor had open, because
 * `AtmMaintenanceService.update` leaves the edited row to the cascade. A night shift runs from
 * 16:00 into the next morning; 03:00 belongs to the shift that started at 16:00 yesterday, which
 * is the only reading under which the window holds the row it was computed from.
 */
export const cairoShiftWindow = (openedAt: Date): { start: Date; end: Date } => {
  const day = cairoDateString(openedAt);
  const shiftOneStart = cairoWallClockUtc(day, 6);
  const shiftTwoStart = cairoWallClockUtc(day, 16);
  if (openedAt.getTime() < shiftOneStart.getTime()) {
    // Before 06:00: the night shift that STARTED at 16:00 yesterday and runs into this morning.
    return { start: cairoWallClockUtc(cairoDayPlus(day, -1), 16), end: shiftOneStart };
  }
  if (openedAt.getTime() < shiftTwoStart.getTime()) {
    return { start: shiftOneStart, end: shiftTwoStart };
  }
  return { start: shiftTwoStart, end: cairoWallClockUtc(cairoDayPlus(day, 1), 6) };
};
