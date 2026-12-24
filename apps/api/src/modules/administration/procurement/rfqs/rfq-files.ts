// The files of an RFQ (P3 plan §4.3, §8.1; design §11.3–§11.5; ADR-023) — «ملفات عروض الأسعار»: the
// paper each supplier answered with, and the award sheet once it is signed (P3.6). Files owns the
// bytes, filed under the RFQ; the quotation owns the link of the first and the RFQ of the second.
// The purchase request's files are the pattern, and four pieces live here:
//
//   * the CATEGORY of a quotation — PDF and images, kept for ever, 20 MB — so intake refuses what
//     the record cannot preview before a byte is stored. Ensured by the seed, its id cached, and
//     ensured again when it is no longer found (design §11.1). The signed papers' is every
//     document's, in `shared/signed-papers.ts`;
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
//   * the FILES themselves: upload one, replace a quotation's with a new version, and read the bytes
//     through `readEntityOwnedBuffer`, which keeps the scan gate; and what the signed award sheet
//     takes from the RFQ. Opening a file writes no audit row (P3Q-6).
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
  RFQ_TAKES_SIGNED_COPY,
  type AdministrationQuotationFileProblem,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqGuardSet,
  type CreateFileCategory,
  type ScanStatus,
} from '@ecms/contracts';
import {
  fileService,
  type FileDoc,
  type FileEntityAuthorizer,
  type FileState,
  type UploadedBinary,
} from '../../../../platform/files';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { ForbiddenError, NotFoundError, StaleDocumentError } from '../../../../shared/errors';
import {
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { linkOf, type AdministrationFileLinkSub } from '../../shared/file-link';
import {
  ensureCategory,
  latestActive,
  linkedContent,
  resolveCategoryId,
  shownScan,
  storeIn,
  storedOrJudgedAgain,
  type LinkedFileContent,
} from '../../shared/file-store';
import { assertCurrentVersion } from '../../shared/master-data';
import { SignedPapers } from '../../shared/signed-papers';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  administrationQuotationService as quotations,
  auditQuotationEdited,
  fileReplaceProblem,
  fileReplaceRefusal,
  quotationInvalidTransition,
  type AdministrationQuotationDoc,
} from '../quotations/index';
import { auditRfqSignedCopy } from './rfq-audit';
import { invalidTransition } from './rfq-rules';
import { type AdministrationRfqDoc } from './rfq.model';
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

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureQuotationsCategory = async (): Promise<string> =>
  ensureCategory(QUOTATIONS_CATEGORY);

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

/** The upload, as a literal entity pair (design §11.1). */
const uploadUnder = (
  ctx: AuthContext,
  rfqId: string,
  categoryId: string,
  binary: UploadedBinary,
): Promise<FileDoc> =>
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

/**
 * The award sheet once it is signed (P3.6), on an awarded RFQ alone: the module's one flow of a
 * signed paper (`shared/signed-papers.ts`), judged, written and audited as an RFQ is.
 */
const awardSheet = new SignedPapers<AdministrationRfqDoc>({
  readKey: VIEW,
  none: 'this RFQ has no signed copy',
  linked: (rfq) => rfq.awardSignedCopy,
  judge: async (ctx, id, { version }) => {
    const { rfq, scope } = await rfqUnder(ctx, AWARD, id);
    if (!RFQ_TAKES_SIGNED_COPY[rfq.status]) throw invalidTransition(rfq.status);
    assertCurrentVersion(rfq, version);
    return { doc: rfq, scope };
  },
  ready: () => repository.ensureCollection(),
  upload: (ctx, rfq, categoryId, binary) => uploadUnder(ctx, String(rfq._id), categoryId, binary),
  write: async ({ doc: rfq, scope }, link, by) => {
    const read = { version: rfq.__v, from: RFQ_TAKES_SIGNED_COPY };
    await runAdministrationHook('rfq.signedCopy.beforeWrite');
    return repository.linkSignedCopy(String(rfq._id), read, link, by, scope);
  },
  audit: auditRfqSignedCopy,
});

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
      () =>
        storeIn(QUOTATIONS_CATEGORY, (categoryId) =>
          uploadUnder(ctx, String(rfq._id), categoryId, binary),
        ),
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
    | { link: AdministrationFileLinkSub; problem: null }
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
  async read(ctx: AuthContext, id: string, quotationId: string): Promise<LinkedFileContent> {
    const rfq = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    const { quotationFile } = await quotations.inRfq(String(rfq._id), quotationId);
    return linkedContent(ctx, quotationFile);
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

  async fileSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
    binary: UploadedBinary,
  ): Promise<AdministrationRfqDoc> {
    return awardSheet.file(ctx, id, input, binary);
  }

  async withdrawSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
  ): Promise<AdministrationRfqDoc> {
    return awardSheet.withdraw(ctx, id, input);
  }

  /** Its bytes, to whoever may open the RFQ, read as a quotation's file is. */
  async readSignedCopy(ctx: AuthContext, id: string): Promise<LinkedFileContent> {
    const rfq = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    return awardSheet.content(ctx, rfq);
  }

  /** Its scan state as the record shows it; null also where there is none. */
  async signedCopyScan(rfq: AdministrationRfqDoc): Promise<ScanStatus | null> {
    return awardSheet.scan(rfq);
  }
}

export const administrationRfqFiles = new AdministrationRfqFiles();
