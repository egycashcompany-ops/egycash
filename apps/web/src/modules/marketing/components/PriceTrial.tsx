// «جرّب السعر» (design §6, §10): type a shipment, and read what the table on the screen charges for it,
// line by line. It sends nothing and saves nothing; the rule is the one the shipments will be priced by.
import { useMemo, useState } from 'react';
import {
  type Locale,
  type MarketingPriceTableDto,
  type MarketingPrices,
  type MarketingPricingResult,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatMoney, localized } from '../../../shared/lib/format';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { Field, Input, Select } from '../../../shared/ui/form';
import { currencyName, joined, type PriceWords } from '../lib/price-table';
import {
  EMPTY_TRIAL,
  cartonsWrong,
  chargeText,
  rateWrong,
  ratedCurrencies,
  tryPrice,
  type TrialForm,
} from '../lib/price-trial';

const P = 'marketing.prices.trial';

/** The charges and their total, or why the shipment has no price. */
const TrialAnswer = ({
  result,
  prices,
  services,
  words,
}: {
  result: MarketingPricingResult;
  prices: MarketingPrices;
  services: MarketingPriceTableDto['services'];
  words: PriceWords;
}): JSX.Element => {
  const t = useT();
  const { locale } = words;
  if (result.outcome === 'unpriced') {
    const about =
      result.currencyIds.length > 0
        ? result.currencyIds.map((id) => currencyName(id, words))
        : result.serviceIds.map((id) => {
            const service = services.find((row) => row.id === id);
            return service === undefined ? '—' : localized(service.name, locale);
          });
    return (
      <p
        className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        data-trial-unpriced={result.reason}
      >
        {t(`${P}.unpriced.${result.reason}`, { about: joined(about, locale) })}
      </p>
    );
  }
  return (
    <div data-trial-total={result.totalPounds}>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {result.charges.map((charge, index) => {
          const { name, working } = chargeText(charge, prices, words);
          return (
            <li key={index} className="flex items-start justify-between gap-4 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium text-slate-800 dark:text-slate-100" dir="auto">
                  {name}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{working}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                {formatMoney(charge.pounds, 'EGP', locale)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="flex items-center justify-between gap-4 border-t border-slate-200 pt-3 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100">
        <span>{t(`${P}.total`)}</span>
        <span className="whitespace-nowrap tabular-nums">
          {formatMoney(result.totalPounds, 'EGP', locale)}
        </span>
      </p>
      {result.cartonsNotRecorded && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          {t(`${P}.cartonsNotRecorded`)}
        </p>
      )}
    </div>
  );
};

export const PriceTrial = ({
  prices,
  services,
  words,
  className,
}: {
  /** The table as it stands on the screen, saved or not. */
  prices: MarketingPrices;
  services: MarketingPriceTableDto['services'];
  words: PriceWords;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [form, setForm] = useState<TrialForm>(EMPTY_TRIAL);
  const set = <K extends keyof TrialForm>(key: K, value: TrialForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const { currencies, areas } = words;

  const areaOptions = areas
    .filter((area) => area.isActive)
    .map((area) => ({ value: area.id, label: localized(area.name, locale) }));
  const foreign = (currencies ?? []).filter((currency) => currency.isActive && !currency.isPound);
  const rated = ratedCurrencies(prices, form, currencies ?? []);
  // A service is asked for only where the rows of several cover the way.
  const unchosen = useMemo(
    () => tryPrice({ ...form, serviceId: '' }, prices, { areas, currencies }),
    [form, prices, areas, currencies],
  );
  const several = unchosen?.outcome === 'unpriced' && unchosen.reason === 'severalServices';
  // One chosen for another way, or for rows since changed, is no choice here.
  const serviceId = several && unchosen.serviceIds.includes(form.serviceId) ? form.serviceId : '';
  const result =
    serviceId === '' ? unchosen : tryPrice({ ...form, serviceId }, prices, { areas, currencies });

  const areaField = (key: 'fromAreaId' | 'toAreaId', label: string): JSX.Element => (
    <Field label={label}>
      <SearchableSelect
        ariaLabel={label}
        options={areaOptions}
        value={form[key]}
        onChange={(id) => set(key, id)}
      />
    </Field>
  );
  return (
    <Card {...(className === undefined ? {} : { className })}>
      <CardHeader title={t(`${P}.title`)} />
      <CardBody>
        {currencies === null ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('marketing.prices.currenciesFailed')}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {areaField('fromAreaId', t(`${P}.from`))}
              {areaField('toAreaId', t(`${P}.to`))}
              <Field label={t(`${P}.pounds`)}>
                <MoneyInput value={form.pounds} onChange={(value) => set('pounds', value)} />
              </Field>
              <Field
                label={t(`${P}.cartons`)}
                error={
                  cartonsWrong(form.cartons) ? t('marketing.prices.errors.countOrNone') : undefined
                }
              >
                <Input
                  rule="integer"
                  dir="ltr"
                  value={form.cartons}
                  onChange={(e) => set('cartons', e.target.value)}
                />
              </Field>
              <Field label={t(`${P}.foreignCurrency`)}>
                <Select value={form.foreignId} onChange={(e) => set('foreignId', e.target.value)}>
                  <option value="">{t(`${P}.noForeign`)}</option>
                  {foreign.map((currency) => (
                    <option key={currency.id} value={currency.id}>
                      {currency.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {form.foreignId !== '' && (
                <Field label={t(`${P}.foreign`)}>
                  <MoneyInput value={form.foreign} onChange={(value) => set('foreign', value)} />
                </Field>
              )}
              {rated.map((currency) => (
                <Field
                  key={currency.id}
                  label={t(`${P}.rate`, { currency: currency.name })}
                  error={rateWrong(form.rates[currency.id] ?? '') ? t(`${P}.rateWrong`) : undefined}
                >
                  <Input
                    rule="decimal"
                    dir="ltr"
                    value={form.rates[currency.id] ?? ''}
                    onChange={(e) => set('rates', { ...form.rates, [currency.id]: e.target.value })}
                  />
                </Field>
              ))}
              {several && (
                <Field label={t('marketing.prices.row.service')}>
                  <Select value={serviceId} onChange={(e) => set('serviceId', e.target.value)}>
                    <option value="">{t('common.select')}</option>
                    {services
                      .filter((service) => unchosen.serviceIds.includes(service.id))
                      .map((service) => (
                        <option key={service.id} value={service.id}>
                          {localized(service.name, locale)}
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
            </div>
            <div
              aria-live="polite"
              className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
            >
              {result === null ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.hint`)}</p>
              ) : (
                <TrialAnswer result={result} prices={prices} services={services} words={words} />
              )}
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
};
