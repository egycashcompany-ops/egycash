// A change of a branch's lists, told to its desks (docs/12-planning/atm-crew-lists.md §5.2). The audit's
// own signal carries no branch, so branch-scoped desks never hear it; these carry it: one for the
// boards that draw the lists (`atm.crewBoard`), one for the lists' page. Literal pair, no audit row of
// its own, best-effort — crew/crew-signals.ts exactly.
import { logger } from '../../../infrastructure/logging/logger';
import { publishAuditedChange } from '../../../platform/realtime';
import { signalCrewBoard } from '../crew/crew-signals';

export const signalCrewLists = async (branchIds: readonly string[]): Promise<void> => {
  for (const branchId of new Set(branchIds)) {
    try {
      publishAuditedChange({
        entityRef: { moduleId: 'atm', entityType: 'crewLists', entityId: branchId },
        action: 'update',
        at: new Date().toISOString(),
        branchId,
      });
    } catch (error) {
      logger.warn({ err: error }, 'atm crew lists signal failed — desks refetch instead');
    }
    await signalCrewBoard(branchId, null);
  }
};
