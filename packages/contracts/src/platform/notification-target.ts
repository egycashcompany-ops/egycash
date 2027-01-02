// Where a notification takes you when you act on it.
//
// SHARED ON PURPOSE, and it is the whole reason this is a contract rather than a helper on either
// side. The same notification is actionable from two places — the push on a lock screen and the
// bell inside the app — and a person who taps one and clicks the other expects to arrive at the
// same screen. Two implementations of "where does this go?" is how they start to differ, and the
// difference is invisible to whoever writes either one.
//
// A notification names its subject as an `entityRef`, which is a STORAGE fact: module, type, id.
// A route is a UI fact. This is the one place that maps between them, so adding a screen for an
// entity means changing one table rather than hunting for every place that links to it.
import { type EntityRef } from '../common/index.js';

/**
 * The inbox — where a notification is readable as itself.
 *
 * Not a fallback in the apologetic sense. For an announcement or a rule's message the text IS the
 * content: there is no record behind it to open, and sending somebody to a list of announcements
 * they cannot read their own copy in would be worse than the inbox, not better.
 */
export const NOTIFICATIONS_INBOX_PATH = '/notifications';

/** The inbox, scrolled to one notification. */
export const notificationInboxPath = (notificationId: string): string =>
  `${NOTIFICATIONS_INBOX_PATH}?focus=${encodeURIComponent(notificationId)}`;

/** «تشغيلتي»'s place on the home page — where a tap on its notice lands. */
export const MY_ATM_CREW_ANCHOR = 'my-crew';

/**
 * Entities with a screen of their own, and the route that shows one.
 *
 * Keyed `moduleId/entityType` because neither half is unique alone — `platform/user` and a future
 * `hr/user` are different things, and the pair is exactly what an `entityRef` carries.
 *
 * Every route here is one the client actually declares. An entry pointing at a path no router
 * matches sends people to a blank page, which is worse than the inbox in every case.
 */
const ENTITY_ROUTES: Readonly<Record<string, (entityId: string) => string>> = {
  'hr/employee': (id) => `/employees/${id}`,
  'hr/contract': (id) => `/contracts/${id}`,
  'platform/user': (id) => `/system/users/${id}`,
  // The day record has no page of its own; the daily board is where somebody would go to act on it.
  'hr/attendanceDay': () => '/attendance/daily',
  // A status officer's morning count of the days waiting for them: the id names the officer, and
  // their worklist is the one page that answers it.
  'hr/attendanceStatusDecisions': () => '/attendance/status-decisions',
  // A leave request: whoever decides it now, and the employee told of the decision, open it.
  'hr/leaveRequest': (id) => `/leave/requests/${id}`,
  // A punch correction waiting for its reader, a manager or HR: the queue of what waits for them. Not
  // `hr/attendanceRegularization`, which notices to both sides carried until 2026-12: those are read in
  // the inbox.
  'hr/attendanceRegularizationToDecide': () => '/attendance/regularizations',
  // The answer to one's own correction: the request is read on «حضوري».
  'hr/attendanceRegularizationAnswer': () => '/attendance/me',
  // «البديل» on a leave request: the colleague named, the approver and the employee each open the
  // request, where the substitute is answered or changed.
  'hr/leaveSubstitute': (id) => `/leave/requests/${id}`,
  // The reviews an evaluator has to write: the id names the round, and «أدائي» lists them all.
  'hr/performanceReviewsToWrite': () => '/performance/me',
  // A purchase request's record (P2.W1): its approvers, its requester and procurement are told of
  // it, and the record opens under `.view` or `.approve`, so an approver who holds the approve key
  // alone lands on what they decide.
  'administration/purchaseRequest': (id) => `/administration/purchase-requests/${id}`,
  // An RFQ's record (P3.W1, P3.8): whoever may award it, once its bidding is closed, whoever issued it,
  // once its response day is over, and whoever may write its order, once it is awarded (P4.8). It opens
  // under `administrationRfq.view`.
  'administration/rfq': (id) => `/administration/rfqs/${id}`,
  // A purchase order's record (P4.W1, P4.8): its approvers, its buyer and whoever may issue it. It opens
  // under `.view` or `.approve`, as a request's does.
  'administration/purchaseOrder': (id) => `/administration/purchase-orders/${id}`,
  // A stock adjustment's record (P5.W1b, P5.11a): its approvers and whoever wrote it. It opens under
  // `.view` or `.approve`, as an order's does.
  'administration/stockAdjustment': (id) => `/administration/stock-adjustments/${id}`,
  // A material request's record (P6.2, P6.W1a): its approvers and whoever asked. It opens under `.view` or
  // `.approve`, as a purchase request's does.
  'administration/materialRequest': (id) => `/administration/material-requests/${id}`,
  // A delivery that is late, to whoever receives at the stores it is to come to (P5.11b): the id is its
  // purchase order's, and the page what is due of that order there, for a keeper may not open an order.
  'administration/deliveryDue': (id) =>
    `/administration/goods-receipts/receivable?purchaseOrderId=${id}`,
  // An employee task (FR-23): given, every assignee finished, returned, commented — each opens the
  // task's own page, as a ticket opens at `/it/tickets/:id`. A reader removed from it since lands on
  // the page's «هذه المهمة لم تعد متاحة لك».
  'it/employeeTask': (id) => `/it/employee-tasks/${id}`,
  // A contract and an annex of one: its approvers, whoever submitted it and those who sign are told of
  // it, and each opens under `marketingContract.view` (marketing-module-design.md §12.2).
  'marketing/contract': (id) => `/marketing/contracts/${id}`,
  'marketing/annex': (id) => `/marketing/contracts/annexes/${id}`,
  // The secretariat's note on a waiting request: the page that shows the note beside the request.
  'executive/decision': () => '/executive/decisions',
  // The ATM crew plan went out, or its reader's own row changed: «تشغيلتي» is a card of the home page,
  // the one page every account has, which scrolls to it (docs/12-planning/atm-crew-board.md §25).
  'atm/myCrew': () => `/#${MY_ATM_CREW_ANCHOR}`,
  // A branch's crew board on one day, to those who plan it (`atmCrewBoardDayRef`: `<branch>_<day>`).
  'atm/crewBoard': (id) => {
    const [branch, date] = id.split('_');
    return date === undefined
      ? '/atm/crew-board'
      : `/atm/crew-board?branch=${branch ?? ''}&date=${date}`;
  },
};

/**
 * Where acting on this notification should land.
 *
 * Falls back to the inbox rather than to the home page. "It opened the app" is not an answer to
 * "what was that about?" — the person tapped a specific notification and the least they are owed
 * is that notification, readable, with the rest of it in view.
 */
export const notificationTargetPath = (
  entityRef: EntityRef | null | undefined,
  notificationId: string,
): string => {
  if (entityRef === null || entityRef === undefined) return notificationInboxPath(notificationId);
  const route = ENTITY_ROUTES[`${entityRef.moduleId}/${entityRef.entityType}`];
  if (route === undefined) return notificationInboxPath(notificationId);

  // An id that is not one cannot build a route — a seeded ref, a signal name where an id belongs
  // (`platform/security` carries one). The inbox is a real destination; `/employees/undefined` is not.
  const entityId = entityRef.entityId;
  if (typeof entityId !== 'string' || entityId.trim() === '') {
    return notificationInboxPath(notificationId);
  }
  return route(encodeURIComponent(entityId));
};
