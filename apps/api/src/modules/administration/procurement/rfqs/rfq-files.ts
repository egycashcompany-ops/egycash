// The files of an RFQ (P3 plan §4.3, §8.1; design §11.3–§11.5; ADR-023) — «ملفات عروض الأسعار»: the
// paper each supplier answered with, and the award sheet once it is signed (P3.6). Files owns the
// bytes, filed under the RFQ; the quotation owns the link of the first and the RFQ of the second.
// The purchase request's files are the pattern, and four pieces live here:
//
//   * the CATEGORIES — PDF and images, kept for ever, 20 MB for a quotation and 10 MB for a signed
//     paper — so intake refuses what the record cannot preview before a byte is stored. Ensured by
//     the seed, their ids cached, and a cached id dropped when its category is no longer found
//     (design §11.1);
//   * the AUTHORIZER (ADR-023), so the platform's own file paths ask the RFQ's keys. A read is the
//     record's own, `.view`; a write asks `.edit` over the RFQ's branch while the RFQ is `issued` or
//     `evaluating`, and `.award` over it once it is `awarded`. It is given the RFQ and never the
//     file, so it cannot tell a healthy file from a blocked one, nor a quotation's from the signed
//     copy. Someone who holds the key AND the platform's own file keys can therefore change a healthy
//     quotation file through `/platform/files`, while the offers are compared and after the award:
//     accepted (P3 plan §1.4 item 15), since no bundle of the module holds those keys, Files audits
//     the act and an award does not move. This file's own routes refuse it;
//   * the CHECK of the file a recording names. Its state is read in the system's name (`statesOf`),
//     and a lookup that fails fails the request: an offer is never dropped for a slow moment;
//   * the FILES themselves: upload one, replace a quotation's with a new version, file the signed
//     copy and withdraw it, and read the bytes through `readEntityOwnedBuffer`, which keeps the scan
//     gate. Opening a file writes no audit row (P3Q-6).
//
// The two loads of a quotation's act stand here too, since the service calls this file and not the
// other way round.
import {
  ADMINISTRATION_QUOTATIONS_FILE_CATEGORY,
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  QUOTATION_EDITABLE,
  RFQ_QUOTATION_WITHDRAWABLE,
  RFQ_TAKES_QUOTATIONS,
  RFQ_TAKES_SIGNED_COPY,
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
import { auditRfqSignedCopy } from './rfq-audit';
import { invalidTransition } from './rfq-rules';
import { type AdministrationRfqDoc, type AdministrationRfqFileLinkSub } from './rfq.model';
import { administrationRfqRepository as repository } from './rfq.repository';

const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';
const AWARD = 'administrationRfq.award';

// ── The categories ────────────────────────────────────────────────────────────

const QUOTATIONS_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_QUOTATIONS_FILE_CATEGORY,
  name: { ar: 'عروض أسعار الموردين', en: 'Supplier quotations' },
  allowedMimeTypes: [...ADMINISTRATION_QUOTATION_FILE_MIMES],
  maxSizeMb: ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  // OD-77 A: kept for ever. Rules are fixed when first ensured; a later period is an operator's
  // `PATCH /platform/file-categories/:id`, never a seed change (design §11.1).
  retentionDays: null,
};

/** The module's papers once signed, one category for them all (design §11.2): the award sheet first. */
const SIGNED_PAPERS_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY,
  name: { ar: 'المستندات الموقعة', en: 'Signed papers' },
  allowedMimeTypes: [...ADMINISTRATION_SIGNED_PAPER_MIMES],
  maxSizeMb: ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  retentionDays: null,
};

/** Each category's id, by its key. */
const cachedCategoryIds = new Map<string, string>();

const ensureCategory = async (category: CreateFileCategory): Promise<string> => {
  const id = String((await fileCategoryService.ensure(category))._id);
  cachedCategoryIds.set(category.key, id);
  return id;
};

