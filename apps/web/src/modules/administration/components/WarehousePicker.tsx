// The warehouse box of a purchase order's form (P4 plan §9.4; design §13.6 D; ADR-019 rule 5): where a
// line, or all of them, are delivered. After the item box (`ItemPicker`): it searches the server, and
// Enter in it never saves the form it sits in.
//
// WHAT IT OFFERS: the active warehouses the reader reaches, under the branch chosen in the top bar. The
// API searches them by code and name, so a row and the chip say the branch too. A line keeps the
// warehouse it was saved with, retired or not, by what the order says of it.
import { type AdministrationWarehouseDto, type Locale } from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { localized } from '../../../shared/lib/format';
import { useWarehouseSearch } from '../api/warehouses-queries';
import { type OrderStore } from '../lib/purchase-order-form';
import { ReferencePicker } from './ReferencePicker';

/** The key `GET /administration/warehouses` takes. */
export const WAREHOUSE_PICKER_GRANT = 'administrationWarehouse.view';

const P = 'administration.warehouses.picker';

/** The branch after what it follows, where it can be read. */
const ofBranch = ({ branchName }: Pick<OrderStore, 'branchName'>, locale: Locale): string =>
  branchName === null ? '' : ` — ${localized(branchName, locale)}`;

/** The chip's words: «مخزن القاهرة الرئيسي (CAI-01) — القاهرة». */
export const warehousePickerLabel = (
  store: Pick<OrderStore, 'branchName' | 'code' | 'name'>,
  locale: Locale,
): string => `${localized(store.name, locale)} (${store.code})${ofBranch(store, locale)}`;

export const WarehousePicker = ({
  value,
  onChange,
  error = false,
  searchLabel,
}: {
  value: OrderStore | null;
  /** A pick hands the warehouse as an order's line names it; a clear hands null. */
  onChange: (store: OrderStore | null) => void;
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
      <ReferencePicker<AdministrationWarehouseDto>
        value={value?.warehouseId ?? ''}
        valueLabel={value === null ? '' : warehousePickerLabel(value, locale)}
        onChange={(_id, _label, picked) =>
          onChange(
            picked === undefined
              ? null
              : {
                  warehouseId: picked.id,
                  code: picked.code,
                  name: picked.name,
                  branchName: picked.branchName,
                },
          )
        }
        error={error}
        {...(searchLabel === undefined ? {} : { searchLabel })}
        allowed={can(WAREHOUSE_PICKER_GRANT)}
        useSearch={useWarehouseSearch}
        rowId={(row) => row.id}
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
