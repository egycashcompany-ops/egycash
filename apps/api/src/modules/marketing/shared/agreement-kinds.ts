// The two kinds of agreement as the acts, the desk and the notices take them
// (docs/12-planning/marketing-module-design.md §12.2, M2.4): what each act asks of a contract and of an
// annex is one rule, and here is all that differs.
import {
  MARKETING_APPROVAL_TYPES,
  marketingAnnexDateProblem,
  type EntityRef,
  type MarketingAgreementKind,
  type MarketingDateProblem,
} from '@ecms/contracts';
import { type ClientSession, type Types } from 'mongoose';
import { registerApprovalRequestType } from '../../../platform/approvals';
import { NotFoundError } from '../../../shared/errors';
import { annexRef } from '../annexes/annex-audit';
import { type MarketingAnnexDoc } from '../annexes/annex.model';
import { marketingAnnexRepository } from '../annexes/annex.repository';
import { contractRef } from '../contracts/contract-audit';
import { contractDatesOf, type MarketingContractDoc } from '../contracts/contract.model';
import { marketingContractRepository } from '../contracts/contract.repository';
import { type AgreementDoc, type AgreementRepository } from './agreement';
import { auditAgreement } from './agreement-audit';
import { agreementPapers } from './agreement-papers';
import { type MarketingPapers } from './papers';

export interface Agreement<D extends AgreementDoc> {
  kind: MarketingAgreementKind;
  requestType: string;
  repository: AgreementRepository<D>;
  papers: MarketingPapers<D>;
  refOf(id: string): EntityRef;
  /** The contract it is, or the one it changes; as it stands in a transaction when one is given. */
  contractOf(document: D, session?: ClientSession): Promise<MarketingContractDoc>;
  /** Whose price table is its own: a contract's names no annex. */
  annexIdOf(document: D): Types.ObjectId | null;
  /** What is wrong with its days beside its contract's; a contract's own were judged when saved. */
  dateProblem(document: D, contract: MarketingContractDoc): MarketingDateProblem | null;
  /** «MC-00012», and «MC-00012 / 2» for its second annex. */
  numberOf(document: D, contract: MarketingContractDoc): string;
  titleOf(document: D): string;
  /** Its page on the web. */
  pathOf(id: string): string;
}

const paperAudit = (ref: EntityRef, change: { old: string | null; new: string | null }) =>
  auditAgreement(ref, 'update', [{ field: 'paper', ...change }]);

export const contractAgreement: Agreement<MarketingContractDoc> = {
  kind: 'contract',
  requestType: MARKETING_APPROVAL_TYPES.contract,
  repository: marketingContractRepository,
  papers: agreementPapers('contract', marketingContractRepository, (contract, change) =>
    paperAudit(contractRef(String(contract._id)), change),
  ),
  refOf: contractRef,
  contractOf: async (contract, session) => {
    if (session === undefined) return contract;
    const now = await marketingContractRepository.getIn(String(contract._id), session);
    if (now === null) throw new NotFoundError();
    return now;
  },
  annexIdOf: () => null,
  dateProblem: () => null,
  numberOf: (contract) => contract.code,
  titleOf: (contract) => contract.title,
  pathOf: (id) => `/marketing/contracts/${id}`,
};

export const annexAgreement: Agreement<MarketingAnnexDoc> = {
  kind: 'annex',
  requestType: MARKETING_APPROVAL_TYPES.annex,
  repository: marketingAnnexRepository,
  papers: agreementPapers('annex', marketingAnnexRepository, (annex, change) =>
    paperAudit(annexRef(String(annex._id)), change),
  ),
  refOf: annexRef,
  contractOf: async (annex, session) => {
    const id = String(annex.contractId);
    if (session === undefined) return marketingContractRepository.getById(id);
    const contract = await marketingContractRepository.getIn(id, session);
    if (contract === null) throw new NotFoundError();
    return contract;
  },
  annexIdOf: (annex) => annex._id,
  dateProblem: (annex, contract) => marketingAnnexDateProblem(annex, contractDatesOf(contract)),
  numberOf: (annex, contract) => `${contract.code} / ${String(annex.no)}`,
  titleOf: (annex) => annex.subject,
  pathOf: (id) => `/marketing/contracts/annexes/${id}`,
};

// At module load, beside the permissions. A step of either chain names one of the two approving keys.
// The audit is the module's: a decision is written on the document, after the document's own commit.
const APPROVING_KEYS = ['marketingContract.approve', 'marketingContract.approveFinal'];
registerApprovalRequestType(
  {
    key: contractAgreement.requestType,
    moduleId: 'marketing',
    name: { ar: 'العقود', en: 'Contracts' },
    permissionKeys: APPROVING_KEYS,
  },
  { audit: 'host' },
);
registerApprovalRequestType(
  {
    key: annexAgreement.requestType,
    moduleId: 'marketing',
    name: { ar: 'ملاحق العقود', en: 'Contract annexes' },
    permissionKeys: APPROVING_KEYS,
  },
  { audit: 'host' },
);
