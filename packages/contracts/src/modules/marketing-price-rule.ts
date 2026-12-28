// How a contract's table prices a shipment (docs/12-planning/marketing-module-design.md §6; ADR-049).
// The one implementation: «جرّب السعر» runs it in the browser on the table as it stands on the screen,
// and the server will charge by it when shipments are priced (phase M4).
//
// Whole numbers throughout, of any size (`bigint`): amounts in minor units, a rate in ten-thousandths of
// a pound, and a quantity kept as a fraction until its units are counted. A line's amount is rounded
// once, half up, to the hundredth of its currency; a foreign amount once more when it becomes pounds.
//
// A shipment that has no answer is never priced at zero or in part: it comes back unpriced, with the
// reason and what the reason is about.
import { fromMinorUnits, toMinorUnits } from './hr-payroll-money.js';
import {
  type MarketingAmountUnit,
  type MarketingPriceLine,
  type MarketingPriceRow,
  type MarketingPrices,
  type MarketingPriceUnit,
} from './marketing-prices.js';

/** What a shipment holds that a price reads. */
export interface MarketingShipmentFacts {
  /**
   * The area of the branch it was collected from, then the areas around that one, nearest first;
   * empty when nobody has set the branch's area.
   */
  fromAreas: readonly string[];
  toAreas: readonly string[];
  /** Major units, one entry a currency or several. */
  amounts: readonly { currencyId: string; amount: number }[];
  /** Null when nobody counted them. */
  cartons: number | null;
}

export interface MarketingPricingInput {
  prices: MarketingPrices;
  facts: MarketingShipmentFacts;
  /** The Egyptian pound's id, or ids where a catalog holds it twice; its rate is one. */
  poundIds: readonly string[];
  /** Pounds for one of each currency: the day's buying rate (§5.9), four decimals at most. */
  rates: Readonly<Record<string, number>>;
  /** The service a person chose, when two cover the route. */
  serviceId?: string;
}

export const MARKETING_UNPRICED_REASONS = [
  /** No row covers the route. */
  'noRoute',
  /** Rows of more than one service cover it, and a person has to choose. */
  'severalServices',
  /** It carries a currency that no unit on the route covers. */
  'currencyNotCovered',
  /** A currency has no rate for the day. */
  'noRate',
  /** The route is priced by cartons alone, and nobody counted them. */
  'cartonsNotRecorded',
  /** It carries nothing the route prices. */
  'nothingToCount',
] as const;
export type MarketingUnpricedReason = (typeof MARKETING_UNPRICED_REASONS)[number];

/** One charge of the shipment, in its own currency and in pounds. */
export interface MarketingCharged {
  rowKey: string;
  /** Null for a row's fixed amount. */
  unitKey: string | null;
  /** What was counted, and what was billed after the minimum: to four decimals, for reading. */
  units: number | null;
  billedUnits: number | null;
  amount: number;
  currencyId: string;
  /** Null for a price in pounds. */
  rate: number | null;
  pounds: number;
}

export type MarketingPricingResult =
  | {
      outcome: 'priced';
      serviceId: string;
      charges: MarketingCharged[];
      /** Before VAT. */
      totalPounds: number;
      /** A line prices cartons and nobody counted them: the total is not the whole price. */
      cartonsNotRecorded: boolean;
    }
  | {
      outcome: 'unpriced';
      reason: MarketingUnpricedReason;
      currencyIds: string[];
      serviceIds: string[];
    };

// ── Exact arithmetic ────────────────────────────────────────────────────────

/** `over` is always positive, and `of` never negative. */
interface Fraction {
  of: bigint;
  over: bigint;
}

const halfUp = ({ of, over }: Fraction): bigint => (of * 2n + over) / (over * 2n);
const ceiling = ({ of, over }: Fraction): bigint => (of + over - 1n) / over;
const whole = (value: number | bigint): Fraction => ({ of: BigInt(value), over: 1n });
const larger = (left: Fraction, right: Fraction): Fraction =>
  left.of * right.over >= right.of * left.over ? left : right;

const READING_SCALE = 10_000n;
const forReading = ({ of, over }: Fraction): number =>
  Number(halfUp({ of: of * READING_SCALE, over })) / Number(READING_SCALE);

