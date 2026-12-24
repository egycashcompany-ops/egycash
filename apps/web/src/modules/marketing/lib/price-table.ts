// A price table as the screen holds it (design §5.7, §10): its units and rows put in and taken out, the
// areas a row covers and those no row does, and what each cell says, now and in the table it was copied
// from. Pure; the words come from the catalog through `t`.
import {
  type Locale,
  type MarketingCurrencyDto,
  type MarketingPriceLine,
  type MarketingPriceProblem,
  type MarketingPriceRoute,
  type MarketingPriceRow,
  type MarketingPriceTableDto,
  type MarketingPriceUnit,
  type MarketingPricedAreaDto,
  type MarketingPrices,
} from '@ecms/contracts';
import { formatMoney, formatMoneyParts, formatNumber, localized } from '../../../shared/lib/format';
import { pluralKey } from '../../../shared/lib/plural';

const P = 'marketing.prices';

// ── Units and rows, in and out ──────────────────────────────────────────────

export const pricesOf = ({ units, rows }: MarketingPrices): MarketingPrices => ({ units, rows });

/** A value as text, whatever order its fields were written in. */
const written = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    part !== null && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([left], [right]) => (left < right ? -1 : 1)))
      : part,
  );
const same = (left: unknown, right: unknown): boolean => written(left) === written(right);

export const samePrices = (left: MarketingPrices, right: MarketingPrices): boolean =>
  same(pricesOf(left), pricesOf(right));

/** The table as it was opened for writing, and as it stands on the screen. */
export interface HeldPrices {
  opened: MarketingPriceTableDto;
  prices: MarketingPrices;
}

/**
 * What is typed and not saved, if anything is. Prices put back as they were are nothing, and so is what
 * was typed over a table that may no longer be written: the page then reads the table as it is kept.
 */
export const unsavedOf = (
  held: HeldPrices | null,
  table: MarketingPriceTableDto,
): HeldPrices | null =>
  held !== null && table.mayEdit && !samePrices(held.prices, held.opened) ? held : null;

/** What the next change is made on: what is unsaved, or else the table as it is kept now. */
export const heldOf = (held: HeldPrices | null, table: MarketingPriceTableDto): HeldPrices =>
  unsavedOf(held, table) ?? { opened: table, prices: pricesOf(table) };

/** A new unit's or row's key, which nobody else adding to the same table makes too. */
export const newPriceKey = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/**
 * The table a refused save goes on from: the one somebody else saved, with what this reader added,
 * changed and removed since they opened theirs. Where both changed one row, this reader's stays, to be
 * seen before it is saved.
 */
export const mergedPrices = (
  opened: MarketingPrices,
  mine: MarketingPrices,
  fresh: MarketingPrices,
): MarketingPrices => {
  const merge = <T extends { key: string }>(
    before: readonly T[],
    now: readonly T[],
    saved: readonly T[],
  ): T[] => {
    const was = new Map(before.map((item) => [item.key, item]));
    const kept = new Set(now.map((item) => item.key));
    const theirs = new Set(saved.map((item) => item.key));
    const changed = new Map(
      now.flatMap((item): [string, T][] =>
        same(item, was.get(item.key)) ? [] : [[item.key, item]],
      ),
    );
    return [
      ...saved
        .filter((item) => kept.has(item.key) || !was.has(item.key))
        .map((item) => changed.get(item.key) ?? item),
      ...[...changed.values()].filter((item) => !theirs.has(item.key)),
    ];
  };
  const units = merge(opened.units, mine.units, fresh.units);
  const known = new Set(units.map((unit) => unit.key));
  return {
    units,
    rows: merge(opened.rows, mine.rows, fresh.rows).map((row) => ({
      ...row,
      lines: row.lines.filter((line) => known.has(line.unitKey)),
    })),
  };
};

const put = <T extends { key: string }>(list: readonly T[], item: T): T[] =>
  list.some((other) => other.key === item.key)
    ? list.map((other) => (other.key === item.key ? item : other))
    : [...list, item];

export const withUnit = (prices: MarketingPrices, unit: MarketingPriceUnit): MarketingPrices => ({
  ...prices,
  units: put(prices.units, unit),
});

/** The unit goes with every price that counted by it. */
export const withoutUnit = (prices: MarketingPrices, key: string): MarketingPrices => ({
  units: prices.units.filter((unit) => unit.key !== key),
  rows: prices.rows.map((row) => ({
    ...row,
    lines: row.lines.filter((line) => line.unitKey !== key),
  })),
});

export const withRow = (prices: MarketingPrices, row: MarketingPriceRow): MarketingPrices => ({
  ...prices,
  rows: put(prices.rows, row),
});

