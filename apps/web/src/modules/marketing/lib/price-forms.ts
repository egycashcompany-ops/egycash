// The two dialogs of a price table (design §5.7): a unit and a row, held as text, what each lacks, and what
// they put in the table. Pure. Nothing is sent from here: the table is saved whole from its page.
import {
  MARKETING_PRICE_MAX_COUNT,
  type MarketingCharge,
  type MarketingMeasure,
  type MarketingPriceLine,
  type MarketingPriceRow,
  type MarketingPriceUnit,
  type MarketingUnitCovers,
} from '@ecms/contracts';
import { wholeNumberOf } from './agreement-view';

export const UNIT_NAME_MAX = 120;
export const ROW_NAME_MAX = 200;

/** An amount's box: null while empty, and while it holds nothing but a point. */
export const amountOf = (typed: string): number | null => {
  const value = typed.trim();
  return value === '' || value === '.' || !Number.isFinite(Number(value)) ? null : Number(value);
};

// ── A unit ──────────────────────────────────────────────────────────────────

export interface UnitForm {
  name: string;
  measure: MarketingMeasure;
  /** In `currencyId` for an amount; a number of cartons otherwise. */
  size: string;
  currencyId: string;
  covers: MarketingUnitCovers;
  coveredCurrencyIds: string[];
  roundUp: boolean;
}

export const unitFormFrom = (unit: MarketingPriceUnit | null, poundId: string): UnitForm => ({
  name: unit?.name ?? '',
  measure: unit?.measure ?? 'amount',
  size: unit === null ? '' : String(unit.size),
  currencyId: unit?.measure === 'amount' ? unit.currencyId : poundId,
  covers: unit?.measure === 'amount' ? unit.covers : 'named',
  coveredCurrencyIds:
    unit?.measure === 'amount' ? unit.coveredCurrencyIds : poundId === '' ? [] : [poundId],
  roundUp: unit?.roundUp ?? true,
});

/** Its currency changed: a unit that counted that one currency counts the new one. */
export const withUnitCurrency = (form: UnitForm, currencyId: string): UnitForm => ({
  ...form,
  currencyId,
  coveredCurrencyIds:
    currencyId !== '' && form.coveredCurrencyIds.every((id) => id === form.currencyId)
      ? [currencyId]
      : form.coveredCurrencyIds,
});

/** Its size, when it is one: an amount above nothing, or a whole number of cartons. */
const unitSize = (form: UnitForm): number | null => {
  const size =
    form.measure === 'cartons'
      ? wholeNumberOf(form.size, 1, MARKETING_PRICE_MAX_COUNT)
      : amountOf(form.size);
  return size === null || Number.isNaN(size) || size <= 0 ? null : size;
};

export const unitRequired = (
  form: UnitForm,
): Record<'name' | 'size' | 'currency' | 'covered', boolean> => ({
  name: form.name.trim() !== '',
  size: form.size.trim() !== '',
  currency: form.measure === 'cartons' || form.currencyId !== '',
  covered:
    form.measure === 'cartons' || form.covers === 'others' || form.coveredCurrencyIds.length > 0,
});

/** Its size is filled in with what is no size. */
export const unitSizeWrong = (form: UnitForm): boolean =>
  form.size.trim() !== '' && unitSize(form) === null;

export const unitFromForm = (form: UnitForm, key: string): MarketingPriceUnit => {
  const core = { key, name: form.name.trim(), roundUp: form.roundUp, size: unitSize(form) ?? 0 };
  return form.measure === 'cartons'
    ? { ...core, measure: 'cartons' }
    : {
        ...core,
        measure: 'amount',
        currencyId: form.currencyId,
        covers: form.covers,
        coveredCurrencyIds: form.covers === 'others' ? [] : form.coveredCurrencyIds,
      };
};

// ── A row ───────────────────────────────────────────────────────────────────

export interface LineForm {
  /** Empty: the row does not price this unit. */
  charge: MarketingCharge | '';
  price: string;
  currencyId: string;
  minimumUnits: string;
  firstUnits: string;
  firstPrice: string;
}

export interface RowForm {
  name: string;
  serviceId: string;
  everywhere: boolean;
  fromAreaIds: string[];
  toAreaIds: string[];
  bothWays: boolean;
  /** By the unit's key. */
  lines: Record<string, LineForm>;
  fixedAmount: string;
  fixedCurrencyId: string;
}

