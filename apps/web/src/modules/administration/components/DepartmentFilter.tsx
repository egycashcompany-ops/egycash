// The department box of a requests' register (P2 plan §9.4): each company department once, every branch
// copy of it behind it, since a request is filed on its requester's copy. The purchase requests' register
// and the material requests' (P6.W1a) draw it, so what its key finds and the box itself are here, after
// the store filter (`useWarehouseFilter`); the page asks its list by `departmentIds`.
//
// Every copy is read, retired ones too: the grouping takes the whole population, and a request filed on a
// copy since retired is still found by its department. While the names are on their way a remembered
// department is not guessed at, so the list waits. One no copy carries any more answers nobody, never
// everybody, and the box says it is held. Names that could not be read at all say so in red, as the
// module's catalog selects do (`CatalogSelect`); a department held then cannot be turned into its copies,
// so the list is not asked, and its error panel reads the names again.
import { useMemo } from 'react';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Select } from '../../../shared/ui/form';
import { localized } from '../../../shared/lib/format';
import { useDepartmentNames } from '../api/warehouses-queries';
import { departmentChoices, departmentIdsFor } from '../lib/purchase-request-view';

/** What the address's `dept` finds: '' for none. */
export const useDepartmentFilter = (departmentKey: string) => {
  const departments = useDepartmentNames();
  const choices = useMemo(() => departmentChoices(departments.data ?? []), [departments.data]);
  // Names never read (a refetch that fails keeps the ones it had): a held key is neither unlisted
  // nor answered by nobody — it is unknown, so the list is not asked.
  const departmentsFailed = departments.data === undefined && departments.isError;
  return {
    departments,
    /** The copies the key stands for, which the list takes as `departmentIds`. */
    departmentIds:
      departmentKey === '' ? [] : departmentIdsFor(departments.data ?? [], departmentKey),
    departmentsFailed,
    waitingForDepartments: departmentKey !== '' && departments.isPending,
    departmentUnread: departmentKey !== '' && departmentsFailed,
    box: { departmentKey, choices, departmentsFailed, reading: departments.isPending },
  };
};

export const DepartmentFilter = ({
  departmentKey,
  choices,
  departmentsFailed,
  reading,
  onPick,
}: ReturnType<typeof useDepartmentFilter>['box'] & {
  onPick: (key: string | null) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // A remembered or linked key no choice carries still narrows the list, to nobody: the select
  // says it is held, rather than showing «All departments» above an empty table.
  const departmentUnlisted =
    departmentKey !== '' && !choices.some((choice) => choice.key === departmentKey);
  return (
    <Select
      aria-label={t('administration.purchaseRequests.columns.department')}
      value={departmentKey}
      onChange={(e) => onPick(e.target.value || null)}
      error={departmentsFailed}
      className="w-auto"
    >
      {/* The box's face says the names could not be loaded, whichever option it shows; «All
          departments» stays a choice beneath a held key. */}
      <option value="">
        {departmentsFailed && departmentKey === ''
          ? t('common.error.title')
          : t('administration.purchaseRequests.filters.allDepartments')}
      </option>
      {departmentUnlisted && (
        <option value={departmentKey}>
          {reading
            ? t('common.loading')
            : departmentsFailed
              ? t('common.error.title')
              : t('administration.purchaseRequests.filters.unknownDepartment')}
        </option>
      )}
      {choices.map((choice) => (
        <option key={choice.key} value={choice.key}>
          {localized(choice.name, locale)}
        </option>
      ))}
    </Select>
  );
};
