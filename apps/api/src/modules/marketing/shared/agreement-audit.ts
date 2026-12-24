// What an act on a contract or an annex leaves behind, after its commit (design §11): one row on its own
// record. The trail is read by people who may not see a price and knows no permission, so it holds no
// amount: a text that may state one is written as changed, and nothing of what it says.
import { type AuditAction, type AuditChange, type EntityRef } from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { publishAuditedChange } from '../../../platform/realtime';
import { diffChanges } from '../../../shared/utils/diff';

const WITHHELD = '***';

/** The changes between two snapshots, the values of `withheld` fields left out. */
export const agreementChanges = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  withheld: readonly string[],
): AuditChange[] =>
  diffChanges(before, after).map((change) =>
    withheld.includes(change.field)
      ? {
          field: change.field,
          old: change.old === null ? null : WITHHELD,
          new: change.new === null ? null : WITHHELD,
        }
      : change,
  );

/** Nothing at all for an edit that changed nothing. */
export const auditAgreement = async (
  entityRef: EntityRef,
  action: Extract<
    AuditAction,
    'create' | 'update' | 'delete' | 'statusChange' | 'approvalDecision'
  >,
  changes: AuditChange[],
): Promise<void> => {
  if (action === 'update' && changes.length === 0) return;
  await auditService.record({ entityRef, action, changes });
  // The one verb of these the realtime layer does not broadcast.
  if (action === 'approvalDecision') {
    publishAuditedChange({ entityRef, action: 'update', at: new Date().toISOString() });
  }
};