/** Ten-thousandths in a pound: what a rate is kept in. */
const RATE_SCALE = 10_000;
const RATE_ONE = BigInt(RATE_SCALE);
/** A day's highest believable rate, in pounds. */
export const MARKETING_MAX_RATE = 1_000_000;

/** A rate a person may type: more than zero, with four decimals at most. */
export const isMarketingRate = (value: number): boolean =>
  Number.isFinite(value) &&
  value > 0 &&
  value <= MARKETING_MAX_RATE &&
  Math.round(value * RATE_SCALE) / RATE_SCALE === value;

// ── The rule ────────────────────────────────────────────────────────────────

const rowsOf = (prices: MarketingPrices, serviceId: string): MarketingPriceRow[] =>
  prices.rows.filter((row) => row.serviceId === serviceId);

/** The one area an end is read as for a service: the nearest that its rows name, or none. */
const namedArea = (rows: readonly MarketingPriceRow[], chain: readonly string[]): string | null => {
  const named = new Set(
    rows.flatMap((row) =>
      row.route === null ? [] : [...row.route.fromAreaIds, ...row.route.toAreaIds],
    ),
  );
  return chain.find((areaId) => named.has(areaId)) ?? null;
};

/** The rows of a service that cover the way from one end to the other. */
const coveringRows = (
  rows: readonly MarketingPriceRow[],
  facts: MarketingShipmentFacts,
): MarketingPriceRow[] => {
  const from = namedArea(rows, facts.fromAreas);
  const to = namedArea(rows, facts.toAreas);
  return rows.filter(({ route }) => {
    if (route === null) return true;
    if (from === null || to === null) return false;
    const goes = route.fromAreaIds.includes(from) && route.toAreaIds.includes(to);
    const comesBack = route.fromAreaIds.includes(to) && route.toAreaIds.includes(from);
    return goes || (route.bothWays && comesBack);
  });
};

/** Which unit of these counts a currency: the one that names it, or else the one for the others. */
const coverOf = (prices: MarketingPrices): ((unit: MarketingAmountUnit, id: string) => boolean) => {
  const named = new Set(
    prices.units.flatMap((unit) => (unit.measure === 'amount' ? unit.coveredCurrencyIds : [])),
  );
  return (unit, id) =>
    unit.covers === 'named' ? unit.coveredCurrencyIds.includes(id) : !named.has(id);
};

const unpriced = (
  reason: MarketingUnpricedReason,
  about: { currencyIds?: string[]; serviceIds?: string[] } = {},
): MarketingPricingResult => ({
  outcome: 'unpriced',
  reason,
  currencyIds: about.currencyIds ?? [],
  serviceIds: about.serviceIds ?? [],
});

/** What a line charges for a count of units, in minor units of its currency. */
const lineAmount = (line: MarketingPriceLine, billed: Fraction): bigint => {
  const price = BigInt(toMinorUnits(line.price));
  if (line.first === null) return halfUp({ of: billed.of * price, over: billed.over });
  const after = billed.of - BigInt(line.first.units) * billed.over;
  const next = after > 0n ? after : 0n;
  const first = BigInt(toMinorUnits(line.first.price));
  return halfUp({ of: first * billed.over + next * price, over: billed.over });
};

