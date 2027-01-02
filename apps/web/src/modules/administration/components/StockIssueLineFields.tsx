// One line of a stock issue's form (P6 plan §9.4; P6.W3b): a line of its request, in the card every stock
// document's line has (`StockLineBoxes.tsx`), with how much of it is given out. It holds nothing and reads
// nothing: the editor owns the form, its figures and its refusals, and hands each line what is its own.
//
// THE ITEM IS THE REQUEST'S, so it is text and the card has no bin: a line none of which is given out is left
// empty. What is left to issue of it and what the store holds are said, each only where it is known, and so is
// what the asker wrote beside it.
//
// MORE THAN IS LEFT IS RED WHERE IT HOLDS SAVE, and amber where it does not. MORE THAN THE STORE HOLDS IS
// ALWAYS AMBER: a draft is saved with it, and the posting asks for the goods.
//
// A WRONG QUANTITY IS SAID AS IT IS TYPED; a missing one once Save has asked for it, and not before.
import { type AdministrationStockIssueLineDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Field, Input } from '../../../shared/ui/form';
import { type ReceiptLineMark } from '../lib/goods-receipt-view';
import { overIssuable, type IssueLineChange, type IssueLineForm } from '../lib/stock-issue-form';
import {
  issueRefusalSentence,
  overIssuableWord,
  type IssueRefusalWord,
} from '../lib/stock-issue-refusals';
import { LineItemText, LineNotesBox, StockLineCard } from './StockLineBoxes';
import { StockUnitMark } from './StockMoves';

const P = 'administration.stockIssues';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** What the server refused of a line, in words: of the line itself, and of its quantity. */
export type IssueLineWords = Record<'line' | 'qty', string | undefined>;

export const StockIssueLineFields = ({
  line,
  n,
  asked,
  left,
  onHand,
  short,
  unitNow,
  wrong,
  words,
  missing,
  onChange,
}: {
  line: IssueLineForm;
  /** The line's number on the form, in the reader's digits. */
  n: string;
  /** What was written beside it on the request; null for nothing, or while that is not known. */
  asked: string | null;
  /** What is left to issue of it, as last read; null while that is not known. */
  left: number | null;
  /** What the store holds of its item, as last read; undefined while that is not known. */
  onHand: number | undefined;
  /** What there is for it at its turn, where that is less than its quantity. */
  short: ReceiptLineMark | undefined;
  /** The unit its item has now, where the draft's record says that it changed. */
  unitNow: AdministrationStockIssueLineDto['unitNow'];
  /** What holds Save on its quantity; undefined where nothing does. */
  wrong: IssueRefusalWord | undefined;
  words: IssueLineWords;
  /** Whether Save asked for its quantity. */
  missing: boolean;
  onChange: (change: IssueLineChange) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const qtyError =
    wrong === undefined || (line.qty.trim() === '' && !missing)
      ? words.qty
      : issueRefusalSentence(wrong, locale, t);
  const warning = ((): string | undefined => {
    if (left !== null && overIssuable(line, left)) {
      return issueRefusalSentence(overIssuableWord(left), locale, t);
    }
    if (short === undefined) return undefined;
    return t(short.key, short.qty === undefined ? {} : { qty: quantity(short.qty) });
  })();
  return (
    <StockLineCard mark={{ 'data-issue-line': line.mrLineId }} n={n} word={words.line}>
      <LineItemText
        line={line}
        left={left === null ? null : t(`${P}.lines.leftIs`, { qty: quantity(left) })}
        onHand={onHand === undefined ? null : t(`${P}.lines.onHandIs`, { qty: quantity(onHand) })}
      >
        {asked !== null && (
          <p className="text-xs text-slate-500 dark:text-slate-400" data-issue-asked="">
            {t(`${P}.lines.askedNotes`)}: <span dir="auto">{asked}</span>
          </p>
        )}
        <StockUnitMark of="issue" line={{ unitNow }} />
      </LineItemText>
      <Field label={t(`${STOCK}.lines.qty`)} missing={missing} error={qtyError} warning={warning}>
        <Input
          rule="integer"
          dir="ltr"
          aria-label={t('administration.rfqs.quotations.lines.box', {
            n,
            label: t(`${STOCK}.lines.qty`),
          })}
          value={line.qty}
          onChange={(e) => onChange({ qty: e.target.value })}
        />
      </Field>
      <LineNotesBox line={line} n={n} onChange={(notes) => onChange({ notes })} />
    </StockLineCard>
  );
};
