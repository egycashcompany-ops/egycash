// One line of a material request's form (P6 plan §9.4; P6.W2): what is asked for and how much of it, in the
// card and the boxes every stock document's line has (`StockLineBoxes.tsx`), with none of its own. It holds
// nothing and reads nothing: the editor owns the form and its refusals, and hands each line what is its own.
//
// NO FIGURE OF THE STORE IS SAID: whoever asks may not read the stock, and what is there today is the
// storekeeper's to weigh when they give it.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { materialItemChange, type MaterialLineForm } from '../lib/material-request-form';
import { LineItemBox, LineNotesBox, LineQtyBox, StockLineCard, lineUnit } from './StockLineBoxes';

const P = 'administration.materialRequests';
const REQUEST = 'administration.purchaseRequests';

/** The boxes of a line that a save cannot go without. */
export type MaterialBox = 'item' | 'qty';

export const MaterialRequestLineFields = ({
  line,
  n,
  retired,
  words,
  isMissing,
  onChange,
  onRemove,
}: {
  line: MaterialLineForm;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** Whether its item was retired since the draft took it. */
  retired: boolean;
  /** What the server refused of it, in the reader's words: of the line itself, and of its item. */
  words: Record<'line' | 'item', string | undefined>;
  isMissing: (box: MaterialBox) => boolean;
  onChange: (change: Partial<MaterialLineForm>) => void;
  onRemove: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const unit = lineUnit(line, locale);
  return (
    <StockLineCard
      mark={{ 'data-material-line': line.key }}
      n={n}
      word={words.line}
      onRemove={onRemove}
    >
      <LineItemBox
        line={line}
        n={n}
        offers="stockedActive"
        missing={isMissing('item')}
        word={words.item}
        warning={retired ? t(`${REQUEST}.refusals.itemInactive`) : undefined}
        onPick={(item) => onChange(materialItemChange(line, item))}
      />
      <LineQtyBox
        line={line}
        n={n}
        missing={isMissing('qty')}
        hint={unit === '' ? undefined : t(`${REQUEST}.editor.qtyHint`, { unit })}
        unread={t(`${P}.lines.unitChanged`)}
        onChange={(qty) => onChange({ qty })}
      />
      <LineNotesBox line={line} n={n} onChange={(notes) => onChange({ notes })} />
    </StockLineCard>
  );
};
