// A row of a price table (design §5.7): a service between two groups of areas, how each accounting unit is
// charged on it, and an amount once a shipment. As the owner's approved drawing has it. It goes into the
// table on the page, which is saved whole from there.
import { useEffect, useState } from 'react';
import {
  type Locale,
  type MarketingCharge,
  type MarketingContractServiceDto,
  type MarketingPriceRow,
  type MarketingPriceUnit,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Field, Input, Select, Switch } from '../../../shared/ui/form';
import { useRequiredFields, type RequiredFields } from '../../../shared/ui/required-fields';
import {
  LINE_FIELDS,
  ROW_NAME_MAX,
  firstUnitsWrong,
  lineRequired,
  minimumWrong,
  rowFormFrom,
  rowFromForm,
  rowRequired,
  type LineForm,
  type RowForm,
} from '../lib/price-forms';
import { newPriceKey, type PriceWords } from '../lib/price-table';
import { choosableCurrencies } from './PriceUnitDialog';

const P = 'marketing.prices.row';

const CHARGES: readonly (MarketingCharge | '')[] = ['', 'each', 'firstThenEach'];
const chargeKey = (charge: MarketingCharge | ''): string =>
  `${P}.charges.${charge === '' ? 'none' : charge}`;

/** How one unit is charged on the row. */
const LineFields = ({
  unit,
  line,
  onChange,
  currencies,
  required,
  tried,
}: {
  unit: MarketingPriceUnit;
  line: LineForm;
  onChange: (line: LineForm) => void;
  currencies: readonly { value: string; label: string }[];
  required: RequiredFields;
  /** The dialog was confirmed, so a wrong number is said. */
  tried: boolean;
}): JSX.Element => {
  const t = useT();
  const set = <K extends keyof LineForm>(key: K, value: LineForm[K]): void =>
    onChange({ ...line, [key]: value });
  const missing = (field: (typeof LINE_FIELDS)[number]): boolean =>
    required.isMissing(`${unit.key}-${field}`);
  const first = line.charge === 'firstThenEach';
  // Every unit has the same boxes, so each says whose it is to who hears the page.
  const named = (label: string): { 'aria-label': string } => ({
    'aria-label': `${label} (${unit.name})`,
  });
  return (
    <fieldset
      className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
      data-price-line={unit.key}
    >
      <legend className="px-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
        <span dir="auto">{unit.name}</span>
      </legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t(`${P}.charge`)}>
          <Select
            {...named(t(`${P}.charge`))}
            value={line.charge}
            onChange={(e) => set('charge', e.target.value as LineForm['charge'])}
          >
            {CHARGES.map((charge) => (
              <option key={charge} value={charge}>
                {t(chargeKey(charge))}
              </option>
            ))}
          </Select>
        </Field>
        {line.charge !== '' && (
          <>
            <Field label={t(`${P}.currency`)} required missing={missing('currency')}>
              <Select
                {...named(t(`${P}.currency`))}
                value={line.currencyId}
                onChange={(e) => set('currencyId', e.target.value)}
              >
                <option value="">{t('common.select')}</option>
                {currencies.map((currency) => (
                  <option key={currency.value} value={currency.value}>
                    {currency.label}
                  </option>
                ))}
              </Select>
            </Field>
            {first && (
              <>
                <Field
                  label={t(`${P}.firstUnits`)}
                  required
                  missing={missing('firstUnits')}
                  error={
                    tried && firstUnitsWrong(line) ? t('marketing.prices.errors.count') : undefined
                  }
                >
                  <Input
                    {...named(t(`${P}.firstUnits`))}
                    rule="integer"
                    dir="ltr"
                    value={line.firstUnits}
                    onChange={(e) => set('firstUnits', e.target.value)}
                  />
                </Field>
                <Field label={t(`${P}.firstPrice`)} required missing={missing('firstPrice')}>
                  <MoneyInput
                    {...named(t(`${P}.firstPrice`))}
                    value={line.firstPrice}
                    onChange={(price) => set('firstPrice', price)}
                  />
                </Field>
              </>
            )}
            <Field
              label={t(first ? `${P}.nextPrice` : `${P}.price`)}
              required
              missing={missing('price')}
            >
              <MoneyInput
                {...named(t(first ? `${P}.nextPrice` : `${P}.price`))}
                value={line.price}
                onChange={(price) => set('price', price)}
              />
            </Field>
            <Field
              label={t(`${P}.minimumUnits`)}
              hint={t(`${P}.minimumUnitsHint`)}
              error={
                tried && minimumWrong(line) ? t('marketing.prices.errors.countOrNone') : undefined
              }
            >
              <Input
                {...named(t(`${P}.minimumUnits`))}
                rule="integer"
                dir="ltr"
                value={line.minimumUnits}
                onChange={(e) => set('minimumUnits', e.target.value)}
              />
            </Field>
          </>
        )}
      </div>
    </fieldset>
  );
};

