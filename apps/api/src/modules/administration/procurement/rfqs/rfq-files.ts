// The files of an RFQ (P3 plan §4.3, §8.1; design §11.3–§11.5; ADR-023) — «ملفات عروض الأسعار»: the
// paper each supplier answered with. Files owns the bytes, filed under the RFQ, and the quotation
// owns the link. The purchase request's files are the pattern, and four pieces live here:
//
//   * the CATEGORY — PDF and images, 20 MB, kept for ever — so intake refuses what the record cannot
//     preview before a byte is stored. Ensured by the seed, its id cached, and the cache dropped
//     when the category is no longer found (design §11.1);
//   * the AUTHORIZER (ADR-023), so the platform's own file paths ask the RFQ's keys. A read is the
//     record's own, `.view`; a write asks `.edit` over the RFQ's branch while the RFQ is `issued` or
//     `evaluating`. It is given the RFQ and never the file, so it cannot tell a healthy file from a
//     blocked one. While the offers are compared, someone who holds `.edit` AND the platform's own
//     file keys can therefore change a healthy file through `/platform/files`: accepted (P3 plan
//     §1.4 item 15), since no bundle of the module holds those keys and Files audits the act. This
//     file's own route refuses it;
//   * the CHECK of the file a recording names. Its state is read in the system's name (`statesOf`),
//     and a lookup that fails fails the request: an offer is never dropped for a slow moment;
//   * the FILES themselves: upload one, replace a quotation's with a new version, and read its bytes
//     through `readEntityOwnedBuffer`, which keeps the scan gate. Opening a file writes no audit row
//     (P3Q-6, open).
//
// The two loads of a quotation's act stand here too, since the service calls this file and not the
// other way round.
import {
  ADMINISTRATION_QUOTATIONS_FILE_CATEGORY,
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  QUOTATION_EDITABLE,
  RFQ_QUOTATION_WITHDRAWABLE,
  RFQ_TAKES_QUOTATIONS,
  type AdministrationQuotationFileProblem,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqGuardSet,
  type CreateFileCategory,
  type ScanStatus,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import {
  fileCategoryService,
  fileService,
  type FileDoc,
  type FileEntityAuthorizer,
  type FileState,
  type UploadedBinary,
} from '../../../../platform/files';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../shared/errors';
import {
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { assertCurrentVersion } from '../../shared/master-data';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  administrationQuotationService as quotations,
  auditQuotationEdited,
  fileReplaceProblem,
  fileReplaceRefusal,
  quotationInvalidTransition,
  type AdministrationQuotationDoc,
  type AdministrationQuotationFileSub,
} from '../quotations/index';
import { invalidTransition } from './rfq-rules';
import { type AdministrationRfqDoc } from './rfq.model';
import { administrationRfqRepository as repository } from './rfq.repository';

const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';

// ── The category ────────────────────────────────────────────────────────────

const QUOTATIONS_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_QUOTATIONS_FILE_CATEGORY,
  name: { ar: 'عروض أسعار الموردين', en: 'Supplier quotations' },
  allowedMimeTypes: [...ADMINISTRATION_QUOTATION_FILE_MIMES],
  maxSizeMb: ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  // OD-77 A: kept for ever. Rules are fixed when first ensured; a later period is an operator's
  // `PATCH /platform/file-categories/:id`, never a seed change (design §11.1).
  retentionDays: null,
};

let cachedCategoryId: string | null = null;

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureQuotationsCategory = async (): Promise<string> => {
  const category = await fileCategoryService.ensure(QUOTATIONS_CATEGORY);
  cachedCategoryId = String(category._id);
  return cachedCategoryId;
};

/** The category id an upload writes into, ensured and cached on first use. */
const resolveCategoryId = async (): Promise<string> =>
  cachedCategoryId ?? ensureQuotationsCategory();

// ── Who reaches an RFQ's files (ADR-023; design §11.3) ──────────────────────

/**
 * May this caller reach an RFQ's files? It does not opt into the separate delete intent, so a
 * removal through the platform is asked as a write and meets the write rule. An RFQ the caller
 * cannot find denies rather than throws: they learn nothing.
 */
export const rfqFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'rfq',
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    const key = intent === 'write' ? EDIT : VIEW;
    const rfq = await repository.findById(entityId, scopeSelector(ctx, key));
    if (rfq === null) return false;
    if (intent !== 'write') return true;
    return (
      keyReachesBranch(ctx, EDIT, String(rfq.branchId)) && RFQ_QUOTATION_WITHDRAWABLE[rfq.status]
    );
  },
};

// ── What an act on a quotation loads (P3 plan §4.2, steps 2 to 5) ───────────

/** The RFQ an act lands on, and the scope that found it: the filter of its touch-write. */
interface RfqTarget {
  rfq: AdministrationRfqDoc;
  scope: ScopeSelector;
}

