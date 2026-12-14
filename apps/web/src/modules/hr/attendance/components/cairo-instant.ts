// The Cairo wall clock back to an instant — the one copy both decision dialogs read.
//
// A time a person types into an attendance dialog is the Cairo clock, the only clock this module
// speaks (R10), whatever zone the computer is in. Moved here from `DayDecisionDialog.tsx`, unchanged,
// when the status officer's dialog needed the same conversion for a departure that may fall on the
// next day (attendance-status-officers-design.md §4.9).

/** `datetime-local` wants the Cairo wall clock, which is the only clock this module speaks (R10). */
const cairoLocal = (date: string, time: string): string => `${date}T${time}`;

/**
 * The Cairo wall-clock string back to an instant. Cairo is UTC+2 in winter and UTC+3 under DST,
 * and which one applies depends on the DATE being decided rather than on today — so the offset is
 * read from the date itself instead of assumed.
 */
const toInstant = (local: string): Date => {
  const [datePart, timePart] = local.split('T');
  if (datePart === undefined || timePart === undefined) return new Date(NaN);
  const [y, m, d] = datePart.split('-').map(Number) as [number, number, number];
  const [hh, mm] = timePart.split(':').map(Number) as [number, number];
  // Probe the offset at midday on that date, which is never inside a DST transition.
  const probe = new Date(Date.UTC(y, m - 1, d, 12));
  const asCairo = new Date(
    probe.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }) + ' UTC',
  ).getTime();
  const offsetMinutes = Math.round((asCairo - probe.getTime()) / 60_000);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - offsetMinutes * 60_000);
};

/** `HH:mm` on the Cairo calendar day `date` (`YYYY-MM-DD`), as the instant it names. */
export const cairoInstant = (date: string, time: string): Date => toInstant(cairoLocal(date, time));
