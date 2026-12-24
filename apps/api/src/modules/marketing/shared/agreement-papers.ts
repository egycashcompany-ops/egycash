// The papers of a contract and of an annex (docs/12-planning/marketing-module-design.md §5.5, §11): what
// `shared/papers.ts` keeps for any record, with two differences. The signed copy is one of them and is
// never let go of; and a paper shows prices, so reading one takes what reading the prices takes (§8).
import {
  MARKETING_CONTRACT_MAX_PAPERS,
  MARKETING_CONTRACT_PAPERS_FILE_CATEGORY,
  MARKETING_CONTRACT_PAPER_MAX_MB,
  MARKETING_CONTRACT_PAPER_MIMES,
  MARKETING_IN_FORCE_STATUSES,
  type MarketingAgreementKind,
  type MarketingAgreementStatus,
} from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../platform/files';
import { marketingPaperKinds } from '../lists';
import { type AgreementDoc, type AgreementRepository } from './agreement';
import { MarketingPapers, type PapersOf } from './papers';
import { holdsForCompany, seesPrices } from './price-access';
import { transitionRefusal } from './refusals';

export const isInForce = (status: MarketingAgreementStatus): boolean =>
  (MARKETING_IN_FORCE_STATUSES as readonly string[]).includes(status);

export const agreementPapers = <D extends AgreementDoc>(
  kind: MarketingAgreementKind,
  repository: AgreementRepository<D>,
  audit: PapersOf<D>['audit'],
): MarketingPapers<D> =>
  new MarketingPapers<D>({
    entityType: kind,
    max: MARKETING_CONTRACT_MAX_PAPERS,
    category: {
      key: MARKETING_CONTRACT_PAPERS_FILE_CATEGORY,
      name: { ar: 'مستندات العقود', en: 'Contract papers' },
      mimes: MARKETING_CONTRACT_PAPER_MIMES,
      maxMb: MARKETING_CONTRACT_PAPER_MAX_MB,
    },
    getById: (id) => repository.getById(id),
    ensureCollection: () => repository.ensureCollection(),
    push: (id, version, paper, by) => repository.pushPaper(id, version, paper, by),
    pull: (id, version, paperId, by) => repository.pullPaper(id, version, paperId, by),
    assertKind: (kindId) => marketingPaperKinds.assertChoosable([kindId], 'kindId'),
    assertRemovable: (paper, holder) => {
      if (paper.isSignedCopy) throw transitionRefusal(holder.status);
    },
    audit,
  });

const WRITES = ['marketingContract.edit', 'marketingContract.sign', 'marketingContract.register'];

/**
 * The platform's own file paths ask the module (ADR-023). A write may come from any of the three routes
 * that take a file, each of which has asked for its own key first; Files does not say which. No file of
 * a document in force is deleted: its signed copy is what its prices stand on.
 */
export const agreementFileAuthorizer = <D extends AgreementDoc>(
  kind: MarketingAgreementKind,
  repository: AgreementRepository<D>,
): FileEntityAuthorizer => ({
  entityType: kind,
  understandsDelete: true,
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    const keys = {
      read: ['marketingContract.view'],
      write: WRITES,
      delete: [...WRITES, 'marketingContract.delete'],
    }[intent];
    if (!keys.some((key) => holdsForCompany(ctx, key))) return false;
    const document = await repository.findById(entityId);
    if (document === null) return false;
    if (intent === 'read') return seesPrices(ctx, document);
    return intent === 'write' || !isInForce(document.status);
  },
});
