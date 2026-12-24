// A price table: what one contract charges for the work, from one day on
// (docs/12-planning/marketing-module-design.md §5.7). The shapes, what is wrong with a table before it
// may be submitted, which of a contract's tables counts on a day, and a renewal's raise. How a table
// prices a shipment is `marketing-price-rule.ts`.
//
// Pure, and shared: the editor shows the same problems the server refuses. No figure here is a price:
// a table starts empty, and every value in it is typed by a person.
//
// Amounts are major units on the wire, as everywhere in the product, and whole minor units in storage
// and inside the arithmetic. A unit and a row carry a `key` the editor makes, so a line can name its
// unit, and a problem its row, before anything is saved.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { objectId } from '../common/index.js';
import { fromMinorUnits, toMinorUnits, MoneyAmountSchema } from './hr-payroll-money.js';

// ── The shape ───────────────────────────────────────────────────────────────

/** What a unit counts (§4.2). A measure exists only when some screen records it. */
export const MARKETING_MEASURES = ['amount', 'cartons'] as const;
export const MarketingMeasureSchema = z.enum(MARKETING_MEASURES);
export type MarketingMeasure = z.infer<typeof MarketingMeasureSchema>;

/** Whose money a unit of an amount counts: the currencies it names, or all that no unit names. */
export const MARKETING_UNIT_COVERS = ['named', 'others'] as const;
export const MarketingUnitCoversSchema = z.enum(MARKETING_UNIT_COVERS);
export type MarketingUnitCovers = z.infer<typeof MarketingUnitCoversSchema>;

/** Every unit at one price, or a first block at its own price and then each next unit. */
export const MARKETING_CHARGES = ['each', 'firstThenEach'] as const;
export const MarketingChargeSchema = z.enum(MARKETING_CHARGES);
export type MarketingCharge = z.infer<typeof MarketingChargeSchema>;

export const MARKETING_PRICE_MAX_UNITS = 20;
export const MARKETING_PRICE_MAX_ROWS = 300;
export const MARKETING_PRICE_MAX_AREAS = 300;
/** The most units a minimum or a first block names. */
export const MARKETING_PRICE_MAX_COUNT = 1_000_000;

const key = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/u);
const positiveAmount = MoneyAmountSchema.refine((value) => value > 0, {
  message: 'must be more than zero',
});
const price = MoneyAmountSchema.refine((value) => value >= 0, { message: 'must not be negative' });
const count = zod3Number().check(integer()).min(0).max(MARKETING_PRICE_MAX_COUNT);
const distinct = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;
const areas = z
  .array(objectId())
  .min(1)
  .max(MARKETING_PRICE_MAX_AREAS)
  .refine(distinct, { message: 'an area is named once' });

const unitCore = { key, name: z.string().trim().min(1).check(utf16Max(120)), roundUp: z.boolean() };

/** «الوحدة المحاسبية»: what a price counts, as so many pounds, dollars or cartons. */
export const MarketingPriceUnitSchema = z.discriminatedUnion('measure', [
  z
    .object({
      ...unitCore,
      measure: z.literal('amount'),
      /** In `currencyId`. */
      size: positiveAmount,
      currencyId: objectId(),
      covers: MarketingUnitCoversSchema,
      /** The currencies it names; empty when it covers the others. */
      coveredCurrencyIds: z.array(objectId()).max(50).refine(distinct, {
        message: 'a currency is named once',
      }),
    })
    .strict()
    .refine((unit) => (unit.covers === 'named') === unit.coveredCurrencyIds.length > 0, {
      path: ['coveredCurrencyIds'],
      message: 'a unit names its currencies, or covers the others',
    }),
  z
    .object({
      ...unitCore,
      measure: z.literal('cartons'),
      size: count.min(1),
    })
    .strict(),
]);
export type MarketingPriceUnit = z.infer<typeof MarketingPriceUnitSchema>;
export type MarketingAmountUnit = Extract<MarketingPriceUnit, { measure: 'amount' }>;

export const MarketingPriceLineSchema = z
  .object({
    unitKey: key,
    charge: MarketingChargeSchema,
    /** Of one unit; of each unit after the first block, for `firstThenEach`. */
    price,
    /** The currency of every price on the line. */
    currencyId: objectId(),
    minimumUnits: count,
    first: z
      .object({ units: count.min(1), price })
      .strict()
      .nullable(),
  })
  .strict()
  .refine((line) => (line.charge === 'firstThenEach') === (line.first !== null), {
    path: ['first'],
    message: 'a first block goes with firstThenEach, and only with it',
  });
export type MarketingPriceLine = z.infer<typeof MarketingPriceLineSchema>;

export const MarketingPriceRouteSchema = z
  .object({ fromAreaIds: areas, toAreaIds: areas, bothWays: z.boolean() })
  .strict();
