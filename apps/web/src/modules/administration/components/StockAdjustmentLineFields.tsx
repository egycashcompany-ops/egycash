// One line of a stock adjustment's form (P5 plan §9.4; P5.W1c), a card as the purchase request's editor
// draws its own. It holds nothing and reads nothing: the editor owns the form, its figures and its
// refusals, and hands each line what is its own.
//
// THE KIND COMES FIRST and has no default, for it says whether the line adds or takes out. The reasons
// are that kind's, so their box waits for it.
//
// WHAT IS ON HAND IS SAID WHERE A LINE TAKES OUT, and only as far as it is known: a stored draft gives its
// items' own figure, 0 among them; any other item no stock of which shows is said to show none; and one
// whose figure is not known has its unit alone. More than there is turns amber, for the save takes it
// and the last approval is what refuses it.
//
// A QUANTITY WRITTEN IN A UNIT THAT IS NOT THE ITEM'S IS WRITTEN AGAIN: its box is empty, and what it was
// is said under it.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Field, Input, Select } from '../../../shared/ui/form';
import { TrashIcon } from '../../../shared/ui/icons';
import { LINE_NOTES_MAX, REASON_MAX, qtyOk } from '../lib/purchase-request-form';
import {
  itemChange,
  takesOut,
  withKind,
  type AdjustmentLineForm,
} from '../lib/stock-adjustment-form';
import { ItemPicker, itemPickerLabel } from './ItemPicker';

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
  const unit = line.itemId === '' || line.unitName === null ? '' : localized(line.unitName, locale);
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
  /** What stood in the box in another unit, while it is still to be written in the item's. */
  const rewrite = ((): string | undefined => {
    const { was } = line;
    if (was === null || line.itemId === '' || line.qty.trim() !== '') return undefined;
    if (was.unitName === null || unit === '') return t(`${P}.refusals.unitChanged`);
    const qty = qtyOk(was.qty) ? formatNumber(Number(was.qty), locale) : was.qty;
    return t(`${P}.lines.qtyWas`, { qty, unit: localized(was.unitName, locale), now: unit });
  })();
  const qtyError = ((): string | undefined => {
    if (line.qty.trim() !== '' && !qtyOk(line.qty)) return t(`${REQUEST}.errors.wholeQty`);
    // «حقل مطلوب» would take the sentence's place, the only one that says what stood there.
    return isMissing('qty') ? rewrite : undefined;
  })();
  const removes = t(`${REQUEST}.editor.removeLine`, { n });
  return (
    <li
      data-adjustment-line={line.key}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(`${REQUEST}.editor.line`, { n })}
          </span>
          <Button
            size="icon"
            variant="ghost"
            aria-label={removes}
            title={removes}
            onClick={onRemove}
          >
            <TrashIcon className="h-4 w-4" />
          </Button>
        </div>
        {words.line !== undefined && (
          <p className="text-xs text-red-600 dark:text-red-400">{words.line}</p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        <Field label={t(`${P}.lines.item`)} required missing={isMissing('item')} error={words.item}>
          <ItemPicker
            offers="stocked"
            searchLabel={t(`${REQUEST}.editor.lineItem`, { n })}
            value={line.itemId}
            valueLabel={
              line.itemName === null
                ? ''
                : itemPickerLabel({ name: line.itemName, code: line.itemCode }, locale)
            }
            error={words.item !== undefined}
            onChange={(_id, _label, item) => onChange(itemChange(line, item))}
          />
        </Field>
        <Field
          label={t(`${P}.lines.qty`)}
          required
          missing={isMissing('qty')}
          error={qtyError}
          warning={left === undefined ? rewrite : figure('moreThanOnHand', left)}
          hint={hint}
        >
          <Input
            rule="integer"
            dir="ltr"
            aria-label={t(`${REQUEST}.editor.lineQty`, { n })}
            value={line.qty}
            onChange={(e) => onChange({ qty: e.target.value })}
          />
        </Field>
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
        <Field className="sm:col-span-2" label={t(`${P}.lines.notes`)}>
          <Input
            dir="auto"
            aria-label={t(`${REQUEST}.editor.lineNotes`, { n })}
            maxLength={LINE_NOTES_MAX}
            value={line.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
          />
        </Field>
      </div>
    </li>
  );
};
