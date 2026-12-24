// Writing a group: who settles the days nobody punched for, and for whom (design §4.1, §4.9).
//
// The filter is the announcements builder's rule — every criterion given must hold, any value of
// one qualifies — and it says so under the box, because a row of lists reads as an OR. A
// department or a section is offered ONCE per company unit, the way the employees list shows them:
// «الأمن» is eight rows in the database, one per site, and one choice here. Choosing it stores
// every copy, and the server widens it again to a copy a site adds tomorrow.
//
// Once branches are chosen, the department, section and job lists offer only what those branches
// have (`branch-lists.ts`); a pick already made stays in sight wherever it is.
//
// The preview answers the question the save cannot: who will this group actually reach? It asks
// the server the same rule the officer's page will read, a moment after the draft stops changing.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  STATUS_OFFICER_GROUP_LIMITS,
  type JobTitleOptionDto,
  type Locale,
  type OrgUnitOptionDto,
  type PreviewStatusOfficerGroup,
  type StatusOfficerGroupDto,
  type StatusOfficerGroupFilter,
  type StatusOfficerJobHoldingDto,
  type StatusOfficerJobTitleDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { useSettled } from '../../../../shared/lib/useSettled';
import { Field, Input, Checkbox } from '../../../../shared/ui/form';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { Spinner } from '../../../../shared/ui/Spinner';
import {
  departmentGroupsIn,
  sectionGroupsIn,
  type UnitGroup,
} from '../../employee-management/employees/lib/placement-filters';
import { previewStatusOfficerGroup, statusOfficerKeys } from '../api/status-officer-api';
import { departmentChoicesAt, jobTitlesAt, sectionChoicesAt } from '../lib/branch-lists';
import { OfficerTitles } from './OfficerTitles';
import { EmployeesPicker, NamedOfficers, PeoplePicker, personLabel } from './PeoplePicker';

export interface GroupDraft {
  name: string;
  /** The officers, as the job titles named. */
  officerTitles: StatusOfficerJobTitleDto[];
  /** The ones named one by one before: a save may remove them and add none. */
  officers: StatusOfficerOfficerDto[];
  /** «تشمل طلبات الإجازة». */
  coversLeave: boolean;
  branchIds: string[];
  /** Stored unit ids; the lists show them folded to one choice per company unit. */
  departmentIds: string[];
  sectionIds: string[];
  jobTitleIds: string[];
  managers: StatusOfficerPersonDto[];
  include: StatusOfficerNamedEmployeeDto[];
  exclude: StatusOfficerNamedEmployeeDto[];
  isActive: boolean;
}

export const emptyDraft = (): GroupDraft => ({
  name: '',
  officerTitles: [],
  officers: [],
  // A new group stands for the manager in both, unless HR unticks it; one made before stays as it is.
  coversLeave: true,
  branchIds: [],
  departmentIds: [],
  sectionIds: [],
  jobTitleIds: [],
  managers: [],
  include: [],
  exclude: [],
  isActive: true,
});

export const draftFrom = (group: StatusOfficerGroupDto): GroupDraft => ({
  name: group.name,
  officerTitles: group.officerJobTitles,
  officers: group.officers,
  coversLeave: group.coversLeave,
  branchIds: group.filter.branchIds,
  departmentIds: group.filter.departmentIds,
  sectionIds: group.filter.sectionIds,
  jobTitleIds: group.filter.jobTitleIds,
  managers: group.managers,
  include: group.includeEmployees,
  exclude: group.excludeEmployees,
  isActive: group.isActive,
});

export const filterOf = (draft: GroupDraft): StatusOfficerGroupFilter => ({
  branchIds: draft.branchIds,
  departmentIds: draft.departmentIds,
  sectionIds: draft.sectionIds,
  jobTitleIds: draft.jobTitleIds,
  managerIds: draft.managers.map((person) => person.userId),
});

const hasCriteria = (filter: StatusOfficerGroupFilter): boolean =>
  Object.values(filter).some((ids) => ids.length > 0);

/** A group that can be saved: a name, an officer, and somebody it could select. */
export const draftIsComplete = (draft: GroupDraft): boolean =>
  draft.name.trim().length >= 2 &&
  draft.officerTitles.length + draft.officers.length > 0 &&
  (hasCriteria(filterOf(draft)) || draft.include.length > 0);

export interface UnitOptions {
  branches: OrgUnitOptionDto[];
  departments: OrgUnitOptionDto[];
  sections: OrgUnitOptionDto[];
  jobTitles: JobTitleOptionDto[];
  /** The titles an officer may be named by, with who holds each. */
  officerTitles: StatusOfficerJobTitleDto[];
  /**
   * Where employed people hold each job: a branch's jobs include the ones held there. `null` until
   * read (loading, or the read failed): the job list is then not narrowed by branch.
   */
  jobHoldings: StatusOfficerJobHoldingDto[] | null;
}

