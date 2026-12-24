// An accounting unit «وحدة محاسبية» of a price table (design §4.2, §5.7): what a price counts, as so many
// pounds, dollars or cartons. It goes into the table on the page, which is saved whole from there.
import { useEffect, useState } from 'react';
import {
  MARKETING_MEASURES,
  type MarketingCurrencyDto,
  type MarketingMeasure,
  type MarketingPriceUnit,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Checkbox, Field, Input, Select } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import {
  UNIT_NAME_MAX,
  unitFormFrom,
  unitFromForm,
  unitRequired,
  unitSizeWrong,
  withUnitCurrency,
  type UnitForm,
} from '../lib/price-forms';
import { newPriceKey } from '../lib/price-table';

const P = 'marketing.prices.unit';

/** The currencies to choose from: those in use, and the ones already named. */
export const choosableCurrencies = (
  currencies: readonly MarketingCurrencyDto[],
  named: readonly string[],
): { value: string; label: string }[] =>
  currencies
    .filter((currency) => currency.isActive || named.includes(currency.id))
    .map((currency) => ({ value: currency.id, label: currency.name }));

export const PriceUnitDialog = ({
  open,
  onClose,
  unit,
  currencies,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new unit. As it was when the dialog opened: another one starts the form again. */
  unit: MarketingPriceUnit | null;
  currencies: readonly MarketingCurrencyDto[];
  onSave: (unit: MarketingPriceUnit) => void;
}): JSX.Element => {
  const t = useT();
  const poundId = currencies.find((currency) => currency.isPound)?.id ?? '';
  const [form, setForm] = useState<UnitForm>(() => unitFormFrom(unit, poundId));
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setForm(unitFormFrom(unit, poundId));
    setTried(false);
  }, [open, unit]);
  const set = <K extends keyof UnitForm>(key: K, value: UnitForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const filled = unitRequired(form);
  const isAmount = form.measure === 'amount';
  const sizeWords = t(isAmount ? `${P}.size` : `${P}.cartons`);
  const required = useRequiredFields(
    [
      { key: 'name', label: t(`${P}.name`), ok: filled.name },
      { key: 'size', label: sizeWords, ok: filled.size },
      { key: 'currency', label: t(`${P}.currency`), ok: filled.currency },
      { key: 'covered', label: t(`${P}.covered`), ok: filled.covered },
    ],
    open,
  );
  const options = choosableCurrencies(currencies, [form.currencyId, ...form.coveredCurrencyIds]);
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      size="lg"
      title={t(unit === null ? `${P}.add` : `${P}.edit`)}
      required={required}
      onSave={() => {
        setTried(true);
        if (unitSizeWrong(form)) return;
        onSave(unitFromForm(form, unit?.key ?? newPriceKey()));
        onClose();
      }}
      busy={false}
      error={null}
      saveLabel={t('marketing.prices.keep')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t(`${P}.name`)} required missing={required.isMissing('name')}>
          <Input
            dir="auto"
            value={form.name}
            maxLength={UNIT_NAME_MAX}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field label={t(`${P}.measure`)}>
          <Select
            value={form.measure}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                measure: e.target.value as MarketingMeasure,
                size: '',
              }))
            }
          >
            {MARKETING_MEASURES.map((measure) => (
              <option key={measure} value={measure}>
                {t(`marketing.prices.measures.${measure}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={sizeWords}
          required
          missing={required.isMissing('size')}
          error={
            tried && unitSizeWrong(form)
              ? t(isAmount ? `${P}.errors.amount` : 'marketing.prices.errors.count')
              : undefined
          }
        >
          {isAmount ? (
            <MoneyInput value={form.size} onChange={(size) => set('size', size)} />
          ) : (
            <Input
              rule="integer"
              dir="ltr"
              value={form.size}
              onChange={(e) => set('size', e.target.value)}
            />
          )}
        </Field>
        {isAmount && (
          <>
            <Field label={t(`${P}.currency`)} required missing={required.isMissing('currency')}>
              <Select
                value={form.currencyId}
                onChange={(e) => setForm((prev) => withUnitCurrency(prev, e.target.value))}
              >
                <option value="">{t('common.select')}</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t(`${P}.covers`)} hint={t(`${P}.coversHint`)}>
              <Select
                value={form.covers}
                onChange={(e) => set('covers', e.target.value as UnitForm['covers'])}
              >
                <option value="named">{t(`${P}.coversNamed`)}</option>
                <option value="others">{t('marketing.prices.otherCurrencies')}</option>
              </Select>
            </Field>
            {form.covers === 'named' && (
              <Field label={t(`${P}.covered`)} required missing={required.isMissing('covered')}>
                <MultiSelect
                  clearable
                  showSelectedValues
                  fullWidth
                  panelWidth="w-full"
                  className="w-full"
                  label={t(`${P}.covered`)}
                  placeholder={t('common.select')}
                  options={options}
                  value={form.coveredCurrencyIds}
                  onChange={(ids) => set('coveredCurrencyIds', ids)}
                />
              </Field>
            )}
          </>
        )}
      </div>
      <Checkbox
        label={t(`${P}.roundUp`)}
        checked={form.roundUp}
        onChange={(e) => set('roundUp', e.target.checked)}
      />
    </FormDialog>
  );
};
