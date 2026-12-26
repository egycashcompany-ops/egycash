// The price rule (docs/12-planning/marketing-module-design.md §6). Every figure is invented.
import { describe, expect, it } from 'vitest';
import {
  isMarketingRate,
  priceMarketingShipment,
  type MarketingPricingInput,
  type MarketingShipmentFacts,
} from './marketing-price-rule.js';
import {
  type MarketingPriceLine,
  type MarketingPriceRow,
  type MarketingPriceUnit,
} from './marketing-prices.js';

const id = (n: number): string => n.toString(16).padStart(24, '0');
const EGP = id(1);
const USD = id(2);
const EUR = id(3);
const CASH = id(10);
const FAST = id(11);
const CAIRO = id(20);
const DISTRICT = id(21);
const NORTH = id(22);

const local: MarketingPriceUnit = {
  key: 'local',
  name: 'Local',
  measure: 'amount',
  size: 100_000,
  currencyId: EGP,
  covers: 'named',
  coveredCurrencyIds: [EGP],
  roundUp: true,
};
const foreign: MarketingPriceUnit = {
  key: 'foreign',
  name: 'Foreign',
  measure: 'amount',
  size: 10_000,
  currencyId: USD,
  covers: 'others',
  coveredCurrencyIds: [],
  roundUp: true,
};
const carton: MarketingPriceUnit = {
  key: 'carton',
  name: 'Carton',
  measure: 'cartons',
  size: 1,
  roundUp: true,
};