/** Boot-time and idempotent, so each category exists before the first upload asks for it. */
export const ensureQuotationsCategory = async (): Promise<string> =>
  ensureCategory(QUOTATIONS_CATEGORY);
export const ensureSignedPapersCategory = async (): Promise<string> =>
  ensureCategory(SIGNED_PAPERS_CATEGORY);

/** The category id an upload writes into, ensured and cached on first use. */
const resolveCategoryId = async (category: CreateFileCategory): Promise<string> =>
  cachedCategoryIds.get(category.key) ?? ensureCategory(category);

// ── Who reaches an RFQ's files (ADR-023; design §11.3) ──────────────────────

/** Whether `key` writes this RFQ's files, held over its branch while the RFQ is in one of `from`. */
const writesFiles = async (
  ctx: AuthContext,
  id: string,
  key: string,
  from: AdministrationRfqGuardSet,
): Promise<boolean> => {
  const rfq = await repository.findById(id, scopeSelector(ctx, key));
  return rfq !== null && keyReachesBranch(ctx, key, String(rfq.branchId)) && from[rfq.status];
};

/**
 * May this caller reach an RFQ's files? It does not opt into the separate delete intent, so a
 * removal through the platform is asked as a write and meets the write rule. An RFQ the caller
 * cannot find denies rather than throws: they learn nothing.
 */
export const rfqFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'rfq',
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    if (intent !== 'write') {
      return (await repository.findById(entityId, scopeSelector(ctx, VIEW))) !== null;
    }
    return (
      (await writesFiles(ctx, entityId, EDIT, RFQ_QUOTATION_WITHDRAWABLE)) ||
      (await writesFiles(ctx, entityId, AWARD, RFQ_TAKES_SIGNED_COPY))
    );
  },
};

// ── What an act on a quotation loads (P3 plan §4.2, steps 2 to 5) ───────────

/** The RFQ an act lands on, and the scope that found it: the filter of its touch-write. */
interface RfqTarget {
  rfq: AdministrationRfqDoc;
  scope: ScopeSelector;
}

/** The RFQ under `key`: 404 where that key's scope finds none, 403 where it only reads there. */
const rfqUnder = async (ctx: AuthContext, key: string, id: string): Promise<RfqTarget> => {
  const scope = scopeSelector(ctx, key);
  const rfq = await repository.findById(id, scope);
  if (rfq === null) throw new NotFoundError('RFQ not found');
  if (!keyReachesBranch(ctx, key, String(rfq.branchId))) {
    throw new ForbiddenError(`${key} does not reach this RFQ's branch`);
  }
  return { rfq, scope };
};

/** The RFQ a file is uploaded to or a quotation recorded on, while it takes one: else 422. */
export const rfqTakingQuotations = async (ctx: AuthContext, id: string): Promise<RfqTarget> => {
  const target = await rfqUnder(ctx, EDIT, id);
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
  const { rfq, scope } = await rfqUnder(ctx, EDIT, id);
  const quotation = await quotations.inRfq(String(rfq._id), quotationId);
  if (!from[rfq.status]) throw invalidTransition(rfq.status);
  if (!QUOTATION_EDITABLE[quotation.status]) throw quotationInvalidTransition(quotation.status);
  assertCurrentVersion(quotation, version);
  return { rfq, scope, quotation };
};

// ── The files ───────────────────────────────────────────────────────────────

/** A file as its document links it, its facts Files' own. */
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

const noSignedCopy = (): NotFoundError => new NotFoundError('this RFQ has no signed copy');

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

/** The latest version of `fileId`'s group, or null when it is gone, archived or never there. */
const latestActive = async (ctx: AuthContext, fileId: string): Promise<string | null> => {
  const versions = await fileService.listVersions(fileId, undefined, ctx);
  const latest = versions.find((version) => version.isLatest);
  return latest?.status === 'active' ? String(latest._id) : null;
};

