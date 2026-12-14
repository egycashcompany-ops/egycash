// The status officer's morning count — design §4.7, the owner's decision D-SO-5: a page nobody
// opens settles nothing.
//
// Each morning every serving officer is told, in the app, how many of their employees' days are
// waiting for them — the days their page lists, up to yesterday. It reads the unsettled days ONCE
// over the union of every live, active group's members, as HR's group counts do, and splits them
// by officer; never one scan per group or per officer.
//
// An officer is an EMPLOYEE (§0), and the page is read through the login linked to them. So the
// count is made per officer employee — their own days are the member whose employee id is theirs —
// and the notice goes to that login. An officer who does not serve, or whose login is missing or
// switched off, is told nothing: the serving check is the one the grant sync and every officer
// request ask (`people.ts`), and their page would read empty.
//
// Every number follows the page's own rules, so the notice never promises what the page will not
// show: each (member, date) once however many of the officer's groups cover it, and never the
// officer's own days.
//
// Idempotency is the platform's, as for the attendance sweeps: the key names the template, the
// login it is sent to and the Cairo date, so a retry, a double tick or a manual re-run sends one
// notice a day. A second run that day returns the first notice unchanged, even when the count has
// moved since.
import { HrAttendanceTemplates } from '@ecms/contracts';
import { logger } from '../../../../infrastructure/logging/logger';
import { notificationsService } from '../../../../platform/notifications';
import { addDays, cairoCalendarDate, dateOnlyIso } from '../../shared/business-date';
import { statusOfficerGroupRepository } from './group.repository';
import { loadUnitCatalog, membersOfAll } from './members';
import { loginsOfEmployees, servingLogins } from './people';
import { listingFromOf, unsettledDays } from './unsettled';

/**
 * One notice per login and Cairo date. The login, not the employee: the platform keeps one notice
 * per (recipient, key), and the recipient is the login.
 */
export const reminderKey = (userId: string, cairoDate: Date): string =>
  `${HrAttendanceTemplates.StatusOfficerDaysWaiting}:${userId}:${dateOnlyIso(cairoDate)}`;

/**
 * The days the morning count covers: the page's listing range, ending YESTERDAY — today's shifts
 * may not have ended.
 */
export const reminderRange = (today: Date): { from: Date; to: Date } => ({
  from: listingFromOf(today),
  to: addDays(today, -1),
});

/** What the per-officer count reads — plain ids, so it is pure and testable on its own. */
export interface OfficerCountInput {
  /** The live, active groups: their ids and the employees they name as officers. */
  groups: readonly { id: string; officerEmployeeIds: readonly string[] }[];
  /** Which of those groups each member is in, by employee id. */
  groupIdsByEmployee: ReadonlyMap<string, readonly string[]>;
  /** The unsettled days, by employee id and date (`YYYY-MM-DD`). */
  days: readonly { employeeId: string; workDate: string }[];
  /** The officers, by employee id, who serve through an active login now. */
  serving: ReadonlySet<string>;
}

/**
 * How many unsettled days each SERVING officer of these groups has waiting, by employee id, zeros
 * included: each (member, date) once, whichever and however many of the officer's groups cover the
 * member, and never a day of the officer's own (nobody settles their own day). An officer who does
 * not serve is left out altogether. Pure.
 */
