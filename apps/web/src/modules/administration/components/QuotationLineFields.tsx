// One line of an RFQ on a quotation's form (P3 plan §6.2, §9.4; P3.W2): what was asked for, as text, and
// the boxes of what the supplier's paper offers of it. It holds nothing and reads nothing: the editor
// owns the form, its sums and its refusals, and hands each line its own.
//
// A line with every box empty is not offered, and says so; anything typed on it offers it, and its
// quantity and price are then required. Less than was asked is allowed and is only marked.
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  fromMinorUnits,
  type AdministrationRfqLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Field, Input } from '../../../shared/ui/form';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import {
  QUOTATION_NOTES_MAX,
  amountMinor,
  leadTimeOk,
  lineOffered,
  offeredInPart,
  offeredQtyOk,
  type QuotationFigure,
  type QuotationLineForm,
} from '../lib/quotation-form';

const R = 'administration.rfqs';
const P = 'administration.rfqs.quotations';

/** The boxes a save cannot go without once their line is offered, and the one that must be whole. */
export type OfferBox = 'qty' | 'price' | 'leadTime';

/** What the server refused of a line, in the reader's words: of the line itself, and of two boxes. */
export type LineWords = Record<'line' | 'qty' | 'price', string | undefined>;

export const QuotationLineFields = ({
  line,
  n,
  offer,
  total,
  words,
  isMissing,
  onType,
}: {
  line: AdministrationRfqLineDto;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  offer: QuotationLineForm;
  /** What it comes to, in piasters. */
  total: QuotationFigure;
  words: LineWords;
  isMissing: (box: OfferBox) => boolean;
  onType: (typed: Partial<Omit<QuotationLineForm, 'rfqLineId'>>) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const offered = lineOffered(offer);
  const box = (label: string): string => t(`${P}.lines.box`, { n, label });
  const unit = line.unitName === null ? '—' : localized(line.unitName, locale);
  return (
    <li
      data-quotation-line={line.lineId}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
    >
      <div className="space-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t('administration.purchaseRequests.editor.line', { n })}
        </span>
        {words.line !== undefined && (
          <p className="text-xs text-red-600 dark:text-red-400">{words.line}</p>
        )}
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-slate-800 dark:text-slate-100">
          <span>{localized(line.itemName, locale)}</span>
          <span
            dir="ltr"
            className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
          >
            {line.itemCode}
          </span>
          {line.stockTracked === false && (
            <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
          )}
        </p>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="whitespace-nowrap tabular-nums">
            {t(`${P}.lines.asked`)}: {formatNumber(line.qty, locale)}
          </span>
          <span>
            {t(`${R}.lines.unit`)}: {unit}
          </span>
          {line.notes !== null && (
            <span>
              {t(`${R}.lines.notes`)}: <span dir="auto">{line.notes}</span>
            </span>
          )}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label={t(`${P}.lines.offeredQty`)}
          required={offered}
          missing={isMissing('qty')}
          error={
            offer.offeredQty.trim() !== '' && !offeredQtyOk(offer.offeredQty, line.qty)
              ? t(`${P}.errors.qty`, {
                  min: formatNumber(1, locale),
                  max: formatNumber(line.qty, locale),
                })
              : words.qty
          }
        >
          <Input
            rule="integer"
            dir="ltr"
            aria-label={box(t(`${P}.lines.offeredQty`))}
            value={offer.offeredQty}
            onChange={(e) => onType({ offeredQty: e.target.value })}
          />
        </Field>
        <Field
          label={t(`${P}.lines.unitPrice`)}
          required={offered}
          missing={isMissing('price')}
          error={
            amountMinor(offer.unitPrice) === 'tooLarge'
              ? t(`${P}.errors.amount`)
              : total === 'tooLarge'
                ? t(`${P}.refusals.lineTooLarge`)
                : words.price
          }
        >
          <MoneyInput
            aria-label={box(t(`${P}.lines.unitPrice`))}
            value={offer.unitPrice}
            onChange={(unitPrice) => onType({ unitPrice })}
          />
        </Field>
        <Field
          label={t(`${P}.lines.leadTimeDays`)}
          missing={isMissing('leadTime')}
          error={leadTimeOk(offer.leadTimeDays) ? undefined : t(`${P}.errors.leadTime`)}
        >
          <Input
            rule="integer"
            dir="ltr"
            aria-label={box(t(`${P}.lines.leadTimeDays`))}
            value={offer.leadTimeDays}
            onChange={(e) => onType({ leadTimeDays: e.target.value })}
          />
        </Field>
      </div>
      <Field label={t(`${R}.lines.notes`)}>
        <Input
          dir="auto"
          aria-label={box(t(`${R}.lines.notes`))}
          maxLength={QUOTATION_NOTES_MAX}
          value={offer.notes}
          onChange={(e) => onType({ notes: e.target.value })}
        />
      </Field>

      <p className="flex flex-wrap items-center gap-2 text-sm text-slate-800 dark:text-slate-100">
        <span>
          {t(`${P}.lines.lineTotal`)}:{' '}
          <span className="whitespace-nowrap font-medium tabular-nums">
            {typeof total === 'number'
              ? formatMoney(fromMinorUnits(total), ADMINISTRATION_QUOTATION_CURRENCY, locale)
              : '—'}
          </span>
        </span>
        {!offered && <Badge size="sm">{t(`${P}.lines.notOffered`)}</Badge>}
        {offeredInPart(offer.offeredQty, line.qty) && (
          <Badge size="sm">{t(`${R}.comparison.marks.partial`)}</Badge>
        )}
      </p>
    </li>
  );
};
