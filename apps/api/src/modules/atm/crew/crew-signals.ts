// The ATM crew board's branch signal (docs/12-planning/atm-crew-board.md §11.3, X-13, DA-20).
//
// Audit signals carry no branch, so a branch-scoped desk would never hear another desk's save. After
// every plan save and role save, and once a day goes out to its crew (§25), the board sends one signal on a topic of its own WITH the branch,
// which reaches the branch's rooms too (realtime-publisher.ts) — the settlements' day signals'
// precedent (settlements/shared/day-signals.ts). No audit row of its own. Written with its literal
// `{ moduleId: 'atm', entityType: 'crewBoard' }` pair, so the registry spec's source scan finds the
// topic. Best-effort, as every signal is: a failure here never fails the save it follows.
import { logger } from '../../../infrastructure/logging/logger';
import { publishAuditedChange } from '../../../platform/realtime';
import { atmCrewAssignmentRepository } from './crew-assignment.repository';

/**
 * Tell every desk of the branch its board changed. A plan save sends its date (the signal names that
 * day's head); a role save sends null — every date of the branch (the signal names the branch).
 */
export const signalCrewBoard = async (branchId: string, date: string | null): Promise<void> => {
  try {
    const head = date === null ? null : await atmCrewAssignmentRepository.dayHead(branchId, date);
    publishAuditedChange({
      entityRef: {
        moduleId: 'atm',
        entityType: 'crewBoard',
        entityId: head === null ? branchId : String(head._id),
      },
      action: 'update',
      at: new Date().toISOString(),
      branchId,
    });
  } catch (error) {
    logger.warn({ err: error }, 'atm crew board signal failed — desks refetch instead');
  }
};

/**
 * Tell the branch's desks that somebody's «اسم الشهرة» changed (§27). The audit's own signal says so to
 * organization-wide desks alone, and the board's does not name the leader list, which the maintenances and
 * the feedings read: a branch's desk with «الصيانات» open would not find the new nickname in it.
 */
export const signalCrewNickname = (branchId: string, nicknameId: string): void => {
  try {
    publishAuditedChange({
      entityRef: { moduleId: 'atm', entityType: 'crewNickname', entityId: nicknameId },
      action: 'update',
      at: new Date().toISOString(),
      branchId,
    });
  } catch (error) {
    logger.warn({ err: error }, 'atm crew nickname signal failed — desks refetch instead');
  }
};