export const withoutRow = (prices: MarketingPrices, key: string): MarketingPrices => ({
  ...prices,
  rows: prices.rows.filter((row) => row.key !== key),
});

// ── Areas ───────────────────────────────────────────────────────────────────

/** An area, then the areas around it, nearest first: how the rule reads an end of a shipment. */
export const areaChain = (areaId: string, areas: readonly MarketingPricedAreaDto[]): string[] => {
  const around = new Map(areas.map((area) => [area.id, area.insideAreaId]));
  const chain: string[] = [];
  for (let at: string | null = areaId; at !== null && !chain.includes(at);) {
    chain.push(at);
    at = around.get(at) ?? null;
  }
  return chain;
};

const namedBy = (route: MarketingPriceRoute | null): string[] =>
  route === null ? [] : [...route.fromAreaIds, ...route.toAreaIds];

/** What each area is read as by a service's rows: itself, or the nearest around it that they name. */
const readings = (
  rows: readonly MarketingPriceRow[],
  areas: readonly MarketingPricedAreaDto[],
): Map<string, string> => {
  const named = new Set(rows.flatMap((row) => namedBy(row.route)));
  return new Map(
    areas.flatMap((area): [string, string][] => {
      const as = areaChain(area.id, areas).find((id) => named.has(id));
      return as === undefined ? [] : [[area.id, as]];
    }),
  );
};

/** The areas a row covers because they sit inside one it names. */
export const coveredInside = (
  row: MarketingPriceRow,
  prices: MarketingPrices,
  areas: readonly MarketingPricedAreaDto[],
): MarketingPricedAreaDto[] => {
  const read = readings(
    prices.rows.filter((other) => other.serviceId === row.serviceId),
    areas,
  );
  const mine = new Set(namedBy(row.route));
  return areas.filter((area) => {
    const as = read.get(area.id);
    return area.isActive && as !== undefined && as !== area.id && mine.has(as);
  });
};

/**
 * The areas in use that no row of the service prices: money taken from there or to there has no price.
 * A row that prices cartons alone covers no area for this, since the money still has none.
 */
export const unpricedAreas = (
  prices: MarketingPrices,
  serviceId: string,
  areas: readonly MarketingPricedAreaDto[],
): MarketingPricedAreaDto[] => {
  const rows = prices.rows.filter((row) => row.serviceId === serviceId);
  const amounts = new Set(
    prices.units.flatMap((unit) => (unit.measure === 'amount' ? [unit.key] : [])),
  );
  const paying = rows.filter(
    (row) => row.fixed !== null || row.lines.some((line) => amounts.has(line.unitKey)),
  );
  if (paying.some((row) => row.route === null)) return [];
  const priced = new Set(paying.flatMap((row) => namedBy(row.route)));
  const read = readings(rows, areas);
  return areas.filter((area) => area.isActive && !priced.has(read.get(area.id) ?? ''));
};

// ── What the cells say ──────────────────────────────────────────────────────

/** Everything a cell's words are made from. */
export interface PriceWords {
  t: (key: string, params?: Record<string, string | number>) => string;
  locale: Locale;
  areas: readonly MarketingPricedAreaDto[];
  /** Null while Operations' list does not answer: an amount is then read with no name of its currency. */
  currencies: readonly MarketingCurrencyDto[] | null;
}

export const joined = (names: readonly string[], locale: Locale): string =>
  names.join(locale === 'ar' ? '، ' : ', ');

export const currencyName = (id: string, { t, currencies }: PriceWords): string =>
  currencies?.find((currency) => currency.id === id)?.name ?? t(`${P}.unknownCurrency`);

/** «14.00 ج.م.», «8.00 دولار»: the pound as money is written, any other by the list's own name. */
export const priceText = (amount: number, currencyId: string, words: PriceWords): string =>
  words.currencies?.find((currency) => currency.id === currencyId)?.isPound === true
    ? formatMoney(amount, 'EGP', words.locale)
    : `${formatMoneyParts(amount, 'EGP', words.locale).figure} ${currencyName(currencyId, words)}`;

export const areaName = (id: string, { areas, locale }: PriceWords): string => {
  const area = areas.find((item) => item.id === id);
  return area === undefined ? '—' : localized(area.name, locale);
};

/** «بين (القاهرة، الجيزة) و(دمنهور)», «من … إلى …», the names alone for prices inside them, or everywhere. */
export const routeText = (route: MarketingPriceRoute | null, words: PriceWords): string => {
  const { t, locale } = words;
  if (route === null) return t(`${P}.everywhere`);
  const names = (ids: readonly string[]): string =>
    joined(
      ids.map((id) => areaName(id, words)),
      locale,
    );
  const from = names(route.fromAreaIds);
  const to = names(route.toAreaIds);
  if ([...route.fromAreaIds].sort().join() === [...route.toAreaIds].sort().join()) {
    return t(`${P}.inside`, { areas: from });
  }
  return t(route.bothWays ? `${P}.between` : `${P}.oneWay`, { from, to });
};

