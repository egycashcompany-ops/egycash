// A purchase request's own files (P2 plan §4.3; design §11; OD-76 A, OD-77 A) — «مرفقات طلب
// الشراء»: the spec sheet, the photo or the memo a requester files with a need. Their category, who
// reaches them and in what order a write is refused are every request's (`shared/request-attachments.ts`,
// P6.0), and so is the list itself every draft's (`shared/attachments.ts`, P5.3a); given here is how a
// purchase request is read, written and audited for them. A read takes `.view` or `.approve` — an
// approver opens the files of what they decide — as its record's own read does, and a write `.create`
// or `.edit`.
//
// No file is required (OD-76 A asks one of a quotation and of a write-off's evidence, not of a
// request), so the submission reads no scan state; the record shows them (design §11.5).
import { CONTENT_EDITABLE } from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { DraftAttachments } from '../../shared/attachments';
import { REQUEST_ATTACHMENTS_CATEGORY, requestFileAccess } from '../../shared/request-attachments';
import {
  auditPurchaseRequestAttachmentAdded,
  auditPurchaseRequestAttachmentRemoved,
} from './purchase-request-audit';
import { invalidTransition } from './purchase-request-rules';
import { type AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';
import { administrationPurchaseRequestService } from './purchase-request.service';

const NAME = 'purchase request';

/** A request is its requester's to change only while it is a draft. */
const ended = ({ status }: AdministrationPurchaseRequestDoc) =>
  CONTENT_EDITABLE[status] ? null : invalidTransition(status);

const access = requestFileAccess<AdministrationPurchaseRequestDoc>({
  name: NAME,
  writeKeys: ['administrationPurchaseRequest.create', 'administrationPurchaseRequest.edit'],
  get: (id, ctx) => administrationPurchaseRequestService.get(id, ctx),
  find: (id, scope) => repository.findById(id, scope),
  ended,
});

export const attachmentWriteRefusal = access.writeRefusal;

/**
 * May this caller reach a request's files? It does not opt into the separate delete intent, so a
 * removal through the platform is asked as a write and meets the write rule.
 */
export const purchaseRequestFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'purchaseRequest',
  authorize: access.authorize,
};

export const administrationPurchaseRequestAttachments =
  new DraftAttachments<AdministrationPurchaseRequestDoc>({
    name: NAME,
    category: REQUEST_ATTACHMENTS_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'purchaseRequest', entityId: id }),
    loadForWrite: access.loadForWrite,
    readable: access.readable,
    current: (id, scope) => repository.findById(id, scope),
    ended,
    ready: () => repository.ensureCollection(),
    push: ({ id, version, by, scope }, entry) =>
      repository.pushAttachment(id, version, entry, by, scope),
    pull: ({ id, version, by, scope }, attachmentId) =>
      repository.pullAttachment(id, version, attachmentId, by, scope),
    auditAdded: auditPurchaseRequestAttachmentAdded,
    auditRemoved: auditPurchaseRequestAttachmentRemoved,
  });
