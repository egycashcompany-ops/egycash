// One line of an opening balance's form (P5 plan §9.4; P5.W2): an item as it was counted, how many, and what
// one of them cost, in the card and the boxes every stock document's line has (`StockLineBoxes.tsx`). It
// holds nothing and reads nothing: the editor owns the form and its refusals, and hands each line its own.
//
// THE COST MAY BE LEFT OUT, and empty means that nobody knows it: 0 is a cost. Its hint names the one unit it
// is the cost of. Where the item is counted in another unit since, both figures are asked for again; Save
// waits for the quantity alone, so what the cost was is only advice.
import { ADMINISTRATION_QUOTATION_CURRENCY, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatMoney } from '../../../shared/lib/format';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { Field } from '../../../shared/ui/form';
import { openingItemChange, type OpeningLineForm } from '../lib/opening-balance-form';
import { amountMinor, pounds } from '../lib/quotation-form';
import {
  LineItemBox,
  LineNotesBox,
  LineQtyBox,
  StockLineCard,
  lineUnit,
  rewriteWords,
} from './StockLineBoxes';

const P = 'administration.openingBalances';

/** The boxes of a line that can hold a save back. */
export type OpeningBox = 'item' | 'qty' | 'unitCost';

export const OpeningBalanceLineFields = ({
  line,
  n,
  itemWord,
  isMissing,
  onChange,
  onRemove,
}: {
  line: OpeningLineForm;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What is wrong with its item, in words: refused of it, or that an earlier line has it. */
  itemWord: string | undefined;
  isMissing: (box: OpeningBox) => boolean;
  onChange: (change: Partial<OpeningLineForm>) => void;
  onRemove: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const label = t('administration.stock.movements.columns.unitCost');
  const unit = lineUnit(line, locale);
  const unread = t(`${P}.refusals.unitChanged`);
  /** What one cost in the other unit, where that was an amount. */
  const costBefore = amountMinor(line.was?.unitCost ?? '');
  const costWas =
    typeof costBefore === 'number'
      ? rewriteWords(line, 'unitCost', locale, unread, (_was, units) =>
          t(`${P}.lines.costWas`, {
            cost: formatMoney(pounds(costBefore), ADMINISTRATION_QUOTATION_CURRENCY, locale),
            ...units,
          }),
        )
      : undefined;
  return (
    <StockLineCard mark={{ 'data-opening-line': line.key }} n={n} onRemove={onRemove}>
      <LineItemBox
        line={line}
        n={n}
        offers="stockedActive"
        missing={isMissing('item')}
        word={itemWord}
        onPick={(item) => onChange(openingItemChange(line, item))}
      />
      <LineQtyBox
        line={line}
        n={n}
        missing={isMissing('qty')}
        hint={
          unit === '' ? undefined : t('administration.purchaseRequests.editor.qtyHint', { unit })
        }
        unread={unread}
        onChange={(qty) => onChange({ qty })}
      />
      <Field
        label={label}
        missing={isMissing('unitCost')}
        error={
          amountMinor(line.unitCost) === 'tooLarge'
            ? t('administration.rfqs.quotations.errors.amount')
            : undefined
        }
        warning={costWas}
        hint={unit === '' ? t(`${P}.lines.costHintNoUnit`) : t(`${P}.lines.costHint`, { unit })}
      >
        <MoneyInput
          aria-label={t('administration.rfqs.quotations.lines.box', { n, label })}
          value={line.unitCost}
          onChange={(unitCost) => onChange({ unitCost })}
        />
      </Field>
      <LineNotesBox line={line} n={n} onChange={(notes) => onChange({ notes })} />
    </StockLineCard>
  );
};
