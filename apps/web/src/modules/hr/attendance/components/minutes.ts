// Minutes as a human reads them. Attendance is quantities only (§1), so a duration is rendered
// as h:mm and NEVER as a value — no rate, no multiplier, no money anywhere on these screens.
// Both are in the reader's digits («الأرقام»): Latin by default, Arabic-Indic on request.
import { type Locale } from '@ecms/contracts';
import { formatDateTime, formatNumber } from '../../../../shared/lib/format';

const PLAIN = { useGrouping: false } as const;

export const formatMinutes = (minutes: number, locale: Locale): string => {
  if (minutes <= 0) return '—';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  // LTR-locked: a duration is a number pair, and it must not reorder inside an Arabic sentence.
  return `${formatNumber(hours, locale, PLAIN)}:${formatNumber(rest, locale, PLAIN).padStart(2, formatNumber(0, locale, PLAIN))}`;
};

/** The Cairo clock time of an instant — the business calendar, never the browser's zone (R10). */
export const cairoTime = (iso: string | null, locale: Locale): string =>
  iso === null
    ? '—'
    : formatDateTime(iso, locale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Africa/Cairo',
      });
