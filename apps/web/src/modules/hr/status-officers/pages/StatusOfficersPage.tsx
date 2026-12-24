// «مسؤولو المواقف والإجازات» — the HR settings tab where groups are written (design §4.1, §4.9): the
// exceptions, where somebody other than the direct manager settles the days, and the leave when ticked.
//
// The owner: «فعايز بقى فى الـ HR يبقى فى صفحة Configuration للصفحة دى .. هنسميها مثلاً مسئولين المواقف
// ومنها اقدر اختار مسئول مجموعة .. وبعدين اقدر افلتر على مجموعة موظفين». One card per group: who its
// officers are and how many employees it reaches now, so a group that quietly selects nobody is seen
// before an officer wonders why their page is empty. An active group's card also says how many days
// its members have left without a status, and how many of them have no working hours. A zero figure
// among those two is left out, as NotificationRulesPage leaves it out of its cards; the member count
// is always said, for the reason above, and a zero in words of its own («لا تشمل أي موظف الآن»), as
// that page says «لم تُنفَّذ ولا مرة» rather than a bare 0.
//
// Deleting asks first. A group gone is officers who stop seeing days they were settling, and the
// card is the only place that says who they were.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type JobTitleOptionDto,
  type Locale,
  type OrgUnitOptionDto,
  type StatusOfficerGroupDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { useT } from '../../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Dialog,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../../shared/ui';
