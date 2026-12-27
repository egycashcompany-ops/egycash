// The posted returns of a goods receipt, the oldest first (P5 plan §6.12, §9.4; P5.W5a): under the receipt
// on its order's record, where the buyer sees what the store took off its stock (OD-21 B), and on the
// receipt's own record (P5.W4a). Written after the earlier rounds of an approval (`EarlierRounds.tsx`).
//
// WHAT BECAME OF THE QUANTITY ON THE ORDER IS THE SERVER'S WORD, `gaveBack`, never worked out from the kind:
// a correction takes it back, and so do goods sent back while the order was open.
//
// A CORRECTION GIVES NO REASON BESIDE ITS KIND: it has one, and that is the kind.
//
// A return's number opens its record for whoever may open one, by the server's word (`opens`), and is text
// for anybody else.
import { Link } from 'react-router-dom';
import { type AdministrationGoodsReceiptReturnDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatYmd } from '../lib/purchase-request-view';
import { returnReasonWords } from '../lib/supplier-return-view';

const V = 'administration.supplierReturns';

export const GoodsReceiptReturns = ({
  returns,
}: {
  returns: readonly AdministrationGoodsReceiptReturnDto[];
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (returns.length === 0) return null;
  return (
    <ol className="space-y-3">
      {returns.map(({ opens, id, number, day, entryError, reasons, gaveBack }) => (
        <li key={number} className="text-sm" data-receipt-return={number}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {opens && id !== null ? (
              <Link
                to={`/administration/supplier-returns/${id}`}
                className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline dark:text-brand-300"
                dir="ltr"
              >
                {number}
              </Link>
            ) : (
              <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
                {number}
              </span>
            )}
            <span className="whitespace-nowrap">{formatYmd(day, locale)}</span>
            <span className="font-medium">
              {t(entryError ? `${V}.kinds.correction` : `${V}.kinds.goods`)}
            </span>
          </div>
          {!entryError && reasons.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {returnReasonWords(reasons, t)}
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(gaveBack ? `${V}.order.tookBack` : `${V}.order.unchanged`)}
          </p>
        </li>
      ))}
    </ol>
  );
};
