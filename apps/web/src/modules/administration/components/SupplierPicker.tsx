// The box that invites a supplier to an RFQ (P3 plan §9.4; ADR-019 rule 5): the module's third
// `ReferencePicker`, after the keeper box and the item box. It searches the server, and the browser
// never holds the supplier master to filter it.
//
// WHAT IT OFFERS: the active suppliers only, narrowed by a category where the reader may read the
// categories — a top one takes its subcategories' suppliers in, as the register's filter does. The
// category is empty at first, is never guessed from the RFQ's lines, and lists nothing by itself:
// the box asks once something is typed.
//
// IT INVITES MANY, ONE PICK AT A TIME: the caller keeps the list, so a pick clears the search, and
// the box takes the focus back from the picked row, which goes with the results: the next name can
// be typed at once. The other two boxes pick one record, so only this one does it. A supplier
// already on the list is marked «مدعو», and picking it again is the caller's to ignore.
//
// WHO MAY OPEN IT: the supplier read alone (`supplier.routes.ts`). Without it the box says so,
// rather than searching into a 403 the reader could not interpret.
//
// ENTER IN ITS SEARCH BOX SENDS NOTHING: the box sits inside the RFQ's form, which it would
// otherwise save. A result row still answers Enter.
import { useRef, useState } from 'react';
import { type AdministrationSupplierDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan, useHasAnyPermission } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { localized } from '../../../shared/lib/format';
import { useSupplierSearch } from '../api/suppliers-queries';
import { CATEGORY_READ_KEYS, CatalogSelect } from './CatalogSelect';
import { ReferencePicker } from './ReferencePicker';

/** The key `GET /administration/suppliers` takes. */
export const SUPPLIER_PICKER_GRANT = 'administrationSupplier.view';

/** What a pick hands the list of the invited: what the record's own list holds of a supplier. */
export type PickedSupplier = Pick<AdministrationSupplierDto, 'code' | 'name'> & {
  supplierId: string;
};

export const SupplierPicker = ({
  invited,
  onPick,
}: {
  /** The ids already on the caller's list: their rows say «مدعو». */
  invited: readonly string[];
  onPick: (supplier: PickedSupplier) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const canAny = useHasAnyPermission();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [categoryId, setCategoryId] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const allowed = can(SUPPLIER_PICKER_GRANT);
  const useSearch = (search: string, enabled: boolean) =>
    useSupplierSearch(search, categoryId, enabled);

  return (
    <div
      ref={rootRef}
      className="space-y-2"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      {allowed && canAny(CATEGORY_READ_KEYS) && (
        <div className="sm:max-w-xs">
          <CatalogSelect
            kind="category"
            mode="filter"
            value={categoryId}
            onChange={setCategoryId}
            placeholder={t('administration.suppliers.allCategories')}
            ariaLabel={t('administration.suppliers.columns.categories')}
          />
        </div>
      )}
      <ReferencePicker
        value=""
        valueLabel=""
        onChange={(supplierId, _label, supplier) => {
          if (supplier !== undefined) {
            onPick({ supplierId, code: supplier.code, name: supplier.name });
            rootRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
          }
        }}
        searchLabel={t('administration.rfqs.suppliers.placeholder')}
        allowed={allowed}
        useSearch={useSearch}
        rowId={(supplier) => supplier.id}
        rowLabel={(supplier) => localized(supplier.name, locale)}
        renderRow={(supplier) => (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span>{localized(supplier.name, locale)}</span>
              {invited.includes(supplier.id) && (
                <Badge size="sm">{t('administration.rfqs.suppliers.invited')}</Badge>
              )}
            </span>
            {/* Kept whole beside a long name: a code never splits at its hyphen. */}
            <span
              className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
              dir="ltr"
            >
              {supplier.code}
            </span>
          </>
        )}
        texts={{
          placeholder: 'administration.rfqs.suppliers.placeholder',
          noResults: 'administration.rfqs.suppliers.noResults',
          noAccess: 'administration.rfqs.suppliers.noAccess',
          clearPick: 'administration.rfqs.suppliers.clearPick',
        }}
      />
    </div>
  );
};
