// The files of a stock adjustment (P5 plan §4.3; design §11.2, §11.4; ADR-023): its evidence — the
// photographs or the minutes of what was damaged, lost or found — a typed list of at most 20, changed
// only while it is a draft. Files owns the bytes, filed under the adjustment, and asks this file's
// AUTHORIZER; the list's flow is every draft's, in `shared/attachments.ts`.
import { ADJ_CONTENT_EDITABLE } from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { keyReachesBranch, scopeSelector } from '../../../../shared/types';
import { DraftAttachments } from '../../shared/attachments';
import { EVIDENCE_CATEGORY } from '../../shared/evidence';
import {
  auditStockAdjustmentAttachmentAdded,
  auditStockAdjustmentAttachmentRemoved,
} from './stock-adjustment-audit';
import { invalidTransition } from './stock-adjustment-rules';
import { type AdministrationStockAdjustmentDoc } from './stock-adjustment.model';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';
import { administrationStockAdjustmentService as service } from './stock-adjustment.service';

const CREATE = 'administrationStockAdjustment.create';

/**
 * May this caller reach an adjustment's files? A read is the record's own. A write and a delete ask
 * `.create` over the store's branch, and are free while it is a draft. Afterwards nothing is written,
 * and a delete takes only a file that the adjustment does not name: an upload that a cancel overtook.
 * So what its approvers read cannot be deleted, replaced or archived behind its back. An adjustment the
 * caller cannot find denies rather than throws: they learn nothing.
 */
export const stockAdjustmentFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'stockAdjustment',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const doc = await repository.findById(entityId, scopeSelector(ctx, CREATE));
    if (doc === null || !keyReachesBranch(ctx, CREATE, String(doc.branchId))) return false;
    if (ADJ_CONTENT_EDITABLE[doc.status]) return true;
    if (intent !== 'delete' || fileId === undefined) return false;
    return !doc.attachments.some((entry) => String(entry.fileId) === fileId);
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
