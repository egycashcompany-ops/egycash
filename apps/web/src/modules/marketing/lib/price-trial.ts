// «جرّب السعر» (design §6, §10): a shipment typed in by hand and priced by the rule itself
// (`priceMarketingShipment`) on the table as it stands on the screen, saved or not. Pure: this only turns
// the boxes into what the rule reads, and what it answers into lines of words.
//
// Until rates are kept (phase M4) the buying rate is typed: one for each foreign currency the table or the
// trial names.
import {
  isMarketingRate,
  MARKETING_PRICE_MAX_COUNT,
  priceMarketingShipment,
  type MarketingCharged,
  type MarketingCurrencyDto,
  type MarketingPrices,
  type MarketingPricingResult,
} from '@ecms/contracts';
import { formatNumber } from '../../../shared/lib/format';
import { wholeNumberOf } from './agreement-view';
import { amountOf } from './price-forms';
import { areaChain, currencyName, lineTexts, priceText, type PriceWords } from './price-table';

const P = 'marketing.prices.trial';

export interface TrialForm {
  fromAreaId: string;
  toAreaId: string;
  pounds: string;
  foreignId: string;
  foreign: string;
  /** By the currency's id. */
  rates: Record<string, string>;
  cartons: string;
  /** Chosen when the rows of two services cover the way. */
  serviceId: string;
}

export const EMPTY_TRIAL: TrialForm = {
  fromAreaId: '',
  toAreaId: '',
  pounds: '',
  foreignId: '',
  foreign: '',
  rates: {},
  cartons: '',
  serviceId: '',
};

/** The foreign currencies a rate may be needed for, in the list's order. */
export const ratedCurrencies = (
  prices: MarketingPrices,
  form: Pick<TrialForm, 'foreignId' | 'foreign'>,
  currencies: readonly MarketingCurrencyDto[],
): MarketingCurrencyDto[] => {
  const named = new Set([
    ...(amountOf(form.foreign) === null ? [] : [form.foreignId]),
    ...prices.units.flatMap((unit) => (unit.measure === 'amount' ? [unit.currencyId] : [])),
    ...prices.rows.flatMap((row) => [
      ...(row.fixed === null ? [] : [row.fixed.currencyId]),
      ...row.lines.map((line) => line.currencyId),
    ]),
  ]);
  return currencies.filter((currency) => !currency.isPound && named.has(currency.id));
};

/** A rate's box holds something that is no rate. */
export const rateWrong = (typed: string): boolean =>
  typed.trim() !== '' && !isMarketingRate(Number(typed));

/** The cartons' box holds something that is no number of them. */
export const cartonsWrong = (typed: string): boolean =>
  Number.isNaN(wholeNumberOf(typed, 0, MARKETING_PRICE_MAX_COUNT));

/** What the rule answers for the trial; null until both ends are chosen and something is carried. */
export const tryPrice = (
  form: TrialForm,
  prices: MarketingPrices,
  { areas, currencies }: Pick<PriceWords, 'areas' | 'currencies'>,
): MarketingPricingResult | null => {
  if (currencies === null || form.fromAreaId === '' || form.toAreaId === '') return null;
  const poundIds = currencies.filter((currency) => currency.isPound).map(({ id }) => id);
  const cartons = wholeNumberOf(form.cartons, 0, MARKETING_PRICE_MAX_COUNT);
  const amounts = [
    { currencyId: poundIds[0] ?? '', amount: amountOf(form.pounds) ?? 0 },
    { currencyId: form.foreignId, amount: amountOf(form.foreign) ?? 0 },
  ].filter(({ currencyId, amount }) => currencyId !== '' && amount > 0);
  if (Number.isNaN(cartons) || (amounts.length === 0 && (cartons ?? 0) === 0)) return null;
  return priceMarketingShipment({
    prices,
    facts: {
      fromAreas: areaChain(form.fromAreaId, areas),
      toAreas: areaChain(form.toAreaId, areas),
      amounts,
      cartons,
    },
    poundIds,
    rates: Object.fromEntries(
      Object.entries(form.rates).flatMap(([id, typed]) =>
        typed.trim() === '' || rateWrong(typed) ? [] : [[id, Number(typed)]],
      ),
    ),
    ...(form.serviceId === '' ? {} : { serviceId: form.serviceId }),
  });
};

/** One charge of the answer: what it is for, and how it was worked out. */
export const chargeText = (
  charge: MarketingCharged,
  prices: MarketingPrices,
  words: PriceWords,
): { name: string; working: string } => {
  const { t, locale } = words;
  const row = prices.rows.find((item) => item.key === charge.rowKey);
  const rate =
    charge.rate === null
      ? ''
      : ` × ${t(`${P}.rateOf`, {
          rate: formatNumber(charge.rate, locale, { maximumFractionDigits: 4 }),
          currency: currencyName(charge.currencyId, words),
        })}`;
  const line = row?.lines.find((item) => item.unitKey === charge.unitKey);
  if (charge.unitKey === null || line === undefined) {
    return {
      name: t(`${P}.fixed`),
      working: `${priceText(charge.amount, charge.currencyId, words)}${rate}`,
    };
  }
  const unit = prices.units.find((item) => item.key === charge.unitKey);
  const figure = (value: number): string =>
    formatNumber(value, locale, { maximumFractionDigits: 4 });
  const billed = charge.billedUnits ?? 0;
  const counted = unit?.roundUp === true ? Math.ceil(charge.units ?? 0) : (charge.units ?? 0);
  const units =
    billed === line.minimumUnits && counted < billed
      ? t(`${P}.underMinimum`, { units: figure(counted), billed: figure(billed) })
      : t(`${P}.units`, { units: figure(billed) });
  // A first block is a price of its own, so nothing multiplies it.
  return {
    name: unit?.name ?? '—',
    working: `${units}${line.first === null ? ' × ' : ' — '}${lineTexts(line, words).price}${rate}`,
  };
};
