// The lines that a stock document's posting moves, as the dialog that posts it lists them (P5 plan §9.4): a
// stock adjustment's last approval (P5.W1b), an opening balance's posting (P5.W2), a supplier return's and a
// goods receipt's (P5.W4), a stock return's (P6.W4a), and a stock issue's (P6.W5a). Each line is its item, its
// quantity in the unit it was written in, and what stands in its way. No cost is among them (OD-37 A). The mark
// of a unit that changed since stands on the records too. A supplier return says nothing of a unit: the server
// names none on its lines.
import { type ReactNode } from 'react';
import {
  type AdministrationGoodsReceiptLineDto,
  type AdministrationMaterialRequestLineDto,
  type AdministrationOpeningBalanceLineDto,
  type AdministrationStockAdjustmentLineDto,
  type AdministrationStockIssueLineDto,
  type AdministrationStockReturnLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { isolatedLabel } from './DocumentAttachments';

/**
 * Whose lines they are, which names their marks: `data-adjustment-moves`, `data-receipt-moves`. `return` is a
 * supplier return, and `stock-return` what came back of a stock issue.
 */
type MovingDocument = 'adjustment' | 'issue' | 'opening' | 'receipt' | 'return' | 'stock-return';
/** Those whose lines say which unit their item has now: a material request's too, which moves nothing. */
type UnitDocument = Exclude<MovingDocument, 'return'> | 'material';

/** What a line whose unit changed since is told, in the words of its own document. */
const UNIT_WORDS: Readonly<Record<UnitDocument, { now: string; unread: string }>> = {
  adjustment: {
    now: 'administration.stockAdjustments.lines.unitNow',
    unread: 'administration.stockAdjustments.refusals.unitChanged',
  },
  opening: {
    now: 'administration.openingBalances.lines.unitNow',
    unread: 'administration.openingBalances.refusals.unitChanged',
  },
  receipt: {
    now: 'administration.goodsReceipts.lines.unitNow',
    unread: 'administration.goodsReceipts.refusals.unitChanged',
  },
  issue: {
    now: 'administration.stockIssues.lines.unitNow',
    unread: 'administration.stockIssues.lines.unitChanged',
  },
  material: {
    now: 'administration.materialRequests.lines.unitNow',
    unread: 'administration.materialRequests.lines.unitChanged',
  },
  'stock-return': {
    now: 'administration.stockReturns.lines.unitNow',
    unread: 'administration.stockReturns.lines.unitChanged',
  },
};

/**
 * That a line's item is no longer counted in the unit its quantity was written in, with the one it has now:
 * nothing is posted of it, nor a material request sent, until it is written again; on a goods receipt, whose
 * lines are in the order's unit, and on a stock return, whose lines are in its issue's, until the item's unit
 * is put back; or, on a stock issue, whose lines are in the request's, at all: what is left is asked for again.
 */
export const StockUnitMark = ({
  of,
  line,
}: {
  of: UnitDocument;
  line: Pick<
    | AdministrationGoodsReceiptLineDto
    | AdministrationMaterialRequestLineDto
    | AdministrationOpeningBalanceLineDto
    | AdministrationStockAdjustmentLineDto
    | AdministrationStockIssueLineDto
    | AdministrationStockReturnLineDto,
    'unitNow'
  >;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (line.unitNow === null) return null;
  const { unitName } = line.unitNow;
  return (
    <span
      className="block text-xs text-amber-700 dark:text-amber-400"
      role="note"
      {...{ [`data-${of}-unit`]: '' }}
    >
      {unitName === null
        ? t(UNIT_WORDS[of].unread)
        : t(UNIT_WORDS[of].now, { unit: isolatedLabel(localized(unitName, locale)) })}
    </span>
  );
};

/** What a listed line is read for. */
type MovingLine = Pick<
  AdministrationOpeningBalanceLineDto | AdministrationStockAdjustmentLineDto,
  'itemCode' | 'itemName' | 'lineId' | 'qty' | 'unitName' | 'unitNow'
>;

export const StockMoves = <Line extends MovingLine>({
  of,
  lines,
  kindOf,
  markOf,
}: {
  of: MovingDocument;
  lines: readonly Line[];
  /** What stands before its quantity: which way it moves its item, or the condition it came back in. */
  kindOf?: (line: Line) => string;
  /** What else stands in a line's way, under its unit's mark. */
  markOf?: (line: Line) => ReactNode;
}): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <ol className="space-y-3" {...{ [`data-${of}-moves`]: '' }}>
      {lines.map((line) => (
        <li
          key={line.lineId}
          className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"
        >
          <p className="text-slate-800 dark:text-slate-100">
            {localized(line.itemName, locale)}{' '}
            <span
              className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
              dir="ltr"
            >
              {line.itemCode}
            </span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {kindOf !== undefined && `${kindOf(line)} · `}
            <span className="whitespace-nowrap tabular-nums">
              {formatNumber(line.qty, locale)}
              {line.unitName !== null && ` ${localized(line.unitName, locale)}`}
            </span>
          </p>
          {of !== 'return' && <StockUnitMark of={of} line={line} />}
          {markOf?.(line)}
        </li>
      ))}
    </ol>
  );
};
