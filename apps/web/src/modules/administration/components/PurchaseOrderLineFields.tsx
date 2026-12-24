// One row of a purchase order's form (P4 plan §9.4; P4.W2), after `QuotationLineFields.tsx`: a line the
// award gave this supplier, or the part of one that goes to a warehouse of its own. What it buys is text,
// for the award said it; the boxes are how much of each purchase request it takes, and where it is
// delivered. It holds nothing and reads nothing: the editor owns the form, its limits and its refusals.
//
// WHAT A ROW ORDERS IS THE SUM OF ITS REQUESTS' BOXES, said as text: the server takes no quantity of the
// line's own. A row that takes nothing is not on the order, and says so.
//
// A LIMIT IS THE WHOLE ORDER'S, so it is said on every part of an offer that asks for too much. Red, it
// stops the save. Amber (`judged` false), it is a draft's line as it was stored, which a save that does
// not send it is not judged on.
//
// THE LAST ROW OF AN OFFER'S LINE IS LEFT OUT, NEVER TAKEN OFF: emptied it stays here, so it can be
// ordered again. While the line has two rows or more, any of them can be taken off.
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  fromMinorUnits,
  type AdministrationPurchaseOrderAwardLineDto,
  type AdministrationPurchaseOrderAwardSourceDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Field, Input } from '../../../shared/ui/form';
import { TrashIcon } from '../../../shared/ui/icons';
import {
  lineOrdered,
  lineQty,
  orderQty,
  type OrderLineForm,
  type OrderStore,
} from '../lib/purchase-order-form';
import { type TakenSince } from '../lib/purchase-order-view';
import { LINE_NOTES_MAX } from '../lib/purchase-request-form';
import { type QuotationFigure } from '../lib/quotation-form';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { WAREHOUSE_PICKER_GRANT, WarehousePicker } from './WarehousePicker';

const P = 'administration.purchaseOrders';
const R = 'administration.rfqs';
const REQUEST = 'administration.purchaseRequests';

const REFUSED = 'text-xs text-red-600 dark:text-red-400';
const WARNED = 'text-xs text-amber-600 dark:text-amber-400';

/** What the server refused of a row, in the reader's words: each place's, where it has one. */
export interface OrderLineWords {
  line: string | undefined;
  qty: string | undefined;
  warehouse: string | undefined;
  source: (prLineId: string, part?: 'qty') => string | undefined;
}

/** A line's stored warehouse as text, as the order's record writes it. */
const StoreText = ({ store }: { store: OrderStore }): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <>
      {localized(store.name, locale)}{' '}
      <span
        dir="ltr"
        className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
      >
        {store.code}
      </span>
      {store.branchName !== null && <> — {localized(store.branchName, locale)}</>}
    </>
  );
};