export const priceMarketingShipment = (input: MarketingPricingInput): MarketingPricingResult => {
  const { prices, facts, poundIds } = input;

  // Which service: the one whose rows cover the route, or the one a person chose.
  const covering = new Map<string, MarketingPriceRow[]>();
  for (const serviceId of new Set(prices.rows.map((row) => row.serviceId))) {
    if (input.serviceId !== undefined && input.serviceId !== serviceId) continue;
    const rows = coveringRows(rowsOf(prices, serviceId), facts);
    if (rows.length > 0) covering.set(serviceId, rows);
  }
  if (covering.size > 1) return unpriced('severalServices', { serviceIds: [...covering.keys()] });
  const [found] = covering;
  if (found === undefined) return unpriced('noRoute');
  const [serviceId, rows] = found;

  const amounts = new Map<string, bigint>();
  for (const { currencyId, amount } of facts.amounts) {
    const minor = BigInt(toMinorUnits(amount));
    if (minor > 0n) amounts.set(currencyId, (amounts.get(currencyId) ?? 0n) + minor);
  }

  const unitByKey = new Map(prices.units.map((unit) => [unit.key, unit]));
  const lines = rows.flatMap((row) =>
    row.lines.flatMap(
      (line): { row: MarketingPriceRow; line: MarketingPriceLine; unit: MarketingPriceUnit }[] => {
        const unit = unitByKey.get(line.unitKey);
        return unit === undefined ? [] : [{ row, line, unit }];
      },
    ),
  );

  // 1. Every currency it carries is covered, unless the route is priced by fixed amounts alone.
  const covers = coverOf(prices);
  if (rows.some((row) => row.lines.length > 0)) {
    const missing = [...amounts.keys()].filter(
      (id) => !lines.some(({ unit }) => unit.measure === 'amount' && covers(unit, id)),
    );
    if (missing.length > 0) return unpriced('currencyNotCovered', { currencyIds: missing });
  }

  const noRate = new Set<string>();
  const rateOf = (currencyId: string): bigint => {
    if (poundIds.includes(currencyId)) return RATE_ONE;
    const rate = input.rates[currencyId];
    if (rate !== undefined && isMarketingRate(rate)) return BigInt(Math.round(rate * RATE_SCALE));
    noRate.add(currencyId);
    return RATE_ONE;
  };

  const charges: MarketingCharged[] = [];
  let total = 0n;
  const charge = (
    minor: bigint,
    currencyId: string,
    rest: Pick<MarketingCharged, 'rowKey' | 'unitKey' | 'units' | 'billedUnits'>,
  ): void => {
    const rate = rateOf(currencyId);
    const pounds = halfUp({ of: minor * rate, over: RATE_ONE });
    total += pounds;
    charges.push({
      ...rest,
      amount: fromMinorUnits(Number(minor)),
      currencyId,
      rate: poundIds.includes(currencyId) ? null : Number(rate) / RATE_SCALE,
      pounds: fromMinorUnits(Number(pounds)),
    });
  };

  // 2–3. The units a line counts: an amount in the unit's own currency, or the cartons.
  let cartonsNotRecorded = false;
  const counted = (unit: MarketingPriceUnit): Fraction | null => {
    if (unit.measure === 'cartons') {
      if (facts.cartons === null) cartonsNotRecorded = true;
      return whole(facts.cartons ?? 0).of === 0n
        ? null
        : { of: BigInt(facts.cartons ?? 0), over: BigInt(unit.size) };
    }
    const mine = [...amounts].filter(([id]) => covers(unit, id));
    if (mine.length === 0) return null;
    const size = BigInt(toMinorUnits(unit.size));
    // Nothing is converted when the shipment holds only the unit's own currency, so no rate is needed.
    if (mine.every(([id]) => id === unit.currencyId)) {
      return { of: mine.reduce((sum, [, minor]) => sum + minor, 0n), over: size };
    }
    const own = rateOf(unit.currencyId);
    return {
      of: mine.reduce((sum, [id, minor]) => sum + minor * rateOf(id), 0n),
      over: size * own,
    };
  };

  for (const { row, line, unit } of lines) {
    const units = counted(unit);
    if (units === null) continue;
    const rounded = unit.roundUp ? whole(ceiling(units)) : units;
    // 4–5. The minimum, then the charge.
    const billed = larger(rounded, whole(line.minimumUnits));
    charge(lineAmount(line, billed), line.currencyId, {
      rowKey: row.key,
      unitKey: unit.key,
      units: forReading(units),
      billedUnits: forReading(billed),
    });
  }
  for (const row of rows) {
    if (row.fixed === null) continue;
    charge(BigInt(toMinorUnits(row.fixed.amount)), row.fixed.currencyId, {
      rowKey: row.key,
      unitKey: null,
      units: null,
      billedUnits: null,
    });
  }

  if (noRate.size > 0) return unpriced('noRate', { currencyIds: [...noRate] });
  if (charges.length === 0) {
    return unpriced(cartonsNotRecorded ? 'cartonsNotRecorded' : 'nothingToCount');
  }
  return {
    outcome: 'priced',
    serviceId,
    charges,
    totalPounds: fromMinorUnits(Number(total)),
    cartonsNotRecorded,
  };
};
