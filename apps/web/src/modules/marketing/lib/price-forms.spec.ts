// The unit's and the row's dialogs: what each lacks, and that what they put in the table is what the
// contract takes and what the dialog opens with again.
import { describe, expect, it } from 'vitest';
import { SaveMarketingPriceTableSchema, type MarketingPriceRow } from '@ecms/contracts';
import { AREA, CURRENCY, PRICES, SERVICE_ID } from '../screen-fixtures';
import {
  amountOf,
  firstUnitsWrong,
  lineRequired,
  minimumWrong,
  rowFormFrom,
  rowFromForm,
  rowRequired,
  unitFormFrom,
  unitFromForm,
  unitRequired,
  unitSizeWrong,
  withUnitCurrency,
  type LineForm,
} from './price-forms';

const NEW = { serviceIds: [SERVICE_ID], poundId: CURRENCY.pound };
const accepted = (prices: object): boolean =>
  SaveMarketingPriceTableSchema.safeParse({ ...prices, version: 0 }).success;

describe('a unit', () => {
  it('starts as an amount of pounds, and asks for its name and size', () => {
    const form = unitFormFrom(null, CURRENCY.pound);
    expect(unitRequired(form)).toEqual({ name: false, size: false, currency: true, covered: true });
    // Filled in with what is no size: wrong, and never called empty.
    expect(unitRequired({ ...form, size: '0' }).size).toBe(true);
    expect(['', '0', '5'].map((size) => unitSizeWrong({ ...form, size }))).toEqual([
      false,
      true,
      false,
    ]);
    expect(unitSizeWrong({ ...form, measure: 'cartons', size: '1000001' })).toBe(true);
    expect(unitRequired({ ...form, coveredCurrencyIds: [] }).covered).toBe(false);
    expect(unitRequired({ ...form, covers: 'others', coveredCurrencyIds: [] }).covered).toBe(true);
  });

  it('counts the currency it is sized in until another is named', () => {
    const form = unitFormFrom(null, CURRENCY.pound);
    expect(withUnitCurrency(form, CURRENCY.dollar).coveredCurrencyIds).toEqual([CURRENCY.dollar]);
    const both = { ...form, coveredCurrencyIds: [CURRENCY.pound, CURRENCY.dollar] };
    expect(withUnitCurrency(both, CURRENCY.dollar).coveredCurrencyIds).toHaveLength(2);
  });

  it('comes back from its form as it was, and as the contract takes it', () => {
    const units = PRICES.units.map((unit) =>
      unitFromForm(unitFormFrom(unit, CURRENCY.pound), unit.key),
    );
    expect(units).toEqual(PRICES.units);
    const cartons = unitFromForm(
      { ...unitFormFrom(null, CURRENCY.pound), name: 'كرتونة', measure: 'cartons', size: '2' },
      'box',
    );
    expect(cartons).toEqual({
      key: 'box',
      name: 'كرتونة',
      measure: 'cartons',
      size: 2,
      roundUp: true,
    });
    expect(accepted({ units: [...units, cartons], rows: [] })).toBe(true);
  });

  it('reads an amount’s box, a lone point as nothing', () => {
    expect(['', '.', ' 2.5 ', 'x'].map(amountOf)).toEqual([null, null, 2.5, null]);
  });
});

describe('a row', () => {
  it('asks for its areas unless it covers everywhere, and a currency for a fixed amount', () => {
    const form = rowFormFrom(null, PRICES.units, NEW);
    expect(rowRequired(form)).toEqual({
      service: true,
      from: false,
      to: false,
      fixedCurrency: true,
    });
    expect(rowRequired({ ...form, everywhere: true })).toMatchObject({ from: true, to: true });
    expect(rowRequired({ ...form, fixedAmount: '5', fixedCurrencyId: '' }).fixedCurrency).toBe(
      false,
    );
  });

  it('offers each unit in the currency it counts, and asks only for what its way of charging needs', () => {
    const form = rowFormFrom(null, PRICES.units, NEW);
    expect(form.lines.usd?.currencyId).toBe(CURRENCY.dollar);
    const line = form.lines.egp as LineForm;
    expect(Object.values(lineRequired(line))).not.toContain(false);
    expect(lineRequired({ ...line, charge: 'each' })).toMatchObject({
      price: false,
      firstUnits: true,
    });
    expect(lineRequired({ ...line, charge: 'firstThenEach' })).toMatchObject({
      firstUnits: false,
      firstPrice: false,
    });
    const first: LineForm = { ...line, charge: 'firstThenEach', firstUnits: '0' };
    expect(lineRequired(first).firstUnits).toBe(true);
    expect(firstUnitsWrong(first)).toBe(true);
    expect(firstUnitsWrong({ ...first, firstUnits: '5' })).toBe(false);
    expect(firstUnitsWrong({ ...first, charge: 'each' })).toBe(false);
    expect(minimumWrong({ ...line, charge: 'each', minimumUnits: '1.5' })).toBe(true);
    expect(minimumWrong({ ...line, charge: '', minimumUnits: '1.5' })).toBe(false);
  });

  it('asks for another service when its own was taken off the contract', () => {
    const row = PRICES.rows[0] as MarketingPriceRow;
    const form = rowFormFrom({ ...row, serviceId: 'gone' }, PRICES.units, NEW);
    expect(form.serviceId).toBe('');
    expect(rowRequired(form).service).toBe(false);
  });

  it('comes back from its form as it was, and as the contract takes it', () => {
    const row = PRICES.rows[0] as MarketingPriceRow;
    expect(rowFromForm(rowFormFrom(row, PRICES.units, NEW), PRICES.units, row.key)).toEqual(row);
    const form = rowFormFrom(null, PRICES.units, NEW);
    const written = rowFromForm(
      {
        ...form,
        fromAreaIds: [AREA.cairo],
        toAreaIds: [AREA.delta],
        fixedAmount: '0',
        lines: {
          ...form.lines,
          egp: {
            ...(form.lines.egp as LineForm),
            charge: 'firstThenEach',
            price: '1.5',
            firstUnits: '5',
            firstPrice: '20',
          },
        },
      },
      PRICES.units,
      'new',
    );
    expect(written).toMatchObject({
      fixed: null,
      lines: [{ unitKey: 'egp', price: 1.5, minimumUnits: 0, first: { units: 5, price: 20 } }],
    });
    expect(accepted({ ...PRICES, rows: [written] })).toBe(true);
  });
});
