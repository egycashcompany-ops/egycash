// One line of a supplier return's form (P5 plan §9.4; P5.W4b): a line of its receipt, in the card every stock
// document's line has (`StockLineBoxes.tsx`), with how much of it goes back and why. It holds nothing and
// reads nothing: the editor owns the form, its figures and its refusals, and hands each line what is its own.
//
// THE ITEM IS THE RECEIPT'S, so it is text and the card has no bin: a line none of which goes back is left
// empty. The quantity is never filled in with what is left, and that is said only where it is known. More than
// it is red where it holds Save, and amber where it does not.
//
// GOODS SAY WHY, once anything is typed on their card, and the reason holds Save: the server takes no line
// without one. The words of «أخرى» wait for the posting. A correction of the receipt has one reason for every
// line, the answer to the form's question, so its cards ask for none.
//
// A WRONG QUANTITY IS SAID AS IT IS TYPED; a missing one once Save has asked for it, and not before.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Field, Input, Select } from '../../../shared/ui/form';
import { REASON_MAX } from '../lib/purchase-request-form';
import { returnRefusalSentence } from '../lib/refusals';
import {
  GOODS_RETURN_REASONS,
  overReturnable,
  reasonWordsMissing,
  returnLineTyped,
  type ReturnLineChange,
  type ReturnLineErrors,
  type ReturnLineForm,
} from '../lib/supplier-return-form';
import { type SupplierReturnKind } from '../lib/supplier-return-view';
import { LineItemText, LineNotesBox, StockLineCard } from './StockLineBoxes';

const P = 'administration.supplierReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** The boxes of a line that can hold a save back. */
export type ReturnBox = keyof ReturnLineErrors;

/** What the server refused of a line, in words: of the line itself, and of its quantity. */
export type ReturnLineWords = Record<'line' | 'qty', string | undefined>;

export const SupplierReturnLineFields = ({
  line,
  kind,
  n,
  left,
  errors,
  words,
  isMissing,
  onChange,
}: {
  line: ReturnLineForm;
  /** Which of the two the whole return is: goods alone are asked why. */
  kind: SupplierReturnKind;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What is left to return of it, as last read; null while that is not known. */
  left: number | null;
  /** What holds Save on it; undefined where nothing does. */
  errors: ReturnLineErrors | undefined;
  words: ReturnLineWords;
  isMissing: (box: ReturnBox) => boolean;
  onChange: (change: ReturnLineChange) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const nameOf = (label: string): string =>
    t('administration.rfqs.quotations.lines.box', { n, label });
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const wrong = errors?.qty ?? null;
  const qtyError =
    wrong === null || (line.qty.trim() === '' && !isMissing('qty'))
      ? words.qty
      : returnRefusalSentence(wrong, locale, t);
  return (
    <StockLineCard mark={{ 'data-return-line': line.grnLineId }} n={n} word={words.line}>
      <LineItemText
        line={line}
        left={left === null ? null : t(`${P}.lines.returnableIs`, { qty: quantity(left) })}
      />
      <Field
        label={t(`${STOCK}.lines.qty`)}
        missing={isMissing('qty')}
        error={qtyError}
        warning={
          left !== null && overReturnable(line, left)
            ? t(`${P}.lines.overReturnable`, { qty: quantity(left) })
            : undefined
        }
      >
        <Input
          rule="integer"
          dir="ltr"
          aria-label={nameOf(t(`${STOCK}.lines.qty`))}
          value={line.qty}
          onChange={(e) => onChange({ qty: e.target.value })}
        />
      </Field>
      {kind === 'goods' && returnLineTyped(line) && (
        <>
          <Field label={t(`${P}.lines.reasonCode`)} required missing={isMissing('reasonCode')}>
            <Select
              aria-label={nameOf(t(`${P}.lines.reasonCode`))}
              value={line.reasonCode}
              onChange={(e) =>
                onChange({ reasonCode: e.target.value as ReturnLineForm['reasonCode'] })
              }
            >
              <option value="">{t('common.select')}</option>
              {GOODS_RETURN_REASONS.map((code) => (
                <option key={code} value={code}>
                  {t(`${P}.reasonCodes.${code}`)}
                </option>
              ))}
            </Select>
          </Field>
          {line.reasonCode === 'other' && (
            <Field
              className="sm:col-span-2"
              label={t(`${STOCK}.lines.reason`)}
              hint={reasonWordsMissing(line) ? t(`${P}.editor.neededToPost`) : undefined}
            >
              <Input
                dir="auto"
                aria-label={nameOf(t(`${STOCK}.lines.reason`))}
                maxLength={REASON_MAX}
                value={line.reason}
                onChange={(e) => onChange({ reason: e.target.value })}
              />
            </Field>
          )}
        </>
      )}
      <LineNotesBox line={line} n={n} onChange={(notes) => onChange({ notes })} />
    </StockLineCard>
  );
};
