// The files of a document that asks for goods (P2 plan §4.3; design §11; OD-76 A, OD-77 A): a purchase
// request's and a material request's. Files owns the bytes; the request owns the links, a typed list of
// at most 20 (list B, design §11.4), kept by the flow every draft's list shares (`attachments.ts`).
// Moved here from the purchase request's files before a second request needed them (P6.0). Here are:
//
//   * the CATEGORY the two share — PDF and images, 10 MB (OD-76 formats (i)), kept for ever (OD-77 A) —
//     so intake refuses what the record cannot preview before a byte is stored. Ensured by the seed, its
//     id cached, and the cache dropped when the category is no longer found (design §11.1);
//   * WHO REACHES A REQUEST'S FILES (ADR-023), so the platform's own file paths ask the request's keys.
//     A read is the record's own; a write takes one of the keys that make the draft, each tried with its
//     own scope, never the widest of them (design §11.3), and is held to the module route's own rule
//     besides: the key covers the request's Unit, the caller is its requester, and the request is a
//     draft. The platform asks the write intent on every path that changes a file — replace, update,
//     archive, restore and delete — so once a request is submitted nobody changes the files its
//     approvers read, here or through `/platform/files`.
//
// What each document keeps is its name, its keys, its reads and its literal entity pair.
import {
  ADMINISTRATION_REQUEST_ATTACHMENTS_FILE_CATEGORY,
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  type CreateFileCategory,
} from '@ecms/contracts';
import { type FileEntityAuthorizer } from '../../../platform/files';
import { ForbiddenError, NotFoundError, type AppError } from '../../../shared/errors';
import {
  hasPermission,
  keyCoversUnit,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../shared/types';
import { type AttachmentTarget } from './attachments';
import { ensureCategory } from './file-store';
import { isRequester } from './refusals';

// ── The category ────────────────────────────────────────────────────────────

export const REQUEST_ATTACHMENTS_CATEGORY: CreateFileCategory = {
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

/** What the access to a request's files reads of it. */
interface FiledRequest {
  branchId: unknown;
  departmentId: unknown;
  requesterUserId: unknown;
}

/** What one kind of request gives the access to its files. */
export interface RequestFileHost<D extends FiledRequest> {
  /** The request in the words of a refusal: «purchase request». */
  name: string;
  /** The keys of the acts that make the draft the files belong to. */
  writeKeys: readonly string[];
  /** The record's own read: the request, or its 404. */
  get: (id: string, ctx: AuthContext) => Promise<D>;
  /** The request within one key's scope, or null. */
  find: (id: string, scope: ScopeSelector) => Promise<D | null>;
  /** The 422 of a request that is no longer a draft, or null. */
  ended: (doc: D) => AppError | null;
}

export const requestFileAccess = <D extends FiledRequest>(host: RequestFileHost<D>) => {
  /**
   * The request as its record's read finds it, or null where that read answers 404. The record's own
   * read decides, so the files and the record never disagree on who reads a request.
   */
  const readable = async (ctx: AuthContext, id: string): Promise<D | null> => {
    try {
      return await host.get(id, ctx);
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
   * key with its own scope, never the widest of them: one lookup a key, design §11.3's budget.
   */
  const writeTarget = async (
    ctx: AuthContext,
    id: string,
  ): Promise<AttachmentTarget<D> | 'outOfReach' | 'notFound'> => {
    let found = false;
    for (const key of host.writeKeys) {
      if (!hasPermission(ctx, key)) continue;
      const scope = scopeSelector(ctx, key);
      const doc = await host.find(id, scope);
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
  const writeRefusal = (doc: D, userId: string): AppError | null => {
    if (!isRequester(doc, userId)) {
      return new ForbiddenError(`a ${host.name}’s files are changed by its requester alone`);
    }
    return host.ended(doc);
  };

  /**
   * May this caller reach a request's files? A request the caller cannot find denies rather than
   * throws: they learn nothing.
   */
  const authorize: FileEntityAuthorizer['authorize'] = async ({ ctx, entityId, intent }) => {
    if (intent !== 'write') return (await readable(ctx, entityId)) !== null;
    const target = await writeTarget(ctx, entityId);
    return typeof target !== 'string' && writeRefusal(target.doc, ctx.userId) === null;
  };

  /**
   * The request a file write lands on, or its refusal in P2 plan §4.2's order: not found under any
   * write key (404), no key that covers its Unit (403), not the requester (403), not a draft (422).
   */
  const loadForWrite = async (ctx: AuthContext, id: string): Promise<AttachmentTarget<D>> => {
    const target = await writeTarget(ctx, id);
    if (target === 'notFound') throw new NotFoundError(`${host.name} not found`);
    if (target === 'outOfReach') {
      throw new ForbiddenError(`no write key covers this ${host.name}’s department`);
    }
    const refusal = writeRefusal(target.doc, ctx.userId);
    if (refusal !== null) throw refusal;
    return target;
  };

  return { readable, writeRefusal, authorize, loadForWrite };
};
