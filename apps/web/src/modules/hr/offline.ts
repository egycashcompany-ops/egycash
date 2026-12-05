// HR's part of the offline copy (offline-mode design §3.1, §3.6, ADR-043 decision 3): the reads it
// holds, how each is fetched, and the routes that open from it. Registration only: `App.tsx` calls
// `registerOffline()` once at start-up, and nothing here runs until a copy exists.
//
// OWN DATA ONLY, BY CONSTRUCTION. Every key below is an endpoint that answers for the caller and
// takes no employee filter (`/me/...`), or the caller's own balances, matched against
// `me.employeeId`, or the leave-type catalog that labels them. Never in it: another employee's
// anything, HR's variants of the same features (they share the prefixes and carry no `me: 1`),
// the full profile, payslips, loans and adjustments (§8 Q3, whose default — no — stands), the
// My Leave request list (scoped by `leave.view`, so a manager's holds other people), the photo,
// the phone check-in status, and the IT car list (§8 Q4, the same).
//
// Each key is an exact key, never a prefix; the keys are written out here as the design's table
// gives them, and `prefetch.spec.ts` checks that what the prefetch fetches is exactly these. The
// fetches themselves are the screens' own (`…Query` beside each hook). This file imports HR's
// attendance and leave queries only when a prefetch runs (and the attendance api when a queued form
// is sent); the summary's is the welcome page's, already in the start-up chunk. (From S4 the
// welcome page's punch card opens the regularization dialog, offline too, so the attendance queries
// are in the start-up chunk through it, never through this file.)
//
// The attendance months are the current and the previous Cairo month, `periodRange` as My
// Attendance opens them: `thisMonth` ends today, so its key changes every day (§3.6). Their
// prefetches work the months out from the prefetch's moment (`now`), the one it asks the
// allow-list about, never from the clock after their chunk has loaded, by which time the Cairo day
// may have turned.
//
// THE SEND QUEUE (S4, §3.7): one kind, `attendanceRegularization`, the employee's own correction
// request, the manager- and HR-approved substitute for a missed check-in (never an offline
// check-in). Its body is the self-service filing with no `employeeId` (the contracts' queue-kind
// schema, strict, so one is refused), sent under the item's own id as the `clientRequestId`, which
// the server answers with the request it already filed when the send is repeated. HR's direct edit
// names another employee and is decided in the same call: it is never queued, and fails at once
// offline like every other mutation. A refused item is edited on My Attendance (`?resend=<id>`).
import {
  QueuedAttendanceRegularizationSchema,
  type QueuedAttendanceRegularization,
} from '@ecms/contracts';
import { type QueryKey } from '@tanstack/react-query';
import {
  exactly,
  fetchForCopy,
  registerOfflineReads,
  registerOfflineRoutes,
  sameKey,
  type OfflineRead,
} from '../../platform/offline/allow-list';
import { registerQueueKind, type QueueKind } from '../../platform/offline/send-queue/kinds';
import { myEmployeeSummaryQuery } from '../../platform/home/home-api';
import { cairoToday, periodRange, type PeriodRange } from './attendance/components/period';

/** The current and the previous Cairo month at `now`, as My Attendance's periods open them. */
const myMonths = (now: number): PeriodRange[] => {
  const today = cairoToday(new Date(now));
  return [periodRange('thisMonth', today), periodRange('lastMonth', today)];
};

/** `['hr', feature, 'list', {from, to, me: 1}]` for each month: the own-data variant, only. */
const myMonthKeys = (feature: string, now: number): QueryKey[] =>
  myMonths(now).map(({ from, to }) => ['hr', feature, 'list', { from, to, me: 1 }]);

/** Entry 3: the narrow summary card (`/hr/employees/me/summary`): no national ID, contact or pay. */
const MY_SUMMARY: OfflineRead = {
  id: 'hr.mySummary',
  shapeVersion: 1,
  matches: exactly(['hr', 'employees', 'me', 'summary']),
  prefetch: (client) => fetchForCopy(client, myEmployeeSummaryQuery()),
};

/** Entry 4: my days, the two months (`/hr/attendance/days/me/period`). */
const MY_ATTENDANCE_PERIOD: OfflineRead = {
  id: 'hr.myAttendancePeriod',
  shapeVersion: 1,
  matches: (queryKey, _me, now) =>
    myMonthKeys('attendanceEmployeePeriod', now).some((key) => sameKey(queryKey, key)),
  prefetch: async (client, _me, now) => {
    const { myAttendancePeriodQuery } = await import('./attendance/api/attendance-queries');
    const months = myMonths(now);
    await Promise.all(
      months.map(({ from, to }) => fetchForCopy(client, myAttendancePeriodQuery({ from, to }))),
    );
  },
};