export const PriceRowDialog = ({
  open,
  onClose,
  row,
  units,
  services,
  words,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new row. As it was when the dialog opened: another one starts the form again. */
  row: MarketingPriceRow | null;
  units: readonly MarketingPriceUnit[];
  /** The contract's services that take rows. */
  services: readonly MarketingContractServiceDto[];
  words: PriceWords;
  onSave: (row: MarketingPriceRow) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const currencies = words.currencies ?? [];
  const start = (): RowForm =>
    rowFormFrom(row, units, {
      serviceIds: services.map((service) => service.id),
      poundId: currencies.find((currency) => currency.isPound)?.id ?? '',
    });
  const [form, setForm] = useState<RowForm>(start);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setForm(start());
    setTried(false);
  }, [open, row]);
  const set = <K extends keyof RowForm>(key: K, value: RowForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const filled = rowRequired(form);
  const lineOf = (unit: MarketingPriceUnit): LineForm | undefined => form.lines[unit.key];
  const required = useRequiredFields(
    [
      { key: 'service', label: t(`${P}.service`), ok: filled.service },
      { key: 'from', label: t(`${P}.from`), ok: filled.from },
      { key: 'to', label: t(`${P}.to`), ok: filled.to },
      ...units.flatMap((unit) => {
        const line = lineOf(unit);
        if (line === undefined) return [];
        const ok = lineRequired(line);
        const price = line.charge === 'firstThenEach' ? 'nextPrice' : 'price';
        return LINE_FIELDS.map((field) => ({
          key: `${unit.key}-${field}`,
          label: `${t(`${P}.${field === 'price' ? price : field}`)} (${unit.name})`,
          ok: ok[field],
        }));
      }),
      { key: 'fixedCurrency', label: t(`${P}.fixedCurrency`), ok: filled.fixedCurrency },
    ],
    open,
  );
  const wrongNumber = units.some((unit) => {
    const line = lineOf(unit);
    return line !== undefined && (minimumWrong(line) || firstUnitsWrong(line));
  });
  // Chosen where there is a choice, and where the row's own service is no longer in the contract.
  const asksService =
    services.length > 1 ||
    (row !== null && !services.some((service) => service.id === row.serviceId));

  const namedAreas = new Set([...form.fromAreaIds, ...form.toAreaIds]);
  const areaOptions = words.areas
    .filter((area) => area.isActive || namedAreas.has(area.id))
    .map((area) => ({ value: area.id, label: localized(area.name, locale) }));
  const currencyOptions = choosableCurrencies(currencies, [
    form.fixedCurrencyId,
    ...Object.values(form.lines).map((line) => line.currencyId),
  ]);
  const areaPicker = (key: 'fromAreaIds' | 'toAreaIds', label: string): JSX.Element => (
    <MultiSelect
      clearable
      showSelectedValues
      summaryMax={Math.max(areaOptions.length, 1)}
      fullWidth
      panelWidth="w-full"
      className="w-full"
      label={label}
      placeholder={t('common.select')}
      options={areaOptions}
      value={form[key]}
      onChange={(ids) => set(key, ids)}
    />
  );
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      size="lg"
      tall
      title={t(row === null ? `${P}.add` : `${P}.edit`)}
      required={required}
      onSave={() => {
        setTried(true);
        if (wrongNumber) return;
        onSave(rowFromForm(form, units, row?.key ?? newPriceKey()));
        onClose();
      }}
      busy={false}
      error={null}
      saveLabel={t('marketing.prices.keep')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t(`${P}.name`)}
          hint={t(`${P}.nameHint`)}
          {...(asksService ? {} : { className: 'sm:col-span-2' })}
        >
          <Input
            dir="auto"
            value={form.name}
            maxLength={ROW_NAME_MAX}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        {asksService && (
          <Field label={t(`${P}.service`)} required missing={required.isMissing('service')}>
            <Select value={form.serviceId} onChange={(e) => set('serviceId', e.target.value)}>
              {form.serviceId === '' && <option value="">{t('common.select')}</option>}
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {localized(service.name, locale)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Switch
          className="sm:col-span-2"
          label={t(`${P}.everywhere`)}
          description={t(`${P}.everywhereHint`)}
          checked={form.everywhere}
          onChange={(e) => set('everywhere', e.target.checked)}
        />
        {!form.everywhere && (
          <>
            <Field label={t(`${P}.from`)} required missing={required.isMissing('from')}>
              {areaPicker('fromAreaIds', t(`${P}.from`))}
            </Field>
            <Field label={t(`${P}.to`)} required missing={required.isMissing('to')}>
              {areaPicker('toAreaIds', t(`${P}.to`))}
            </Field>
            <Switch
              className="sm:col-span-2"
              label={t(`${P}.bothWays`)}
              checked={form.bothWays}
              onChange={(e) => set('bothWays', e.target.checked)}
            />
          </>
        )}
      </div>

      {units.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.noUnits`)}</p>
      )}
      {units.map((unit) => {
        const line = lineOf(unit);
        return line === undefined ? null : (
          <LineFields
            key={unit.key}
            unit={unit}
            line={line}
            currencies={currencyOptions}
            required={required}
            tried={tried}
            onChange={(next) =>
              setForm((prev) => ({ ...prev, lines: { ...prev.lines, [unit.key]: next } }))
            }
          />
        );
      })}

      <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-2">
        <Field label={t(`${P}.fixedAmount`)} hint={t(`${P}.fixedAmountHint`)}>
          <MoneyInput value={form.fixedAmount} onChange={(value) => set('fixedAmount', value)} />
        </Field>
        <Field label={t(`${P}.fixedCurrency`)} missing={required.isMissing('fixedCurrency')}>
          <Select
            value={form.fixedCurrencyId}
            onChange={(e) => set('fixedCurrencyId', e.target.value)}
          >
            <option value="">{t('common.select')}</option>
            {currencyOptions.map((currency) => (
              <option key={currency.value} value={currency.value}>
                {currency.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </FormDialog>
  );
};
