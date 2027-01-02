// The one file of a stock issue (P6 plan §4.3; design §11.2, §11.4; ADR-023): its paper once the recipient
// signed it, filed, replaced or withdrawn once it is posted. An issue has no list of files: what it shows is
// its signed paper. Files owns the bytes, filed under the issue, and asks this file's AUTHORIZER. The copy's
// flow is every signed paper's, in `shared/signed-papers.ts`.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { fileService, type FileEntityAuthorizer } from '../../../../platform/files';
import { keyReachesBranch, scopeSelector } from '../../../../shared/types';
import { SignedPapers } from '../../shared/signed-papers';
import { runAdministrationHook } from '../../shared/test-hooks';
import { auditStockIssueSignedCopy } from './stock-issue-audit';
import { CREATE, VIEW } from './stock-issue-lifecycle';
import { type AdministrationStockIssueDoc } from './stock-issue.model';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';
import { administrationStockIssueService as service } from './stock-issue.service';

/**
 * May this caller reach an issue's files? A read is the record's own. A write asks `.create` over the store's
 * branch, and a posted issue: nothing is filed under one that has given nothing out. A delete asks the same
 * key, and takes only a file that the issue does not name: a copy just withdrawn, or an upload that another
 * act overtook. An issue the caller cannot find denies rather than throws: they learn nothing.
 */
export const stockIssueFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'stockIssue',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const doc = await repository.findById(entityId, scopeSelector(ctx, CREATE));
    if (doc === null || !keyReachesBranch(ctx, CREATE, String(doc.branchId))) return false;
    if (intent === 'write') return POSTING_IS_POSTED[doc.status];
    const isCopy = doc.signedCopy !== null && String(doc.signedCopy.fileId) === fileId;
    return fileId !== undefined && !isCopy;
  },
};

/** Its paper as it was signed. */
export const administrationStockIssueSignedCopy = new SignedPapers<AdministrationStockIssueDoc>({
  readKey: VIEW,
  none: 'this stock issue has no signed copy',
  linked: (doc) => doc.signedCopy,
  judge: async (ctx, id, input) => {
    const { before, scope } = await service.loadFor(CREATE, POSTING_IS_POSTED, id, input, ctx);
    return { doc: before, scope };
  },
  ready: () => repository.ensureCollection(),
  // A literal entity pair (design §11.1).
  upload: (ctx, doc, categoryId, binary) =>
    fileService.upload(
      ctx,
      {
        moduleId: 'administration',
        entityType: 'stockIssue',
        entityId: String(doc._id),
        categoryId,
        visibility: 'private',
        tags: [],
      },
      binary,
    ),
  write: async ({ doc, scope }, link, by) => {
    const read = { version: doc.__v, from: POSTING_IS_POSTED };
    await runAdministrationHook('stockIssue.signedCopy.beforeWrite');
    return repository.linkSignedCopy(String(doc._id), read, link, by, scope);
  },
  audit: auditStockIssueSignedCopy,
});
