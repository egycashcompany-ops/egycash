// The files of a goods receipt (P5 plan §4.3; design §11.2, §11.4; ADR-023): what came with the goods, the
// supplier's delivery note, the packing list and photographs of what was refused, a typed list of at most
// 20, changed only while it is a draft; and its paper once it is signed, filed, replaced or withdrawn once
// it is posted. Files owns the bytes, filed under the receipt, and asks this file's AUTHORIZER. The list's
// flow is every draft's, in `shared/attachments.ts`, and the copy's every signed paper's, in
// `shared/signed-papers.ts`.
import { POSTING_CONTENT_EDITABLE, POSTING_IS_POSTED } from '@ecms/contracts';
import { fileService, type FileEntityAuthorizer } from '../../../../platform/files';
import { keyReachesBranch, scopeSelector } from '../../../../shared/types';
import { DraftAttachments } from '../../shared/attachments';
import { SignedPapers } from '../../shared/signed-papers';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  auditGoodsReceiptAttachmentAdded,
  auditGoodsReceiptAttachmentRemoved,
  auditGoodsReceiptSignedCopy,
} from './goods-receipt-audit';
import { DELIVERY_DOCUMENT_CATEGORY } from './goods-receipt-delivery-documents';
import { CREATE, VIEW } from './goods-receipt-lifecycle';
import { invalidTransition } from './goods-receipt-rules';
import { type AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';
import { administrationGoodsReceiptService as service } from './goods-receipt.service';

/**
 * May this caller reach a receipt's files? A read is the record's own. A write and a delete ask `.create`
 * over the store's branch.
 *
 * WHILE IT IS A DRAFT both are free: it names no signed copy yet. AFTERWARDS what came with the goods is what
 * the receipt rests on, and is neither replaced, archived nor deleted. A write is let through once it is
 * posted, for its signed copy: for an upload, which names no file, and for any file but one on its list. A
 * delete takes only a file that it does not name: a copy just withdrawn, or an upload that another act
 * overtook. A receipt the caller cannot find denies rather than throws: they learn nothing.
 */
export const goodsReceiptFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'goodsReceipt',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const doc = await repository.findById(entityId, scopeSelector(ctx, CREATE));
    if (doc === null || !keyReachesBranch(ctx, CREATE, String(doc.branchId))) return false;
    if (POSTING_CONTENT_EDITABLE[doc.status]) return true;
    const isListed = doc.attachments.some((entry) => String(entry.fileId) === fileId);
    if (intent === 'write') return POSTING_IS_POSTED[doc.status] && !isListed;
    const isCopy = doc.signedCopy !== null && String(doc.signedCopy.fileId) === fileId;
    return fileId !== undefined && !isListed && !isCopy;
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

/**
 * Its paper as it was signed. A return posted under an upload raises the receipt's version, so that copy is
 * refused as stale and filed again.
 */
export const administrationGoodsReceiptSignedCopy = new SignedPapers<AdministrationGoodsReceiptDoc>(
  {
    readKey: VIEW,
    none: 'this goods receipt has no signed copy',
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
          entityType: 'goodsReceipt',
          entityId: String(doc._id),
          categoryId,
          visibility: 'private',
          tags: [],
        },
        binary,
      ),
    write: async ({ doc, scope }, link, by) => {
      const read = { version: doc.__v, from: POSTING_IS_POSTED };
      await runAdministrationHook('goodsReceipt.signedCopy.beforeWrite');
      return repository.linkSignedCopy(String(doc._id), read, link, by, scope);
    },
    audit: auditGoodsReceiptSignedCopy,
  },
);
