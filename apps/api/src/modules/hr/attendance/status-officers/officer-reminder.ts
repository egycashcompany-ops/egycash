// The status officer's morning count — design §4.7, the owner's decision D-SO-5: a page nobody
// opens settles nothing.
//
// Each morning everybody with days to settle is told, in the app, how many are waiting for them — the
// days their page lists, up to yesterday. It reads the unsettled days ONCE over everybody somebody
// answers for, as HR's group counts do, and splits them by the rule the page asks (`settlers.ts`):
// never one scan per group or per officer. So the notice never promises what the page will not show:
// each (employee, date) once, never the officer's own, and nobody is told who cannot act.
//
// Idempotency is the platform's, as for the attendance sweeps: the key names the template, the
// login it is sent to and the Cairo date, so a retry, a double tick or a manual re-run sends one
// notice a day. A second run that day returns the first notice unchanged, even when the count has
// moved since.
import { HrAttendanceTemplates } from '@ecms/contracts';
import { logger } from '../../../../infrastructure/logging/logger';
import { notificationsService } from '../../../../platform/notifications';
import { addDays, cairoCalendarDate, dateOnlyIso } from '../../shared/business-date';
import { employeeRepository } from '../../employee-management/employees';
import { loadSettlers } from './settlers.load';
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

/**
 * How many unsettled days each officer has waiting, by employee id: every (employee, date) once, for
 * each of the people who may settle it. Pure.
 */
export const countsPerOfficer = (
  days: readonly { employeeId: string; workDate: string }[],
  officersOf: (employeeId: string) => readonly string[],
): Map<string, number> => {
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const { employeeId, workDate } of days) {
    const pair = `${employeeId}:${workDate}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    for (const officer of officersOf(employeeId)) {
      counts.set(officer, (counts.get(officer) ?? 0) + 1);
    }
  }
  return counts;
};

/** What one run did — the log line, and what a test reads. */
export interface ReminderRun {
  /** The people who have somebody's days to settle, whether or not any are waiting. */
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

    // 1 — who answers for whom; nobody, nothing to do.
    const { settlers, reporting } = await loadSettlers();
    const officers = settlers.everybody();
    run.counted = officers.size;
    if (officers.size === 0) {
      logger.info(run, 'status officers: morning reminder done, nobody settles days');
      return run;
    }

    // 2 — everybody they answer for, once.
    const covered = reporting.company.snapshot.people.flatMap(({ id }) =>
      settlers.of(id).by === 'nobody' ? [] : [id],
    );
    const members = await employeeRepository.findByIdsSystem(covered);

    // 3 — the unsettled days, once over every one of them, to yesterday.
    const now = options.now ?? new Date();
    const today = cairoCalendarDate(now);
    const { days } = await unsettledDays(members, reminderRange(today), { now });

    // 4 — each officer's count.
    const counts = countsPerOfficer(
      days.map((day) => ({
        employeeId: String(day.employee._id),
        workDate: dateOnlyIso(day.workDate),
      })),
      (employeeId) => settlers.of(employeeId).officers,
    );

    // 5 — one notice per officer with days waiting, to their login; one failure does not stop
    // the rest.
    for (const [officerId, count] of counts) {
      const userId = reporting.company.loginOf(officerId);
      if (userId === null) continue;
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
