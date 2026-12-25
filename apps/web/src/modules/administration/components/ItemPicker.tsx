// The item box of a document's line (P2 plan §9.4; design §13.6 D; ADR-019 rule 5): it
// searches the server, and the browser never holds the item master to filter it. The module's
// second `ReferencePicker` user, after the keeper box.
//
// WHAT IT OFFERS: the active items only (`isActive: true`), since a purchase request's new line may
// name no retired one. A stock adjustment's may (P5 plan §4.4), which this box does not offer yet. A
// line already naming an item keeps its chip from the line's own snapshot, retired or not — the caller
// passes `valueLabel`, so no item is read by id here.
//
// WHO MAY OPEN IT: exactly the keys the item reads' `authorizeAny` admits — `administrationItem.view`,
// or the key that writes a purchase request (P2 plan §4.1), a stock adjustment or an opening balance
// (P5 plan §4.1) — so a department focal point with no item key still picks. Without any of them the
// box says so, rather than searching into a 403 the reader could not interpret.
//
// A NON-STOCK ITEM (OD-14 C) carries a mark in its row, and the pick hands the caller the row, so a
// fresh line can show the unit and that mark before it is saved.
//
// ENTER IN ITS SEARCH BOX SENDS NOTHING: the box sits inside the request's form, where a typed
// search's Enter would otherwise save the whole request. A result row still answers Enter.
import { type AdministrationItemDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { localized } from '../../../shared/lib/format';
import { useItemSearch } from '../api/catalog-queries';
import { ReferencePicker } from './ReferencePicker';

/** The keys `GET /administration/items` admits (`item.routes.ts`' `ITEM_READ_KEYS`). */
export const ITEM_PICKER_GRANTS = [
  'administrationItem.view',
  'administrationPurchaseRequest.create',
  'administrationStockAdjustment.create',
  'administrationStock.openBalance',
] as const;

/** The label a pick carries to the line's chip — «ورق تصوير (ITM-00012)», in the reader's words. */
export const itemPickerLabel = (
  item: { name: AdministrationItemDto['name']; code: string },
  locale: Locale,
): string => `${localized(item.name, locale)} (${item.code})`;

export const ItemPicker = ({
  value,
  valueLabel,
  onChange,
  error = false,
  searchLabel,
}: {
  /** The picked item id, '' when none. */
  value: string;
  /** Label for the current pick, kept by the caller so the chip survives a refetch. */
  valueLabel: string;
  /** A pick hands the item picked; a clear hands `('', '', null)`. */
  onChange: (itemId: string, label: string, item: AdministrationItemDto | null) => void;
  /** The line carries a refusal on its item: the chip says so in its colour too. */
  error?: boolean;
  /** The search box's accessible name — which line's item it picks, where many boxes repeat. */
  searchLabel?: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const allowed = ITEM_PICKER_GRANTS.some((grant) => can(grant));

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <ReferencePicker
        value={value}
        valueLabel={valueLabel}
        onChange={(id, label, item) => onChange(id, label, item ?? null)}
        error={error}
        {...(searchLabel === undefined ? {} : { searchLabel })}
        allowed={allowed}
        useSearch={useItemSearch}
        rowId={(item) => item.id}
        rowLabel={(item) => itemPickerLabel(item, locale)}
        renderRow={(item) => (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span>{localized(item.name, locale)}</span>
              {!item.stockTracked && (
                <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
              )}
            </span>
            {/* Kept whole beside a long name: a code never splits at its hyphen. */}
            <span
              className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
              dir="ltr"
            >
              {item.code}
            </span>
          </>
        )}
        texts={{
          placeholder: 'administration.items.picker.placeholder',
          noResults: 'administration.items.picker.noResults',
          noAccess: 'administration.items.picker.noAccess',
          clearPick: 'administration.items.picker.clearPick',
        }}
      />
    </div>
  );
};
