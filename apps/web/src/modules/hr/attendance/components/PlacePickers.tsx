// The branch, department and section lists: above «الحضور اليومي» and in the report of a week or a month.
import type { Locale, OrgUnitOptionDto } from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { localized } from '../../../../shared/lib/format';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { isPicked, pickPlaces, placeChoices, type Places, type PlaceUnits } from '../sheet-places';
import { useViewLabels } from '../views/view-labels';

export const PlacePickers = ({
  branches,
  units,
  picked,
  onPick,
}: {
  /** The branches this reader is being shown. */
  branches: readonly OrgUnitOptionDto[];
  units: PlaceUnits;
  picked: Places;
  onPick: (next: Places) => void;
}): JSX.Element => {
  const { t } = useViewLabels();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { departments, sections } = placeChoices(picked, units);
  const lists = [
    {
      label: t('branch'),
      all: t('allBranches'),
      choices: branches.map((b) => ({ key: b.id, name: b.name, ids: [b.id] })),
      ids: picked.branchIds,
      change: (branchIds: string[]) => ({ branchIds }),
      // One branch is no choice.
      shown: branches.length > 1,
    },
    {
      label: t('department'),
      all: t('allDepartments'),
      choices: departments,
      ids: picked.departmentIds,
      change: (departmentIds: string[]) => ({ departmentIds }),
      shown: true,
    },
    {
      label: t('section'),
      all: t('allSections'),
      choices: sections,
      ids: picked.sectionIds,
      change: (sectionIds: string[]) => ({ sectionIds }),
      shown: true,
    },
  ];
  return (
    <>
      {lists
        .filter((list) => list.shown)
        .map(({ label, all, choices, ids, change }) => (
          <div key={label} className="ds-field">
            <span>{label}</span>
            <MultiSelect
              label={label}
              placeholder={all}
              value={choices.filter((one) => isPicked(one, ids)).map((one) => one.key)}
              onChange={(keys) =>
                onPick(
                  pickPlaces(
                    picked,
                    change(
                      choices.filter((one) => keys.includes(one.key)).flatMap((one) => one.ids),
                    ),
                    units,
                  ),
                )
              }
              options={choices.map((one) => ({
                value: one.key,
                label: localized(one.name, locale),
              }))}
              showSelectedValues
              clearable
              fullWidth
            />
          </div>
        ))}
    </>
  );
};
