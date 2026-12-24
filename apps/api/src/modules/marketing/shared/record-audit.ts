// What a write of the module's own rows leaves behind, after the write: one audit row per act, under
// its verb, and — for a retirement or a return, whose verbs the realtime layer does not broadcast —
// one `update` signal, so every open screen reads again. The rows belong to the whole company, so a
// signal names no branch.
//
// Each feature passes its own entity ref, a LITERAL pair in its own file, which the realtime
// registry's scan reads.
import { type EntityRef } from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { publishAuditedChange } from '../../../platform/realtime';
import {
  MASTER_DATA_AUDIT_ACTION,
  masterDataEditAct,
  needsExplicitSignal,
} from '../../../shared/base/master-data';
import { diffChanges } from '../../../shared/utils/diff';

type Snapshot = Record<string, unknown> & { isActive: boolean };

export const auditCreated = async (entityRef: EntityRef, row: Snapshot): Promise<void> => {
  await auditService.record({
    entityRef,
    action: MASTER_DATA_AUDIT_ACTION.create,
    changes: diffChanges({}, row),
  });
};

/** An edit, a retirement or a return: one row, and nothing at all when nothing changed. */
export const auditEdited = async (
  entityRef: EntityRef,
  before: Snapshot,
  after: Snapshot,
): Promise<void> => {
  const changes = diffChanges(before, after);
  if (changes.length === 0) return;
  const act = masterDataEditAct(before, after);
  await auditService.record({ entityRef, action: MASTER_DATA_AUDIT_ACTION[act], changes });
  if (needsExplicitSignal(act)) {
    publishAuditedChange({ entityRef, action: 'update', at: new Date().toISOString() });
  }
};
