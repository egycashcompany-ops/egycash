// A price table's shape, its problems, which one counts on a day, and a renewal's raise
// (docs/12-planning/marketing-module-design.md §5.7, §7.1). Every figure is invented.
import { describe, expect, it } from 'vitest';
import {
  MarketingPricesSchema,
  latestMarketingTableOn,
  marketingPriceProblems,
  raisedMarketingPrices,
  raisedPrice,
  routesMeet,
  type MarketingPriceLine,
  type MarketingPriceRow,
  type MarketingPrices,
  type MarketingPriceUnit,
} from './marketing-prices.js';

const id = (n: number): string => n.toString(16).padStart(24, '0');
const EGP = id(1);
const USD = id(2);
const CASH = id(10);
const FAST = id(11);
const [A, B, C] = [id(20), id(21), id(22)];

const unit = (over: Partial<Extract<MarketingPriceUnit, { measure: 'amount' }>> = {}) => ({
  key: 'u1',
  name: 'Local',
  measure: 'amount' as const,
  size: 100_000,
  currencyId: EGP,
  covers: 'named' as const,
  coveredCurrencyIds: [EGP],
  roundUp: true,
  ...over,
});
const cartons = {
  key: 'u9',
  name: 'Carton',
  measure: 'cartons' as const,
  size: 1,
  roundUp: true,
};
const line = (over: Partial<MarketingPriceLine> = {}): MarketingPriceLine => ({
  unitKey: 'u1',
  charge: 'each',
  price: 10,
  currencyId: EGP,
  minimumUnits: 0,
  first: null,
  ...over,
});
const row = (over: Partial<MarketingPriceRow> = {}): MarketingPriceRow => ({
  key: 'r1',
  name: '',
  serviceId: CASH,
  route: null,
  fixed: null,
  lines: [line()],
  ...over,
});
const route = (from: string[], to: string[], bothWays = false) => ({
  fromAreaIds: from,
  toAreaIds: to,
  bothWays,
});
const kinds = (prices: MarketingPrices, serviceIds = [CASH]): string[] =>
  marketingPriceProblems(prices, serviceIds).map(({ problem }) => problem);

describe('the shape', () => {
  const parses = (prices: unknown): boolean => MarketingPricesSchema.safeParse(prices).success;

  it('takes a table, an unfinished one and an empty one', () => {
    expect(parses({ units: [unit(), cartons], rows: [row()] })).toBe(true);
    expect(parses({ units: [], rows: [row({ lines: [] })] })).toBe(true);
    expect(parses({ units: [], rows: [] })).toBe(true);
  });

  it('refuses a unit that names no currency, and one for the others that names some', () => {
    expect(parses({ units: [unit({ coveredCurrencyIds: [] })], rows: [] })).toBe(false);
    expect(parses({ units: [unit({ covers: 'others' })], rows: [] })).toBe(false);
    expect(parses({ units: [unit({ covers: 'others', coveredCurrencyIds: [] })], rows: [] })).toBe(
      true,
    );
  });

  it('refuses a first block without its way of charging, and the way without its block', () => {
    const first = { units: 10, price: 500 };
    expect(parses({ units: [], rows: [row({ lines: [line({ first })] })] })).toBe(false);
    expect(parses({ units: [], rows: [row({ lines: [line({ charge: 'firstThenEach' })] })] })).toBe(
      false,
    );
    expect(
      parses({ units: [], rows: [row({ lines: [line({ charge: 'firstThenEach', first })] })] }),
    ).toBe(true);
  });

  it.each([
    ['a size of nothing', { units: [unit({ size: 0 })], rows: [] }],
    ['a third decimal', { units: [], rows: [row({ lines: [line({ price: 1.005 })] })] }],
    ['a price below zero', { units: [], rows: [row({ lines: [line({ price: -1 })] })] }],
    ['part of a carton', { units: [{ ...cartons, size: 1.5 }], rows: [] }],
    ['one key twice', { units: [unit(), unit()], rows: [] }],
    ['a unit priced twice in a row', { units: [], rows: [row({ lines: [line(), line()] })] }],
    ['an area named twice', { units: [], rows: [row({ route: route([A, A], [B]) })] }],
    ['a route with one end', { units: [], rows: [row({ route: route([A], []) })] }],
  ])('refuses %s', (_, prices) => {
    expect(parses(prices)).toBe(false);
  });
});

describe('routes that meet', () => {
  it.each([
    ['everywhere and anywhere', null, route([A], [B]), true],
    ['the same way', route([A], [B, C]), route([A], [C]), true],
    ['one end only', route([A], [B]), route([A], [C]), false],
    ['the way back, one way each', route([A], [B]), route([B], [A]), false],
    ['the way back of a two-way row', route([A], [B], true), route([B], [A]), true],
    ['two two-way rows of two pairs', route([A], [B], true), route([A], [C], true), false],
  ])('%s', (_, left, right, meet) => {
    expect(routesMeet(left, right)).toBe(meet);
    expect(routesMeet(right, left)).toBe(meet);
  });
});

