// «حدد السائق»'s branch signals (owner, 2026-12-14, B3).
//
// The naming is audited as `fleet.violation`, and an audit signal carries no branch: it reaches the
// organization room only. A branch user's screen would never hear that a fine of his branch was
// named. So after the write the service sends two signals WITH the car's branch, which reach that
// branch's rooms too (realtime-publisher.ts), as the ATM crew board's signal does
// (atm/crew/crew-signals.ts):
//
//   · `fleet.violationNaming` — the branch's namers (`fleetViolation.nameDriver`). A row someone
//     else named leaves their list, so their list refetches.
//   · `fleet.violation` — the violations list's own topic, so the branch's readers of the list
//     refresh as well.
//
// No audit row of their own. Written with their literal `{ moduleId, entityType }` pairs, so the
// registry spec's source scan finds the topics. Best-effort, as every signal is: a failure here
// never fails the naming it follows.
import { logger } from '../../../infrastructure/logging/logger';
import { publishAuditedChange } from '../../../platform/realtime';

/** Tell the car's branch that one of its «مجهول» fines was named. */
export const signalViolationNaming = async (
  branchId: string,
  violationId: string,
): Promise<void> => {
  try {
    const at = new Date().toISOString();
    publishAuditedChange({
      entityRef: { moduleId: 'fleet', entityType: 'violationNaming', entityId: violationId },
      action: 'update',
      at,
      branchId,
    });
    publishAuditedChange({
      entityRef: { moduleId: 'fleet', entityType: 'violation', entityId: violationId },
      action: 'update',
      at,
      branchId,
    });
  } catch (error) {
    logger.warn({ err: error }, 'fleet violation naming signal failed — boards refetch instead');
  }
};
