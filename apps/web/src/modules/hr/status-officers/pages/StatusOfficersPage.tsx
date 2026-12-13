// «مسؤولو المواقف» — the HR settings tab where groups are written (design §4.1, §4.9).
//
// The owner: «فعايز بقى فى الـ HR يبقى فى صفحة Configuration للصفحة دى .. هنسميها مثلاً مسئولين المواقف
// ومنها اقدر اختار مسئول مجموعة .. وبعدين اقدر افلتر على مجموعة موظفين». One card per group: who its
// officers are and how many employees it reaches now, so a group that quietly selects nobody is seen
// before an officer wonders why their page is empty.
//
// Deleting asks first. A group gone is officers who stop seeing days they were settling, and the
// card is the only place that says who they were.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Locale, type OrgUnitOptionDto, type StatusOfficerGroupDto } from '@ecms/contracts';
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
import {
  createStatusOfficerGroup,
  deleteStatusOfficerGroup,
  listStatusOfficerGroups,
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
} from '../components/GroupEditor';
import { personName } from '../components/PeoplePicker';

const orgOptions = (path: string): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>(`/platform/${path}/options`);

/** What is being edited: nothing, a new group, or an existing one at a known version. */
type Editing = { group: StatusOfficerGroupDto | null; draft: GroupDraft } | null;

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
    queryFn: () => orgOptions('job-titles'),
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
        officerUserIds: draft.officers.map((person) => person.userId),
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
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {t('hr.statusOfficers.card.officers')}{' '}
                      {group.officers.map((person) => personName(person, locale)).join('، ')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t('hr.statusOfficers.card.members', { count: String(group.memberCount) })}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setEditing({ group, draft: draftFrom(group, locale) })}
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
            options={{
              branches: branches.data ?? [],
              departments: departments.data ?? [],
              sections: sections.data ?? [],
              jobTitles: jobTitles.data ?? [],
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
          </p>
        )}
      </Dialog>
    </PageContainer>
  );
};

export default StatusOfficersPage;