describe('what a submission is refused for', () => {
  it('finds nothing wrong with a finished table', () => {
    const others = unit({ key: 'u2', currencyId: USD, covers: 'others', coveredCurrencyIds: [] });
    expect(
      kinds({
        units: [unit(), others, cartons],
        rows: [
          row({
            route: route([A], [B], true),
            lines: [line(), line({ unitKey: 'u2' }), line({ unitKey: 'u9' })],
          }),
          row({ key: 'r2', route: route([A], [C], true) }),
        ],
      }),
    ).toEqual([]);
  });

  it('names both rows that would charge for the same money', () => {
    const prices = { units: [unit()], rows: [row(), row({ key: 'r2', route: route([A], [B]) })] };
    expect(marketingPriceProblems(prices, [CASH])).toEqual([
      {
        problem: 'linesMeet',
        rowKey: 'r1',
        unitKey: 'u1',
        otherRowKey: 'r2',
        otherUnitKey: 'u1',
        serviceId: CASH,
      },
    ]);
  });

  it('sees one currency in two units, two units for the others, and two for cartons', () => {
    const pair = (left: MarketingPriceUnit, right: MarketingPriceUnit): string[] =>
      kinds({
        units: [left, right],
        rows: [row({ lines: [line({ unitKey: left.key }), line({ unitKey: right.key })] })],
      });
    const others = unit({ key: 'u2', covers: 'others', coveredCurrencyIds: [] });
    expect(pair(unit(), unit({ key: 'u2', coveredCurrencyIds: [USD, EGP] }))).toEqual([
      'linesMeet',
    ]);
    expect(pair(others, { ...others, key: 'u3' })).toEqual(['linesMeet']);
    expect(pair(cartons, { ...cartons, key: 'u8' })).toEqual(['linesMeet']);
    expect(pair(unit(), others)).toEqual([]);
    expect(pair(unit(), cartons)).toEqual([]);
  });

  it('lets two services price one route', () => {
    const prices = { units: [unit()], rows: [row(), row({ key: 'r2', serviceId: FAST })] };
    expect(kinds(prices, [CASH, FAST])).toEqual([]);
  });

  it('refuses two fixed amounts on one route, and takes one beside a line', () => {
    const fixed = { amount: 50, currencyId: EGP };
    const only = (key: string) => row({ key, lines: [], fixed });
    expect(kinds({ units: [], rows: [only('r1'), only('r2')] })).toEqual(['fixedMeet']);
    expect(kinds({ units: [unit()], rows: [row(), only('r2')] })).toEqual([]);
  });

  it('names an empty row, a missing unit, an unpriced unit and a service on one side only', () => {
    expect(kinds({ units: [], rows: [row({ lines: [] })] })).toEqual(['rowEmpty']);
    expect(kinds({ units: [], rows: [row()] })).toEqual(['unitMissing']);
    expect(kinds({ units: [unit(), cartons], rows: [row()] })).toEqual(['unitUnpriced']);
    expect(kinds({ units: [unit()], rows: [row()] }, [FAST])).toEqual([
      'serviceNotPriced',
      'serviceUnpriced',
    ]);
  });

  it('leaves the empty table of a contract that takes no prices yet alone', () => {
    expect(kinds({ units: [], rows: [] }, [])).toEqual([]);
    expect(kinds({ units: [], rows: [] })).toEqual(['serviceUnpriced']);
  });
});

describe('the latest table on a day', () => {
  const table = (name: string, effectiveFrom: string, activationNo: number | null) => ({
    name,
    effectiveFrom,
    activationNo,
  });
  const tables = [
    table('contract', '2026-01-01', 1),
    table('raise', '2026-07-01', 2),
    table('correction', '2026-07-01', 5),
    table('next year', '2027-01-01', 4),
    table('draft', '2026-03-01', null),
  ];

  it.each([
    ['2025-12-31', undefined],
    ['2026-01-01', 'contract'],
    ['2026-04-01', 'contract'],
    ['2026-07-01', 'correction'],
    ['2026-12-31', 'correction'],
    ['2027-06-01', 'next year'],
  ])('%s: %s', (day, name) => {
    expect(latestMarketingTableOn(tables, day)?.name).toBe(name);
    expect(latestMarketingTableOn([...tables].reverse(), day)?.name).toBe(name);
  });
});

describe('a raise', () => {
  it('rounds each price once, half up', () => {
    expect(raisedPrice(10, 1_000)).toBe(11);
    expect(raisedPrice(0.05, 1_000)).toBe(0.06);
    expect(raisedPrice(0.04, 1_000)).toBe(0.04);
    expect(raisedPrice(12.34, 0)).toBe(12.34);
  });

  it('raises prices and nothing else', () => {
    const prices: MarketingPrices = {
      units: [unit()],
      rows: [
        row({
          fixed: { amount: 100, currencyId: EGP },
          lines: [
            line({
              charge: 'firstThenEach',
              price: 20,
              minimumUnits: 3,
              first: { units: 5, price: 200 },
            }),
          ],
        }),
      ],
    };
    const raised = raisedMarketingPrices(prices, 500);
    expect(raised.units).toEqual(prices.units);
    expect(raised.rows[0]).toMatchObject({
      fixed: { amount: 105 },
      lines: [{ price: 21, minimumUnits: 3, first: { units: 5, price: 210 } }],
    });
  });
});