export type MarketingPriceRoute = z.infer<typeof MarketingPriceRouteSchema>;

/** One row of the screen: a service on a route, and what it costs. */
export const MarketingPriceRowSchema = z
  .object({
    key,
    name: z.string().trim().check(utf16Max(200)),
    serviceId: objectId(),
    /** Null: everywhere. */
    route: MarketingPriceRouteSchema.nullable(),
    /** Once for the whole shipment. */
    fixed: z.object({ amount: positiveAmount, currencyId: objectId() }).strict().nullable(),
    lines: z
      .array(MarketingPriceLineSchema)
      .max(MARKETING_PRICE_MAX_UNITS)
      .refine((lines) => distinct(lines.map((line) => line.unitKey)), {
        message: 'a row prices a unit once',
      }),
  })
  .strict();
export type MarketingPriceRow = z.infer<typeof MarketingPriceRowSchema>;

const units = z
  .array(MarketingPriceUnitSchema)
  .max(MARKETING_PRICE_MAX_UNITS)
  .refine((rows) => distinct(rows.map((row) => row.key)), {
    message: 'a unit has a key of its own',
  });
const rows = z
  .array(MarketingPriceRowSchema)
  .max(MARKETING_PRICE_MAX_ROWS)
  .refine((list) => distinct(list.map((row) => row.key)), {
    message: 'a row has a key of its own',
  });

export const MarketingPricesSchema = z.object({ units, rows }).strict();
/** What a table holds: the units it counts in, and its rows. */
export type MarketingPrices = z.infer<typeof MarketingPricesSchema>;

/** `PUT /price-tables/:id`: the whole table. A table may be saved unfinished. */
export const SaveMarketingPriceTableSchema = z
  .object({ units, rows, version: zod3Number().check(integer()).min(0) })
  .strict();
export type SaveMarketingPriceTable = z.infer<typeof SaveMarketingPriceTableSchema>;

// ── What is wrong with a table (§5.7) ───────────────────────────────────────

export const MARKETING_PRICE_PROBLEMS = [
  /** Two lines of one service would both charge for the same money or count. */
  'linesMeet',
  /** Two fixed amounts of one service on routes that meet. */
  'fixedMeet',
  /** A line of a unit that is not in the table. */
  'unitMissing',
  /** A unit no line prices. */
  'unitUnpriced',
  /** A row with neither a line nor a fixed amount. */
  'rowEmpty',
  /** A row of a service the contract is not for, or that takes no prices yet. */
  'serviceNotPriced',
  /** A service of the contract that no row prices. */
  'serviceUnpriced',
] as const;
export type MarketingPriceProblemKind = (typeof MARKETING_PRICE_PROBLEMS)[number];

export interface MarketingPriceProblem {
  problem: MarketingPriceProblemKind;
  rowKey: string | null;
  unitKey: string | null;
  /** The other of two rows that meet, and its unit; the same row when two of its own lines do. */
  otherRowKey: string | null;
  otherUnitKey: string | null;
  serviceId: string | null;
}

const problemOf = (
  problem: MarketingPriceProblemKind,
  rest: Partial<Omit<MarketingPriceProblem, 'problem'>>,
): MarketingPriceProblem => ({
  problem,
  rowKey: null,
  unitKey: null,
  otherRowKey: null,
  otherUnitKey: null,
  serviceId: null,
  ...rest,
});

/** A route's directions: one, or two when it is priced both ways. */
const directionsOf = (route: MarketingPriceRoute): [readonly string[], readonly string[]][] =>
  route.bothWays
    ? [
        [route.fromAreaIds, route.toAreaIds],
        [route.toAreaIds, route.fromAreaIds],
      ]
    : [[route.fromAreaIds, route.toAreaIds]];

const share = (left: readonly string[], right: readonly string[]): boolean => {
  const named = new Set(left);
  return right.some((id) => named.has(id));
};

/**
 * Could one shipment travel both? By the areas as they are written, since an end of a shipment is
 * read as one area for a whole service (§6). A row for everywhere meets every route.
 */
export const routesMeet = (
  left: MarketingPriceRoute | null,
  right: MarketingPriceRoute | null,
): boolean =>
  left === null ||
  right === null ||
  directionsOf(left).some(([from, to]) =>
    directionsOf(right).some(
      ([otherFrom, otherTo]) => share(from, otherFrom) && share(to, otherTo),
    ),
  );

/** Would two units count one thing? Units of «the others» meet each other and no named currency. */
const unitsMeet = (left: MarketingPriceUnit, right: MarketingPriceUnit): boolean => {
  if (left.measure !== 'amount' || right.measure !== 'amount')
    return left.measure === right.measure;
  if (left.covers !== right.covers) return false;
  return left.covers === 'others' || share(left.coveredCurrencyIds, right.coveredCurrencyIds);
};