/** A row by the name it was given, or by its areas while it has none. */
export const rowTitle = (row: MarketingPriceRow, words: PriceWords): string =>
  row.name.trim() === '' ? routeText(row.route, words) : row.name;

const counted = (key: string, count: number, { t, locale }: PriceWords): string =>
  t(pluralKey(key, locale, count), { count: formatNumber(count, locale) });

/** The columns of the units' table, one text each. */
export const unitTexts = (
  unit: MarketingPriceUnit,
  words: PriceWords,
): Record<'measure' | 'size' | 'currencies' | 'fraction', string> => {
  const { t, locale } = words;
  const fraction = t(`${P}.fraction.${unit.roundUp ? 'whole' : 'exact'}`);
  if (unit.measure === 'cartons') {
    return {
      measure: t(`${P}.measures.cartons`),
      size: counted(`${P}.cartons`, unit.size, words),
      currencies: '—',
      fraction: unit.size === 1 ? '—' : fraction,
    };
  }
  return {
    measure: t(`${P}.measures.amount`),
    size: priceText(unit.size, unit.currencyId, words),
    currencies:
      unit.covers === 'others'
        ? t(`${P}.otherCurrencies`)
        : joined(
            unit.coveredCurrencyIds.map((id) => currencyName(id, words)),
            locale,
          ),
    fraction,
  };
};

/** What a line charges, and the least it counts; null where it sets no minimum. */
export const lineTexts = (
  line: MarketingPriceLine,
  words: PriceWords,
): { price: string; minimum: string | null } => {
  const price = priceText(line.price, line.currencyId, words);
  return {
    price:
      line.first === null
        ? price
        : words.t(`${P}.firstThenEach`, {
            units: counted(`${P}.firstUnits`, line.first.units, words),
            first: priceText(line.first.price, line.currencyId, words),
            each: price,
          }),
    minimum:
      line.minimumUnits === 0
        ? null
        : words.t(`${P}.minimum`, { units: counted(`${P}.units`, line.minimumUnits, words) }),
  };
};

// ── What changed since the table it was copied from ─────────────────────────

type Base = MarketingPriceTableDto['base'];

/** A text of the table it was copied from, where it is not the one now; null where nothing changed. */
export const was = (now: string, before: string | null | undefined): string | null =>
  before === null || before === undefined || before === now ? null : before;

export const baseUnit = (base: Base, key: string): MarketingPriceUnit | null =>
  base?.units.find((unit) => unit.key === key) ?? null;
export const baseRow = (base: Base, key: string): MarketingPriceRow | null =>
  base?.rows.find((row) => row.key === key) ?? null;

/** The units and the rows of the base that are here no more, by name. */
export const removedSince = (
  base: Base,
  prices: MarketingPrices,
  words: PriceWords,
): { units: string[]; rows: string[] } => {
  const gone = <T extends { key: string }>(before: readonly T[], now: readonly T[]): T[] =>
    before.filter((item) => !now.some((other) => other.key === item.key));
  return {
    units: gone(base?.units ?? [], prices.units).map((unit) => unit.name),
    rows: gone(base?.rows ?? [], prices.rows).map((row) => rowTitle(row, words)),
  };
};

// ── What is wrong with it ───────────────────────────────────────────────────

/** One problem in the reader's words, with the rows and the units it is about by name. */
export const problemText = (
  problem: MarketingPriceProblem,
  prices: MarketingPrices,
  services: MarketingPriceTableDto['services'],
  words: PriceWords,
): string => {
  const rowName = (key: string | null): string => {
    const row = prices.rows.find((item) => item.key === key);
    return row === undefined ? '—' : rowTitle(row, words);
  };
  const unitName = (key: string | null): string =>
    prices.units.find((unit) => unit.key === key)?.name ?? '—';
  const service = services.find((item) => item.id === problem.serviceId);
  const sameRow = problem.problem === 'linesMeet' && problem.rowKey === problem.otherRowKey;
  // A service taken off the contract since has no name here; the row is to be given another.
  const gone = problem.problem === 'serviceNotPriced' && service === undefined;
  const said = sameRow ? 'linesMeetInRow' : gone ? 'serviceGone' : problem.problem;
  return words.t(`${P}.problems.${said}`, {
    row: rowName(problem.rowKey),
    otherRow: rowName(problem.otherRowKey),
    unit: unitName(problem.unitKey),
    otherUnit: unitName(problem.otherUnitKey),
    service: service === undefined ? '—' : localized(service.name, words.locale),
  });
};
