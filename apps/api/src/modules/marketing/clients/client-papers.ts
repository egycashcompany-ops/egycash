// A client's papers (design §5.1): the commercial registry, the tax card, whatever the company files
// to know who it contracts with, at most 20. Whoever sees the client opens them, so a paper that shows
// prices does not belong here — the form says so. How a paper is kept is `shared/papers.ts`.
import {
  MARKETING_CLIENT_MAX_PAPERS,
  MARKETING_CLIENT_PAPERS_FILE_CATEGORY,
  MARKETING_CLIENT_PAPER_MAX_MB,
  MARKETING_CLIENT_PAPER_MIMES,
} from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../platform/files';
import { scopeOf } from '../../../shared/types';
import { marketingPaperKinds } from '../lists';
import { MarketingPapers } from '../shared/papers';
import { auditClientListChange } from './client-audit';
import { type MarketingClientDoc } from './client.model';
import { marketingClientRepository as repository } from './client.repository';

/**
 * The platform's own file paths ask the client's keys (ADR-023), and each counts for the whole company
 * only, as on the module's routes. A client that does not exist denies: the caller learns nothing.
 */
export const clientFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'client',
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    const key = intent === 'write' ? 'marketingClient.edit' : 'marketingClient.view';
    if (scopeOf(ctx, key) !== 'organization') return false;
    return (await repository.findById(entityId)) !== null;
  },
};

export const marketingClientPapers = new MarketingPapers<MarketingClientDoc>({
  entityType: 'client',
  max: MARKETING_CLIENT_MAX_PAPERS,
  category: {
    key: MARKETING_CLIENT_PAPERS_FILE_CATEGORY,
    name: { ar: 'مستندات العملاء', en: 'Client papers' },
    mimes: MARKETING_CLIENT_PAPER_MIMES,
    maxMb: MARKETING_CLIENT_PAPER_MAX_MB,
  },
  getById: (id) => repository.getById(id),
  ensureCollection: () => repository.ensureCollection(),
  push: (id, version, paper, by) => repository.pushPaper(id, version, paper, by),
  pull: (id, version, paperId, by) => repository.pullPaper(id, version, paperId, by),
  assertKind: (kindId) => marketingPaperKinds.assertChoosable([kindId], 'kindId'),
  audit: (client, change) => auditClientListChange(String(client._id), 'paper', change),
});
