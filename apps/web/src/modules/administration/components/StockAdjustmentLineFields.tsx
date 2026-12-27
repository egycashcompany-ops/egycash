// One line of a stock adjustment's form (P5 plan §9.4; P5.W1c), a card as the purchase request's editor
// draws its own, of the boxes every stock document's line has (`StockLineBoxes.tsx`) and its own two. It
// holds nothing and reads nothing: the editor owns the form, its figures and its refusals, and hands each
// line what is its own.
//
// THE KIND COMES FIRST and has no default, for it says whether the line adds or takes out. The reasons
// are that kind's, so their box waits for it.
//
// WHAT IS ON HAND IS SAID WHERE A LINE TAKES OUT, and only as far as it is known: a stored draft gives its
// items' own figure, 0 among them; any other item no stock of which shows is said to show none; and one
// whose figure is not known has its unit alone. More than there is turns amber, for the save takes it
// and the last approval is what refuses it.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Field, Input, Select } from '../../../shared/ui/form';
import { REASON_MAX } from '../lib/purchase-request-form';
import {
  itemChange,
  takesOut,
  withKind,
  type AdjustmentLineForm,
} from '../lib/stock-adjustment-form';
import { LineItemBox, LineNotesBox, LineQtyBox, StockLineCard, lineUnit } from './StockLineBoxes';

const P = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';

/** The boxes of a line that a save cannot go without. */
export type AdjustmentBox = 'kind' | 'item' | 'qty' | 'reasonCode';

/** What the server refused of a line, in the reader's words: of the line itself, and of its item. */
export type AdjustmentLineWords = Record<'line' | 'item', string | undefined>;

export const StockAdjustmentLineFields = ({
  line,
  n,
  onHand,
  left,
  words,
  isMissing,
  onChange,
  onRemove,
}: {
  line: AdjustmentLineForm;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What the store holds of its item; `none` when no stock of it shows, undefined when not known. */
  onHand: number | 'none' | undefined;
  /** What there is for this line, when it takes out more than that. */
  left: number | undefined;
  words: AdjustmentLineWords;
  isMissing: (box: AdjustmentBox) => boolean;
  onChange: (change: Partial<AdjustmentLineForm>) => void;
  onRemove: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const box = (label: string): string =>
    t('administration.rfqs.quotations.lines.box', { n, label: t(`${P}.lines.${label}`) });
  const { kind } = line;
  const unit = lineUnit(line, locale);
  /** A figure said with its unit; where the unit cannot be read, without the space before it. */
  const figure = (key: string, qty: number): string =>
    t(`${P}.lines.${key}`, { qty: formatNumber(qty, locale), unit })
      .replace(' .', '.')
      .trim();
  const inUnit = unit === '' ? undefined : t(`${REQUEST}.editor.qtyHint`, { unit });
  const hint = ((): string | undefined => {
    if (!takesOut(line) || onHand === undefined) return inUnit;
    if (onHand !== 'none') return figure('onHandNow', onHand);
    const none = t(`${P}.lines.onHandNone`);
    return inUnit === undefined ? none : `${inUnit} — ${none}`;
  })();
  return (
    <StockLineCard
      mark={{ 'data-adjustment-line': line.key }}
      n={n}
      word={words.line}
      onRemove={onRemove}
    >
      <Field label={t(`${P}.lines.kind`)} required missing={isMissing('kind')}>
        <Select
          aria-label={box('kind')}
          value={kind}
          onChange={(e) => {
            const next = withKind(line, e.target.value as AdjustmentLineForm['kind']);
            onChange({ kind: next.kind, reasonCode: next.reasonCode });
          }}
        >
          <option value="">{t('common.select')}</option>
          {ADMINISTRATION_STOCK_ADJUSTMENT_KINDS.map((one) => (
            <option key={one} value={one}>
              {t(`administration.stock.kind.${one}`)}
            </option>
          ))}
        </Select>
      </Field>
      <LineItemBox
        line={line}
        n={n}
        offers="stocked"
        missing={isMissing('item')}
        word={words.item}
        onPick={(item) => onChange(itemChange(line, item))}
      />
      <LineQtyBox
        line={line}
        n={n}
        missing={isMissing('qty')}
        warning={left === undefined ? undefined : figure('moreThanOnHand', left)}
        hint={hint}
        unread={t(`${P}.refusals.unitChanged`)}
        onChange={(qty) => onChange({ qty })}
      />
      <Field label={t(`${P}.lines.reasonCode`)} required missing={isMissing('reasonCode')}>
        <Select
          aria-label={box('reasonCode')}
          value={line.reasonCode}
          disabled={kind === ''}
          onChange={(e) =>
            onChange({ reasonCode: e.target.value as AdjustmentLineForm['reasonCode'] })
          }
        >
          <option value="">{t('common.select')}</option>
          {kind !== '' &&
            ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind].map((code) => (
              <option key={code} value={code}>
                {t(`${P}.lineReasons.${code}`)}
              </option>
            ))}
        </Select>
      </Field>
      {line.reasonCode === 'other' && (
        <Field
          className="sm:col-span-2"
          label={t(`${P}.lines.reason`)}
          hint={line.reason.trim() === '' ? t(`${P}.editor.neededToSubmit`) : undefined}
        >
          <Input
            dir="auto"
            aria-label={box('reason')}
            maxLength={REASON_MAX}
            value={line.reason}
            onChange={(e) => onChange({ reason: e.target.value })}
          />
        </Field>
      )}
      <LineNotesBox line={line} n={n} onChange={(notes) => onChange({ notes })} />
    </StockLineCard>
  );
};
