// A purchase request's own files (P2 plan §4.3; design §11; OD-76 A, OD-77 A) — «مرفقات طلب
// الشراء»: the spec sheet, the photo or the memo a requester files with a need. Files owns the
// bytes; the request owns the links, a typed list of at most 20 (list B, design §11.4). The
// supplier papers are the module's precedent for the platform's Files (P1b.1), and three pieces
// live here in their shape:
//
//   * the CATEGORY — PDF and images, 10 MB (OD-76 formats (i)), kept for ever (OD-77 A) — so intake
//     refuses what the record cannot preview before a byte is stored. Ensured by the seed, its id
//     cached, and the cache dropped when the category is no longer found (design §11.1);
//   * the AUTHORIZER (ADR-023), so the platform's own file paths ask the request's keys. A read
//     takes `.view` or `.approve` — an approver opens the files of what they decide — and a write
//     `.create` or `.edit`, each key tried with its own scope, never the widest of them (design
//     §11.3). A write is held to the module route's own rule besides: the key covers the request's
//     Unit, the caller is its requester, and the request is a draft. The platform asks the write
//     intent on every path that changes a file — replace, update, archive, restore and delete — so
//     once a request is submitted nobody changes the files its approvers read, here or through
//     `/platform/files`;
//   * the FILES themselves, by the flow every draft's list of files shares (`shared/attachments.ts`,
//     P5.3a), given here how a request is judged, read, written and audited for them.
//
// No file is required (OD-76 A asks one of a quotation and of a write-off's evidence, not of a
// request), so the submission reads no scan state; the record shows them (design §11.5).
import {
  ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY,
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  CONTENT_EDITABLE,
  type CreateFileCategory,
} from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { ForbiddenError, NotFoundError, type AppError } from '../../../../shared/errors';
import {
  hasPermission,
  keyCoversUnit,
  scopeSelector,
  type AuthContext,
} from '../../../../shared/types';
import { DraftAttachments, type AttachmentTarget } from '../../shared/attachments';
import { ensureCategory } from '../../shared/file-store';
import {
  auditPurchaseRequestAttachmentAdded,
  auditPurchaseRequestAttachmentRemoved,
} from './purchase-request-audit';
import { invalidTransition, isRequester } from './purchase-request-rules';
import { type AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';
import { administrationPurchaseRequestService } from './purchase-request.service';

// ── The category ────────────────────────────────────────────────────────────

const REQUEST_ATTACHMENTS_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY,
  name: { ar: 'مرفقات الطلبات', en: 'Request attachments' },
  allowedMimeTypes: [...ADMINISTRATION_REQUEST_ATTACHMENT_MIMES],
  maxSizeMb: ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  // OD-77 A: kept for ever. Rules are fixed when first ensured; a later period is an operator's
  // `PATCH /platform/file-categories/:id`, never a seed change (design §11.1).
  retentionDays: null,
};

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureRequestAttachmentsCategory = async (): Promise<string> =>
  ensureCategory(REQUEST_ATTACHMENTS_CATEGORY);

// ── Who reaches a request's files (ADR-023; design §11.3) ───────────────────

const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';

/** The keys of the acts that make the draft the files belong to. */
const WRITE_KEYS = [CREATE, EDIT] as const;

/**
 * The request as its record's read finds it — `.view` first, then `.approve`, each with its own
 * scope, never the widest of the two (design §11.3) — or null where that read answers 404. The
 * record's own read decides, so the files and the record never disagree on who reads a request.
 */