/** Entry 4: my figures for the two months (`/hr/attendance/days/me/summary`). */
const MY_ATTENDANCE_SUMMARY: OfflineRead = {
  id: 'hr.myAttendanceSummary',
  shapeVersion: 1,
  matches: (queryKey, _me, now) =>
    myMonthKeys('attendanceEmployeeSummary', now).some((key) => sameKey(queryKey, key)),
  prefetch: async (client, _me, now) => {
    const { myAttendanceSummaryQuery } = await import('./attendance/api/attendance-queries');
    const months = myMonths(now);
    await Promise.all(
      months.map(({ from, to }) => fetchForCopy(client, myAttendanceSummaryQuery({ from, to }))),
    );
  },
};

/** My Attendance's first page of my own regularizations, as the page reads it. */
const MY_REGULARIZATIONS_PAGE: Record<string, number> = { page: 1, pageSize: 25 };

/** Entry 5: my regularizations (`/hr/attendance/regularizations/me`, no employee filter at all). */
const MY_REGULARIZATIONS: OfflineRead = {
  id: 'hr.myRegularizations',
  shapeVersion: 1,
  matches: exactly(['hr', 'attendanceMyRegularizations', 'list', MY_REGULARIZATIONS_PAGE]),
  prefetch: async (client) => {
    const { myRegularizationsQuery } = await import('./attendance/api/attendance-queries');
    await fetchForCopy(client, myRegularizationsQuery(MY_REGULARIZATIONS_PAGE));
  },
};

/** Entry 6: my balances for the current year, and no one else's (`me.employeeId`). */
const MY_LEAVE_BALANCES: OfflineRead = {
  id: 'hr.myLeaveBalances',
  shapeVersion: 1,
  matches: (queryKey, me) =>
    me.employeeId !== null &&
    sameKey(queryKey, ['hr', 'leave', 'balances', me.employeeId, 'current']),
  prefetch: async (client, me) => {
    if (me.employeeId === null) return;
    const { employeeLeaveBalancesQuery } = await import('./leave-management/api/leave-queries');
    await fetchForCopy(client, employeeLeaveBalancesQuery(me.employeeId));
  },
};

/** Entry 6: the leave-type catalog, which labels the balances (`/hr/leave-types`). */
const LEAVE_TYPES: OfflineRead = {
  id: 'hr.leaveTypes',
  shapeVersion: 1,
  matches: exactly(['hr', 'leaveTypes', 'list', {}]),
  prefetch: async (client) => {
    const { leaveTypesQuery } = await import('./leave-management/api/leave-queries');
    await fetchForCopy(client, leaveTypesQuery());
  },
};

/**
 * What a sent regularization moves: the keys the online filing makes stale
 * (`attendance-queries.ts` `REGULARIZATION_WRITE_KEYS`, which `kinds.spec.ts` holds this to). Written
 * out here so start-up loads none of the attendance api code.
 */
const REGULARIZATION_WRITES: QueryKey[] = [
  ['hr', 'attendanceRegularizations'],
  ['hr', 'attendanceMyRegularizations'],
  ['hr', 'attendancePendingRegularizations'],
  ['hr', 'attendanceDays'],
  ['hr', 'attendanceMyDays'],
  ['hr', 'attendanceEmployeeSummary'],
];

/** The kind's name: the queue item's `kind`, and the draft's. */
export const REGULARIZATION_QUEUE_KIND = 'attendanceRegularization';

/** The send queue's one kind (§3.7): my own regularization, filed without a network. */
const ATTENDANCE_REGULARIZATION: QueueKind<QueuedAttendanceRegularization> = {
  kind: REGULARIZATION_QUEUE_KIND,
  schema: QueuedAttendanceRegularizationSchema,
  send: async (body, clientRequestId) => {
    const { createRegularization } = await import('./attendance/api/attendance-api');
    return createRegularization({ ...body, clientRequestId });
  },
  invalidates: REGULARIZATION_WRITES,
  editPath: (itemId) => `/attendance/me?resend=${encodeURIComponent(itemId)}`,
  titleKey: 'attendance.reg.title',
};

/** The chunk App.tsx lazy-loads for `/attendance/*`. */
const attendanceRoutes = () => import('./attendance/routes');

/** HR's reads, routes and queued form, registered with the platform. Called once, from `App.tsx`. */
export const registerOffline = (): void => {
  registerOfflineReads([
    MY_SUMMARY,
    MY_ATTENDANCE_PERIOD,
    MY_ATTENDANCE_SUMMARY,
    MY_REGULARIZATIONS,
    MY_LEAVE_BALANCES,
    LEAVE_TYPES,
  ]);
  registerOfflineRoutes([
    { path: '/attendance', load: attendanceRoutes },
    { path: '/attendance/me', load: attendanceRoutes },
    { path: '/leave', load: () => import('./leave-management/routes') },
    { path: '/employees/me', load: () => import('./employee-management/routes') },
  ]);
  registerQueueKind(ATTENDANCE_REGULARIZATION);
};