const line = (over: Partial<MarketingPriceLine> = {}): MarketingPriceLine => ({
  unitKey: 'local',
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
const facts = (over: Partial<MarketingShipmentFacts> = {}): MarketingShipmentFacts => ({
  fromAreas: [CAIRO],
  toAreas: [CAIRO],
  amounts: [{ currencyId: EGP, amount: 2_550_000 }],
  cartons: null,
  ...over,
});
const price = (
  rows: MarketingPriceRow[],
  over: Partial<Omit<MarketingPricingInput, 'prices'>> & { units?: MarketingPriceUnit[] } = {},
) => {
  const { units = [local, foreign, carton], ...rest } = over;
  return priceMarketingShipment({
    prices: { units, rows },
    facts: facts(),
    poundIds: [EGP],
    rates: {},
    ...rest,
  });
};
const total = (result: ReturnType<typeof price>): number | string =>
  result.outcome === 'priced' ? result.totalPounds : result.reason;

describe('the design’s own example', () => {
  const rows = [row({ lines: [line({ minimumUnits: 20 })] })];

  it('counts a part of a unit whole', () => {
    const result = price(rows);
    expect(result).toMatchObject({
      outcome: 'priced',
      serviceId: CASH,
      totalPounds: 260,
      charges: [{ rowKey: 'r1', unitKey: 'local', units: 25.5, billedUnits: 26, rate: null }],
    });
  });

  it('bills the minimum for a small shipment', () => {
    expect(
      total(price(rows, { facts: facts({ amounts: [{ currencyId: EGP, amount: 300_000 }] }) })),
    ).toBe(200);
  });
});

describe('counting', () => {
  it('keeps a part of a unit as it is when it is not rounded up, and rounds the amount once', () => {
    const units = [{ ...local, size: 3, roundUp: false }];
    // 1 ÷ 3 of a unit at 0.05 is 0.01666…: two piasters.
    expect(
      total(
        price([row({ lines: [line({ price: 0.05 })] })], {
          units,
          facts: facts({ amounts: [{ currencyId: EGP, amount: 1 }] }),
        }),
      ),
    ).toBe(0.02);
  });

  it('rounds half a piaster up', () => {
    const units = [{ ...local, size: 2, roundUp: false }];
    expect(
      total(
        price([row({ lines: [line({ price: 0.01 })] })], {
          units,
          facts: facts({ amounts: [{ currencyId: EGP, amount: 1 }] }),
        }),
      ),
    ).toBe(0.01);
  });

  it('adds up two entries of one currency before it counts', () => {
    const amounts = [
      { currencyId: EGP, amount: 60_000 },
      { currencyId: EGP, amount: 40_000 },
    ];
    expect(total(price([row()], { facts: facts({ amounts }) }))).toBe(10);
  });

  it('charges a first block, then each unit after it', () => {
    const rows = [
      row({
        lines: [line({ charge: 'firstThenEach', price: 7, first: { units: 10, price: 500 } })],
      }),
    ];
    const at = (amount: number) =>
      total(price(rows, { facts: facts({ amounts: [{ currencyId: EGP, amount }] }) }));
    expect(at(100_000)).toBe(500);
    expect(at(1_000_000)).toBe(500);
    expect(at(1_200_000)).toBe(514);
  });

  it('charges a fixed amount once, beside the lines', () => {
    expect(total(price([row({ fixed: { amount: 50, currencyId: EGP } })]))).toBe(310);
  });

  it('prices any shipment on a route of fixed amounts alone', () => {
    const rows = [row({ lines: [], fixed: { amount: 900, currencyId: EGP } })];
    expect(
      total(price(rows, { facts: facts({ amounts: [{ currencyId: EUR, amount: 5 }] }) })),
    ).toBe(900);
  });

  it('stays exact where a double would not', () => {
    const units = [{ ...local, size: 0.01, roundUp: false }];
    // 90 million pounds, a piaster at a time, at 9.99 each.
    expect(
      total(
        price([row({ lines: [line({ price: 9.99 })] })], {
          units,
          facts: facts({ amounts: [{ currencyId: EGP, amount: 90_000_000.01 }] }),
        }),
      ),
    ).toBe(89_910_000_009.99);
  });
});

describe('cartons', () => {
  const rows = [row({ lines: [line(), line({ unitKey: 'carton', price: 3 })] })];

  it('charges for the cartons that were counted', () => {
    expect(price(rows, { facts: facts({ cartons: 4 }) })).toMatchObject({
      totalPounds: 272,
      cartonsNotRecorded: false,
    });
  });

  it('prices the rest and says so when nobody counted them', () => {
    expect(price(rows)).toMatchObject({ totalPounds: 260, cartonsNotRecorded: true });
  });

  it('takes none for none, minimum or not', () => {
    const result = price(
      [row({ lines: [line(), line({ unitKey: 'carton', price: 3, minimumUnits: 10 })] })],
      { facts: facts({ cartons: 0 }) },
    );
    expect(result).toMatchObject({ totalPounds: 260, cartonsNotRecorded: false });
  });

  it('has no price for a route priced by cartons alone until they are counted', () => {
    const only = [row({ lines: [line({ unitKey: 'carton', price: 3 })] })];
    expect(total(price(only, { facts: facts({ amounts: [] }) }))).toBe('cartonsNotRecorded');
  });
});

describe('foreign money', () => {
  const rows = [row({ lines: [line(), line({ unitKey: 'foreign', price: 2, currencyId: USD })] })];

  it('turns the other currencies into the unit’s own through pounds, and the price into pounds', () => {
    // 11,000 euros at 60 are 660,000 pounds: 13,200 dollars at 50, with 10,000 more: 23,200.
    const result = price(rows, {
      facts: facts({
        amounts: [
          { currencyId: USD, amount: 10_000 },
          { currencyId: EUR, amount: 11_000 },
        ],
      }),
      rates: { [USD]: 50, [EUR]: 60 },
    });
    expect(result).toMatchObject({
      totalPounds: 300,
      charges: [{ units: 2.32, billedUnits: 3, amount: 6, currencyId: USD, rate: 50, pounds: 300 }],
    });
  });

  it('counts the unit’s own currency without a rate, but not its price', () => {
    const dollars = facts({ amounts: [{ currencyId: USD, amount: 10_000 }] });
    expect(price(rows, { facts: dollars })).toMatchObject({
      outcome: 'unpriced',
      reason: 'noRate',
      currencyIds: [USD],
    });
    const inPounds = [row({ lines: [line({ unitKey: 'foreign', price: 2 })] })];
    expect(total(price(inPounds, { facts: dollars }))).toBe(2);
  });

  it('meets each unit’s minimum on its own', () => {
    const both = [
      row({
        lines: [
          line({ minimumUnits: 20 }),
          line({ unitKey: 'foreign', price: 100, minimumUnits: 5 }),
        ],
      }),
    ];
    const amounts = [
      { currencyId: EGP, amount: 100_000 },
      { currencyId: USD, amount: 1 },
    ];
    expect(total(price(both, { facts: facts({ amounts }) }))).toBe(700);
  });

  it('has no price at all when one currency has no unit', () => {
    const amounts = [
      { currencyId: EGP, amount: 100_000 },
      { currencyId: EUR, amount: 1 },
    ];
    expect(price([row()], { facts: facts({ amounts }) })).toMatchObject({
      outcome: 'unpriced',
      reason: 'currencyNotCovered',
      currencyIds: [EUR],
    });
  });
});

describe('the route', () => {
  const route = (from: string[], to: string[], bothWays = false) => ({
    fromAreaIds: from,
    toAreaIds: to,
    bothWays,
  });

  it('goes one way, or both', () => {
    const back = facts({ fromAreas: [NORTH], toAreas: [CAIRO] });
    expect(total(price([row({ route: route([CAIRO], [NORTH]) })], { facts: back }))).toBe(
      'noRoute',
    );
    expect(total(price([row({ route: route([CAIRO], [NORTH], true) })], { facts: back }))).toBe(
      260,
    );
  });

  it('reads a small area as itself where the service names it, and as the larger one elsewhere', () => {
    const inside = facts({ fromAreas: [DISTRICT, CAIRO], toAreas: [CAIRO] });
    const larger = row({ route: route([CAIRO], [CAIRO]) });
    const smaller = row({
      key: 'r2',
      route: route([DISTRICT], [CAIRO]),
      lines: [line({ price: 1 })],
    });
    expect(total(price([larger], { facts: inside }))).toBe(260);
    expect(total(price([larger, smaller], { facts: inside }))).toBe(26);
  });

  it('is decided for each service on its own', () => {
    const inside = facts({ fromAreas: [DISTRICT, CAIRO], toAreas: [CAIRO] });
    const rows = [
      row({ route: route([CAIRO], [CAIRO]) }),
      row({ key: 'r2', serviceId: FAST, route: route([DISTRICT], [NORTH]) }),
    ];
    expect(price(rows, { facts: inside })).toMatchObject({ outcome: 'priced', serviceId: CASH });
  });

  it('is covered by a row for everywhere when a branch has no area', () => {
    const nowhere = facts({ fromAreas: [], toAreas: [CAIRO] });
    expect(total(price([row({ route: route([CAIRO], [CAIRO]) })], { facts: nowhere }))).toBe(
      'noRoute',
    );
    expect(total(price([row()], { facts: nowhere }))).toBe(260);
  });

  it('waits for a person when two services cover it, and prices the one they choose', () => {
    const rows = [row(), row({ key: 'r2', serviceId: FAST, lines: [line({ price: 1 })] })];
    expect(price(rows)).toMatchObject({
      outcome: 'unpriced',
      reason: 'severalServices',
      serviceIds: [CASH, FAST],
    });
    expect(total(price(rows, { serviceId: FAST }))).toBe(26);
  });
});

describe('nothing to charge for', () => {
  it('says so instead of answering zero', () => {
    expect(total(price([row()], { facts: facts({ amounts: [] }) }))).toBe('nothingToCount');
    expect(
      total(price([row()], { facts: facts({ amounts: [{ currencyId: EUR, amount: 0 }] }) })),
    ).toBe('nothingToCount');
    expect(total(price([]))).toBe('noRoute');
  });
});

describe('a rate', () => {
  it.each([
    [50, true],
    [47.1234, true],
    [0.0001, true],
    [47.12345, false],
    [0, false],
    [-1, false],
    [Number.NaN, false],
    [1_000_001, false],
  ])('%s: %s', (value, ok) => {
    expect(isMarketingRate(value)).toBe(ok);
  });
});
