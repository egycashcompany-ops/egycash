// Which of the odometer log's requests a view sends — so the whole fleet's alarm projection, the
// heaviest thing the screen reads, is computed ONCE per view (owner, 2026-12-13: «منع تكرار الطلب
// في الصفحة»).
//
// The screen shows three things: the page of rows (`GET /fleet/odometer`), the total over its
// filters (`/fleet/odometer/summary`), and beside each row the car's maintenance figure, read off
// the projection (`/fleet/odometer/alarms`). But the projection is also what the LIST computes to
// order its rows by «فارق عداد الصيانة» or to pick them by «الإنذار», and what the TOTAL computes
// under that filter — so one such view computed it two or three times, at once. Now:
//   • a plain view: the list and the total compute nothing of it, and `/alarms` is asked (and kept
//     for its 30 s while the reader pages);
//   • a view ordered or filtered by the alarm: the list computes it and hands back what the screen
//     needs of it — the rows of the cars on the page, and under the filter the total
//     (`FleetOdometerListMetaDto`) — so neither `/alarms` nor `/summary` is asked. The total is not
//     free (it reads every matching row), so the list asks for it only while the screen holds none
//     for the filters (`asksForTotal`): the next page of the same view and the Excel walk do not;
//   • a server that hands nothing back (an older one, mid-deploy): asked as before, once the list
//     has answered without it.
// And nothing at all while the remembered view is about to replace the bare one: those answers
// would be thrown away a render later (`restoresOnArrival`).
import { FLEET_ALARM_SORT_KEYS } from '@ecms/contracts';

/** The part of a view that decides who computes the projection. */
export interface OdometerView {
  /** «الإنذار» — the levels the rows are filtered by. */
  alerts: readonly string[];
  /** The reader's order, every column of it. */
  sorts: readonly { by: string }[];
}

/**
 * What the list has answered FOR THIS VIEW — `null` while it has not (loading, or a placeholder).
 */
export interface OdometerListAnswer {
  /** It handed back the projection's rows for its page. */
  alarms: boolean;
  /**
   * The total is taken care of: the list handed it back, or did not ask for it because the screen
   * already held it for these filters (`asksForTotal`). False only when asked and not handed back.
   */
  summary: boolean;
}

/**
 * How long a total the list handed back stands for its filters before the next list request of
 * the view asks again — the alarm projection's own window (`useMaintenanceAlarms`), so a reader
 * paging back and forth or coming back to the window later sees a fresh figure without every page
 * recomputing it.
 */
export const CARRIED_TOTAL_FRESH_MS = 30_000;

/** What the screen holds of the total for the view's filters — the summary query's cache. */
export interface HeldTotal {
  hasData: boolean;
  /** A write (or its realtime signal) invalidated the register since. */
  isInvalidated: boolean;
  /** When it was last filled, epoch ms. */
  updatedAt: number;
}

/**
 * Whether a list request under an alarm filter asks the server to hand back the total too
 * (`withSummary`): only while the screen holds no usable total for these filters — none yet, one a
 * write invalidated, or one older than `CARRIED_TOTAL_FRESH_MS`. The next page of the same view
 * finds the total the first page brought and asks nothing; the Excel walk never asks (it does not
 * go through the screen's list query).
 */
export const asksForTotal = (held: HeldTotal | undefined, now: number): boolean =>
  held === undefined ||
  !held.hasData ||
  held.isInvalidated ||
  now - held.updatedAt >= CARRIED_TOTAL_FRESH_MS;

export interface OdometerRequests {
  list: boolean;
  summary: boolean;
  alarms: boolean;
}

/**
 * The view's list computes the projection itself: ordered by one of its figures, or filtered by its
 * level.
 */
export const listComputesAlarms = (view: OdometerView): boolean =>
  view.alerts.length > 0 ||
  view.sorts.some((entry) => (FLEET_ALARM_SORT_KEYS as readonly string[]).includes(entry.by));

/** The view's total computes the projection itself: filtered by the alarm's level. */
export const summaryComputesAlarms = (view: OdometerView): boolean => view.alerts.length > 0;

export const odometerRequests = ({
  restoring,
  view,
  list,
}: {
  restoring: boolean;
  view: OdometerView;
  list: OdometerListAnswer | null;
}): OdometerRequests => {
  if (restoring) return { list: false, summary: false, alarms: false };
  return {
    list: true,
    alarms: !listComputesAlarms(view) || (list !== null && !list.alarms),
    summary: !summaryComputesAlarms(view) || (list !== null && !list.summary),
  };
};
