// The files of a stock adjustment (P5 plan §4.3; design §11.2, §11.4; ADR-023): its evidence — the
// photographs or the minutes of what was damaged, lost or found — a typed list of at most 20, changed
// only while it is a draft; and its form once it is signed, filed, replaced or withdrawn from its
// submission on, as long as it is not rejected or cancelled. Files owns the bytes, filed under the
// adjustment, and asks this file's AUTHORIZER. The list's flow is every draft's, in
// `shared/attachments.ts`, and the copy's every signed paper's, in `shared/signed-papers.ts`.
import { ADJ_CONTENT_EDITABLE, ADJ_TAKES_SIGNED_COPY } from '@ecms/contracts';
import { fileService, type FileEntityAuthorizer } from '../../../../platform/files';
import { keyReachesBranch, scopeSelector } from '../../../../shared/types';
import { DraftAttachments } from '../../shared/attachments';
import { EVIDENCE_CATEGORY } from '../../shared/evidence';
import { SignedPapers } from '../../shared/signed-papers';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  auditStockAdjustmentAttachmentAdded,
  auditStockAdjustmentAttachmentRemoved,
  auditStockAdjustmentSignedCopy,
} from './stock-adjustment-audit';
import { invalidTransition } from './stock-adjustment-rules';
import { type AdministrationStockAdjustmentDoc } from './stock-adjustment.model';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';
import { administrationStockAdjustmentService as service } from './stock-adjustment.service';

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';

/**
 * May this caller reach an adjustment's files? A read is the record's own, so whoever decides it opens
 * its evidence too. A write and a delete ask `.create` over the store's branch.
 *
 * WHILE IT IS A DRAFT both are free, but for a signed copy that it still names from the round a return
 * ended. AFTERWARDS its evidence is what its approvers read, and is neither deleted, replaced nor
 * archived behind its back. A write is let through while it takes a signed copy: for an upload, which
 * names no file, and for any file but one on its list, the copy's own new version among them. A delete
 * takes only a file that it does not name: a copy just withdrawn, or an upload that another act
 * overtook. An adjustment the caller cannot find denies rather than throws: they learn nothing.
 */
export const stockAdjustmentFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'stockAdjustment',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const doc = await repository.findById(entityId, scopeSelector(ctx, CREATE));
    if (doc === null || !keyReachesBranch(ctx, CREATE, String(doc.branchId))) return false;
    const isCopy = doc.signedCopy !== null && String(doc.signedCopy.fileId) === fileId;
    if (ADJ_CONTENT_EDITABLE[doc.status]) return !isCopy;
    const isEvidence = doc.attachments.some((entry) => String(entry.fileId) === fileId);
    if (intent === 'write') return ADJ_TAKES_SIGNED_COPY[doc.status] && !isEvidence;
    return fileId !== undefined && !isEvidence && !isCopy;
  },
};

export const administrationStockAdjustmentAttachments =
  new DraftAttachments<AdministrationStockAdjustmentDoc>({
    name: 'stock adjustment',
    category: EVIDENCE_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'stockAdjustment', entityId: id }),
    loadForWrite: async (ctx, id) => {
      const { before, scope } = await service.loadFor(CREATE, ADJ_CONTENT_EDITABLE, id, {}, ctx);
      return { doc: before, scope };
    },
    readable: (ctx, id) => service.readable(id, ctx),
    current: (id, scope) => repository.findById(id, scope),
    ended: ({ status }) => (ADJ_CONTENT_EDITABLE[status] ? null : invalidTransition(status)),
    ready: () => repository.ensureCollection(),
    push: ({ id, version, by, scope }, entry) =>
      repository.pushAttachment(id, version, entry, by, scope),
    pull: ({ id, version, by, scope }, attachmentId) =>
      repository.pullAttachment(id, version, attachmentId, by, scope),
    auditAdded: auditStockAdjustmentAttachmentAdded,
    auditRemoved: auditStockAdjustmentAttachmentRemoved,
  });

/**
 * Its form as it was signed. One filed while a decision is pending raises the version, so an approver who
 * read the adjustment before it came decides on it only once they have read it again.
 */
export const administrationStockAdjustmentSignedCopy =
  new SignedPapers<AdministrationStockAdjustmentDoc>({
    readKey: VIEW,
    none: 'this stock adjustment has no signed copy',
    linked: (doc) => doc.signedCopy,
    judge: async (ctx, id, input) => {
      const { before, scope } = await service.loadFor(
        CREATE,
        ADJ_TAKES_SIGNED_COPY,
        id,
        input,
        ctx,
      );
      return { doc: before, scope };
    },
    ready: () => repository.ensureCollection(),
    // A literal entity pair (design §11.1).
    upload: (ctx, doc, categoryId, binary) =>
      fileService.upload(
        ctx,
        {
          moduleId: 'administration',
          entityType: 'stockAdjustment',
          entityId: String(doc._id),
          categoryId,
          visibility: 'private',
          tags: [],
        },
        binary,
      ),
    write: async ({ doc, scope }, link, by) => {
      const read = { version: doc.__v, from: ADJ_TAKES_SIGNED_COPY };
      await runAdministrationHook('stockAdjustment.signedCopy.beforeWrite');
      return repository.linkSignedCopy(String(doc._id), read, link, by, scope);
    },
    audit: auditStockAdjustmentSignedCopy,
  });
