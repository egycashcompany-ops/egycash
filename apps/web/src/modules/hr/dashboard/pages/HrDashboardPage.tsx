// `/hr-dashboard`, the HR manager's home (docs/12-planning/hr-dashboard.md). The owner approved a
// drawn sample of it: the counts, what waits for a decision beside what needs following up, the
// branches today, hiring, twelve months of who came and who left, and the latest movements.
//
// EVERY PANEL RIDES ITS OWN GRANT, the one of the lists its figures open: a read never fires for a
// panel its reader may not see, and a reader of none gets one honest empty state. A figure that
// could not be read says so; it never reads as 0.
//
// THE DEPARTMENT narrows the people and the day. What waits for a decision, hiring and the unknown
// fingerprints are the whole company's, and say so while a department is chosen.
import { type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  joinNameList,
  splitNameList,
  type EmployeeAttentionFilter,
  type HrDashboardPeopleDto,
} from '@ecms/contracts';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { useAppSelector } from '../../../../store';
import { getActiveBranch } from '../../../../shared/lib/api-client';
import { cn } from '../../../../shared/lib/cn';
import { formatDateTime } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { useHealedGroupKeys } from '../../../../shared/lib/useHealedGroupKeys';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import { FilterField } from '../../../../shared/ui/FilterField';
import { Select } from '../../../../shared/ui/form';
import {
  CalendarIcon,
  CheckIcon,
  HistoryIcon,
  InboxIcon,
  UsersIcon,
} from '../../../../shared/ui/icons';
import { StatCard } from '../../../../shared/ui/StatCard';
import { EmptyState } from '../../../../shared/ui/states/EmptyState';
import {
  useDepartmentNames,
  useDepartmentReferenceOptions,
} from '../../../organization/shared/references';
import { readerBranchesFor } from '../../../fleet/lib/reader-branches';
import {
  departmentGroupsIn,
  groupChoicesOf,
} from '../../employee-management/employees/lib/placement-filters';
import {
  useHrMoves,
  useHrPeople,
  useHrRecruitment,
  useHrToday,
  useHrTurnover,
  useHrUnknownFingerprints,
  useHrWaiting,
} from '../api/hr-dashboard-queries';
import { BranchTable, partLabel, partLink } from '../components/BranchTable';
import { Leavers, LeftDepartments, MovementChart } from '../components/Movement';
import { Moves } from '../components/Moves';
import { RecruitmentStages } from '../components/Recruitment';
import {
  Panel,
  PanelLink,
  SomeMissing,
  TODO_LIST,
  TodoRow,
  byState,
  type DotTone,
  type PanelQuery,
} from '../components/parts';
import { useWords } from '../components/words';
import {
  WAITING_LATE_DAYS,
  WAITING_LINK,
  applicantsLink,
  attendanceRate,
  branchFigures,
  daysSince,
  departmentFigures,
  employeesLink,
  hiredIn,
  leftIn,
  share,
  waitingTotal,
} from '../lib/hr-dashboard';

const REMEMBERED_FILTERS = ['dept'] as const;

const ATTENTION: readonly { key: EmployeeAttentionFilter | 'fingerprints'; tone: DotTone }[] = [
  { key: 'idExpired', tone: 'red' },
  { key: 'idEnding', tone: 'amber' },
  { key: 'probationEnding', tone: 'amber' },
  { key: 'fingerprints', tone: 'amber' },
  { key: 'turning60', tone: 'brand' },
  { key: 'noPhoto', tone: 'slate' },
];

/** Two answers one panel needs: there once both are, failed when either has nothing to show. */
const both = <A, B>(a: PanelQuery<A>, b: PanelQuery<B>): PanelQuery<{ a: A; b: B }> => {
  const failed = [a, b].filter((one) => one.isError && one.data === undefined);
  return {
    data: a.data === undefined || b.data === undefined ? undefined : { a: a.data, b: b.data },
    isError: failed.length > 0,
    error: failed[0]?.error,
    refetch: () => Promise.all(failed.map((one) => one.refetch())),
  };
};

/**
 * Two answers one panel draws on, either of which stands without the other: it waits for both, goes
 * without one that failed, and has failed only when neither came.
 */
const either = <A, B>(
  a: PanelQuery<A | null>,
  b: PanelQuery<B | null>,
): PanelQuery<{ a: A | undefined; b: B | undefined; missing: boolean }> => {
  const missing = [a, b].filter(
    (one) => one.data === undefined && (one.isError || (one.errorUpdateCount ?? 0) > 0),
  );
  const waiting = [a, b].some((one) => one.data === undefined && !missing.includes(one));
  const came = [a, b].some((one) => one.data !== undefined && one.data !== null);
  return {
    data:
      waiting || (missing.length > 0 && !came)
        ? undefined
        : { a: a.data ?? undefined, b: b.data ?? undefined, missing: missing.length > 0 },
    isError: !waiting && !came && missing.some((one) => one.isError),
    error: missing.find((one) => one.isError)?.error,
    refetch: () => Promise.all(missing.map((one) => one.refetch())),
  };
};