/**
 * The context a signed copy's versions are listed with, once `.award` has let the caller through.
 * Files asks the RFQ's read key for that list, which whoever files the copy need not hold (P3 plan
 * §4.2, step 10), so the one read is made with it added, whatever branch the top bar names, as the
 * policy adds `setting.edit` to its write of the signatories. It answers an id that goes to nobody,
 * and the new version asks for the write in the caller's own name.
 */
const asReader = (ctx: AuthContext): AuthContext => ({
  ...ctx,
  activeBranchId: null,
  permissions: { ...ctx.permissions, [VIEW]: 'organization' },
});

/** The bytes and the name a file's read sends. */
export interface RfqFileContent {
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
      () => this.store(ctx, String(rfq._id), QUOTATIONS_CATEGORY, binary),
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
    const categoryId = await resolveCategoryId(QUOTATIONS_CATEGORY);
    if (!itsOwn || state.categoryId !== categoryId || !state.isLatest) {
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
   * `FILE_BLOCKED`) and asks the authorizer again.
   */
  async read(ctx: AuthContext, id: string, quotationId: string): Promise<RfqFileContent> {
    const rfq = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    const { quotationFile } = await quotations.inRfq(String(rfq._id), quotationId);
    return this.content(ctx, quotationFile);
  }

  /**
   * The state of each quotation's file, by file id, never stored: one archived is there with its
   * scan's result, one deleted is missing. For a caller already let through to the RFQ (P3 plan
   * §1.4 item 18).
   */
  async states(
    listed: readonly AdministrationQuotationDoc[],
  ): Promise<ReadonlyMap<string, FileState>> {
    return fileService.statesOf(listed.map(({ quotationFile }) => String(quotationFile.fileId)));
  }

  /** The same as the record shows them: the scan state, null for one archived or deleted. */
  async scanStates(
    listed: readonly AdministrationQuotationDoc[],
  ): Promise<ReadonlyMap<string, ScanStatus | null>> {
    const states = await this.states(listed);
    const ids = listed.map(({ quotationFile }) => String(quotationFile.fileId));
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
    const latestFileId = await latestActive(ctx, fileId);
    if (latestFileId === null) throw fileReplaceRefusal('fileUnavailable');
    return { ...target, latestFileId };
  }

  // ── The signed award sheet (P3.6) ─────────────────────────────────────────