const readable = async (
  ctx: AuthContext,
  id: string,
): Promise<AdministrationPurchaseRequestDoc | null> => {
  try {
    return await administrationPurchaseRequestService.get(id, ctx);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
};

/**
 * The request under the act's key: the first write key the caller holds whose own scope finds it
 * and covers its Unit (`keyCoversUnit`, P2 plan §4.2, §4.3), its scope the link write's filter. A
 * finder that covers no Unit — an `own` grant reads what its holder raised and covers none — passes
 * to the next key (the owner's answer of 2026-11-29), so a grant added never takes away a write the
 * other key allows, and the route accepts exactly where the record offers the write. `outOfReach`
 * when some key found it but none covers its Unit; `notFound` when no key's scope finds it. Each
 * key with its own scope, never the widest of the two: at most two lookups, design §11.3's budget.
 */
const writeTarget = async (
  ctx: AuthContext,
  id: string,
): Promise<AttachmentTarget<AdministrationPurchaseRequestDoc> | 'outOfReach' | 'notFound'> => {
  let found = false;
  for (const key of WRITE_KEYS) {
    if (!hasPermission(ctx, key)) continue;
    const scope = scopeSelector(ctx, key);
    const doc = await repository.findById(id, scope);
    if (doc === null) continue;
    if (keyCoversUnit(ctx, key, String(doc.branchId), String(doc.departmentId))) {
      return { doc, scope };
    }
    found = true;
  }
  return found ? 'outOfReach' : 'notFound';
};

/**
 * Why `userId` may not change the request's files now, or null: they are its requester's alone
 * (P2 plan §1.2 item 22), and only while it is a draft (OD-76 after submission (i)). The requester
 * first, a 403, then the status, a 422 — the order every write on a request answers in (§4.2).
 */
export const attachmentWriteRefusal = (
  request: Pick<AdministrationPurchaseRequestDoc, 'requesterUserId' | 'status'>,
  userId: string,
): AppError | null => {
  if (!isRequester(request, userId)) {
    return new ForbiddenError('a purchase request’s files are changed by its requester alone');
  }
  if (!CONTENT_EDITABLE[request.status]) return invalidTransition(request.status);
  return null;
};

/**
 * May this caller reach a request's files? It does not opt into the separate delete intent, so a
 * removal through the platform is asked as a write and meets the write rule. A request the caller
 * cannot find denies rather than throws: they learn nothing.
 */
export const purchaseRequestFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'purchaseRequest',
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    if (intent !== 'write') return (await readable(ctx, entityId)) !== null;
    const target = await writeTarget(ctx, entityId);
    return typeof target !== 'string' && attachmentWriteRefusal(target.doc, ctx.userId) === null;
  },
};

// ── The files ───────────────────────────────────────────────────────────────

/**
 * The request a file write lands on, or its refusal in P2 plan §4.2's order: not found under any
 * write key (404), no key that covers its Unit (403), not the requester (403), not a draft (422).
 */
const loadForWrite = async (
  ctx: AuthContext,
  id: string,
): Promise<AttachmentTarget<AdministrationPurchaseRequestDoc>> => {
  const target = await writeTarget(ctx, id);
  if (target === 'notFound') throw new NotFoundError('purchase request not found');
  if (target === 'outOfReach') {
    throw new ForbiddenError('no write key covers this purchase request’s department');
  }
  const refusal = attachmentWriteRefusal(target.doc, ctx.userId);
  if (refusal !== null) throw refusal;
  return target;
};

export const administrationPurchaseRequestAttachments =
  new DraftAttachments<AdministrationPurchaseRequestDoc>({
    name: 'purchase request',
    category: REQUEST_ATTACHMENTS_CATEGORY,
    // A literal entity pair (design §11.1).
    owner: (id) => ({ moduleId: 'administration', entityType: 'purchaseRequest', entityId: id }),
    loadForWrite,
    readable,
    current: (id, scope) => repository.findById(id, scope),
    ended: ({ status }) => (CONTENT_EDITABLE[status] ? null : invalidTransition(status)),
    ready: () => repository.ensureCollection(),
    push: ({ id, version, by, scope }, entry) =>
      repository.pushAttachment(id, version, entry, by, scope),
    pull: ({ id, version, by, scope }, attachmentId) =>
      repository.pullAttachment(id, version, attachmentId, by, scope),
    auditAdded: auditPurchaseRequestAttachmentAdded,
    auditRemoved: auditPurchaseRequestAttachmentRemoved,
  });