/** For a panel that goes without what its reader may not see. */
const optional = <T,>(shown: boolean, query: PanelQuery<T>): PanelQuery<T | null> =>
  shown ? query : { data: null, isError: false, error: null, refetch: () => null };

/** Two panels side by side, or the one there is across the page. */
const Pair = ({ children }: { children: readonly ReactNode[] }): JSX.Element | null => {
  const shown = children.filter((one) => one !== false && one !== null);
  if (shown.length === 0) return null;
  return <div className={cn('grid gap-4', shown.length > 1 && 'lg:grid-cols-2')}>{children}</div>;
};

export const HrDashboardPage = (): JSX.Element => {
  const words = useWords();
  const { t, locale, n, pct, name, people: peopleOf, oldest } = words;
  const can = useCan();
  const seesPeople = can('employee.view');
  const seesDay = can('attendance.view');
  const seesDevices = can('attendanceDevice.view');

  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const options = useDepartmentReferenceOptions(seesPeople || seesDay);
  useHealedGroupKeys(
    [sp, setSp],
    [
      {
        param: 'dept',
        choices: groupChoicesOf(options.data ?? []),
        read: splitNameList,
        write: joinNameList,
      },
    ],
  );
  // Those of the branches the reader is shown: the daily sheet drops the pick of any other, and would
  // open on everybody.
  const me = useAppSelector((state) => state.auth.me);
  const reach = readerBranchesFor(
    me,
    seesDay ? 'attendance.view' : 'employee.view',
    getActiveBranch(),
  );
  const groups = departmentGroupsIn(options.data ?? [], reach ?? []);
  const picked = splitNameList(sp.get('dept') ?? '')[0];
  // A department the list does not hold narrows nothing, and the box says «كل الإدارات» with it.
  const department = groups.find((group) => group.key === picked) ?? null;
  // Which branches' copies a remembered department stands for is known once the list is here.
  const ready = picked === undefined || !options.isPending;
  const ids = department?.ids ?? [];
  const of = { department };

  const today = useHrToday(ids, seesDay && ready);
  const people = useHrPeople(ids, seesPeople && ready);
  const turnover = useHrTurnover(ids, seesPeople && ready);
  const moves = useHrMoves(ids, seesPeople && ready);
  const waiting = useHrWaiting();
  const recruitment = useHrRecruitment();
  const fingerprints = useHrUnknownFingerprints(seesDevices);
  const departmentNames = useDepartmentNames(seesPeople);

  // Neither has a key of its own: whoever has no part in them is answered with no rows.
  const waits = waiting.data?.rows.length !== 0;
  const hires = recruitment.data?.stages.length !== 0;
  const wholeCompany = department === null ? undefined : t('hrDashboard.allDepartments');

  const asOf = [today, people, turnover, moves, waiting, recruitment]
    .map((query) => query.dataUpdatedAt)
    .filter((at) => at > 0);
  /** The figures on screen are still those of the department chosen before. */
  const changing = [today, people, turnover, moves].some((query) => query.isPlaceholderData);

  const tile = <T,>(
    query: PanelQuery<T>,
    figures: (data: T) => { value: string; caption: string; to?: string },
  ): { value?: string; caption?: string; to?: string; loading?: boolean } => {
    if (query.data !== undefined) return figures(query.data);
    return query.isError ? { caption: t('hrDashboard.unavailable') } : { loading: true };
  };
  const net = ({ hired, left }: HrDashboardPeopleDto): string => {
    if (hired === left) return t('hrDashboard.kpi.same');
    return t(hired > left ? 'hrDashboard.kpi.more' : 'hrDashboard.kpi.fewer', {
      count: n(Math.abs(hired - left)),
    });
  };
  const stillExpected = today.data?.stillExpected ?? true;
  const attention = ATTENTION.filter(({ key }) =>
    key === 'fingerprints' ? seesDevices : seesPeople,
  );
  const attentionFigures = either(
    optional(seesPeople, people),
    optional(seesDevices, fingerprints),
  );
  const branchAnswers = either(optional(seesDay, today), optional(seesPeople, people));
  const tiles = (seesPeople ? 1 : 0) + (seesDay ? 3 : 0) + (waits ? 1 : 0);

  return (
    <PageContainer>
      <PageHeader
        title={t('hrDashboard.title')}
        figures={
          asOf.length > 0 && (
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {t('hrDashboard.asOf', {
                time: formatDateTime(new Date(Math.min(...asOf)), locale, { timeStyle: 'short' }),
              })}
            </span>
          )
        }
        actions={
          (seesPeople || seesDay) && (
            <FilterField
              label={t('hrDashboard.department')}
              active={department !== null}
              className="w-full sm:w-56"
            >
              <Select
                aria-label={t('hrDashboard.department')}
                value={department?.key ?? ''}
                onChange={(e) => {
                  const next = new URLSearchParams(sp);
                  if (e.target.value === '') next.delete('dept');
                  else next.set('dept', joinNameList([e.target.value]) ?? '');
                  setSp(next, { replace: true });
                }}
              >
                <option value="">{t('hrDashboard.allDepartments')}</option>
                {groups.map((group) => (
                  <option key={group.key} value={group.key}>
                    {name(group.name)}
                  </option>
                ))}
              </Select>
            </FilterField>
          )
        }
      />
      {tiles === 0 && !hires && !seesDevices ? (
        <EmptyState title={t('hrDashboard.nothing')} description={t('hrDashboard.nothingNote')} />
      ) : (
        <div
          className={cn('space-y-6 transition-opacity', changing && 'opacity-60')}
          aria-busy={changing}
        >
          {tiles > 0 && (
            <div
              className={cn(
                'grid gap-4 sm:grid-cols-2 lg:grid-cols-3',
                tiles === 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4',
              )}
              data-kpis=""
            >
              {seesPeople && (
                <StatCard
                  label={t('hrDashboard.employees')}
                  icon={UsersIcon}
                  tone="brand"
                  {...tile(people, (data) => ({
                    value: n(data.employees),
                    caption: net(data),
                    to: employeesLink(of),
                  }))}
                />
              )}
              {seesDay && (
                <>
                  <StatCard
                    label={t('hrDashboard.kpi.came')}
                    icon={CheckIcon}
                    tone="success"
                    {...tile(today, ({ total }) => ({
                      value: n(total.came),
                      caption: t('hrDashboard.kpi.ofDue', { share: pct(attendanceRate(total)) }),
                      to: partLink(of, 'came', 'came'),
                    }))}
                  />
                  <StatCard
                    label={partLabel(t, 'notCome', stillExpected)}
                    icon={HistoryIcon}
                    tone="warning"
                    {...tile(today, ({ total }) => ({
                      value: n(total.notCome),
                      caption: t('hrDashboard.kpi.unregistered', { count: n(total.unregistered) }),
                      to: partLink(of, 'notCome', 'notCome'),
                    }))}
                  />
                  <StatCard
                    label={t('hrDashboard.kpi.off')}
                    icon={CalendarIcon}
                    {...tile(today, ({ total }) => ({
                      value: n(total.off),
                      caption: t('hrDashboard.kpi.onLeave', { count: n(total.onLeave) }),
                      to: partLink(of, 'off', 'off'),
                    }))}
                  />
                </>
              )}
              {waits && (
                <StatCard
                  label={t('hrDashboard.waiting.title')}
                  icon={InboxIcon}
                  tone="warning"
                  {...tile(waiting, ({ rows }) => {
                    const { count, oldestAt } = waitingTotal(rows);
                    return {
                      value: n(count),
                      // The panel under it says how long; the two together do not fit a tile.
                      caption:
                        wholeCompany ??
                        (oldestAt === null ? t('hrDashboard.waiting.none') : oldest(oldestAt)),
                    };
                  })}
                />
              )}
            </div>
          )}

          <Pair>
            {waits && (
              <Panel title={t('hrDashboard.waiting.title')} hint={wholeCompany}>
                {byState(waiting, ({ rows }) => (
                  <ul className={TODO_LIST}>
                    {rows.map(({ key, count, oldestAt }) => {
                      const late =
                        oldestAt !== null && daysSince(oldestAt, new Date()) > WAITING_LATE_DAYS;
                      return (
                        <TodoRow
                          key={key}
                          label={t(`hrDashboard.waiting.${key}`)}
                          hint={
                            oldestAt === null ? t('hrDashboard.waiting.none') : oldest(oldestAt)
                          }
                          count={n(count)}
                          tone={count === 0 ? 'slate' : late ? 'red' : 'amber'}
                          to={WAITING_LINK[key]}
                          open={t('hrDashboard.open')}
                        />
                      );
                    })}
                  </ul>
                ))}
              </Panel>
            )}
            {attention.length > 0 && (
              <Panel title={t('hrDashboard.attention.title')}>
                {byState(
                  attentionFigures,
                  ({ a: books, b: unknown, missing }) => (
                    <>
                      <ul className={TODO_LIST}>
                        {attention.map(({ key, tone }) => {
                          const machines = key === 'fingerprints';
                          const count = machines ? unknown?.count : books?.attention[key];
                          const hint = [
                            count === undefined
                              ? t('hrDashboard.unavailable')
                              : t(`hrDashboard.attention.${key}Hint`),
                            ...(machines && wholeCompany !== undefined ? [wholeCompany] : []),
                          ].join(' · ');
                          return (
                            <TodoRow
                              key={key}
                              label={t(`hrDashboard.attention.${key}`)}
                              hint={hint}
                              count={count === undefined ? null : n(count)}
                              tone={count === undefined || count === 0 ? 'slate' : tone}
                              to={
                                machines
                                  ? '/attendance/devices'
                                  : employeesLink(of, { attention: key })
                              }
                              open={t('hrDashboard.open')}
                            />
                          );
                        })}
                      </ul>
                      {missing && <SomeMissing onRetry={() => void attentionFigures.refetch()} />}
                    </>
                  ),
                  attention.length,
                )}
              </Panel>
            )}
          </Pair>

          {(seesDay || seesPeople) && (
            <Panel title={t('hrDashboard.branches.title')}>
              {byState(
                branchAnswers,
                ({ a: day, b: books, missing }) => (
                  <>
                    <BranchTable
                      {...branchFigures(day, books)}
                      department={department}
                      month={books?.month}
                      measured={day?.measured ?? false}
                      stillExpected={stillExpected}
                    />
                    {missing && <SomeMissing onRetry={() => void branchAnswers.refetch()} />}
                  </>
                ),
                8,
              )}
            </Panel>
          )}

          {hires && (
            <Panel
              title={t('hrDashboard.recruitment.title')}
              hint={[
                t('hrDashboard.recruitment.hint'),
                ...(wholeCompany === undefined ? [] : [wholeCompany]),
              ].join(' · ')}
              action={
                recruitment.data?.newApplicants == null ? undefined : (
                  <PanelLink to={applicantsLink(recruitment.data.month)}>
                    {t(
                      pluralKey(
                        'hrDashboard.newApplicants',
                        locale,
                        recruitment.data.newApplicants,
                      ),
                      { count: n(recruitment.data.newApplicants) },
                    )}
                  </PanelLink>
                )
              }
            >
              {byState(
                recruitment,
                ({ stages }) => (
                  <RecruitmentStages
                    stages={stages}
                    hired={
                      // The stages are the whole company's: one department's hires do not follow them.
                      department !== null || people.data === undefined
                        ? undefined
                        : {
                            count: people.data.hired,
                            to: employeesLink({}, { movement: hiredIn(people.data.month) }),
                          }
                    }
                  />
                ),
                2,
              )}
            </Panel>
          )}

          {seesPeople && (
            <>
              <div className="grid gap-4 xl:grid-cols-3">
                <Panel className="xl:col-span-2" title={t('hrDashboard.movement.title')}>
                  {byState(turnover, (data) => (
                    <MovementChart data={data} department={department} />
                  ))}
                </Panel>
                <Panel
                  title={t('hrDashboard.leavers.title')}
                  hint={
                    turnover.data === undefined
                      ? undefined
                      : `${peopleOf(turnover.data.left)} · ${t('hrDashboard.turnover')} ${pct(share(turnover.data.left, turnover.data.employees))}`
                  }
                  action={
                    turnover.data !== undefined &&
                    turnover.data.left > 0 && (
                      <PanelLink to={employeesLink(of, { movement: leftIn(turnover.data.period) })}>
                        {t('hrDashboard.viewAll')}
                      </PanelLink>
                    )
                  }
                >
                  {byState(turnover, (data) => (
                    <Leavers data={data} department={department} />
                  ))}
                </Panel>
              </div>
              <Pair>
                <Panel
                  title={t('hrDashboard.departments.title')}
                  hint={t('hrDashboard.departments.hint')}
                >
                  {byState(both(turnover, both(departmentNames, options)), ({ a: data, b }) => (
                    <LeftDepartments
                      rows={departmentFigures(data.departments, b.a, b.b)}
                      period={data.period}
                    />
                  ))}
                </Panel>
                <Panel title={t('hrDashboard.moves.title')}>
                  {byState(moves, (rows) => (
                    <Moves moves={rows} />
                  ))}
                </Panel>
              </Pair>
            </>
          )}
        </div>
      )}
    </PageContainer>
  );
};
