// A contract's trail (design §11).
import { MARKETING_WITHHELD_CONTRACT_TEXTS, type AuditChange } from '@ecms/contracts';
import { agreementChanges } from '../shared/agreement-audit';
import { type MarketingContractDoc } from './contract.model';

/** The audited contract. A LITERAL pair, which the realtime registry's scan reads. */
export const contractRef = (id: string) => ({
  moduleId: 'marketing',
  entityType: 'contract',
  entityId: id,
});

const WITHHELD = [...MARKETING_WITHHELD_CONTRACT_TEXTS, 'renewal.note'];

const snapshot = (contract: MarketingContractDoc): Record<string, unknown> => ({
  code: contract.code,
  clientId: String(contract.clientId),
  serviceIds: contract.serviceIds.map(String),
  title: contract.title,
  clientReference: contract.clientReference,
  startsOn: contract.startsOn,
  termMonths: contract.termMonths,
  endsOn: contract.endsOn,
  'renewal.mode': contract.renewal.mode,
  'renewal.noticeDays': contract.renewal.noticeDays,
  'renewal.increaseBasisPoints': contract.renewal.increaseBasisPoints,
  'renewal.note': contract.renewal.note,
  vatBasisPoints: contract.vatBasisPoints,
  paymentTerms: contract.paymentTerms,
  penalties: contract.penalties,
  notes: contract.notes,
  ourSignatory: contract.ourSignatory,
  clientSignatories: contract.clientSignatories,
});

/** What an edit changed; everything, for a contract just made. */
export const contractChanges = (
  before: MarketingContractDoc | null,
  after: MarketingContractDoc,
): AuditChange[] =>
  agreementChanges(before === null ? {} : snapshot(before), snapshot(after), WITHHELD);
