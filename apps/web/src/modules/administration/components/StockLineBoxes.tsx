// What the card of one line looks like on a stock document's form, whichever document it is on (P5 plan
// §9.4): the card with its number and its bin, its item, its quantity and its notes. Lifted out of the
// adjustment's line (P5.W1c) for the opening balance's (P5.W2), the goods receipt's (P5.W3b), the supplier
// return's (P5.W4b), the stock issue's (P6.W3b) and the stock return's (P6.W4b); each lays them out with its
// own boxes. The lines of the last four are another document's: their cards have no bin, and their item is
// text.
//
// They hold nothing and read nothing: the editor owns the form and its refusals, and hands each its own.
//
// A FIGURE WRITTEN IN A UNIT THAT IS NOT THE ITEM'S IS WRITTEN AGAIN: its box is empty, and what it was is
// said under it.
import { type ReactNode } from 'react';
import { type AdministrationItemDto, type Locale, type LocalizedString } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Field, Input } from '../../../shared/ui/form';
import { TrashIcon } from '../../../shared/ui/icons';
import { LINE_NOTES_MAX, qtyOk } from '../lib/purchase-request-form';
import { type LineItem, type StockLineForm, type WrittenIn } from '../lib/stock-line-form';
import { ItemPicker, itemPickerLabel } from './ItemPicker';

/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';

/** The unit of a line's item, or '' where it has no item yet or its unit cannot be read. */
export const lineUnit = ({ itemId, unitName }: LineItem, locale: Locale): string =>
  itemId === '' || unitName === null ? '' : localized(unitName, locale);

/**
 * What stood in a box in another unit, while it is still to be written in the item's: `say` words it with
 * the two units, and `unread` is said where one of them cannot be read.
 */
export const rewriteWords = <Box extends string>(
  line: LineItem & Record<Box, string> & { was: WrittenIn<Box> | null },
  box: Box,
  locale: Locale,
  unread: string,
  say: (written: string, units: { unit: string; now: string }) => string,
): string | undefined => {
  const { was } = line;
  if (was === null || was[box] === '' || line.itemId === '' || line[box].trim() !== '') {
    return undefined;
  }
  const now = lineUnit(line, locale);
  return was.unitName === null || now === ''
    ? unread
    : say(was[box], { unit: localized(was.unitName, locale), now });
};

export const StockLineCard = ({
  mark,
  n,
  word,
  onRemove,
  children,
}: {
  /** The attribute a card is found by, whose value is its line's key. */
  mark: Record<`data-${string}`, string>;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What was refused of the line itself. */
  word?: string | undefined;
  /** Takes the line off the form; left out where the lines are not the writer's to take off. */
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}): JSX.Element => {
  const t = useT();
  const removes = t(`${REQUEST}.editor.removeLine`, { n });
  return (
    <li
      {...mark}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(`${REQUEST}.editor.line`, { n })}
          </span>
          {onRemove !== undefined && (
            <Button
              size="icon"
              variant="ghost"
              aria-label={removes}
              title={removes}
              onClick={onRemove}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          )}
        </div>
        {word !== undefined && <p className="text-xs text-red-600 dark:text-red-400">{word}</p>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </li>
  );
};

/** The item of a line that is another document's, as text: its name and code, its unit, and its figures. */
export const LineItemText = ({
  line,
  left,
  onHand = null,
  children,
}: {
  line: { itemCode: string; itemName: LocalizedString; unitName: LocalizedString | null };
  /** What the other document leaves to this one, in words; null while it is not known. */
  left: string | null;
  /** What the store holds of the item, in words; null where it is not known, or not this document's to say. */
  onHand?: string | null;
  /** What is odd about the item, under it. */
  children?: ReactNode;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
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
        {left !== null && <span className="whitespace-nowrap tabular-nums">{left}</span>}
        {onHand !== null && <span className="whitespace-nowrap tabular-nums">{onHand}</span>}
      </p>
      {children}
    </div>
  );
};

export const LineItemBox = ({
  line,
  n,
  offers,
  missing,
  word,
  warning,
  onPick,
}: {
  line: LineItem;
  n: string;
  offers: 'stocked' | 'stockedActive';
  missing: boolean;
  /** What is wrong with the item: refused of it, or known before any save. */
  word: string | undefined;
  /** What is odd about an item that a save takes all the same. */
  warning?: string | undefined;
  onPick: (item: AdministrationItemDto | null) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <Field
      label={t(`${STOCK}.lines.item`)}
      required
      missing={missing}
      error={word}
      warning={warning}
    >
      <ItemPicker
        offers={offers}
        searchLabel={t(`${REQUEST}.editor.lineItem`, { n })}
        value={line.itemId}
        valueLabel={
          line.itemName === null
            ? ''
            : itemPickerLabel({ name: line.itemName, code: line.itemCode }, locale)
        }
        error={word !== undefined}
        onChange={(_id, _label, item) => onPick(item)}
      />
    </Field>
  );
};

export const LineQtyBox = ({
  line,
  n,
  missing,
  warning,
  hint,
  unread,
  onChange,
}: {
  line: StockLineForm;
  n: string;
  missing: boolean;
  /** What is odd about a quantity that is written; one asked for again says what it was. */
  warning?: string | undefined;
  hint: string | undefined;
  /** What is said of a quantity asked for again where a unit cannot be read. */
  unread: string;
  onChange: (qty: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const rewrite = rewriteWords(line, 'qty', locale, unread, (was, units) =>
    t(`${STOCK}.lines.qtyWas`, {
      qty: qtyOk(was) ? formatNumber(Number(was), locale) : was,
      ...units,
    }),
  );
  const error = ((): string | undefined => {
    if (line.qty.trim() !== '' && !qtyOk(line.qty)) return t(`${REQUEST}.errors.wholeQty`);
    // «حقل مطلوب» would take the sentence's place, the only one that says what stood there.
    return missing ? rewrite : undefined;
  })();
  return (
    <Field
      label={t(`${STOCK}.lines.qty`)}
      required
      missing={missing}
      error={error}
      warning={warning ?? rewrite}
      hint={hint}
    >
      <Input
        rule="integer"
        dir="ltr"
        aria-label={t(`${REQUEST}.editor.lineQty`, { n })}
        value={line.qty}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
};

export const LineNotesBox = ({
  line,
  n,
  onChange,
}: {
  line: Pick<StockLineForm, 'notes'>;
  n: string;
  onChange: (notes: string) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Field className="sm:col-span-2" label={t(`${STOCK}.lines.notes`)}>
      <Input
        dir="auto"
        aria-label={t(`${REQUEST}.editor.lineNotes`, { n })}
        maxLength={LINE_NOTES_MAX}
        value={line.notes}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
};