export const countsPerOfficer = (input: OfficerCountInput): Map<string, number> => {
  const lower = (id: string): string => id.toLowerCase();
  const serving = new Set([...input.serving].map(lower));
  const officersByGroup = new Map(
    input.groups.map((group) => [
      lower(group.id),
      group.officerEmployeeIds.map(lower).filter((id) => serving.has(id)),
    ]),
  );

  const counts = new Map<string, number>();
  for (const officers of officersByGroup.values()) {
    for (const officer of officers) counts.set(officer, 0);
  }

  const seen = new Set<string>();
  for (const day of input.days) {
    const member = lower(day.employeeId);
    const pair = `${member}:${day.workDate}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    // The officers of every group the member is in, each once: two overlapping groups of one
    // officer are still one day to settle.
    const officers = new Set<string>();
    for (const groupId of input.groupIdsByEmployee.get(day.employeeId) ?? []) {
      for (const officer of officersByGroup.get(lower(groupId)) ?? []) officers.add(officer);
    }
    officers.delete(member);
    for (const officer of officers) counts.set(officer, (counts.get(officer) ?? 0) + 1);
  }
  return counts;
};

/**
 * The officers among `employeeIds` who may act now, each with the login that acts for them: an
 * active login linked to a serving employee (§0). Two batch reads — the logins linked to them, then
 * the serving check over those logins — so the rule is the grant sync's own
 * (`syncOfficerGrantsOfEmployees`), not a second spelling of it.
 */
const servingOfficerLogins = async (
  employeeIds: readonly string[],
): Promise<Map<string, string>> => {
  const logins = await loginsOfEmployees(employeeIds);
  const serving = await servingLogins([...logins.values()].map((user) => String(user._id)));
  const out = new Map<string, string>();
  for (const [userId, employeeId] of serving) out.set(employeeId, userId);
  return out;
};

/** What one run did — the log line, and what a test reads. */
export interface ReminderRun {
  /** Serving officers whose days were counted, zeros included. */
  counted: number;
  /** Officers with a notice for today, sent now or already there. */
  notified: number;
  /** Officers whose notice failed; the others were still told. */
  failed: number;
}

class StatusOfficerReminderService {
  /** The scheduled task's body (`hr.attendance.statusOfficerReminder`). */
  async remindAll(options: { now?: Date } = {}): Promise<ReminderRun> {
    const run: ReminderRun = { counted: 0, notified: 0, failed: 0 };

    // 1 — the live, active groups; none, nothing to do.
    const groups = await statusOfficerGroupRepository.listActive();
    if (groups.length === 0) {
      logger.info(run, 'status officers: morning reminder done, no active groups');
      return run;
    }

    // 2 — their members, once, with the groups each is in.
    const { members, groupIdsByEmployee } = await membersOfAll(groups, await loadUnitCatalog());

    // 3 — the unsettled days, once over every member, to yesterday.
    const now = options.now ?? new Date();
    const today = cairoCalendarDate(now);
    const { days } = await unsettledDays(members, reminderRange(today), { now });

    // 4 — the officers who serve, with the login each acts through, in one batch.
    const officerIds = [
      ...new Set(groups.flatMap((group) => group.officerEmployeeIds.map((id) => String(id)))),
    ];
    const loginOf = await servingOfficerLogins(officerIds);

    // 5 — each officer's count.
    const counts = countsPerOfficer({
      groups: groups.map((group) => ({
        id: String(group._id),
        officerEmployeeIds: group.officerEmployeeIds.map((id) => String(id)),
      })),
      groupIdsByEmployee,
      days: days.map((day) => ({
        employeeId: String(day.employee._id),
        workDate: dateOnlyIso(day.workDate),
      })),
      serving: new Set(loginOf.keys()),
    });
    run.counted = counts.size;

    // 6, 7 — one notice per officer with days waiting, to their login; one failure does not stop
    // the rest.
    for (const [officerId, count] of counts) {
      if (count === 0) continue;
      const userId = loginOf.get(officerId);
      if (userId === undefined) continue;
      try {
        const sent = await notificationsService.notify(
          {
            template: HrAttendanceTemplates.StatusOfficerDaysWaiting,
            to: { userIds: [userId] },
            data: { count: String(count) },
            entityRef: {
              moduleId: 'hr',
              entityType: 'attendanceStatusDecisions',
              entityId: officerId,
            },
          },
          { idempotencyKey: reminderKey(userId, today) },
        );
        if (sent.length > 0) run.notified += 1;
      } catch (error) {
        run.failed += 1;
        logger.error(
          { err: error, officerEmployeeId: officerId, userId },
          'status officers: morning reminder failed for officer',
        );
      }
    }
    logger.info(run, 'status officers: morning reminder done');
    return run;
  }
}

export const statusOfficerReminderService = new StatusOfficerReminderService();
