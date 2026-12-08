// The catalog filter that takes MORE THAN ONE answer — «اى فلتر ف الحركه زياده عن اتنين اختار ما
// بينهم اعملى multi selection».
//
// `CatalogSelect`'s twin, and deliberately only that: the same `useFleetCatalog(kind)` list, the
// same rule about an archived item that is still chosen, the same place in a filter bar. What
// differs is the question it asks — «أي فئة؟» instead of «فئة واحدة» — which is the whole request:
// a reader comparing «ملاكي» with «نقل» had to filter, read, change the filter and read again,
// holding the comparison in their head.
//
// A FORM still uses `CatalogSelect`. A row carries one class, one operation, one insurer, so the
// single-value control is right where a value is being CHOSEN and wrong where it is being ASKED
// about. Two components rather than one with a `multiple` flag, because the two have different
// types on `value` and a flag would make every caller's type depend on a boolean.
import { type FleetCatalogItemDto, type FleetCatalogKind, type Locale } from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { MultiSelect, type MultiSelectOption } from '../../../shared/ui/MultiSelect';
import { StatusBadge } from '../../../shared/ui/Badge';
import { type ControlDensity } from '../../../shared/ui/form';
import { localized } from '../../../shared/lib/format';
import { useFleetCatalog } from '../api/fleet-queries';

/**
 * What the filter offers, in order — apart from the control so the suite, which cannot open the
 * list, can read it.
 *
 * An ARCHIVED item that is still selected stays on the list — the same rule the single select
 * keeps, for the same reason: a filter a reader set yesterday must still be readable and
 * removable today, and dropping the row would leave a filter that narrows the board with nothing
 * on the screen saying so. With `includeArchived` every archived item is offered, after the live
 * ones so the list still opens on what is in use, each wearing the catalogs screen's own «مؤرشف»
 * badge in the slot the open list draws after a label.
 */
export const catalogMultiOptions = (
  items: readonly FleetCatalogItemDto[],
  value: readonly string[],
  {
    locale,
    includeArchived,
    archivedLabel,
  }: { locale: Locale; includeArchived: boolean; archivedLabel: string },
): MultiSelectOption[] => {
  const offered = includeArchived
    ? [...items.filter((item) => item.isActive), ...items.filter((item) => !item.isActive)]
    : items.filter((item) => item.isActive || value.includes(item.id));
  return offered.map((item) => ({
    value: item.id,
    label: localized(item.name, locale),
    ...(includeArchived && !item.isActive
      ? {
          tag: (
            <span data-catalog-archived={item.id}>
              <StatusBadge tone="neutral" label={archivedLabel} />
            </span>
          ),
        }
      : {}),
  }));
};

export const CatalogMultiSelect = ({
  kind,
  value,
  onChange,
  label,
  placeholder,
  density,
  className = 'w-auto',
  fullWidth = false,
  includeArchived = false,
}: {
  kind: FleetCatalogKind;
  value: readonly string[];
  onChange: (itemIds: string[]) => void;
  /** What the filter asks — the column's own name, as the bar prints it. */
  label: string;
  /** What the trigger says while nothing is chosen, where the bar writes the label above it. */
  placeholder?: string;
  density?: ControlDensity;
  className?: string;
  fullWidth?: boolean;
  /**
   * Offer the ARCHIVED items too, after the live ones, each marked «مؤرشف» in the open list with
   * the badge the catalogs screen gives an archived item.
   *
   * For a board whose rows keep the item they were entered with: «إضافي السائقين» keeps the
   * «التمام» a record was saved under after the catalog retires it, and a filter that only
   * offered the live ones could never find those records. Off by default — every other bar asks
   * about the vocabulary in use, and keeps today's list.
   */
  includeArchived?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data } = useFleetCatalog(kind);
  const options = catalogMultiOptions(data?.items ?? [], value, {
    locale,
    includeArchived,
    archivedLabel: t('fleet.catalogs.archived'),
  });

  return (
    <MultiSelect
      clearable
      label={label}
      {...(placeholder === undefined ? {} : { placeholder })}
      // The values are individually meaningful — WHICH classes, not how many — so the trigger
      // names them and the panel makes each one removable on its own.
      showSelectedValues
      chips
      options={options}
      value={value}
      onChange={onChange}
      {...(density === undefined ? {} : { density })}
      fullWidth={fullWidth}
      className={className}
    />
  );
};
