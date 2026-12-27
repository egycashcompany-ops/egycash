// One line of a goods receipt's form (P5 plan §9.4; P5.W3b): a line of its order, in the card every stock
// document's line has (`StockLineBoxes.tsx`), with what came of it, what was taken in, and why the rest was
// refused. It holds nothing and reads nothing: the editor owns the form, its figures and its refusals, and
// hands each line what is its own.
//
// THE ITEM IS THE ORDER'S, so it is text and the card has no bin: a line nothing came of is left empty.
//
// WHAT IS STILL TO COME IS SAID ONLY WHERE IT IS KNOWN. More delivered than that is amber, for it may well
// have come: what is above it cannot be taken in. The reason that fits is named, and never chosen for the
// writer.
//
// WHY THE REST WAS REFUSED is asked for only while something is, and never holds Save: a draft may lack it,
// and its posting will not.
//
// A WRONG COUNT IS SAID AS IT IS TYPED; a missing one once Save has asked for it, and not before.
import {
  ADMINISTRATION_REJECTION_REASONS,
  type AdministrationGoodsReceiptLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Field, Input, Select } from '../../../shared/ui/form';
import {
  acceptedOverToCome,
  deliveredOverToCome,
  reasonMissing,
  refusedQty,
  type ReceiptLineChange,
  type ReceiptLineErrors,
  type ShownReceiptLine,
} from '../lib/goods-receipt-form';
import { REASON_MAX } from '../lib/purchase-request-form';
import { receiptRefusalSentence } from '../lib/refusals';
import { Figure } from './DocumentFacts';
import { LineNotesBox, StockLineCard } from './StockLineBoxes';
import { StockUnitMark } from './StockMoves';

const P = 'administration.goodsReceipts';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** The boxes of a line that can hold a save back. */
export type ReceiptBox = keyof ReceiptLineErrors;

/** What the server refused of a line, in words: of the line itself, and of what was accepted of it. */
export type ReceiptLineWords = Record<'line' | 'accepted', string | undefined>;

export const GoodsReceiptLineFields = ({
  line,
  n,
  toCome,
  unitNow,
  errors,
  words,
  isMissing,
  onChange,
}: {
  line: ShownReceiptLine;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What is still to come of it, as last read; null while that is not known. */
  toCome: number | null;
  /** The unit its item is counted in now, where a stored draft's line says it is another. */
  unitNow: AdministrationGoodsReceiptLineDto['unitNow'];
  /** What is wrong with its counts; undefined where nothing is. */
  errors: ReceiptLineErrors | undefined;
  words: ReceiptLineWords;
  isMissing: (box: ReceiptBox) => boolean;
  onChange: (change: ReceiptLineChange) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const nameOf = (label: string): string =>
    t('administration.rfqs.quotations.lines.box', { n, label });
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const refused = refusedQty(line);
  const wanted = reasonMissing(line);
  const neededToPost = t(`${P}.editor.neededToPost`);
  const errorOf = (box: ReceiptBox): string | undefined => {
    const word = errors?.[box] ?? null;
    return word === null || (line[box].trim() === '' && !isMissing(box))
      ? undefined
      : receiptRefusalSentence(word, locale, t);
  };
  return (
    <StockLineCard mark={{ 'data-receipt-line': line.poLineId }} n={n} word={words.line}>
      <div className="space-y-1 sm:col-span-2">
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-slate-800 dark:text-slate-100">
          <span>{localized(line.itemName, locale)}</span>
          <span
            dir="ltr"
            className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
          >
            {line.itemCode}
          </span>
        </p>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {t(`${STOCK}.lines.unit`)}:{' '}
            {line.unitName === null ? '—' : localized(line.unitName, locale)}
          </span>
          {toCome !== null && (
            <span className="whitespace-nowrap tabular-nums">
              {t(`${P}.lines.toComeIs`, { qty: quantity(toCome) })}
            </span>
          )}
        </p>
        <StockUnitMark of="receipt" line={{ unitNow }} />
      </div>
      <Field
        label={t(`${P}.lines.delivered`)}
        missing={isMissing('delivered')}
        error={errorOf('delivered')}
        warning={deliveredOverToCome(line, toCome) ? t(`${P}.lines.surplus`) : undefined}
      >
        <Input
          rule="integer"
          dir="ltr"
          aria-label={nameOf(t(`${P}.lines.delivered`))}
          value={line.delivered}
          onChange={(e) => onChange({ delivered: e.target.value })}
        />
      </Field>
      <Field
        label={t(`${P}.lines.accepted`)}
        missing={isMissing('accepted')}
        error={errorOf('accepted') ?? words.accepted}
        warning={
          toCome !== null && acceptedOverToCome(line, toCome)
            ? t(`${P}.lines.overToCome`, { qty: quantity(toCome) })
            : undefined
        }
      >
        <Input
          rule="integer"
          dir="ltr"
          aria-label={nameOf(t(`${P}.lines.accepted`))}
          value={line.accepted}
          onChange={(e) => onChange({ accepted: e.target.value })}
        />
      </Field>
      {refused !== null && <Figure label={t(`${P}.lines.refused`)} value={quantity(refused)} />}
      {refused !== null && refused > 0 && (
        <>
          <Field
            label={t(`${P}.lines.reasonCode`)}
            hint={wanted === 'reasonCode' ? neededToPost : undefined}
          >
            <Select
              aria-label={nameOf(t(`${P}.lines.reasonCode`))}
              value={line.reasonCode}
              onChange={(e) =>
                onChange({ reasonCode: e.target.value as ShownReceiptLine['reasonCode'] })
              }
            >
              <option value="">{t('common.select')}</option>
              {ADMINISTRATION_REJECTION_REASONS.map((code) => (
                <option key={code} value={code}>
                  {t(`${P}.rejectionReasons.${code}`)}
                </option>
              ))}
            </Select>
          </Field>
          {line.reasonCode === 'other' && (
            <Field
              className="sm:col-span-2"
              label={t(`${STOCK}.lines.reason`)}
              hint={wanted === 'reason' ? neededToPost : undefined}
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