/** The folded choices whose copies the stored ids name. */
const keysOf = (groups: readonly UnitGroup[], ids: readonly string[]): string[] => {
  const chosen = new Set(ids);
  return groups.filter((g) => g.ids.some((id) => chosen.has(id))).map((g) => g.key);
};

const idsOf = (groups: readonly UnitGroup[], keys: readonly string[]): string[] =>
  groups.filter((g) => keys.includes(g.key)).flatMap((g) => g.ids);

/** The server's refusals the editor shows on a field. */
export interface GroupFieldErrors {
  name?: string;
  officers?: string;
  coversLeave?: string;
}

export const GroupEditor = ({
  draft,
  options,
  errors,
  onChange,
}: {
  draft: GroupDraft;
  options: UnitOptions;
  errors?: GroupFieldErrors | undefined;
  onChange: (next: GroupDraft) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const set = <K extends keyof GroupDraft>(key: K, value: GroupDraft[K]): void =>
    onChange({ ...draft, [key]: value });

  // What a pick STORES: every copy of it in the company, whichever branches are chosen.
  const departmentGroups = useMemo(
    () => departmentGroupsIn(options.departments, []),
    [options.departments],
  );
  const departmentKeys = keysOf(departmentGroups, draft.departmentIds);
  const sectionGroups = useMemo(
    () => sectionGroupsIn(options.sections, options.departments, { branchIds: [], departmentKeys }),
    // `departmentKeys` is rebuilt each render; its content is what matters.
    [options.sections, options.departments, departmentKeys.join('|')],
  );
  const sectionKeys = keysOf(sectionGroups, draft.sectionIds);
  // What the lists OFFER: what the chosen branches have — everything with none chosen — and every
  // pick already made. A group is a SAVED rule whose lists AND together: a change of branch,
  // department or section never drops its jobs, as the table filters do — a pick dropped here would
  // quietly widen the group on save.
  const departmentChoices = departmentChoicesAt(
    options.departments,
    draft.branchIds,
    departmentKeys,
  );
  const sectionChoices = sectionChoicesAt(
    options.sections,
    options.departments,
    { branchIds: draft.branchIds, departmentKeys },
    sectionKeys,
  );
  const jobTitles = jobTitlesAt(
    options.jobTitles,
    options,
    options.jobHoldings,
    { branchIds: draft.branchIds, departmentKeys, sectionKeys },
    draft.jobTitleIds,
  );

  const label = (unit: { name: OrgUnitOptionDto['name'] }): string => localized(unit.name, locale);

  /** A change of departments drops the sections that no longer hang under them. */
  const setDepartments = (keys: string[]): void => {
    const nextSections = sectionGroupsIn(options.sections, options.departments, {
      branchIds: [],
      departmentKeys: keys,
    });
    const keep = new Set(nextSections.flatMap((g) => g.ids));
    onChange({
      ...draft,
      departmentIds: idsOf(departmentGroups, keys),
      sectionIds: draft.sectionIds.filter((id) => keep.has(id)),
    });
  };

  const request: PreviewStatusOfficerGroup = {
    filter: filterOf(draft),
    includeEmployeeIds: draft.include.map((e) => e.id),
    excludeEmployeeIds: draft.exclude.map((e) => e.id),
  };
  // Compared by content: the draft object is new on every render.
  const settledJson = useSettled(JSON.stringify(request), 400);
  const settled = useMemo(
    () => JSON.parse(settledJson) as PreviewStatusOfficerGroup,
    [settledJson],
  );
  const canPreview = hasCriteria(settled.filter) || settled.includeEmployeeIds.length > 0;
  const preview = useQuery({
    queryKey: statusOfficerKeys.preview(settled),
    queryFn: () => previewStatusOfficerGroup(settled),
    enabled: canPreview,
    staleTime: 15_000,
  });
  const coversNobody = canPreview && preview.data?.memberCount === 0;

  return (
    <div className="space-y-5">
      <Field label={t('hr.statusOfficers.field.name')} required error={errors?.name}>
        <Input
          value={draft.name}
          error={errors?.name !== undefined}
          maxLength={120}
          onChange={(e) => set('name', e.target.value)}
          placeholder={t('hr.statusOfficers.field.namePlaceholder')}
        />
      </Field>

      <Field
        label={t('hr.statusOfficers.field.officers')}
        required
        hint={t('hr.statusOfficers.field.officersHint')}
        error={errors?.officers}
      >
        <OfficerTitles
          value={draft.officerTitles}
          offered={options.officerTitles}
          max={STATUS_OFFICER_GROUP_LIMITS.officers}
          onChange={(next) => set('officerTitles', next)}
        />
      </Field>

      {draft.officers.length > 0 && (
        <Field
          label={t('hr.statusOfficers.field.named')}
          hint={t('hr.statusOfficers.field.namedHint')}
        >
          <NamedOfficers value={draft.officers} onChange={(next) => set('officers', next)} />
        </Field>
      )}

      <Field hint={t('hr.statusOfficers.field.coversLeaveHint')} error={errors?.coversLeave}>
        <Checkbox
          label={t('hr.statusOfficers.field.coversLeave')}
          checked={draft.coversLeave}
          onChange={(e) => set('coversLeave', e.target.checked)}
        />
      </Field>

      <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
        {/* Named for assistive technology; drawn like the family's filter box, with no title. */}
        <legend className="sr-only">{t('hr.statusOfficers.filter.legend')}</legend>
        {/* Said once, plainly: a row of lists reads as an OR. */}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('hr.statusOfficers.filter.rule')}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <MultiSelect
            label={t('hr.statusOfficers.filter.branches')}
            options={options.branches.map((u) => ({ value: u.id, label: label(u) }))}
            value={draft.branchIds}
            onChange={(v: string[]) => set('branchIds', v)}
          />
          <MultiSelect
            label={t('hr.statusOfficers.filter.departments')}
            options={departmentChoices.map((g) => ({ value: g.key, label: label(g) }))}
            value={departmentKeys}
            onChange={setDepartments}
          />
          <MultiSelect
            label={t('hr.statusOfficers.filter.sections')}
            options={sectionChoices.map((g) => ({ value: g.key, label: label(g) }))}
            value={sectionKeys}
            onChange={(keys: string[]) => set('sectionIds', idsOf(sectionGroups, keys))}
          />
          <MultiSelect
            label={t('hr.statusOfficers.filter.jobTitles')}
            options={jobTitles.map((u) => ({ value: u.id, label: label(u) }))}
            value={draft.jobTitleIds}
            onChange={(v: string[]) => set('jobTitleIds', v)}
          />
        </div>
        <Field
          label={t('hr.statusOfficers.filter.managers')}
          hint={t('hr.statusOfficers.filter.managersHint')}
        >
          <PeoplePicker
            value={draft.managers}
            onChange={(next) => set('managers', next)}
            emptyText={t('hr.statusOfficers.filter.managersNone')}
            max={STATUS_OFFICER_GROUP_LIMITS.idsPerCriterion}
          />
        </Field>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('hr.statusOfficers.field.include')}
          hint={t('hr.statusOfficers.field.includeHint')}
        >
          <EmployeesPicker
            value={draft.include}
            onChange={(next) => set('include', next)}
            emptyText={t('hr.statusOfficers.employees.none')}
            max={STATUS_OFFICER_GROUP_LIMITS.namedEmployees}
          />
        </Field>
        <Field
          label={t('hr.statusOfficers.field.exclude')}
          hint={t('hr.statusOfficers.field.excludeHint')}
        >
          <EmployeesPicker
            value={draft.exclude}
            onChange={(next) => set('exclude', next)}
            emptyText={t('hr.statusOfficers.employees.none')}
            max={STATUS_OFFICER_GROUP_LIMITS.namedEmployees}
          />
        </Field>
      </div>

      <Checkbox
        label={t('hr.statusOfficers.field.active')}
        checked={draft.isActive}
        onChange={(e) => set('isActive', e.target.checked)}
      />

      {/* A group that covers nobody is a group that looks installed and does nothing: amber, as
          RuleEditor's verdict shows an audience that reaches nobody. */}
      <section
        aria-live="polite"
        className={cn(
          'space-y-2 rounded-lg border p-4 text-sm',
          coversNobody
            ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950'
            : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/40',
        )}
      >
        {!canPreview ? (
          <p className="text-slate-500 dark:text-slate-400">
            {t('hr.statusOfficers.preview.nobody')}
          </p>
        ) : preview.isPending ? (
          <Spinner />
        ) : preview.data === undefined ? (
          <p className="text-slate-500 dark:text-slate-400">
            {t('hr.statusOfficers.preview.failed')}
          </p>
        ) : coversNobody ? (
          <p className="font-medium text-amber-800 dark:text-amber-200">
            {t('hr.statusOfficers.preview.count.none')}
          </p>
        ) : (
          <>
            <p className="font-medium text-slate-800 dark:text-slate-100">
              {t(pluralKey('hr.statusOfficers.preview.count', locale, preview.data.memberCount), {
                count: preview.data.memberCount,
              })}
            </p>
            {preview.data.sample.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {preview.data.sample.map((e) => personLabel(e, locale)).join('، ')}
                {preview.data.memberCount > preview.data.sample.length && ' …'}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
};
