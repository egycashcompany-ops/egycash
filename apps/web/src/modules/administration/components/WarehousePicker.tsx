// The warehouse box of a purchase order's form (P4 plan §9.4; design §13.6 D; ADR-019 rule 5): where a
// line, or all of them, are delivered. After the item box (`ItemPicker`): it searches the server, and
// Enter in it never saves the form it sits in. A stock adjustment's form asks it for its store (P5.W1c).
//
// WHAT IT OFFERS: the active warehouses the reader reaches, under the branch chosen in the top bar. The
// API searches them by code and name, so a row and the chip say the branch too. A line keeps the
// warehouse it was saved with, retired or not, by what the order says of it.
//
// A STOCK DOCUMENT'S STORE IS ONE ITS WRITER MAY WRITE IN (`writableFor`, P5 plan §4.1), which the
// document's own key answers: its holder may have no key on the register. Those stores come in one
// answer, and the box narrows it.
//
// A LIST'S FILTER FINDS THE RETIRED ONES TOO, each marked, since what moved in one stays. Several lists
// draw that box in their bar, so its props and its words are one hook here (`useWarehouseFilter`,
// P5.W1a): a page adds what its address does with the pick.
import { useState } from 'react';
import {
  type AdministrationWarehouseDto,
  type AdministrationWritableWarehouseDocument,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { localized } from '../../../shared/lib/format';
import {
  useAdministrationWarehouse,
  useWarehouseFilterSearch,
  useWarehouseSearch,
  useWritableStoreSearch,
} from '../api/warehouses-queries';
import { type OrderStore } from '../lib/purchase-order-form';
import { ReferencePicker, type ReferenceSearch } from './ReferencePicker';

/** The key `GET /administration/warehouses` takes. */
export const WAREHOUSE_PICKER_GRANT = 'administrationWarehouse.view';

/** The key `GET /administration/warehouses/writable` takes for each document. */
export const WRITABLE_WAREHOUSE_GRANTS: Readonly<
  Record<AdministrationWritableWarehouseDocument, string>
> = {
  stockAdjustment: 'administrationStockAdjustment.create',
  openingBalance: 'administrationStock.openBalance',
};

const P = 'administration.warehouses.picker';

/** The branch after what it follows, where it can be read. */
const ofBranch = ({ branchName }: Pick<OrderStore, 'branchName'>, locale: Locale): string =>
  branchName === null ? '' : ` — ${localized(branchName, locale)}`;

/** The chip's words: «مخزن القاهرة الرئيسي (CAI-01) — القاهرة». */
export const warehousePickerLabel = (
  store: Pick<OrderStore, 'branchName' | 'code' | 'name'>,
  locale: Locale,
): string => `${localized(store.name, locale)} (${store.code})${ofBranch(store, locale)}`;

/** The register's search, each warehouse named as an order's line names it. */
const useStoreSearch = (search: string, enabled: boolean): ReferenceSearch<OrderStore> => {
  const { data, isPending, isError, isFetching, refetch } = useWarehouseSearch(search, enabled);
  const items = data?.items.map(({ id, code, name, branchName }): OrderStore => ({
    warehouseId: id,
    code,
    name,
    branchName,
  }));
  return { isPending, isError, isFetching, refetch, data: items && { items } };
};

/** The search of the stores a document's writer may choose. */
const writableSearch = (of: AdministrationWritableWarehouseDocument) => {
  const useSearch = (search: string, enabled: boolean) =>
    useWritableStoreSearch(of, search, enabled);
  return useSearch;
};

export const WarehousePicker = ({
  value,
  onChange,
  writableFor,
  error = false,
  searchLabel,
}: {
  value: OrderStore | null;
  /** A pick hands the warehouse as an order's line names it; a clear hands null. */
  onChange: (store: OrderStore | null) => void;
  /** The stock document whose store it is, for the stores its writer may choose; one for a box's life. */
  writableFor?: AdministrationWritableWarehouseDocument;
  /** The field carries a refusal on it: the chip says so in its colour too. */
  error?: boolean;
  /** The search box's accessible name: which line it is of, where many boxes repeat. */
  searchLabel?: string;
}): JSX.Element => {
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <ReferencePicker<OrderStore>
        value={value?.warehouseId ?? ''}
        valueLabel={value === null ? '' : warehousePickerLabel(value, locale)}
        onChange={(_id, _label, picked) =>
          onChange(
            picked === undefined
              ? null
              : {
                  warehouseId: picked.warehouseId,
                  code: picked.code,
                  name: picked.name,
                  branchName: picked.branchName,
                },
          )
        }
        error={error}
        {...(searchLabel === undefined ? {} : { searchLabel })}
        allowed={can(
          writableFor === undefined
            ? WAREHOUSE_PICKER_GRANT
            : WRITABLE_WAREHOUSE_GRANTS[writableFor],
        )}
        useSearch={writableFor === undefined ? useStoreSearch : writableSearch(writableFor)}
        rowId={(row) => row.warehouseId}
        rowLabel={(row) => warehousePickerLabel(row, locale)}
        renderRow={(row) => (
          <>
            <span className="min-w-0">
              {localized(row.name, locale)}
              {ofBranch(row, locale)}
            </span>
            <span
              className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
              dir="ltr"
            >
              {row.code}
            </span>
          </>
        )}
        texts={{
          placeholder: `${P}.placeholder`,
          noResults: `${P}.noResults`,
          noAccess: `${P}.noAccess`,
          clearPick: `${P}.clearPick`,
        }}
      />
    </div>
  );
};