import { PlusIcon } from '../../../../shared/ui/icons';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { get } from '../../../../shared/lib/api-client';
import { validationDetails } from '../../../../shared/lib/errors';
import { localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { toastFailure } from '../../../../shared/lib/query-client';
import {
  createStatusOfficerGroup,
  deleteStatusOfficerGroup,
  listStatusOfficerGroups,
  listStatusOfficerJobHoldings,
  listStatusOfficerJobTitles,
  statusOfficerKeys,
  updateStatusOfficerGroup,
} from '../api/status-officer-api';
import {
  GroupEditor,
  draftFrom,
  draftIsComplete,
  emptyDraft,
  filterOf,
  type GroupDraft,
  type GroupFieldErrors,
} from '../components/GroupEditor';
import { personLabel } from '../components/PeoplePicker';

const orgOptions = (path: string): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>(`/platform/${path}/options`);

/**
 * What is being edited: nothing, a new group, or an existing one at a known version — with the
 * server's last refusal, shown on the field it names until the draft changes.
 */
type Editing = {
  group: StatusOfficerGroupDto | null;
  draft: GroupDraft;
  errors?: GroupFieldErrors;
} | null;

/** The group service's own refusals (`group.service.ts` `refuseUnusable`), by the field they name. */
const REFUSALS: Record<string, { field: keyof GroupFieldErrors; key: string }> = {
  STATUS_OFFICER_SELF_APPOINTMENT: { field: 'officers', key: 'hr.statusOfficers.error.self' },
  STATUS_OFFICER_REQUIRED: { field: 'officers', key: 'hr.statusOfficers.error.required' },
  STATUS_OFFICER_PERSON_NOT_ALLOWED: {
    field: 'officers',
    key: 'hr.statusOfficers.error.personNotAllowed',
  },
  STATUS_OFFICER_JOB_TITLE_NOT_FOUND: {
    field: 'officers',
    key: 'hr.statusOfficers.error.titleNotFound',
  },
  STATUS_OFFICER_NOT_SERVING_EMPLOYEE: {
    field: 'officers',
    key: 'hr.statusOfficers.error.notActive',
  },
  STATUS_OFFICER_GROUP_NAME_TAKEN: { field: 'name', key: 'hr.statusOfficers.error.nameTaken' },
};

/** One detail of a refusal as the editor says it; null for one that is not the group service's own. */
export const refusalOf = (detail: {
  field?: string;
  code?: string;
}): { field: keyof GroupFieldErrors; key: string } | null =>
  // The caller may be the officer already, and only the leave refused them.
  detail.field === 'coversLeave' && detail.code === 'STATUS_OFFICER_SELF_APPOINTMENT'
    ? { field: 'coversLeave', key: 'hr.statusOfficers.error.selfLeave' }
    : (REFUSALS[detail.code ?? ''] ?? null);

/** Can anybody the group names settle a day now? */
const someoneCanAct = (group: StatusOfficerGroupDto): boolean =>
  group.officerJobTitles.some((title) => title.ableCount > 0) ||
  group.officers.some((officer) => officer.hasActiveAccount && officer.isServing);

export const StatusOfficersPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<StatusOfficerGroupDto | null>(null);

  const groups = useQuery({ queryKey: statusOfficerKeys.groups, queryFn: listStatusOfficerGroups });
  const branches = useQuery({
    queryKey: ['org', 'branches'],
    queryFn: () => orgOptions('branches'),
  });
  const departments = useQuery({
    queryKey: ['org', 'departments'],
    queryFn: () => orgOptions('departments'),
  });
  const sections = useQuery({
    queryKey: ['org', 'sections'],
    queryFn: () => orgOptions('sections'),
  });
  const jobTitles = useQuery({
    queryKey: ['org', 'job-titles'],
    queryFn: () => get<JobTitleOptionDto[]>('/platform/job-titles/options'),
  });
  // The editor's job list for the chosen branches; read with the other lists, so it is there when a
  // group is opened.
  const jobHoldings = useQuery({
    queryKey: statusOfficerKeys.jobHoldings,
    queryFn: listStatusOfficerJobHoldings,
  });
  const officerTitles = useQuery({
    queryKey: statusOfficerKeys.officerTitles,
    queryFn: listStatusOfficerJobTitles,
  });

  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: statusOfficerKeys.groups });
  };

  const save = useMutation({
    mutationFn: async ({
      group,
      draft,
    }: {
      group: StatusOfficerGroupDto | null;
      draft: GroupDraft;
    }) => {
      const body = {
        name: draft.name.trim(),
        officerJobTitleIds: draft.officerTitles.map((title) => title.jobTitleId),
        officerEmployeeIds: draft.officers.map((officer) => officer.employeeId),
        coversLeave: draft.coversLeave,
        filter: filterOf(draft),
        includeEmployeeIds: draft.include.map((e) => e.id),
        excludeEmployeeIds: draft.exclude.map((e) => e.id),
        isActive: draft.isActive,
      };
      return group === null
        ? createStatusOfficerGroup(body)
        : updateStatusOfficerGroup(group.id, { ...body, version: group.version });
    },
    onSuccess: () => {
      toast.success(t('hr.statusOfficers.saved'));
      setEditing(null);
      refresh();
    },
    // A refusal the editor can place is said on its field, in the reader's language; anything
    // else (a version conflict, a lost connection) is the global toast's, as before.
    onError: (error) => {
      const errors: GroupFieldErrors = {};
      for (const detail of validationDetails(error)) {
        const known = refusalOf(detail);
        if (known !== null) errors[known.field] = t(known.key);
      }
      if (Object.keys(errors).length === 0) {
        toastFailure(error);
        return;
      }
      setEditing((current) => (current === null ? current : { ...current, errors }));
    },
  });

  const remove = useMutation({
    mutationFn: (group: StatusOfficerGroupDto) => deleteStatusOfficerGroup(group.id),
    onSuccess: () => {
      toast.success(t('hr.statusOfficers.deleted'));
      setDeleting(null);
      refresh();
    },
  });

  const closeDelete = (): void => {
    if (remove.isPending) return;
    setDeleting(null);
    remove.reset();
  };

  if (groups.isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (groups.isError) {
    return (
      <PageContainer>
        <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />
      </PageContainer>
    );
  }

  const items = groups.data;

  return (
    <PageContainer>
      <PageHeader
        title={t('hr.statusOfficers.title')}
        breadcrumbs={[
          { label: t('hr.settings.title'), to: '/hr-settings' },
          { label: t('hr.statusOfficers.title') },
        ]}
        actions={
          <Button
            size="sm"
            leftIcon={<PlusIcon className="h-4 w-4" />}
            onClick={() => setEditing({ group: null, draft: emptyDraft() })}
          >
            {t('hr.statusOfficers.new')}
          </Button>
        }
      />

      {items.length === 0 ? (
        <EmptyState
          title={t('hr.statusOfficers.empty.title')}
          description={t('hr.statusOfficers.empty.body')}
        />
      ) : (
        <div className="space-y-3">
          {items.map((group) => (
            <Card key={group.id}>
              <CardBody>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                        {group.name}
                      </h3>
                      <Badge tone={group.isActive ? 'success' : 'neutral'}>
                        {t(group.isActive ? 'hr.statusOfficers.on' : 'hr.statusOfficers.off')}
                      </Badge>
                      {group.coversLeave && (
                        <Badge>{t('hr.statusOfficers.card.coversLeave')}</Badge>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {t('hr.statusOfficers.card.officers')}{' '}
                      {[
                        ...group.officerJobTitles.map((title) => localized(title.name, locale)),
                        ...group.officers.map((officer) => personLabel(officer, locale)),
                      ].join('، ')}
                    </p>
                    {group.isActive && !someoneCanAct(group) && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {t('hr.statusOfficers.card.noneAble')}
                      </p>
                    )}
                    {/* Null on a stopped group: the list counts active groups only (§4.8). A zero
                        is left out, as NotificationRulesPage's cards leave out a zero figure. A
                        zero member count is said in words, as their «لم تُنفَّذ ولا مرة». */}
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {group.memberCount === 0
                        ? t('hr.statusOfficers.card.members.none')
                        : t(
                            pluralKey('hr.statusOfficers.card.members', locale, group.memberCount),
                            { count: group.memberCount },
                          )}
                      {group.unsettledDayCount !== null &&
                        group.unsettledDayCount > 0 &&
                        ` · ${t(
                          pluralKey(
                            'hr.statusOfficers.unsettledCount',
                            locale,
                            group.unsettledDayCount,
                          ),
                          { count: group.unsettledDayCount },
                        )}`}
                      {group.noWorkingHoursCount !== null &&
                        group.noWorkingHoursCount > 0 &&
                        ` · ${t(
                          pluralKey(
                            'hr.statusOfficers.noWorkingHoursCount',
                            locale,
                            group.noWorkingHoursCount,
                          ),
                          { count: group.noWorkingHoursCount },
                        )}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setEditing({ group, draft: draftFrom(group) })}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleting(group)}>
                      {t('common.delete')}
                    </Button>
                  </div>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {editing !== null && (
        <Dialog
          open
          onClose={() => setEditing(null)}
          title={editing.group === null ? t('hr.statusOfficers.new') : t('hr.statusOfficers.edit')}
          size="xl"
          // Tall, so the four unit lists open without being cut off at the bottom; not closed by a
          // click outside, so a long draft is not lost to a stray click.
          tall
          dismissOnOutsideClick={false}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                loading={save.isPending}
                disabled={!draftIsComplete(editing.draft)}
                onClick={() => save.mutate(editing)}
              >
                {t('common.save')}
              </Button>
            </>
          }
        >
          <GroupEditor
            draft={editing.draft}
            errors={editing.errors}
            options={{
              branches: branches.data ?? [],
              departments: departments.data ?? [],
              sections: sections.data ?? [],
              jobTitles: jobTitles.data ?? [],
              jobHoldings: jobHoldings.data ?? null,
              officerTitles: officerTitles.data ?? [],
            }}
            onChange={(draft) => setEditing({ group: editing.group, draft })}
          />
        </Dialog>
      )}

      <Dialog
        open={deleting !== null}
        onClose={closeDelete}
        title={t('hr.statusOfficers.delete.title')}
        size="sm"
        dismissOnOutsideClick={!remove.isPending}
        footer={
          <>
            <Button variant="secondary" disabled={remove.isPending} onClick={closeDelete}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => deleting !== null && remove.mutate(deleting)}
            >
              {t('hr.statusOfficers.delete.confirm')}
            </Button>
          </>
        }
      >
        {deleting !== null && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('hr.statusOfficers.delete.body', { name: deleting.name })}
            {deleting.coversLeave && ` ${t('hr.statusOfficers.delete.leave')}`}
          </p>
        )}
      </Dialog>
    </PageContainer>
  );
};

export default StatusOfficersPage;
