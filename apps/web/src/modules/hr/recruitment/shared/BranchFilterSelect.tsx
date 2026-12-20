// The recruitment queues' branch filter, in one place: every stage record denormalizes `branchId`
// (it is the field the platform's own→…→organization scoping already keys on), so the control is
// identical everywhere and only the state around it differs.
//
// It renders for EVERY reader of the queue. Its options come from `/platform/branches/options`,
// which is authenticated but not `branch.view`-gated — naming the branches a list is already
// scoped by is not browsing the directory. It used to hide itself without `branch.view`, on the
// reasoning that an empty dropdown filters nothing; but the dropdown is only empty because it was
// fed from the administration LIST, and hiding it left a reader whose grants reach the whole
// company looking at every branch's rows with nothing to narrow them by.
//
// It still only NARROWS. The server scopes the rows under the screen's own grant, so picking a
// branch whose rows the reader may not see returns an empty page, never somebody else's records.
//
// It OFFERS the active branches only. A branch id the address already carries that the active list
// does not hold (a closed branch, arriving with a dashboard «فتح» or a remembered filter) is still
// drawn under its own name from the every-branch names list — «—» for one no list holds any more —
// so the chip never shows a raw id or nothing at all (fleet audit D14).
//
// Fleet narrows the OFFER to the reader's own branches (`offered`, its `readerBranchesFor`): a
// branch reader is offered his branches only, never one whose rows the server would answer empty.
import { type Locale, type LocalizedString } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { MultiSelect, type MultiSelectOption } from '../../../../shared/ui/MultiSelect';
import { localized } from '../../../../shared/lib/format';
import { useBranchNames, useBranchOptions } from '../../../organization/shared/references';

interface NamedBranch {
  id: string;
  name: LocalizedString;
}

/**
 * The filter's options: the active branches (only those in `reach`, when one is given), then each
 * picked id the list does not offer, named from the every-branch list — «—» when no list holds it
 * any more. Pure, for the spec.
 */
export const branchFilterOptions = (
  active: readonly NamedBranch[],
  everyBranch: readonly NamedBranch[],
  value: readonly string[],
  locale: Locale,
  reach: readonly string[] | null = null,
): MultiSelectOption[] => {
  const mine = reach === null ? active : active.filter((b) => reach.includes(b.id));
  const offered = new Set(mine.map((b) => b.id));
  return [
    ...mine.map((b) => ({ value: b.id, label: localized(b.name, locale) })),
    ...value
      .filter((id) => !offered.has(id))
      .map((id) => {
        const named = everyBranch.find((b) => b.id === id);
        return { value: id, label: named === undefined ? '—' : localized(named.name, locale) };
      }),
  ];
};

export const BranchFilterSelect = ({
  value,
  onChange,
  clearable = false,
  offered = null,
}: {
  value: readonly string[];
  onChange: (branchIds: string[]) => void;
  /** A ✕ that clears every pick — see `MultiSelect`. Fleet's bars turn it on. */
  clearable?: boolean;
  /**
   * The branches this reader may narrow to (Fleet's `readerBranchesFor`); the active branches
   * outside them are not offered. `null` (the default): every active branch.
   */
  offered?: readonly string[] | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const active = useBranchOptions();
  const branches = (active.data ?? []).filter((b) => offered === null || offered.includes(b.id));
  // A pick is "closed" only against the LOADED active list: while that list is on its way every
  // pick would look closed — the every-branch read fired for nothing and an active branch drawn as
  // «—» for a moment. Until it lands the options are the active list alone, as before D14.
  const closedPicked = active.isSuccess && value.some((id) => !branches.some((b) => b.id === id));
  const { data: names = [] } = useBranchNames(closedPicked);
  // `branches` is already the offered part of the active list.
  const options = branchFilterOptions(branches, names, active.isSuccess ? value : [], locale);

  return (
    <MultiSelect
      clearable={clearable}
      label={t('recruitment.filters.branch')}
      value={value}
      onChange={onChange}
      options={options}
    />
  );
};