const lineFormFrom = (
  line: MarketingPriceLine | undefined,
  unit: MarketingPriceUnit,
  poundId: string,
): LineForm => ({
  charge: line?.charge ?? '',
  price: line === undefined ? '' : String(line.price),
  // A unit is priced in the currency it counts, until another is chosen.
  currencyId: line?.currencyId ?? (unit.measure === 'amount' ? unit.currencyId : poundId),
  minimumUnits: line === undefined || line.minimumUnits === 0 ? '' : String(line.minimumUnits),
  firstUnits: line?.first ? String(line.first.units) : '',
  firstPrice: line?.first ? String(line.first.price) : '',
});

export const rowFormFrom = (
  row: MarketingPriceRow | null,
  units: readonly MarketingPriceUnit[],
  { serviceIds, poundId }: { serviceIds: readonly string[]; poundId: string },
): RowForm => ({
  name: row?.name ?? '',
  // A service taken off the contract since is no choice any more: the row asks for another.
  serviceId:
    row === null ? (serviceIds[0] ?? '') : serviceIds.includes(row.serviceId) ? row.serviceId : '',
  everywhere: row !== null && row.route === null,
  fromAreaIds: row?.route?.fromAreaIds ?? [],
  toAreaIds: row?.route?.toAreaIds ?? [],
  bothWays: row?.route?.bothWays ?? true,
  lines: Object.fromEntries(
    units.map((unit) => [
      unit.key,
      lineFormFrom(
        row?.lines.find((line) => line.unitKey === unit.key),
        unit,
        poundId,
      ),
    ]),
  ),
  fixedAmount: row?.fixed ? String(row.fixed.amount) : '',
  fixedCurrencyId: row?.fixed?.currencyId ?? poundId,
});

export type LineField = 'price' | 'currency' | 'firstUnits' | 'firstPrice';
export const LINE_FIELDS: readonly LineField[] = ['firstUnits', 'firstPrice', 'price', 'currency'];

/** Which of a priced line's required boxes are filled; all of them, for a unit the row does not price. */
export const lineRequired = (line: LineForm): Record<LineField, boolean> => {
  const first = line.charge === 'firstThenEach';
  return {
    price: line.charge === '' || amountOf(line.price) !== null,
    currency: line.charge === '' || line.currencyId !== '',
    firstUnits: !first || line.firstUnits.trim() !== '',
    firstPrice: !first || amountOf(line.firstPrice) !== null,
  };
};

/** Its first block is counted by what is no number of units. */
export const firstUnitsWrong = (line: LineForm): boolean =>
  line.charge === 'firstThenEach' &&
  Number.isNaN(wholeNumberOf(line.firstUnits, 1, MARKETING_PRICE_MAX_COUNT));

export const minimumWrong = (line: LineForm): boolean =>
  line.charge !== '' &&
  Number.isNaN(wholeNumberOf(line.minimumUnits, 0, MARKETING_PRICE_MAX_COUNT));

export const rowRequired = (
  form: RowForm,
): Record<'service' | 'from' | 'to' | 'fixedCurrency', boolean> => ({
  service: form.serviceId !== '',
  from: form.everywhere || form.fromAreaIds.length > 0,
  to: form.everywhere || form.toAreaIds.length > 0,
  fixedCurrency: (amountOf(form.fixedAmount) ?? 0) <= 0 || form.fixedCurrencyId !== '',
});

export const rowFromForm = (
  form: RowForm,
  units: readonly MarketingPriceUnit[],
  key: string,
): MarketingPriceRow => {
  const fixed = amountOf(form.fixedAmount);
  return {
    key,
    name: form.name.trim(),
    serviceId: form.serviceId,
    route: form.everywhere
      ? null
      : { fromAreaIds: form.fromAreaIds, toAreaIds: form.toAreaIds, bothWays: form.bothWays },
    // Nothing is a price of its own kind; an amount of zero is no amount.
    fixed:
      fixed === null || fixed <= 0 ? null : { amount: fixed, currencyId: form.fixedCurrencyId },
    lines: units.flatMap((unit): MarketingPriceLine[] => {
      const line = form.lines[unit.key];
      if (line === undefined || line.charge === '') return [];
      return [
        {
          unitKey: unit.key,
          charge: line.charge,
          price: amountOf(line.price) ?? 0,
          currencyId: line.currencyId,
          minimumUnits: wholeNumberOf(line.minimumUnits, 0, MARKETING_PRICE_MAX_COUNT) ?? 0,
          first:
            line.charge === 'firstThenEach'
              ? {
                  units: wholeNumberOf(line.firstUnits, 1, MARKETING_PRICE_MAX_COUNT) ?? 1,
                  price: amountOf(line.firstPrice) ?? 0,
                }
              : null,
        },
      ];
    }),
  };
};
