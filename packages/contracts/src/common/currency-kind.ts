// Which currency of the company's list is the Egyptian pound, and which the US dollar. The list is
// Operations' (`OperationsCurrencyDto`), its live codes the old program's numbers, so a currency is told
// by its code, its name and its old spellings together. Written for Operations' boards; Marketing's
// prices need the pound too (docs/12-planning/marketing-module-design.md §5.2).
import { foldText } from './fold-text.js';

/**
 * What a spelling is compared as, folded — `foldText`, with tatweel dropped and spaces made one.
 *
 * The spaces are made one BEFORE folding as well as after: `foldText` keeps only the plain space and
 * drops every other blank as punctuation, so a name pasted from Excel or Word with a no-break space
 * or a tab between its words («جنيه مصري») would otherwise fold to one word, «جنيهمصري», which
 * spells nothing.
 */
const foldedCurrency = (value: string): string =>
  foldText(value.replace(/\u0640/gu, '').replace(/\s+/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim();

/** What a spelling is compared as, raw — for the ones whose punctuation is the word. */
const rawCurrency = (value: string): string => value.replace(/\s+/gu, '').toUpperCase();

/**
 * WHICH CURRENCY IS THE POUND, AND WHICH THE DOLLAR — «انا عاوز المصرى لوحده الدولار لوحده و اى حاجه
 * غير الاتنين دول يتحسب عملات اخرى».
 *
 * The figures used to know the two by their CODE alone (`EGP`, `USD`). The production catalog's
 * codes are the legacy numbers the owner typed — «1» مصري, «2» دولار, «3» يورو — so neither was
 * found, and the whole day's money landed in «عملات أخرى» beside a pound and a dollar of 0. The
 * catalog was never wrong: a currency is the code, the name and the legacy spellings together
 * (legacy classified money by literal synonym lists, `['مصري','جنيه','EGP']` and
 * `['دولار','USD']` — contad_app.js:5029, 5043), so all three are read here.
 *
 * Each value is compared WHOLE, never by "contains": «جنيه استرليني» is pound sterling and «دولار
 * كندي» the Canadian dollar, and both are other currencies. Two forms are compared, because the
 * shared Arabic fold removes punctuation, and for some spellings the punctuation is the word:
 *
 *   · folded (`foldText`: hamza forms, ى/ي, ة/ه, diacritics, Arabic-Indic digits, punctuation dropped;
 *     runs of spaces made one) — «مصرى», «جنية», «الدولار الأمريكى», «L.E», «ج.م», «U.S. Dollar»;
 *   · raw, upper-cased with the spaces taken out — «$», «US$», «E£», which fold to nothing or to a
 *     fragment («US$» → «us», «E£» → «e») that is not worth recognising on its own.
 */
const POUND_FOLDED = new Set(
  [
    'EGP',
    'LE',
    'مصري',
    'المصري',
    'جنيه',
    'الجنيه',
    'جنيه مصري',
    'الجنيه المصري',
    // «ج.م» and «ج. م» — what fold leaves of them.
    'جم',
    'ج م',
    'egyptian pound',
    'egyptian pounds',
  ].map((value) => foldedCurrency(value)),
);
const POUND_RAW = new Set(['E£', '£E']);
const DOLLAR_FOLDED = new Set(
  [
    'USD',
    'دولار',
    'الدولار',
    'دولار امريكي',
    'الدولار الامريكي',
    'dollar',
    'dollars',
    'us dollar',
    'us dollars',
  ].map((value) => foldedCurrency(value)),
);
const DOLLAR_RAW = new Set(['$', 'US$', 'USD$', 'U.S.$']);

const spells = (value: string, folded: ReadonlySet<string>, raw: ReadonlySet<string>): boolean => {
  const key = foldedCurrency(value);
  return (key !== '' && folded.has(key)) || raw.has(rawCurrency(value));
};

/** The two currencies the figures keep apart, and everything else. */
export type CurrencyKind = 'pound' | 'dollar' | 'other';

/**
 * Is this currency the Egyptian pound, the US dollar, or another one? By its code, its name or any
 * legacy alias (`legacyAliases`), each compared whole. A currency that spells BOTH (a catalog entry
 * named «دولار» with «EGP» among its aliases) is a contradiction the figures cannot settle, so it
 * is counted with the others rather than guessed at; so is one the catalog cannot name yet.
 */
export const currencyKind = (
  currency:
    { code: string; name: string; legacyAliases?: readonly string[] | undefined } | undefined,
): CurrencyKind => {
  if (currency === undefined) return 'other';
  const spellings = [currency.code, currency.name, ...(currency.legacyAliases ?? [])];
  const pound = spellings.some((value) => spells(value, POUND_FOLDED, POUND_RAW));
  const dollar = spellings.some((value) => spells(value, DOLLAR_FOLDED, DOLLAR_RAW));
  return pound === dollar ? 'other' : pound ? 'pound' : 'dollar';
};