/**
 * Everything a submission is refused for, in the table's order. `serviceIds` are the contract's
 * services that take rows: those of the line `cashTransport` until M5. A contract with none of them
 * keeps an empty table, which has no problem.
 */
export const marketingPriceProblems = (
  prices: MarketingPrices,
  serviceIds: readonly string[],
): MarketingPriceProblem[] => {
  const problems: MarketingPriceProblem[] = [];
  const unitByKey = new Map(prices.units.map((unit) => [unit.key, unit]));

  for (const unit of prices.units) {
    if (!prices.rows.some((row) => row.lines.some((line) => line.unitKey === unit.key))) {
      problems.push(problemOf('unitUnpriced', { unitKey: unit.key }));
    }
  }

  prices.rows.forEach((row, index) => {
    const at = { rowKey: row.key, serviceId: row.serviceId };
    if (!serviceIds.includes(row.serviceId)) problems.push(problemOf('serviceNotPriced', at));
    if (row.lines.length === 0 && row.fixed === null) problems.push(problemOf('rowEmpty', at));
    for (const line of row.lines) {
      if (!unitByKey.has(line.unitKey)) {
        problems.push(problemOf('unitMissing', { ...at, unitKey: line.unitKey }));
      }
    }

    // This row's own lines with each other, then with each row after it, so a pair is named once.
    for (const other of prices.rows.slice(index)) {
      if (other.serviceId !== row.serviceId || !routesMeet(row.route, other.route)) continue;
      const same = other === row;
      if (!same && row.fixed !== null && other.fixed !== null) {
        problems.push(problemOf('fixedMeet', { ...at, otherRowKey: other.key }));
      }
      row.lines.forEach((line, position) => {
        const unit = unitByKey.get(line.unitKey);
        if (unit === undefined) return;
        for (const otherLine of same ? other.lines.slice(position + 1) : other.lines) {
          const otherUnit = unitByKey.get(otherLine.unitKey);
          if (otherUnit === undefined || !unitsMeet(unit, otherUnit)) continue;
          problems.push(
            problemOf('linesMeet', {
              ...at,
              unitKey: unit.key,
              otherRowKey: other.key,
              otherUnitKey: otherUnit.key,
            }),
          );
        }
      });
    }
  });

  for (const serviceId of serviceIds) {
    if (!prices.rows.some((row) => row.serviceId === serviceId)) {
      problems.push(problemOf('serviceUnpriced', { serviceId }));
    }
  }
  return problems;
};

// ── Which table counts on a day (§5.7) ──────────────────────────────────────

/** A table as its document dates it: the contract's start, or the annex's first day. */
export interface MarketingDatedTable {
  effectiveFrom: string;
  /** The order its document became active in; null while it has not. */
  activationNo: number | null;
}

/**
 * The contract's latest table on `day`: of the tables whose document became active and that start on or
 * before it, the one that starts last, and of two that start together, the one activated last, which is
 * how a correction wins. It says nothing of whether the contract covers the day.
 */
export const latestMarketingTableOn = <T extends MarketingDatedTable>(
  tables: readonly T[],
  day: string,
): T | null => {
  let latest: T | null = null;
  for (const table of tables) {
    if (table.activationNo === null || table.effectiveFrom > day) continue;
    if (
      latest === null ||
      table.effectiveFrom > latest.effectiveFrom ||
      (table.effectiveFrom === latest.effectiveFrom &&
        table.activationNo > (latest.activationNo ?? 0))
    ) {
      latest = table;
    }
  }
  return latest;
};

// ── A renewal's raise (§7.1) ────────────────────────────────────────────────

/** Hundredths of a percent in the whole: 10,000 basis points. */
export const BASIS_POINTS_IN_WHOLE = 10_000;

/** One price raised by `basisPoints`, rounded once, half up, to the hundredth. */
export const raisedPrice = (amount: number, basisPoints: number): number => {
  const whole = BigInt(BASIS_POINTS_IN_WHOLE);
  const raised = BigInt(toMinorUnits(amount)) * (whole + BigInt(basisPoints));
  return fromMinorUnits(Number((raised * 2n + whole) / (whole * 2n)));
};

/** Every price of a table raised alike. Sizes, minimums and routes stay. */
export const raisedMarketingPrices = (
  prices: MarketingPrices,
  basisPoints: number,
): MarketingPrices => ({
  units: prices.units,
  rows: prices.rows.map((row) => ({
    ...row,
    fixed:
      row.fixed === null
        ? null
        : { ...row.fixed, amount: raisedPrice(row.fixed.amount, basisPoints) },
    lines: row.lines.map((line) => ({
      ...line,
      price: raisedPrice(line.price, basisPoints),
      first:
        line.first === null
          ? null
          : { ...line.first, price: raisedPrice(line.first.price, basisPoints) },
    })),
  })),
});