/**
 * The store filter of a list's bar: `box` is what `ReferencePicker` takes of it, and the page adds the
 * box's name and `onChange`. Whoever may not search the warehouses still sees one an address holds, as a
 * `LinkChip` with the same `label`.
 */
export const useWarehouseFilter = ({
  id,
  ofRow,
  noRow,
}: {
  /** The store the address holds, '' for none. */
  id: string;
  /** Its name by a row of the list, where one says it. */
  ofRow: LocalizedString | null | undefined;
  /** The list was read and holds no row, so the store's own record is asked for its name. */
  noRow: boolean;
}) => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const allowed = can(WAREHOUSE_PICKER_GRANT);
  // Kept with the id it was picked for, so back and forward name the address and not the last pick, and
  // in both languages, as the top bar changes them over an open page.
  const [picked, setPicked] = useState<{ id: string; name: LocalizedString | null }>({
    id: '',
    name: null,
  });
  const pickedName = picked.id === id ? picked.name : null;
  const record = useAdministrationWarehouse(noRow && pickedName === null && allowed ? id : '');
  const name = pickedName ?? ofRow ?? record.data?.name;
  const label =
    name === undefined ? t('administration.stock.filters.warehouse') : localized(name, locale);
  return {
    /** Whether the reader may search them; without it the box is only a sentence. */
    allowed,
    label,
    /** Called with what the box hands `onChange`, before the address changes. */
    pick: (pickedId: string, row?: AdministrationWarehouseDto): void =>
      setPicked({ id: pickedId, name: row?.name ?? null }),
    box: {
      inBar: true,
      value: id,
      valueLabel: label,
      allowed,
      useSearch: useWarehouseFilterSearch,
      rowId: (row: AdministrationWarehouseDto): string => row.id,
      rowLabel: (row: AdministrationWarehouseDto): string => localized(row.name, locale),
      renderRow: (row: AdministrationWarehouseDto): JSX.Element => (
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
        // Short, since a bar's box is narrower than a form's; and of any warehouse, where the picker's
        // own speak of an active one.
        placeholder: 'administration.stock.filters.warehousePlaceholder',
        noResults: 'administration.stock.filters.warehouseNone',
        noAccess: `${P}.noAccess`,
        clearPick: `${P}.clearPick`,
      },
    },
  };
};
