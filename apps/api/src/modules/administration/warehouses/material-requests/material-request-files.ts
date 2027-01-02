// A material request's own files (P6 plan §4.3; OD-76 A, OD-77 A) — «مرفقات طلب الصرف»: the photo or the
// memo a requester files with a need. Their category, who reaches them and in what order a write is refused
// are every request's (`shared/request-attachments.ts`), and so is the list itself every draft's
// (`shared/attachments.ts`); given here is how a material request is read, written and audited for them. A
// read takes `.view` or `.approve`, as its record does, and a write `.create` or `.edit`. No file is
// required.
import { MR_CONTENT_EDITABLE } from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { DraftAttachments } from '../../shared/attachments';
import { REQUEST_ATTACHMENTS_CATEGORY, requestFileAccess } from '../../shared/request-attachments';
import {
  auditMaterialRequestAttachmentAdded,
  auditMaterialRequestAttachmentRemoved,
} from './material-request-audit';
import { invalidTransition } from './material-request-rules';
import { type AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';
import { administrationMaterialRequestService } from './material-request.service';

const NAME = 'material request';

/** A request is its requester's to change only while it is a draft. */
const ended = ({ status }: AdministrationMaterialRequestDoc) =>
  MR_CONTENT_EDITABLE[status] ? null : invalidTransition(status);

const access = requestFileAccess<AdministrationMaterialRequestDoc>({
  name: NAME,
  writeKeys: ['administrationMaterialRequest.create', 'administrationMaterialRequest.edit'],
  get: (id, ctx) => administrationMaterialRequestService.get(id, ctx),
  find: (id, scope) => repository.findById(id, scope),
  ended,
});

/**
 * May this caller reach a request's files? It does not opt into the separate delete intent, so a removal
 * through the platform is asked as a write and meets the write rule.
 */
export const materialRequestFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'materialRequest',
  authorize: access.authorize,
};

export const administrationMaterialRequestAttachments =
  new DraftAttachments<AdministrationMaterialRequestDoc>({
    name: NAME,
    category: REQUEST_ATTACHMENTS_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'materialRequest', entityId: id }),
    loadForWrite: access.loadForWrite,
    readable: access.readable,
    current: (id, scope) => repository.findById(id, scope),
    ended,
    ready: () => repository.ensureCollection(),
    push: ({ id, version, by, scope }, entry) =>
      repository.pushAttachment(id, version, entry, by, scope),
    pull: ({ id, version, by, scope }, attachmentId) =>
      repository.pullAttachment(id, version, attachmentId, by, scope),
    auditAdded: auditMaterialRequestAttachmentAdded,
    auditRemoved: auditMaterialRequestAttachmentRemoved,
  });
