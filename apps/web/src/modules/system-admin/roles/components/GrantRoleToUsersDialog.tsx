// Grant ONE role to MANY accounts, from the role's own page — «منح الدور لمستخدمين».
//
// The account-side dialog (`AssignRoleDialog`) answers "what may this person do"; this one answers
// the question an administrator asks from the role: "who else should have it". So the list is the
// role's CANDIDATES — accounts with no live grant of it (`withoutRoleId`: everyone the holders tab
// does not list, a lapsed or future-dated grant counting as held, since it is renewed by moving its
// window) — searched, filtered, and ticked across pages. What is ticked can be shown on its own and
// cleared, so a tick hidden by a later filter is never granted unseen.
//
// What it deliberately shares with the account-side dialog, because the rules are the server's:
//   • one scope and one validity window for the whole selection, with the hierarchical scopes
//     resolving to EACH account's own unit — so an account with no branch cannot take a branch
//     grant, and its row says so before the press (`missingPlacementFor`);
//   • a department grant may name the company-wide department, and that department may reach
//     every branch — «كل الفروع» is offered only once a department is named, because without one
//     the server stores the flag and the grant still reaches the home department alone;
//   • nothing here can grant wider than the granter's own reach — the server refuses it.
// The one thing left to the account page is ADDING branches to one holder's reach: a list of extra
// branches means something per person, not for a crowd.
//
// The grants go one at a time (`lib/grant-many`), each authorized, audited and refused on its own,
// and the dialog ends on what happened to every account rather than on a single toast.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  DATA_SCOPES,
  type CreateRoleAssignment,
  type DataScope,
  type Locale,
  type RoleDto,
  type UserListItemDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { useT } from '../../../../platform/localization/useT';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { pluralKey } from '../../../../shared/lib/plural';
import { fullName } from '../../../../shared/lib/format';
import { featureKey } from '../../../../shared/lib/query-keys';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Pagination,
  SearchInput,
  Select,
  toast,
} from '../../../../shared/ui';
import { useBranchOptions, useSystemUsers } from '../../users/api/user-queries';
import { createAssignment } from '../api/role-api';
import { useDepartmentCatalog } from '../api/role-queries';
import { grantToEach, missingPlacementFor, type GrantManyResult } from '../lib/grant-many';

const PAGE_SIZE = 25;
/** The two populations a staff role is granted to; a portal account (`external`) never is. */
const KINDS = ['employee', 'system'] as const;
/** An account still to activate can be prepared in advance; a suspended or archived one cannot. */
const STATUSES = ['active', 'invited'] as const;

type Phase =
  | { step: 'pick' }
  | { step: 'granting'; done: number; total: number }
  | { step: 'done'; result: GrantManyResult; skipped: UserListItemDto[] };

