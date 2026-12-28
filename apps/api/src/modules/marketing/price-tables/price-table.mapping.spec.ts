import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type MarketingPrices } from '@ecms/contracts';
import {
  lowerCaseIds,
  namedInPrices,
  priceChanges,
  storedPrices,
  wirePrices,
} from './price-table.mapping';

const id = (): string => String(new Types.ObjectId());
const [pound, dollar, service, from, to] = [id(), id(), id(), id(), id()];

const prices = (): MarketingPrices => ({
  units: [
    {
      key: 'money',
      name: 'وحدة',
      roundUp: true,
      measure: 'amount',
      size: 1000.5,
      currencyId: pound,
      covers: 'named',
      coveredCurrencyIds: [pound],
    },
    { key: 'coins', name: 'كرتونة', roundUp: false, measure: 'cartons', size: 2 },
  ],
  rows: [
    {
      key: 'a',
      name: '',
      serviceId: service,
      route: { fromAreaIds: [from], toAreaIds: [to], bothWays: true },
      fixed: { amount: 12.34, currencyId: dollar },
      lines: [
        {
          unitKey: 'money',
          charge: 'firstThenEach',
          price: 0.29,
          currencyId: pound,
          minimumUnits: 0,
          first: { units: 5, price: 4.35 },
        },
      ],
    },
    { key: 'b', name: 'كل المناطق', serviceId: service, route: null, fixed: null, lines: [] },
  ],
});

describe('a price table between the wire and the database', () => {
  it('is kept in whole hundredths, and comes back as it was typed', () => {
    const stored = storedPrices(prices());
    expect(stored.units[0]).toMatchObject({ sizeMinor: 100_050, cartons: null });
    expect(stored.units[1]).toMatchObject({ sizeMinor: null, cartons: 2, covers: null });
    expect(stored.rows[0]?.fixed?.amountMinor).toBe(1234);
    expect(stored.rows[0]?.lines[0]).toMatchObject({
      priceMinor: 29,
      first: { units: 5, priceMinor: 435 },
    });
    expect(wirePrices(stored)).toEqual(prices());
  });

  it('names each area, currency and service once, by one spelling of its id', () => {
    const shouted = prices();
    shouted.rows = shouted.rows.map((row) => ({ ...row, serviceId: row.serviceId.toUpperCase() }));
    const named = namedInPrices(lowerCaseIds(shouted));
    expect([...named.areaIds].sort()).toEqual([from, to].sort());
    expect([...named.currencyIds].sort()).toEqual([pound, dollar].sort());
    expect([...named.serviceIds]).toEqual([service]);
  });
});

describe('what the trail says of a save', () => {
  it('is which unit and which row, by place, with no figure and no name', () => {
    const before = prices();
    const [first, second] = before.rows;
    const [money] = before.units;
    if (first === undefined || second === undefined || money === undefined) throw new Error('rows');
    const after: MarketingPrices = {
      units: [money, { key: 'new', name: 'سعر 7313', roundUp: true, measure: 'cartons', size: 1 }],
      rows: [{ ...second, name: 'سعر 7313' }, first],
    };
    const changes = priceChanges(before, after);
    expect(changes).toEqual([
      { field: 'priceUnit', old: null, new: 2 },
      { field: 'priceUnit', old: 2, new: null },
      { field: 'priceRow', old: 2, new: 1 },
    ]);
    expect(JSON.stringify(changes)).not.toContain('7313');
    expect(priceChanges(before, prices())).toEqual([]);
  });
});