/** The RFQ under `.edit`: 404 where that key's scope finds none, 403 where it only reads there. */
const rfqUnderEdit = async (ctx: AuthContext, id: string): Promise<RfqTarget> => {
  const scope = scopeSelector(ctx, EDIT);
  const rfq = await repository.findById(id, scope);
  if (rfq === null) throw new NotFoundError('RFQ not found');
  if (!keyReachesBranch(ctx, EDIT, String(rfq.branchId))) {
    throw new ForbiddenError(`${EDIT} does not reach this RFQ's branch`);
  }
  return { rfq, scope };
};

/** The RFQ a file is uploaded to or a quotation recorded on, while it takes one: else 422. */
export const rfqTakingQuotations = async (ctx: AuthContext, id: string): Promise<RfqTarget> => {
  const target = await rfqUnderEdit(ctx, id);
  if (!RFQ_TAKES_QUOTATIONS[target.rfq.status]) throw invalidTransition(target.rfq.status);
  return target;
};

/**
 * The quotation an act changes, under its RFQ, held to the plan's order: the RFQ (404, 403), the
 * quotation under it (404), the RFQ's status among `from` and then the quotation's own (422), and
 * the quotation's version (409).
 */
export const quotationToChange = async (
  ctx: AuthContext,
  id: string,
  quotationId: string,
  { version }: { version: number },
  from: AdministrationRfqGuardSet,
): Promise<RfqTarget & { quotation: AdministrationQuotationDoc }> => {
  const { rfq, scope } = await rfqUnderEdit(ctx, id);
  const quotation = await quotations.inRfq(String(rfq._id), quotationId);
  if (!from[rfq.status]) throw invalidTransition(rfq.status);
  if (!QUOTATION_EDITABLE[quotation.status]) throw quotationInvalidTransition(quotation.status);
  assertCurrentVersion(quotation, version);
  return { rfq, scope, quotation };
};

// ── The files ───────────────────────────────────────────────────────────────

/** A file as a quotation links it, its facts Files' own. */
const linkOf = (
  fileId: string,
  file: Pick<FileState, 'originalName' | 'mime' | 'size' | 'uploadedAt'>,
): AdministrationQuotationFileSub => ({
  fileId: new Types.ObjectId(fileId),
  fileName: file.originalName,
  mime: file.mime,
  size: file.size,
  uploadedAt: file.uploadedAt,
});

/** A file's scan state as the record shows it: null for one archived, deleted or never there. */
const shownScan = (state: FileState | undefined): ScanStatus | null =>
  state?.status === 'active' ? state.scanStatus : null;

/**
 * A write into Files, whose refusal is answered from the act judged again: a cancel that landed
 * since the first judgement makes the authorizer refuse, and its bare 403 would tell a buyer that
 * they lack the key. Files' own answer stands when the act is still allowed.
 */
const storedOrJudgedAgain = async <T>(
  store: () => Promise<T>,
  judge: () => Promise<unknown>,
): Promise<T> => {
  try {
    return await store();
  } catch (error) {
    if (error instanceof AppError) await judge();
    throw error;
  }
};

/** The bytes and the name a file's read sends. */
export interface QuotationFileContent {
  buffer: Buffer;
  mime: string;
  fileName: string;
}

class AdministrationRfqFiles {
  /**
   * File one supplier's paper under the RFQ, for a recording to name (design §11.4: the file first).
   * Every refusal the RFQ can give comes before a byte is stored. One never recorded stays under
   * the RFQ, for its readers.
   */
  async upload(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
  ): Promise<AdministrationQuotationUploadDto> {
    const { rfq } = await rfqTakingQuotations(ctx, id);
    const file = await storedOrJudgedAgain(
      () => this.store(ctx, String(rfq._id), binary),
      () => rfqTakingQuotations(ctx, id),
    );
    return {
      fileId: String(file._id),
      fileName: file.originalName,
      mime: file.mime,
      size: file.size,
    };
  }

  /**
   * The file a recording names, as the quotation will link it, or why it cannot back one (P3 plan
   * §4.3): filed under another record, in another category, or since replaced by a newer version;
   * archived or deleted; found infected. One still being scanned passes (OD-76 A).
   */
  async check(
    rfqId: string,
    fileId: string,
  ): Promise<
    | { link: AdministrationQuotationFileSub; problem: null }
    | { link: null; problem: AdministrationQuotationFileProblem }
  > {
    const wanted = fileId.toLowerCase();
    const state = (await fileService.statesOf([wanted])).get(wanted);
    if (state === undefined) return { link: null, problem: 'fileUnavailable' };
    const { moduleId, entityType, entityId } = state.entityRef;
    const itsOwn = moduleId === 'administration' && entityType === 'rfq' && entityId === rfqId;
    if (!itsOwn || state.categoryId !== (await resolveCategoryId()) || !state.isLatest) {
      return { link: null, problem: 'wrongFile' };
    }
    if (state.status !== 'active') return { link: null, problem: 'fileUnavailable' };
    if (state.scanStatus === 'blocked') return { link: null, problem: 'fileBlocked' };
    return { link: linkOf(wanted, state), problem: null };
  }