export const PurchaseOrderLineFields = ({
  offered,
  line,
  n,
  isPart,
  shut,
  total,
  limits,
  judged,
  missing,
  words,
  onQty,
  onType,
  onLeaveOut,
  onRemove,
  onSplit,
}: {
  /** The award's line, as it was last read. */
  offered: AdministrationPurchaseOrderAwardLineDto;
  line: OrderLineForm;
  /** The row's number on the form, in the reader's digits. */
  n: string;
  /** One of two or more rows of the award's line, so it may be taken off. */
  isPart: boolean;
  /** Nothing could be ordered of it when the form opened, and nothing was: facts alone. */
  shut: boolean;
  /** What it comes to, in piasters. */
  total: QuotationFigure;
  /** What the whole order asks for beyond what is left. */
  limits: TakenSince;
  /** The save would send the lines, so a limit passed stops it. */
  judged: boolean;
  /** Save was pressed while the row is ordered and takes nothing. */
  missing: boolean;
  words: OrderLineWords;
  onQty: (prLineId: string, qty: string) => void;
  onType: (typed: Partial<Pick<OrderLineForm, 'notes' | 'warehouse'>>) => void;
  onLeaveOut: () => void;
  onRemove: () => void;
  onSplit: () => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const picks = can(WAREHOUSE_PICKER_GRANT);
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const box = (label: string): string => t(`${R}.quotations.lines.box`, { n, label });
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const ordered = lineOrdered(line);
  const qty = lineQty(line);
  const taken = qty !== null && qty > 0;
  const unit = offered.unitName === null ? '' : localized(offered.unitName, locale);

  /** What is left of something this row asks too much of, in the words the record marks it with. */
  const over = (of: 'Offer' | 'Source', left: number | undefined): string | undefined =>
    left === undefined
      ? undefined
      : left === 0
        ? t(`${P}.lines.taken${of}None`)
        : t(`${P}.lines.taken${of}`, { qty: quantity(left) });
  const overOffer = ordered ? over('Offer', limits.offers.get(line.quotationLineId)) : undefined;

  /** A quantity and a price stay whole; the unit's name, which may be long, wraps. */
  const facts: readonly (readonly [label: string, value: string, wraps?: true])[] = [
    [t(`${R}.quotations.lines.offeredQty`), quantity(offered.offeredQty)],
    [t(`${REQUEST}.lines.ordered`), quantity(offered.orderedQty)],
    [t(`${P}.editor.orderable`), quantity(offered.orderableQty)],
    [t(`${P}.lines.unit`), unit === '' ? '—' : unit, true],
    [
      t(`${P}.lines.unitPrice`),
      formatMoney(offered.unitPrice, ADMINISTRATION_QUOTATION_CURRENCY, locale),
    ],
  ];

  const sourceRow = (source: AdministrationPurchaseOrderAwardSourceDto): JSX.Element => {
    const { prLineId, requesterName, branchName, openQty } = source;
    const number = source.purchaseRequestNumber ?? '—';
    const typed = line.sources.find((one) => one.prLineId === prLineId)?.qty ?? '';
    const read = orderQty(typed);
    const overSource = read === 0 ? undefined : over('Source', limits.sources.get(prLineId));
    const refusal = words.source(prLineId);
    return (
      <li
        key={prLineId}
        data-order-source={prLineId}
        className="flex flex-wrap items-start gap-x-3 gap-y-1.5"
      >
        <div className="basis-full text-xs lg:w-56 lg:basis-auto lg:pt-2.5">
          {/* Left to right inside a holder that keeps the page's side. */}
          <p className="whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
            <span dir="ltr">{number}</span>
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            <span dir="auto">{requesterName ?? '—'}</span>
            {branchName !== null && <> — {localized(branchName, locale)}</>}
          </p>
        </div>
        <Field
          className="min-w-0 flex-1 sm:max-w-xs"
          missing={missing}
          hint={t(`${R}.editor.stillToBuy`, { qty: quantity(openQty), unit }).trim()}
          warning={judged ? undefined : overSource}
          error={
            read === null
              ? t(`${REQUEST}.errors.wholeQty`)
              : ((judged ? overSource : undefined) ?? words.source(prLineId, 'qty'))
          }
        >
          <Input
            rule="integer"
            dir="ltr"
            aria-label={t(`${R}.editor.sourceQty`, { n, number: isolatedLabel(number) })}
            value={typed}
            onChange={(e) => onQty(prLineId, e.target.value)}
          />
        </Field>
        {refusal !== undefined && <p className={`basis-full ${REFUSED}`}>{refusal}</p>}
      </li>
    );
  };

  return (
    <li
      data-order-line={line.key}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(`${REQUEST}.editor.line`, { n })}
          </span>
          {isPart ? (
            <Button
              size="icon"
              variant="ghost"
              aria-label={t(`${REQUEST}.editor.removeLine`, { n })}
              title={t(`${REQUEST}.editor.removeLine`, { n })}
              onClick={onRemove}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          ) : (
            ordered && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={box(t(`${P}.editor.leaveOut`))}
                onClick={onLeaveOut}
              >
                {t(`${P}.editor.leaveOut`)}
              </Button>
            )
          )}
        </div>
        {words.line !== undefined && <p className={REFUSED}>{words.line}</p>}
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-slate-800 dark:text-slate-100">
          <span>{localized(offered.itemName, locale)}</span>
          <span
            dir="ltr"
            className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
          >
            {offered.itemCode}
          </span>
          {!offered.stockTracked && (
            <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
          )}
          {!ordered && <Badge size="sm">{t(`${P}.editor.notOrdered`)}</Badge>}
        </p>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
          {facts.map(([label, value, wraps]) => (
            <span key={label} {...(wraps ? {} : { className: 'whitespace-nowrap tabular-nums' })}>
              {label}: {value}
            </span>
          ))}
        </p>
      </div>

      {!shut && (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {t(`${P}.lines.shares`)}
            </p>
            <ul className="space-y-3">{offered.sources.map(sourceRow)}</ul>
          </div>

          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-800 dark:text-slate-100">
              <span>
                {t(`${P}.lines.qty`)}:{' '}
                <span className="whitespace-nowrap font-medium tabular-nums">
                  {qty === null ? '—' : quantity(qty)}
                </span>
              </span>
              <span>
                {t(`${P}.lines.lineTotal`)}:{' '}
                <span className="whitespace-nowrap font-medium tabular-nums">
                  {typeof total === 'number'
                    ? formatMoney(fromMinorUnits(total), ADMINISTRATION_QUOTATION_CURRENCY, locale)
                    : '—'}
                </span>
              </span>
            </p>
            {overOffer !== undefined ? (
              <p className={judged ? REFUSED : WARNED} data-order-over="">
                {overOffer}
              </p>
            ) : (
              words.qty !== undefined && <p className={REFUSED}>{words.qty}</p>
            )}
            {total === 'tooLarge' && (
              <p className={REFUSED}>{t(`${R}.quotations.refusals.lineTooLarge`)}</p>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Field
              label={t(`${P}.lines.warehouse`)}
              hint={
                ordered && line.warehouse === null ? t(`${P}.editor.neededToSubmit`) : undefined
              }
              error={words.warehouse}
            >
              {picks ? (
                <WarehousePicker
                  value={line.warehouse}
                  onChange={(warehouse) => onType({ warehouse })}
                  error={words.warehouse !== undefined}
                  searchLabel={box(t(`${P}.lines.warehouse`))}
                />
              ) : (
                // The form says once why none can be picked, over the lines.
                <p className="text-sm text-slate-800 dark:text-slate-100">
                  {line.warehouse === null ? '—' : <StoreText store={line.warehouse} />}
                </p>
              )}
            </Field>
            <Field label={t(`${P}.lines.notes`)}>
              <Input
                dir="auto"
                aria-label={box(t(`${P}.lines.notes`))}
                maxLength={LINE_NOTES_MAX}
                value={line.notes}
                onChange={(e) => onType({ notes: e.target.value })}
              />
            </Field>
          </div>

          {/* A part is for another warehouse, so it is offered to whoever may choose one. */}
          {taken && picks && (
            <Button
              size="sm"
              variant="secondary"
              aria-label={box(t(`${P}.editor.split`))}
              onClick={onSplit}
            >
              {t(`${P}.editor.split`)}
            </Button>
          )}
        </>
      )}
    </li>
  );
};