export const GrantRoleToUsersDialog = ({
  role,
  onClose,
}: {
  role: RoleDto;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('employee');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('active');
  const [page, setPage] = useState(1);
  /** Ticked accounts, kept across pages and searches — the row is what the result names. */
  const [picked, setPicked] = useState<Map<string, UserListItemDto>>(new Map());
  /**
   * Show only what is ticked — the way back to a tick a later filter has hidden. The rows are the
   * ticks as they stood when the view opened, so unticking one leaves its row in place (to tick
   * again) instead of shifting the list under the pointer.
   */
  const [pickedView, setPickedView] = useState<UserListItemDto[] | null>(null);

  const [scope, setScope] = useState<DataScope>('own');
  const [catalogId, setCatalogId] = useState('');
  const [everyBranch, setEveryBranch] = useState(false);
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [phase, setPhase] = useState<Phase>({ step: 'pick' });

  const { data: branches = [] } = useBranchOptions();
  const { data: catalog = [] } = useDepartmentCatalog(scope === 'department');
  const candidates = useSystemUsers({
    withoutRoleId: role.id,
    kind,
    status,
    page,
    pageSize: PAGE_SIZE,
    sortBy: 'createdAt',
    sortDir: 'desc',
    ...(search.trim() === '' ? {} : { search: search.trim() }),
    ...(branchId === '' ? {} : { branchId }),
  });
  const rows = candidates.data?.items ?? [];
  const branchName = useMemo(
    () => new Map(branches.map((b) => [b.id, b.name[locale]])),
    [branches, locale],
  );

  const namesDepartment = scope === 'department' && catalogId !== '';
  const lacks = (user: UserListItemDto): ReturnType<typeof missingPlacementFor> =>
    missingPlacementFor(user.organization, scope, namesDepartment);
  const badWindow = validFrom !== '' && validTo !== '' && validFrom >= validTo;
  const chosen = [...picked.values()];
  const grantable = chosen.filter((user) => lacks(user) === null);
  const unreachable = chosen.length - grantable.length;
  const showingPicked = pickedView !== null;
  const listed = pickedView ?? rows;

  const pageable = listed.filter((user) => lacks(user) === null);
  const allOnPage = pageable.length > 0 && pageable.every((user) => picked.has(user.id));
  const someOnPage = pageable.some((user) => picked.has(user.id));

  const toggle = (user: UserListItemDto): void =>
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(user.id)) next.delete(user.id);
      else next.set(user.id, user);
      return next;
    });
  const togglePage = (): void =>
    setPicked((current) => {
      const next = new Map(current);
      for (const user of pageable) {
        if (allOnPage) next.delete(user.id);
        else next.set(user.id, user);
      }
      return next;
    });
  // A filter change starts the list again from its first page; the ticks stay.
  const refilter = (apply: () => void): void => {
    apply();
    setPage(1);
  };

  const body = (userId: string): CreateRoleAssignment => ({
    userId,
    roleId: role.id,
    scope,
    ...(namesDepartment ? { departmentCatalogId: catalogId } : {}),
    ...(namesDepartment && everyBranch ? { allBranches: true } : {}),
    ...(validFrom === '' ? {} : { validFrom: new Date(validFrom) }),
    ...(validTo === '' ? {} : { validTo: new Date(validTo) }),
  });

  const grant = async (): Promise<void> => {
    if (grantable.length === 0 || badWindow) return;
    const skipped = chosen.filter((user) => lacks(user) !== null);
    setPhase({ step: 'granting', done: 0, total: grantable.length });
    const result = await grantToEach(
      grantable.map((user) => ({ userId: user.id })),
      (userId) => createAssignment(body(userId)),
      // A grant that exists already can only be a race with another screen now (the list leaves
      // out every live grant); it is named for what it is rather than as a bare «duplicate».
      (error) =>
        error instanceof ApiError && error.code === 'DUPLICATE'
          ? t('systemAdmin.roles.grantMany.alreadyHolds')
          : errorMessage(error, locale),
      (done, total) => setPhase({ step: 'granting', done, total }),
    );
    // The holders tab, the roles list's «unassigned», and the accounts' role columns all changed.
    for (const feature of ['assignments', 'roles', 'users']) {
      void qc.invalidateQueries({ queryKey: featureKey('system-admin', feature) });
    }
    setPhase({ step: 'done', result, skipped });
    if (result.granted.length > 0) {
      const count = result.granted.length;
      toast.success(t(pluralKey('systemAdmin.roles.grantMany.granted', locale, count), { count }));
    }
  };

  const nameOf = (userId: string): string => {
    const user = picked.get(userId);
    return user === undefined ? userId : fullName(user, locale);
  };
  const placementLabel = (missing: NonNullable<ReturnType<typeof missingPlacementFor>>): string =>
    t(`systemAdmin.roles.grantMany.lacks.${missing}`);

  if (phase.step === 'done') {
    const { result, skipped } = phase;
    return (
      <Dialog
        open
        onClose={onClose}
        size="md"
        title={t('systemAdmin.roles.grantMany.resultTitle')}
        footer={
          <Button size="sm" onClick={onClose}>
            {t('common.close')}
          </Button>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-700 dark:text-slate-200">
            {t('systemAdmin.roles.grantMany.resultLine', {
              granted: result.granted.length,
              refused: result.refused.length + skipped.length,
            })}
          </p>
          {(result.refused.length > 0 || skipped.length > 0) && (
            <ul className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30">
              {result.refused.map((refusal) => (
                <li key={refusal.userId} className="text-amber-800 dark:text-amber-200">
                  <span className="font-medium">{nameOf(refusal.userId)}</span> — {refusal.reason}
                </li>
              ))}
              {skipped.map((user) => {
                const missing = lacks(user);
                return (
                  <li key={user.id} className="text-amber-800 dark:text-amber-200">
                    <span className="font-medium">{fullName(user, locale)}</span> —{' '}
                    {missing === null ? '' : placementLabel(missing)}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Dialog>
    );
  }

  const granting = phase.step === 'granting';

  return (
    <Dialog
      open
      onClose={granting ? () => undefined : onClose}
      size="xl"
      tall
      dismissOnOutsideClick={false}
      title={t('systemAdmin.roles.grantMany.title', { role: role.name[locale] })}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {granting
              ? t('systemAdmin.roles.grantMany.progress', {
                  done: phase.done,
                  total: phase.total,
                })
              : t('systemAdmin.roles.grantMany.selected', { count: grantable.length })}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={granting} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              loading={granting}
              disabled={grantable.length === 0 || badWindow}
              onClick={() => void grant()}
            >
              {t('systemAdmin.roles.grantMany.submit', { count: grantable.length })}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* In the body, not the header: on a phone a four-line header pushed the × off screen. */}
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t('systemAdmin.roles.grantMany.hint')}
        </p>
        {/* How the role is granted — once, for everyone ticked below. */}
        <fieldset
          disabled={granting}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Field
            label={t('systemAdmin.assignments.scope')}
            hint={t('systemAdmin.assignments.scopeHint')}
          >
            <Select value={scope} onChange={(e) => setScope(e.target.value as DataScope)}>
              {DATA_SCOPES.map((value) => (
                <option key={value} value={value}>
                  {t(`systemAdmin.assignments.scopes.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
          {scope === 'department' ? (
            <Field
              label={t('systemAdmin.assignments.department')}
              hint={t('systemAdmin.assignments.departmentHint')}
            >
              <Select value={catalogId} onChange={(e) => setCatalogId(e.target.value)}>
                <option value="">{t('systemAdmin.assignments.departmentHome')}</option>
                {catalog.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name[locale]}
                  </option>
                ))}
              </Select>
              {namesDepartment && (
                <div className="mt-2">
                  <Checkbox
                    label={t('systemAdmin.assignments.reaches.all')}
                    checked={everyBranch}
                    onChange={(e) => setEveryBranch(e.target.checked)}
                  />
                </div>
              )}
            </Field>
          ) : (
            <div className="hidden lg:block" />
          )}
          <Field label={t('systemAdmin.assignments.validFrom')}>
            <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
          </Field>
          <Field
            label={t('systemAdmin.assignments.validTo')}
            hint={t('systemAdmin.assignments.validToHint')}
            error={badWindow ? t('systemAdmin.assignments.badWindow') : undefined}
          >
            <Input
              type="date"
              value={validTo}
              error={badWindow}
              onChange={(e) => setValidTo(e.target.value)}
            />
          </Field>
        </fieldset>
        {(scope === 'section' || scope === 'department') && (
          <p className="-mt-2 text-xs text-amber-700 dark:text-amber-400">
            {t('systemAdmin.assignments.scopeWidens')}
          </p>
        )}

        {/* Who — the accounts that do not hold the role yet. */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <SearchInput
              value={search}
              onChange={(value) => refilter(() => setSearch(value))}
              placeholder={t('systemAdmin.roles.grantMany.searchPlaceholder')}
              ariaLabel={t('systemAdmin.roles.grantMany.searchPlaceholder')}
              className="min-w-56 flex-1"
            />
            <Select
              aria-label={t('systemAdmin.roles.grantMany.branch')}
              className="w-auto"
              value={branchId}
              onChange={(e) => refilter(() => setBranchId(e.target.value))}
            >
              <option value="">{t('systemAdmin.roles.grantMany.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name[locale]}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('systemAdmin.roles.grantMany.kind')}
              className="w-auto"
              value={kind}
              onChange={(e) => refilter(() => setKind(e.target.value as (typeof KINDS)[number]))}
            >
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(`systemAdmin.roles.grantMany.kinds.${value}`)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('systemAdmin.roles.grantMany.status')}
              className="w-auto"
              value={status}
              onChange={(e) =>
                refilter(() => setStatus(e.target.value as (typeof STATUSES)[number]))
              }
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`systemAdmin.roles.grantMany.statuses.${value}`)}
                </option>
              ))}
            </Select>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
              <Checkbox
                label={t(
                  showingPicked
                    ? 'systemAdmin.roles.grantMany.selectShown'
                    : 'systemAdmin.roles.grantMany.selectPage',
                )}
                checked={allOnPage}
                indeterminate={!allOnPage && someOnPage}
                disabled={granting || pageable.length === 0}
                onChange={togglePage}
              />
              <div className="flex flex-wrap items-center gap-2">
                {!showingPicked && candidates.data !== undefined && (
                  <Badge size="sm" tone="neutral">
                    {t(
                      pluralKey(
                        'systemAdmin.roles.grantMany.candidates',
                        locale,
                        candidates.data.meta.totalItems,
                      ),
                      { count: candidates.data.meta.totalItems },
                    )}
                  </Badge>
                )}
                {/* What is ticked, on its own — a tick hidden by a later filter stays in reach. */}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={granting || (chosen.length === 0 && !showingPicked)}
                  aria-pressed={showingPicked}
                  onClick={() => setPickedView(showingPicked ? null : chosen)}
                >
                  {t(
                    showingPicked
                      ? 'systemAdmin.roles.grantMany.showAll'
                      : 'systemAdmin.roles.grantMany.showPicked',
                    { count: chosen.length },
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={granting || chosen.length === 0}
                  onClick={() => {
                    setPicked(new Map());
                    setPickedView(null);
                  }}
                >
                  {t('systemAdmin.roles.grantMany.clear')}
                </Button>
              </div>
            </div>
            {!granting && unreachable > 0 && (
              <p className="border-b border-slate-100 px-3 py-1.5 text-xs text-amber-700 dark:border-slate-800 dark:text-amber-400">
                {t('systemAdmin.roles.grantMany.unreachable', { count: unreachable })}
              </p>
            )}
            {!showingPicked && candidates.isLoading ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500">{t('common.loading')}</p>
            ) : !showingPicked && candidates.isError ? (
              <p className="px-3 py-6 text-center text-sm text-red-600 dark:text-red-400">
                {errorMessage(candidates.error, locale)}
              </p>
            ) : listed.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t('systemAdmin.roles.grantMany.none')}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {listed.map((user) => {
                  const missing = lacks(user);
                  const where = [
                    user.organization.branchId === null
                      ? null
                      : branchName.get(user.organization.branchId),
                    user.department?.name[locale],
                    user.jobTitle?.name[locale],
                  ].filter((part): part is string => part !== undefined && part !== null);
                  return (
                    <li
                      key={user.id}
                      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${missing === null ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50' : 'opacity-70'}`}
                    >
                      <Checkbox
                        label={fullName(user, locale)}
                        checked={picked.has(user.id)}
                        disabled={granting || (missing !== null && !picked.has(user.id))}
                        onChange={() => toggle(user)}
                      />
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {user.username !== null && (
                          <span className="font-mono" dir="ltr">
                            {user.username}
                          </span>
                        )}
                        {where.length > 0 && <span>{where.join(' · ')}</span>}
                        {missing !== null && (
                          <Badge size="sm" tone="warning">
                            {placementLabel(missing)}
                          </Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {!showingPicked &&
            candidates.data !== undefined &&
            candidates.data.meta.totalPages > 1 && (
              <Pagination meta={candidates.data.meta} onPageChange={setPage} />
            )}
        </div>
      </div>
    </Dialog>
  );
};
