// Locale-aware formatting helpers. Arabic uses the ar-EG locale (RTL-friendly), with the READER's
// digits: Latin (0-9) by default, Arabic-Indic (٠-٩) for a reader who chose them on «التفضيلات»
// (the owner's decision of 8 December 2026). English uses en-GB dates / en-US numbers, Latin
// either way. Money is Latin whatever the reader chose (`moneyLocale`). All helpers are null-safe
// and render an em-dash placeholder for missing values so tables/detail views stay tidy.
//
// The dates, times, counts, percentages and relative times the web app writes through a locale
// come from here and follow the reader's choice. So does a number handed to the catalogue
// (`translate`'s number params, shaped by `toReaderNumeral`), and a raw count a screen shapes with
// `toReaderNumeral` / `toReaderDigits` — or, in a shared component Fleet may render, with
// `useReaderNumeral` (`figure-scope`). These do not follow it:
//   • Fleet, which writes its own Latin figures (`modules/fleet/lib/fleet-figures`), and whose
//     pages sit inside `LatinFigures`;
//   • a file the browser makes — an xlsx, a csv, a printed paper — built inside
//     `withLatinFigures`: Latin for everyone, whoever makes it;
//   • a machine value pinned to an English tag (`en-US`, `en-GB`, `en-CA`) — a file's own stamp,
//     an input's value — Latin in both languages;
//   • money (`formatMoney`, `formatAmount`), codes, IDs, phones, serials and version labels,
//     which keep their own digits;
//   • a Latin figure an Arabic catalogue text writes of its own — a limit, a window, an example
//     («حتى 10 ميجابايت») — which is the same for every reader (an open owner question).
// `reader-digits-guard.spec.ts` holds the rest of the app to that.
import {
  NATIONALITY_LABELS,
  findGovernorate,
  type DigitSystem,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { store } from '../../store';

// Re-exported so a call site that formats also gets the digit fold from one place; the
// implementation lives in contracts, beside the rules that depend on it.
export { asciiDigits } from '@ecms/contracts';

const PLACEHOLDER = '—';

/** The HR business calendar (Leave design R10) — see `formatBusinessDateTime`. */
const CAIRO_TZ = 'Africa/Cairo';

/**
 * How many `withLatinFigures` builds are running now. A file the browser makes is Latin whoever
 * makes it (the owner's answer C of 8 December 2026), so while one is being built every helper
 * here writes Latin, whatever the reader chose.
 */
let latinBuilds = 0;

/**
 * The digits a helper writes now: Latin inside `withLatinFigures`, else the reader's — «الأرقام»,
 * mirrored from the account into the store. Read at CALL time, so every caller, React or not (a
 * toast, an export, a map's DOM), writes what the reader chose without being handed it; `App`
 * selects the same value, so a change re-renders the screen.
 */
export const currentDigits = (): DigitSystem =>
  latinBuilds > 0 ? 'latn' : store.getState().digits.system;

/**
 * Run `build` with every reader helper writing Latin — `formatDate`, `formatNumber`,
 * `toReaderDigits`, `toReaderNumeral`, `formatPercent`, and the catalogue's number params
 * (`translate`) — for a FILE the browser makes: an xlsx, a csv, a printed paper. Such a file is
 * Latin for everyone, whoever downloads or prints it (the owner's answer C of 8 December 2026);
 * the screen it was made from keeps the reader's digits.
 *
 * Synchronous only: a build that returns a promise would run its later half outside the wrap, so
 * it is refused — fetch first, then build inside. Nests; the reader's digits come back however
 * `build` ends.
 */
export const withLatinFigures = <T>(build: () => T): T => {
  latinBuilds += 1;
  try {
    const built = build();
    if (
      typeof built === 'object' &&
      built !== null &&
      typeof (built as { then?: unknown }).then === 'function'
    ) {
      throw new Error('withLatinFigures: the build must be synchronous — fetch first, then build');
    }
    return built;
  } finally {
    latinBuilds -= 1;
  }
};

/** `ar-EG` with Latin digits — the same tag money has always used. */
const ARABIC_LATIN_TAG = 'ar-EG-u-nu-latn';

/**
 * The Arabic tag for the reader's digits. Plain `ar-EG` writes Arabic-Indic; `-u-nu-latn` pins
 * the numbering system to Latin. The words stay — the month and day names, «م»/«ص» — but the
 * numbering system brings its own symbols with it: Latin writes «%», «,» and «.» with LRM marks
 * (U+200E) around a percent sign or a minus, where Arabic-Indic writes «٪», «٬» and «٫» with the
 * Arabic letter mark (U+061C). So `formatNumber(0.57, 'ar', { style: 'percent' })` is «57%» (LRM
 * marks around the sign) by default and «٥٧٪» for a reader who chose Arabic-Indic — which is why
 * a percentage comes from `formatPercent`, never from a sign written beside a number.
 */
const arabicTag = (): string => (currentDigits() === 'arab' ? 'ar-EG' : ARABIC_LATIN_TAG);
const intlLocale = (locale: Locale): string => (locale === 'ar' ? arabicTag() : 'en-GB');
const numberLocale = (locale: Locale): string => (locale === 'ar' ? arabicTag() : 'en-US');

/**
 * One formatter per (tag, options), made once: building an `Intl` formatter costs far more than
 * using one, and the ATM boards format every row's time on every tick of their clock. Keyed by the
 * TAG, not the `Locale`, so a reader who switches digits gets new formatters, never a cached one
 * in the old digits. Bounded: the options are literals at their call sites, so the set is small,
 * and a runaway caller only ever costs a rebuild.
 */
const FORMATS_LIMIT = 256;
const formats = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat>();
const cachedFormat = <T extends Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat>(
  kind: 'date' | 'number' | 'relative',
  tag: string,
  options: object | undefined,
  make: () => T,
): T => {
  const key = `${kind}|${tag}|${options === undefined ? '' : JSON.stringify(options)}`;
  let format = formats.get(key) as T | undefined;
  if (format === undefined) {
    if (formats.size >= FORMATS_LIMIT) formats.clear();
    format = make();
    formats.set(key, format);
  }
  return format;
};

/**
 * A date/time formatter in the reader's language and digits, for the few callers that need more
 * than a string — `formatToParts`, a `formatRange`. Everything else uses the helpers below.
 */
export const readerDateTimeFormat = (
  locale: Locale,
  options?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat => {
  const tag = intlLocale(locale);
  return cachedFormat('date', tag, options, () => new Intl.DateTimeFormat(tag, options));
};

/** A number formatter in the reader's language and digits — `formatToParts` callers only. */
export const readerNumberFormat = (
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat => {
  const tag = numberLocale(locale);
  return cachedFormat('number', tag, options, () => new Intl.NumberFormat(tag, options));
};

/**
 * The locale MONEY is formatted in. Arabic keeps ar-EG for everything a locale decides — the
 * currency symbol, its side, the RTL marks — but pins the numbering system to Latin digits.
 *
 * `ar-EG` alone renders ١٬٠٠٠ : Arabic-Indic digits grouped with U+066C, a mark so light that in
 * most UI fonts the figure reads as ١٠٠٠ — an unseparated four-digit number. On a cash-transfer
 * desk, where the amount IS the record, that is the one figure that must never be misread. The
 * legacy screens grouped every amount with an ASCII comma
 * (`replace(/\B(?=(\d{3})+(?!\d))/g, ',')`, main_ops.ejs:874 and 41 more) and never rendered a
 * tabular amount in Arabic-Indic, so this is the legacy reading restored, not a new house style.
 *
 * It never reads the reader's «الأرقام» choice: an amount is Latin for every reader (the owner's
 * decision of 8 December 2026). Counts and dates follow the reader (`numberLocale`, `intlLocale`).
 */
const moneyLocale = (locale: Locale): string => (locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US');

const toDate = (value: string | Date | null | undefined): Date | null => {
  if (value === null || value === undefined) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
};

export const localized = (value: LocalizedString, locale: Locale): string => value[locale];

/**
 * An org unit where the text is all the reader gets — a `<select>` option, a table cell.
 *
 * The NAME alone does not identify one. Two branches each hold a department called «الحركة», and an
 * `<option>` cannot carry a second column to tell them apart, so seven distinct rows read as one
 * name repeated seven times. The code disambiguates them. Em-dash separator, which is how this app
 * already writes «name — identifier» in its picker labels.
 */
export const orgUnitLabel = (
  unit: { code: string; name: LocalizedString },
  locale: Locale,
): string => `${unit.name[locale]} — ${unit.code}`;

/**
 * An Arabic date opened with a RIGHT-TO-LEFT MARK, so it reads as one piece wherever it stands.
 *
 * `ar-EG` puts that mark (U+200F) before each «/» of a date and none before the first number. The
 * browser gives a number the direction of what comes before it, so inside `dir="ltr"`, or after a
 * Latin word («contract.pdf · », «12 KB · »), the day stayed on the left by itself and the rest went
 * right to left: 7 January 2026 read «072026/01/» (owner, 2026-12-30: «صلّح باقي التواريخ»). After
 * Arabic text the mark changes nothing, and in Arabic-Indic digits, which the browser keeps together
 * by itself, it is there only so both digits write one text. Left as they are: a text that opens with
 * a word, and one of numbers only — a 24-hour time, a day's number — so two times around an arrow keep
 * their order.
 */
export const asOneDate = (text: string): string =>
  /^\p{Nd}.*[\u200F\u0621-\u064A]/u.test(text) ? `\u200F${text}` : text;

/**
 * A date in the reader's language and digits. `options` replaces the default `dateStyle: 'medium'`
 * for a screen that needs another shape — a month and a year, a weekday — and never carries a
 * `numberingSystem`: the digits are the reader's.
 */
export const formatDate = (
  value: string | Date | null | undefined,
  locale: Locale,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string => {
  const d = toDate(value);
  return d === null ? PLACEHOLDER : asOneDate(readerDateTimeFormat(locale, options).format(d));
};

/** A date and a time, in the reader's language and digits; `options` as for `formatDate`. */
export const formatDateTime = (
  value: string | Date | null | undefined,
  locale: Locale,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string => {
  const d = toDate(value);
  return d === null ? PLACEHOLDER : asOneDate(readerDateTimeFormat(locale, options).format(d));
};

/**
 * A date (or a date and time — `options` decides) written in ARABIC whatever the interface
 * language: the Gold screens keep the gold system's Arabic month names in English too. Only the
 * digits depend on the interface, as every other date's do: the reader's choice («الأرقام») in the
 * Arabic interface, Latin in the English one — the choice governs the Arabic interface only.
 */
export const formatArabicDate = (
  value: string | Date | null | undefined,
  locale: Locale,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string => {
  const d = toDate(value);
  if (d === null) return PLACEHOLDER;
  const tag = locale === 'ar' ? arabicTag() : ARABIC_LATIN_TAG;
  return asOneDate(
    cachedFormat('date', tag, options, () => new Intl.DateTimeFormat(tag, options)).format(d),
  );
};

/**
 * The company's business calendar is Africa/Cairo (Leave design R10), so a moment that a rule or
 * an audit trail cares about — when a round was actually started — must read the same to every
 * user. `formatDateTime` follows the BROWSER's timezone; this one does not, which is why the
 * recruitment screens use it for workflow timestamps.
 */
export const formatBusinessDateTime = (
  value: string | Date | null | undefined,
  locale: Locale,
): string => {
  const d = toDate(value);
  return d === null ? PLACEHOLDER : asOneDate(businessDateTimeFormat(locale).format(d));
};

/** Cached like every reader formatter (`cachedFormat`) — the ATM boards write it on every tick. */
const BUSINESS_DATE_TIME: Intl.DateTimeFormatOptions = {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: CAIRO_TZ,
};
const businessDateTimeFormat = (locale: Locale): Intl.DateTimeFormat =>
  readerDateTimeFormat(locale, BUSINESS_DATE_TIME);

/**
 * A count or another plain number — a quantity, a percentage (`style: 'percent'`), a page number,
 * a distance — in the reader's language and digits. NOT money: a sum of money is `formatMoney` or
 * `formatAmount`, which are Latin whatever the reader chose.
 */
export const formatNumber = (
  value: number | null | undefined,
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): string =>
  value === null || value === undefined ? PLACEHOLDER : readerNumberFormat(locale, options).format(value);

/**
 * «قبل 3 أيام», «أمس», «in 2 hours» — a relative time in the reader's language and digits.
 * `numeric: 'auto'` by default, so a day either side reads as a word.
 */
export const formatRelativeTime = (
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  locale: Locale,
  options: Intl.RelativeTimeFormatOptions = { numeric: 'auto' },
): string => {
  const tag = intlLocale(locale);
  return cachedFormat('relative', tag, options, () => new Intl.RelativeTimeFormat(tag, options))
    .format(value, unit);
};

const ARABIC_INDIC_ZERO = 0x0660;

/**
 * Text that already holds Latin digits — a label assembled elsewhere, «Camera 2» — written in the
 * reader's digits: Arabic-Indic only for an Arabic reader who chose them, the text unchanged
 * otherwise. For a figure that is a NUMBER, `formatNumber` is the right call; this is for the few
 * strings that arrive with their digits already in them. Never for a code, a phone or an ID.
 */
export const toReaderDigits = (text: string, locale: Locale): string =>
  locale === 'ar' && currentDigits() === 'arab'
    ? text.replace(/[0-9]/gu, (digit) => String.fromCharCode(ARABIC_INDIC_ZERO + Number(digit)))
    : text;

/** «٫», the decimal mark `ar-EG` writes between Arabic-Indic digits. */
const ARABIC_DECIMAL_MARK = '\u066B';
/** The Arabic letter mark `ar-EG` writes before a minus sign. */
const ARABIC_LETTER_MARK = '\u061C';

/**
 * A NUMBER's own digits — `String(value)`, never grouped — in the reader's shape: unchanged for
 * Latin and in English, and for an Arabic reader who chose Arabic-Indic the digits ٠-٩, the
 * decimal mark «٫» and the minus behind the Arabic letter mark, which is what `ar-EG` writes. So
 * `1671` stays `1671` / `١٦٧١`, never «١٬٦٧١»: a count that was written raw keeps its look and
 * changes only its digits. `digits` overrides the reader's choice (`'latn'` inside Fleet's
 * `LatinFigures`); `withLatinFigures` overrides both.
 *
 * For a count, a page number, a badge — not money (`formatAmount`), not a code, a phone or an ID,
 * which keep their own digits.
 */
export const toReaderNumeral = (value: number, locale: Locale, digits?: DigitSystem): string => {
  const text = String(value);
  const system = latinBuilds > 0 ? 'latn' : (digits ?? currentDigits());
  if (locale !== 'ar' || system !== 'arab') return text;
  return text
    .replace(/^-/u, `${ARABIC_LETTER_MARK}-`)
    .replace(/\./gu, ARABIC_DECIMAL_MARK)
    .replace(/[0-9]/gu, (digit) => String.fromCharCode(ARABIC_INDIC_ZERO + Number(digit)));
};

/**
 * A percentage of 0–100 — `57` reads «57%» — in the reader's language and digits, with the percent
 * sign the reader's number format gives: «57%» (LRM marks around the sign) for Latin, «٥٧٪» for
 * Arabic-Indic, "57%" in English. Whole by default (`maximumFractionDigits: 0`); `options` may
 * ask for more. No Arabic catalogue text writes «٪» itself (`catalogue-digits.spec.ts`), so a
 * screen never shows the two signs side by side.
 */
export const formatPercent = (
  percent: number | null | undefined,
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): string =>
  percent === null || percent === undefined
    ? PLACEHOLDER
    : formatNumber(percent / 100, locale, {
        style: 'percent',
        maximumFractionDigits: 0,
        ...options,
      });

export const formatMoney = (
  amount: number | null | undefined,
  currency: string,
  locale: Locale,
): string =>
  amount === null || amount === undefined
    ? PLACEHOLDER
    : new Intl.NumberFormat(moneyLocale(locale), { style: 'currency', currency }).format(amount);

/**
 * A sum of money as its two halves — the figure and the currency — for a surface that sets them in
 * different type: «شكلها بايظ الإحصائيات», a monospace figure carrying «ج.م.» set the currency's
 * dots wide apart and read as broken. Same digits and grouping as `formatMoney`.
 */
export const formatMoneyParts = (
  amount: number,
  currency: string,
  locale: Locale,
): { figure: string; currency: string } => {
  const parts = new Intl.NumberFormat(moneyLocale(locale), {
    style: 'currency',
    currency,
  }).formatToParts(amount);
  return {
    figure: parts
      .filter((part) => part.type !== 'currency' && part.type !== 'literal')
      .map((part) => part.value)
      .join(''),
    currency: parts
      .filter((part) => part.type === 'currency')
      .map((part) => part.value)
      .join(''),
  };
};

/**
 * A monetary figure with NO ISO currency code to hand — grouped, Latin digits, and nothing else.
 *
 * `formatMoney` needs a code like `EGP` to place a symbol. Two surfaces have none and cannot get
 * one: Operations carries the currency as a free-text NAME (the legacy singleton stored a string
 * array, quirk Q33) and renders it in its own cell beside the figure, and IT's purchase/repair
 * costs are bare numbers on the contract. They are money all the same and must group like money —
 * which is exactly what got lost when they reached for `formatNumber`, the counts formatter.
 *
 * Decimals are shown only when the value has them, which is what the legacy screens did: 1000
 * reads `1,000`, not `1,000.00`.
 */
export const formatAmount = (value: number | null | undefined, locale: Locale): string =>
  value === null || value === undefined
    ? PLACEHOLDER
    : new Intl.NumberFormat(moneyLocale(locale), { maximumFractionDigits: 2 }).format(value);

/** Pick the caller's locale rendering of a bilingual name pair. */
export const fullName = (
  name: { firstName: LocalizedString; lastName: LocalizedString },
  locale: Locale,
): string => `${name.firstName[locale]} ${name.lastName[locale]}`.trim();


/**
 * Nationality and governorate are STORED canonically (English) so the National-ID decode, the OCR
 * read and a hand-picked value are one string — but an Arabic reader should never be shown
 * "Egyptian" or "Cairo". These render the stored value in the reader's language, falling back to
 * the raw value for anything the catalog does not know.
 */
export const nationalityLabel = (value: string | null | undefined, locale: Locale): string => {
  if (value === null || value === undefined || value.trim() === '') return PLACEHOLDER;
  const label = NATIONALITY_LABELS[value.trim()];
  return label === undefined ? value : label[locale];
};

export const governorateLabel = (value: string | null | undefined, locale: Locale): string => {
  if (value === null || value === undefined || value.trim() === '') return PLACEHOLDER;
  const found = findGovernorate(value);
  return found === undefined ? value : found[locale];
};
