// A price table between the wire and the database: amounts in pounds and piasters on one side, whole
// hundredths on the other, and what a save changed, for the trail. Pure.
import { Types } from 'mongoose';
import {
  fromMinorUnits,
  toMinorUnits,
  type AuditChange,
  type MarketingPrices,
  type MarketingPriceUnit,
} from '@ecms/contracts';
import { isDeepStrictEqual } from 'node:util';
import { type MarketingPriceTableDoc, type PriceUnitSub } from './price-table.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

const storedUnit = (unit: MarketingPriceUnit): PriceUnitSub => {
  const core = { key: unit.key, name: unit.name, roundUp: unit.roundUp, measure: unit.measure };
  return unit.measure === 'cartons'
    ? {
        ...core,
        cartons: unit.size,
        sizeMinor: null,
        currencyId: null,
        covers: null,
        coveredCurrencyIds: [],
      }
    : {
        ...core,
        cartons: null,
        sizeMinor: toMinorUnits(unit.size),
        currencyId: oid(unit.currencyId),
        covers: unit.covers,
        coveredCurrencyIds: unit.coveredCurrencyIds.map(oid),
      };
};

export const storedPrices = (
  prices: MarketingPrices,
): Pick<MarketingPriceTableDoc, 'units' | 'rows'> => ({
  units: prices.units.map(storedUnit),
  rows: prices.rows.map((row) => ({
    key: row.key,
    name: row.name,
    serviceId: oid(row.serviceId),
    route:
      row.route === null
        ? null
        : {
            fromAreaIds: row.route.fromAreaIds.map(oid),
            toAreaIds: row.route.toAreaIds.map(oid),
            bothWays: row.route.bothWays,
          },
    fixed:
      row.fixed === null
        ? null
        : { amountMinor: toMinorUnits(row.fixed.amount), currencyId: oid(row.fixed.currencyId) },
    lines: row.lines.map((line) => ({
      unitKey: line.unitKey,
      charge: line.charge,
      priceMinor: toMinorUnits(line.price),
      currencyId: oid(line.currencyId),
      minimumUnits: line.minimumUnits,
      first:
        line.first === null
          ? null
          : { units: line.first.units, priceMinor: toMinorUnits(line.first.price) },
    })),
  })),
});

const wireUnit = (unit: PriceUnitSub): MarketingPriceUnit => {
  const core = { key: unit.key, name: unit.name, roundUp: unit.roundUp };
  return unit.measure === 'cartons'
    ? { ...core, measure: 'cartons', size: unit.cartons ?? 0 }
    : {
        ...core,
        measure: 'amount',
        size: fromMinorUnits(unit.sizeMinor ?? 0),
        currencyId: String(unit.currencyId),
        covers: unit.covers ?? 'named',
        coveredCurrencyIds: unit.coveredCurrencyIds.map(String),
      };
};

export const wirePrices = (
  table: Pick<MarketingPriceTableDoc, 'units' | 'rows'>,
): MarketingPrices => ({
  units: table.units.map(wireUnit),
  rows: table.rows.map((row) => ({
    key: row.key,
    name: row.name,
    serviceId: String(row.serviceId),
    route:
      row.route === null
        ? null
        : {
            fromAreaIds: row.route.fromAreaIds.map(String),
            toAreaIds: row.route.toAreaIds.map(String),
            bothWays: row.route.bothWays,
          },
    fixed:
      row.fixed === null
        ? null
        : {
            amount: fromMinorUnits(row.fixed.amountMinor),
            currencyId: String(row.fixed.currencyId),
          },
    lines: row.lines.map((line) => ({
      unitKey: line.unitKey,
      charge: line.charge,
      price: fromMinorUnits(line.priceMinor),
      currencyId: String(line.currencyId),
      minimumUnits: line.minimumUnits,
      first:
        line.first === null
          ? null
          : { units: line.first.units, price: fromMinorUnits(line.first.priceMinor) },
    })),
  })),
});

/** The areas and the currencies a table names, each once. */
export const namedInPrices = (
  prices: MarketingPrices,
): { areaIds: Set<string>; currencyIds: Set<string>; serviceIds: Set<string> } => ({
  areaIds: new Set(
    prices.rows.flatMap((row) =>
      row.route === null ? [] : [...row.route.fromAreaIds, ...row.route.toAreaIds],
    ),
  ),
  currencyIds: new Set([
    ...prices.units.flatMap((unit) =>
      unit.measure === 'amount' ? [unit.currencyId, ...unit.coveredCurrencyIds] : [],
    ),
    ...prices.rows.flatMap((row) => [
      ...(row.fixed === null ? [] : [row.fixed.currencyId]),
      ...row.lines.map((line) => line.currencyId),
    ]),
  ]),
  serviceIds: new Set(prices.rows.map((row) => row.serviceId)),
});

/** Every id of a table in the lower case a stored one prints in, so two can be compared. */
export const lowerCaseIds = (prices: MarketingPrices): MarketingPrices =>
  wirePrices(storedPrices(prices));

/**
 * What a save changed, as the trail keeps it: WHICH unit or row, by its place in the table counted
 * from 1, and never a figure or a name somebody may have written one in (§11). `old` is null for one
 * that was added, and `new` for one that was taken away.
 */
export const priceChanges = (before: MarketingPrices, after: MarketingPrices): AuditChange[] => {
  const changesOf = <T extends { key: string }>(
    field: string,
    old: readonly T[],
    now: readonly T[],
  ): AuditChange[] => {
    const wasAt = new Map(old.map((entry, index) => [entry.key, { entry, place: index + 1 }]));
    const kept = new Set(now.map((entry) => entry.key));
    return [
      ...now.flatMap((entry, index) => {
        const was = wasAt.get(entry.key);
        return was !== undefined && isDeepStrictEqual(was.entry, entry)
          ? []
          : [{ field, old: was?.place ?? null, new: index + 1 }];
      }),
      ...[...wasAt].flatMap(([key, was]) =>
        kept.has(key) ? [] : [{ field, old: was.place, new: null }],
      ),
    ];
  };
  return [
    ...changesOf('priceUnit', before.units, after.units),
    ...changesOf('priceRow', before.rows, after.rows),
  ];
};