  /**
   * Store a new version of a quotation's paper and link it: while bidding is open, and while the
   * offers are compared for a file found infected alone. The version is stored first, from the
   * latest of its group, then linked in one transaction whose touch-write asks for the RFQ in the
   * very status it was judged in, so a close that lands between the two makes it miss. The version
   * then stays in Files as history, and a later replacement starts from it.
   */
  async replace(
    ctx: AuthContext,
    id: string,
    quotationId: string,
    input: { version: number },
    binary: UploadedBinary,
  ): Promise<AdministrationQuotationDoc> {
    const judged = await this.replaceable(ctx, id, quotationId, input);
    await repository.ensureCollection();
    await quotations.ready();
    const stored = await storedOrJudgedAgain(
      () => fileService.replace(ctx, judged.latestFileId, binary),
      () => this.replaceable(ctx, id, quotationId, input),
    );

    await runAdministrationHook('quotation.replaceFile.beforeWrite');
    const after = await unitOfWork(async (session) => {
      const touched = await repository.touch(id, [judged.rfq.status], judged.scope, session);
      if (!touched) return null;
      const link = linkOf(String(stored._id), stored);
      return quotations.linkFile(judged.quotation, link, ctx.userId, session);
    });
    if (after === null) {
      // The RFQ moved on: judged again as it stands, in the same order, else the caller reloads.
      await this.replaceable(ctx, id, quotationId, input);
      throw new StaleDocumentError();
    }
    await auditQuotationEdited(judged.quotation, after);
    return after;
  }

  /**
   * One quotation's file, to whoever may open its RFQ. It is read through `readEntityOwnedBuffer`,
   * which refuses a file still being scanned (422 `FILE_SCAN_PENDING`) or found infected (422
   * `FILE_BLOCKED`) and asks the authorizer again. One archived since is a 404, as the record names
   * it unavailable.
   */
  async read(ctx: AuthContext, id: string, quotationId: string): Promise<QuotationFileContent> {
    const rfq = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    const { quotationFile } = await quotations.inRfq(String(rfq._id), quotationId);
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(
      ctx,
      String(quotationFile.fileId),
    );
    if (doc.status !== 'active') throw new NotFoundError('this quotation’s file is not available');
    return { buffer, mime: doc.mime, fileName: quotationFile.fileName };
  }

  /**
   * The scan state of each quotation's file, by file id, never stored: null for one archived or
   * deleted. For a caller already let through to the RFQ (P3 plan §1.4 item 18).
   */
  async scanStates(
    listed: readonly AdministrationQuotationDoc[],
  ): Promise<ReadonlyMap<string, ScanStatus | null>> {
    const ids = listed.map((quotation) => String(quotation.quotationFile.fileId));
    const states = await fileService.statesOf(ids);
    return new Map(ids.map((fileId) => [fileId, shownScan(states.get(fileId))]));
  }

  /**
   * The quotation whose file may be replaced now, and the version a new one follows: the group's
   * latest, which is not the linked one after a replacement that missed or one made through the
   * platform. Files gives no new version to a group whose latest is archived or deleted, so that is
   * refused as the linked one's absence is.
   */
  private async replaceable(
    ctx: AuthContext,
    id: string,
    quotationId: string,
    input: { version: number },
  ): Promise<RfqTarget & { quotation: AdministrationQuotationDoc; latestFileId: string }> {
    const target = await quotationToChange(ctx, id, quotationId, input, RFQ_QUOTATION_WITHDRAWABLE);
    const fileId = String(target.quotation.quotationFile.fileId);
    const state = (await fileService.statesOf([fileId])).get(fileId);
    const problem = fileReplaceProblem(target.rfq.status, shownScan(state));
    if (problem !== null) throw fileReplaceRefusal(problem);
    if (state?.isLatest !== false) return { ...target, latestFileId: fileId };
    const versions = await fileService.listVersions(fileId, undefined, ctx);
    const latest = versions.find((version) => version.isLatest);
    if (latest?.status !== 'active') throw fileReplaceRefusal('fileUnavailable');
    return { ...target, latestFileId: String(latest._id) };
  }

  /**
   * The upload, as a literal entity pair (design §11.1). A category no longer found — removed by an
   * operator since it was cached — is ensured again, once.
   */
  private async store(ctx: AuthContext, rfqId: string, binary: UploadedBinary): Promise<FileDoc> {
    const attempt = async (categoryId: string): Promise<FileDoc> =>
      fileService.upload(
        ctx,
        {
          moduleId: 'administration',
          entityType: 'rfq',
          entityId: rfqId,
          categoryId,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
    try {
      return await attempt(await resolveCategoryId());
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      cachedCategoryId = null;
      return attempt(await resolveCategoryId());
    }
  }
}

export const administrationRfqFiles = new AdministrationRfqFiles();
