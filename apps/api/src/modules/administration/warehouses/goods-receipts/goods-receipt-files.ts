// The files of a goods receipt (P5 plan §4.3; design §11.2, §11.4; ADR-023): what came with the goods, the
// supplier's delivery note, the packing list and photographs of what was refused, a typed list of at most
// 20, changed only while it is a draft. Files owns the bytes, filed under the receipt, and asks this file's
// AUTHORIZER. The list's flow is every draft's, in `shared/attachments.ts`.
import { POSTING_CONTENT_EDITABLE } from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { keyReachesBranch, scopeSelector } from '../../../../shared/types';
import { DraftAttachments } from '../../shared/attachments';
import {
  auditGoodsReceiptAttachmentAdded,
  auditGoodsReceiptAttachmentRemoved,
} from './goods-receipt-audit';
import { DELIVERY_DOCUMENT_CATEGORY } from './goods-receipt-delivery-documents';
import { CREATE } from './goods-receipt-lifecycle';
import { invalidTransition } from './goods-receipt-rules';
import { type AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';
import { administrationGoodsReceiptService as service } from './goods-receipt.service';

/**
 * May this caller reach a receipt's files? A read is the record's own. A write and a delete ask `.create`
 * over the store's branch.
 *
 * WHILE IT IS A DRAFT both are free. AFTERWARDS what came with the goods is what the receipt rests on, and
 * is neither added to, replaced nor deleted: a delete takes only a file that it does not name, an upload
 * that another act overtook. Its signed copy opens the write with its own route (P5.9). A receipt the
 * caller cannot find denies rather than throws: they learn nothing.
 */
export const goodsReceiptFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'goodsReceipt',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const doc = await repository.findById(entityId, scopeSelector(ctx, CREATE));
    if (doc === null || !keyReachesBranch(ctx, CREATE, String(doc.branchId))) return false;
    if (POSTING_CONTENT_EDITABLE[doc.status]) return true;
    if (intent === 'write' || fileId === undefined) return false;
    return !doc.attachments.some((entry) => String(entry.fileId) === fileId);
  },
};

export const administrationGoodsReceiptAttachments =
  new DraftAttachments<AdministrationGoodsReceiptDoc>({
    name: 'goods receipt',
    category: DELIVERY_DOCUMENT_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'goodsReceipt', entityId: id }),
    loadForWrite: async (ctx, id) => {
      const { before, scope } = await service.loadFor(
        CREATE,
        POSTING_CONTENT_EDITABLE,
        id,
        {},
        ctx,
      );
      return { doc: before, scope };
    },
    readable: (ctx, id) => service.readable(id, ctx),
    current: (id, scope) => repository.findById(id, scope),
    ended: ({ status }) => (POSTING_CONTENT_EDITABLE[status] ? null : invalidTransition(status)),
    ready: () => repository.ensureCollection(),
    push: ({ id, version, by, scope }, entry) =>
      repository.pushAttachment(id, version, entry, by, scope),
    pull: ({ id, version, by, scope }, attachmentId) =>
      repository.pullAttachment(id, version, attachmentId, by, scope),
    auditAdded: auditGoodsReceiptAttachmentAdded,
    auditRemoved: auditGoodsReceiptAttachmentRemoved,
  });
