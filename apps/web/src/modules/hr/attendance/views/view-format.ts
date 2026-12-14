import { store } from '../../../../store';
import {
  formatDate,
  formatNumber,
  formatPercent,
  toReaderDigits,
  toReaderNumeral,
} from '../../../../shared/lib/format';
// Figures for the attendance views. Every clock, duration, hour tick, count and share here is in
// the reader's «الأرقام» digits (the owner's decisions of 8 December 2026), as the day labels
// («الاثنين، 16 نوفمبر») are: Latin by default, Arabic-Indic for an Arabic reader who chose them,
// Latin in English — so a row reads in one system whatever the choice. The shapes are built by
// hand and then written in the reader's digits; a count is never grouped unless it was (`num`).

const pad = (n: number): string => String(n).padStart(2, '0');

/** The screen's language, read from the store so every figure helper follows it. */
const lang = (): 'ar' | 'en' => (store.getState().locale.locale === 'en' ? 'en' : 'ar');

/** Text that already holds Latin digits — a clock, an hour label — in the reader's digits. */
export const readerDigits = (text: string): string => toReaderDigits(text, lang());

/** A count as the views write it — never grouped — in the reader's digits. */
export const numeral = (n: number): string => toReaderNumeral(n, lang());

/** A share of 0–100, «57%», with the percent sign the reader's number format writes. */
export const percentText = (share: number): string => formatPercent(share, lang());

/** Minutes after midnight → 12-hour clock «5:00 م» / «5:00 PM». Past midnight wraps. */
export const clock = (minutes: number | null): string => {
  if (minutes === null) return '—';
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const pm = h24 >= 12;
  const mark = lang() === 'en' ? (pm ? 'PM' : 'AM') : pm ? 'م' : 'ص';
  return readerDigits(`${h12}:${pad(m % 60)} ${mark}`);
};

/** «8:52 ص ← 5:05 م» — the arrow follows the reading direction. */
export const arrow = (): string => (lang() === 'en' ? '→' : '←');

/** «9:00 ص – 5:00 م», plain text that flows correctly inside a sentence in either language. */
export const timeSpan = (a: number, b: number): string => `${clock(a)} – ${clock(b)}`;

/** A whole hour for a chart axis: «9 ص» / «9 AM». */
export const hourTick = (minutes: number): string => {
  const h24 = Math.floor((((Math.round(minutes) % 1440) + 1440) % 1440) / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const pm = h24 >= 12;
  return readerDigits(`${h12} ${lang() === 'en' ? (pm ? 'PM' : 'AM') : pm ? 'م' : 'ص'}`);
};

/** A duration as hours:minutes «7:49» — one shape in both languages, no mixed-direction units. */
export const duration = (minutes: number | null, _h?: string, _m?: string): string => {
  if (minutes === null) return '—';
  const total = Math.max(0, Math.round(minutes));
  return readerDigits(`${Math.floor(total / 60)}:${pad(total % 60)}`);
};

/** «0:42» for a short lateness cell. */
export const shortDuration = (minutes: number): string =>
  readerDigits(`${Math.floor(minutes / 60)}:${pad(Math.round(minutes) % 60)}`);

/** A count grouped as `en-US` grouped it («1,204»), in the reader's digits. */
export const num = (n: number): string => formatNumber(n, lang());

/** «الاثنين، 16 نوفمبر» / «Mon, 16 Nov» in the reader's digits (Latin by default). */
export const dayLabel = (iso: string, locale: 'ar' | 'en'): string =>
  formatDate(`${iso}T00:00:00Z`, locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/**
 * The first letters of the first two words.
 *
 * It takes a missing name rather than assuming one: the name on these screens comes from an
 * employee record that a login may not be linked to, and a screen that goes blank because
 * somebody has no file is a worse answer than a circle with nothing in it.
 */
export const initials = (name: string | null | undefined): string =>
  (name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join('');

/**
 * A DURATION IN WORDS — «8 س 18 د» / «8h 18m», «40 د», «1 س». Used where a duration sits next to
 * clock times: «1:04» beside «9:40» reads as another time of day.
 */
export const hm = (minutes: number | null, locale: 'ar' | 'en'): string => {
  if (minutes === null) return '—';
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const [H, M] = locale === 'ar' ? [' س', ' د'] : ['h', 'm'];
  if (h === 0) return toReaderDigits(`${m}${M}`, locale);
  if (m === 0) return toReaderDigits(`${h}${H}`, locale);
  return toReaderDigits(`${h}${H} ${m}${M}`, locale);
};
