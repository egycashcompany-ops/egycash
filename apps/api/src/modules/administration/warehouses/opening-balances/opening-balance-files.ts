// The files of an opening balance (P5 plan §4.3; design §11.2, §11.4; ADR-023): its evidence, the counted
// sheet as it was signed, a typed list of at most 20, changed only while it is a draft. Files owns the
// bytes, filed under the opening, and asks this file's AUTHORIZER. The list's flow is every draft's, in
// `shared/attachments.ts`. Filing one is no edit: whoever scans the sheet may still post what it shows.
import { POSTING_CONTENT_EDITABLE } from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { scopeOf, scopeSelector } from '../../../../shared/types';
import { DraftAttachments } from '../../shared/attachments';
import { EVIDENCE_CATEGORY } from '../../shared/evidence';
import {
  auditOpeningBalanceAttachmentAdded,
  auditOpeningBalanceAttachmentRemoved,
} from './opening-balance-audit';
import { OPEN } from './opening-balance-lifecycle';
import { invalidTransition } from './opening-balance-rules';
import { type AdministrationOpeningBalanceDoc } from './opening-balance.model';
import { administrationOpeningBalanceRepository as repository } from './opening-balance.repository';
import { administrationOpeningBalanceService as service } from './opening-balance.service';

/**
 * May this caller reach an opening's files? A read is the record's own. A write and a delete ask the
 * openings' key at the company's level, as every write of the opening does.
 *
 * WHILE IT IS A DRAFT both are free. AFTERWARDS its evidence is what the figures rest on, and is neither
 * added to, replaced nor deleted: a delete takes only a file that it does not name, an upload that
 * another act overtook. An opening the caller cannot find denies rather than throws: they learn nothing.
 */
export const openingBalanceFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'openingBalance',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent, fileId }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    if (scopeOf(ctx, OPEN) !== 'organization') return false;
    const doc = await repository.findById(entityId, scopeSelector(ctx, OPEN));
    if (doc === null) return false;
    if (POSTING_CONTENT_EDITABLE[doc.status]) return true;
    if (intent === 'write' || fileId === undefined) return false;
    return !doc.attachments.some((entry) => String(entry.fileId) === fileId);
  },
};

export const administrationOpeningBalanceAttachments =
  new DraftAttachments<AdministrationOpeningBalanceDoc>({
    name: 'opening balance',
    category: EVIDENCE_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'openingBalance', entityId: id }),
    loadForWrite: async (ctx, id) => {
      const { before, scope } = await service.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, {}, ctx);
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
    auditAdded: auditOpeningBalanceAttachmentAdded,
    auditRemoved: auditOpeningBalanceAttachmentRemoved,
  });