  /**
   * File the award sheet once it is signed, on an awarded RFQ alone. The first is a file of its own;
   * a later one is a new version of it, from the latest of its group. A file archived or deleted
   * since takes no version, and the slot then takes a file of its own again (design §11.4). Whatever
   * the RFQ can refuse is refused before a byte is stored. A link that misses leaves the RFQ as it
   * was: a file of its own is withdrawn, and a new version stays in Files as history.
   */
  async fileSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
    binary: UploadedBinary,
  ): Promise<AdministrationRfqDoc> {
    const judge = () => this.awaitingSignedCopy(ctx, id, input);
    const target = await judge();
    const linked = target.rfq.awardSignedCopy;
    const latestFileId = linked === null ? null : await this.takesVersion(ctx, linked);
    await repository.ensureCollection();
    const stored = await storedOrJudgedAgain(
      () =>
        latestFileId === null
          ? this.store(ctx, String(target.rfq._id), SIGNED_PAPERS_CATEGORY, binary)
          : fileService.replace(ctx, latestFileId, binary),
      judge,
    );
    const fileId = String(stored._id);
    let after: AdministrationRfqDoc;
    try {
      after = await this.linkSignedCopy(ctx, target, linkOf(fileId, stored));
    } catch (error) {
      // The link's error is the answer, not the withdrawal's.
      if (latestFileId === null) await fileService.softDelete(ctx, fileId).catch(() => undefined);
      throw error;
    }
    await auditRfqSignedCopy(target.rfq, after);
    return after;
  }

  /** Withdraw it: unlinked first, so the RFQ never names a file that is gone, then deleted. */
  async withdrawSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
  ): Promise<AdministrationRfqDoc> {
    const target = await this.awaitingSignedCopy(ctx, id, input);
    const linked = target.rfq.awardSignedCopy;
    if (linked === null) throw noSignedCopy();
    await repository.ensureCollection();
    const after = await this.linkSignedCopy(ctx, target, null);
    // The withdrawal has landed: a file that stays behind is one no record names.
    await fileService.softDelete(ctx, String(linked.fileId)).catch(() => undefined);
    await auditRfqSignedCopy(target.rfq, after);
    return after;
  }

  /** Its bytes, to whoever may open the RFQ, read as a quotation's file is. */
  async readSignedCopy(ctx: AuthContext, id: string): Promise<RfqFileContent> {
    const rfq = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    if (rfq.awardSignedCopy === null) throw noSignedCopy();
    return this.content(ctx, rfq.awardSignedCopy);
  }

  /** Its scan state as the record shows it; null also where there is none. */
  async signedCopyScan(rfq: AdministrationRfqDoc): Promise<ScanStatus | null> {
    if (rfq.awardSignedCopy === null) return null;
    const fileId = String(rfq.awardSignedCopy.fileId);
    return shownScan((await fileService.statesOf([fileId])).get(fileId));
  }

  /** The RFQ whose signed copy is filed or withdrawn, in the plan's order: 404, 403, 422, 409. */
  private async awaitingSignedCopy(
    ctx: AuthContext,
    id: string,
    { version }: { version: number },
  ): Promise<RfqTarget> {
    const target = await rfqUnder(ctx, AWARD, id);
    if (!RFQ_TAKES_SIGNED_COPY[target.rfq.status]) throw invalidTransition(target.rfq.status);
    assertCurrentVersion(target.rfq, version);
    return target;
  }

  /** The version a new signed copy follows, or null when the one filed can take none. */
  private async takesVersion(
    ctx: AuthContext,
    { fileId }: AdministrationRfqFileLinkSub,
  ): Promise<string | null> {
    const state = (await fileService.statesOf([String(fileId)])).get(String(fileId));
    if (state === undefined) return null;
    if (!state.isLatest) return latestActive(asReader(ctx), String(fileId));
    return state.status === 'active' ? String(fileId) : null;
  }

  /** The one write of the link; a miss is answered from the RFQ judged again. */
  private async linkSignedCopy(
    ctx: AuthContext,
    { rfq, scope }: RfqTarget,
    link: AdministrationRfqFileLinkSub | null,
  ): Promise<AdministrationRfqDoc> {
    const id = String(rfq._id);
    const read = { version: rfq.__v, from: RFQ_TAKES_SIGNED_COPY };
    await runAdministrationHook('rfq.signedCopy.beforeWrite');
    const after = await repository.linkSignedCopy(id, read, link, ctx.userId, scope);
    if (after === null) {
      await this.awaitingSignedCopy(ctx, id, read);
      throw new StaleDocumentError();
    }
    return after;
  }

  /** A linked file's bytes. One archived since is a 404, as the record names it unavailable. */
  private async content(
    ctx: AuthContext,
    link: AdministrationRfqFileLinkSub,
  ): Promise<RfqFileContent> {
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(link.fileId));
    if (doc.status !== 'active') throw new NotFoundError('this file is not available');
    return { buffer, mime: doc.mime, fileName: link.fileName };
  }

  /**
   * The upload, as a literal entity pair (design §11.1). A category no longer found — removed by an
   * operator since it was cached — is ensured again, once.
   */
  private async store(
    ctx: AuthContext,
    rfqId: string,
    category: CreateFileCategory,
    binary: UploadedBinary,
  ): Promise<FileDoc> {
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
      return await attempt(await resolveCategoryId(category));
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      return attempt(await ensureCategory(category));
    }
  }
}

export const administrationRfqFiles = new AdministrationRfqFiles();
