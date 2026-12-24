// An annex's trail (design §11).
import { type AuditChange } from '@ecms/contracts';
import { agreementChanges } from '../shared/agreement-audit';
import { type MarketingAnnexDoc } from './annex.model';

/** The audited annex. A LITERAL pair, which the realtime registry's scan reads. */
export const annexRef = (id: string) => ({
  moduleId: 'marketing',
  entityType: 'annex',
  entityId: id,
});

const snapshot = (annex: MarketingAnnexDoc): Record<string, unknown> => ({
  contractId: String(annex.contractId),
  no: annex.no,
  kind: annex.kind,
  subject: annex.subject,
  notes: annex.notes,
  effectiveFrom: annex.effectiveFrom,
  newEndsOn: annex.newEndsOn,
});

/** What an edit changed; everything, for an annex just made. */
export const annexChanges = (
  before: MarketingAnnexDoc | null,
  after: MarketingAnnexDoc,
): AuditChange[] =>
  agreementChanges(before === null ? {} : snapshot(before), snapshot(after), ['notes']);
