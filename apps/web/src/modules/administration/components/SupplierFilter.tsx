// The supplier filter of a list's bar (P4 plan §9.4; design §13.6 D; ADR-019 rule 5), after the store's
// (`useWarehouseFilter`): the purchase orders' register and the goods receipts' draw one box, so its props
// and its words are one hook here, and a page adds what its address does with the pick (P5.W3a).
//
// IT FINDS THE RETIRED ONES TOO, each marked: the documents written on one stay. Whoever may not search the
// suppliers still sees one an address holds, as a `LinkChip` with the same `label`, so no list is narrowed
// unsaid.
import { useState } from 'react';
import { type AdministrationSupplierDto, type Locale, type LocalizedString } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { localized } from '../../../shared/lib/format';
import { useAdministrationSupplier, useSupplierFilterSearch } from '../api/suppliers-queries';
import { SUPPLIER_PICKER_GRANT } from './SupplierPicker';

const P = 'administration.purchaseOrders.filters';

/** `box` is what `ReferencePicker` takes of it: the page adds the box's name and `onChange`. */
export const useSupplierFilter = ({
  id,
  ofRow,
  noRow,
  unnamed,
}: {
  /** The supplier the address holds, '' for none. */
  id: string;
  /** Their name by a row of the list, where one says it. */
  ofRow: LocalizedString | undefined;
  /** The list was read and holds no row, so the supplier's own record is asked for the name. */
  noRow: boolean;
  /** What stands for them until one of these says the name, in the list's own words. */
  unnamed: string;
}) => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const allowed = can(SUPPLIER_PICKER_GRANT);
  // Kept with the id it was picked for, so back and forward name the address and not the last pick, and
  // in both languages, as the top bar changes them over an open page.
  const [picked, setPicked] = useState<{ id: string; name: LocalizedString | null }>({
    id: '',
    name: null,
  });
  const pickedName = picked.id === id ? picked.name : null;
  const record = useAdministrationSupplier(noRow && pickedName === null && allowed ? id : '');
  const name = pickedName ?? ofRow ?? record.data?.name;
  const label = name === undefined ? unnamed : localized(name, locale);
  return {
    /** Whether the reader may search them; without it the box is only a sentence. */
    allowed,
    label,
    /** Called with what the box hands `onChange`, before the address changes. */
    pick: (pickedId: string, row?: AdministrationSupplierDto): void =>
      setPicked({ id: pickedId, name: row?.name ?? null }),
    box: {
      inBar: true,
      value: id,
      valueLabel: label,
      allowed,
      useSearch: useSupplierFilterSearch,
      rowId: (row: AdministrationSupplierDto): string => row.id,
      rowLabel: (row: AdministrationSupplierDto): string => localized(row.name, locale),
      renderRow: (row: AdministrationSupplierDto): JSX.Element => (
        <>
          <span className="flex min-w-0 items-center gap-2">
            <span>{localized(row.name, locale)}</span>
            {!row.isActive && <Badge size="sm">{t('administration.status.inactive')}</Badge>}
          </span>
          <span
            className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
            dir="ltr"
          >
            {row.code}
          </span>
        </>
      ),
      texts: {
        placeholder: `${P}.supplierPlaceholder`,
        noResults: `${P}.supplierNone`,
        noAccess: `${P}.supplierNoAccess`,
        clearPick: 'administration.rfqs.suppliers.clearPick',
      },
    },
  };
};
