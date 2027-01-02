// One line of a stock return's form (P6 plan §9.4; P6.W4b): a line of its issue, in the card every stock
// document's line has (`StockLineBoxes.tsx`), with how much of it came back, in what condition and why. It
// holds nothing and reads nothing: the editor owns the form, its figures and its refusals, and hands each line
// what is its own.
//
// THE ITEM IS THE ISSUE'S, so it is text and the card has no bin: a line none of which came back is left
// empty. The quantity is never filled in with what may still come back, and that is said only where it is
// known. More than it is red where it holds Save, and amber where it does not.
//
// ITS CONDITION AND ITS REASON are asked for once anything is typed on its card, and hold Save: the server
// takes no line without both, and neither is chosen for the writer. The words of «أخرى» wait for the posting.
//
// A WRONG QUANTITY IS SAID AS IT IS TYPED; a missing one once Save has asked for it, and not before.
import {
  ADMINISTRATION_STOCK_RETURN_CONDITIONS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  type AdministrationStockReturnLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Field, Input, Select } from '../../../shared/ui/form';
import { REASON_MAX } from '../lib/purchase-request-form';
import {
  overComeBack,
  stockReasonWordsMissing,
  stockReturnLineTyped,
  type StockReturnLineChange,
  type StockReturnLineErrors,
  type StockReturnLineForm,
} from '../lib/stock-return-form';
import { overReturnableWord, stockReturnRefusalSentence } from '../lib/stock-return-refusals';
import { LineItemText, LineNotesBox, StockLineCard } from './StockLineBoxes';
import { StockUnitMark } from './StockMoves';

const P = 'administration.stockReturns';
/** What a return to a supplier says of a line is said of a return to the store in the same words. */
const BACK = 'administration.supplierReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** The boxes of a line that can hold a save back. */
export type StockReturnBox = keyof StockReturnLineErrors;

/** What the server refused of a line, in words: of the line itself, and of its quantity. */
export type StockReturnLineWords = Record<'line' | 'qty', string | undefined>;

export const StockReturnLineFields = ({
  line,
  n,
  left,
  unitNow,
  errors,
  words,
  isMissing,
  onChange,
}: {
  line: StockReturnLineForm;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What may still come back of it, as last read; null while that is not known. */
  left: number | null;
  /** The unit its item has now, where the draft's record says that it changed. */
  unitNow: AdministrationStockReturnLineDto['unitNow'];
  /** What holds Save on it; undefined where nothing does. */
  errors: StockReturnLineErrors | undefined;
  words: StockReturnLineWords;
  isMissing: (box: StockReturnBox) => boolean;
  onChange: (change: StockReturnLineChange) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const nameOf = (label: string): string =>
    t('administration.rfqs.quotations.lines.box', { n, label });
  const wrong = errors?.qty ?? null;
  const qtyError =
    wrong === null || (line.qty.trim() === '' && !isMissing('qty'))
      ? words.qty
      : stockReturnRefusalSentence(wrong, locale, t);
  return (
    <StockLineCard mark={{ 'data-stock-return-line': line.issueLineId }} n={n} word={words.line}>
      <LineItemText
        line={line}
        left={
          left === null
            ? null
            : t(`${BACK}.lines.returnableIs`, { qty: formatNumber(left, locale) })
        }
      >
        <StockUnitMark of="stock-return" line={{ unitNow }} />
      </LineItemText>
      <Field
        label={t(`${STOCK}.lines.qty`)}
        missing={isMissing('qty')}
        error={qtyError}
        warning={
          left !== null && overComeBack(line, left)
            ? stockReturnRefusalSentence(overReturnableWord(left), locale, t)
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
      {stockReturnLineTyped(line) && (
        <>
          <Field label={t(`${P}.lines.condition`)} required missing={isMissing('condition')}>
            <Select
              aria-label={nameOf(t(`${P}.lines.condition`))}
              value={line.condition}
              onChange={(e) =>
                onChange({ condition: e.target.value as StockReturnLineForm['condition'] })
              }
            >
              <option value="">{t('common.select')}</option>
              {ADMINISTRATION_STOCK_RETURN_CONDITIONS.map((code) => (
                <option key={code} value={code}>
                  {t(`${P}.conditions.${code}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t(`${BACK}.lines.reasonCode`)} required missing={isMissing('reasonCode')}>
            <Select
              aria-label={nameOf(t(`${BACK}.lines.reasonCode`))}
              value={line.reasonCode}
              onChange={(e) =>
                onChange({ reasonCode: e.target.value as StockReturnLineForm['reasonCode'] })
              }
            >
              <option value="">{t('common.select')}</option>
              {ADMINISTRATION_STOCK_RETURN_REASONS.map((code) => (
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
              hint={stockReasonWordsMissing(line) ? t(`${BACK}.editor.neededToPost`) : undefined}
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
