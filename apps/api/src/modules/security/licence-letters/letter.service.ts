// Generating the packet's letters (SEC-2a, security-module-design §4).
//
// Four facts per person, every one of them READ through the platform directory and none of them
// stored by this module: the name, the address and the seat come from `DirectoryEmployee`, the
// national ID from `DirectoryIdentityFacts`, and the seat's NAME from the organization catalogue.
// That is the whole reason this slice could be built before the licence entity — nothing new is
// collected to produce a letter (delivery plan §3).
//
// THREE RULES THIS SERVICE ENFORCES, and the order matters because each one is cheaper than the
// next:
//
//   1. EVERY NAMED PERSON MUST BE REACHABLE BY THE CALLER'S SCOPE. A letter prints fourteen
//      unmasked digits per row, so a branch-scoped clerk who could name somebody from another
//      branch would have found a way to read a national ID the register would have masked. Checked
//      for every row before anything is read or written, and a refusal is audited like every other
//      403 (API Standards).
//   2. A PERSON WHO HAS LEFT IS NOT LICENSED. Asking a police station to licence somebody who no
//      longer works here is not a validation slip, it is a request that should not be made — 422,
//      naming them.
//   3. AN UNKNOWN ID IS A 400. It names nobody; there is no business rule to break.
//
// WHAT IS NOT ENFORCED: a missing address or a missing national ID does NOT stop the letter. The
// clerk is assembling a packet for a station that is waiting for it, and a dotted line on one row
// is something they can see and fix; a refusal would leave them with nothing and no list of what
// to fix. The response names every gap instead (`incomplete`), and the register keeps the letter
// as it was printed.
import { Types } from 'mongoose';
import {
  SECURITY_LICENCE_DOCUMENTS_FILE_CATEGORY,
  isSinglePersonLetter,
  type CreateFileCategory,
  type GenerateSecurityLicenceLetter,
  type ListSecurityLicenceLettersQuery,
  type Paginated,
  type SecurityLicenceLetterDto,
  type SecurityLicenceLetterFact,
  type SecurityLicenceLetterRowDto,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployees,
  getDirectoryIdentityFactsBatch,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { fileCategoryService, fileService } from '../../../platform/files';
import { publishAuditedChange } from '../../../platform/realtime';
import { jobTitleRepository } from '../../../platform/organization';
import { pdfDriverEnabled, renderPdfFromHtml } from '../../../platform/pdf';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { securityProfessionalLicenceService } from '../professional-licences';
import { mayActForBranch } from '../shared/branch-scope';
import { LICENCE_LETTER_PAPERS, renderLicenceLetterHtml } from './letter-papers';
import { type SecurityLicenceLetterDoc, type SecurityLicenceLetterRow } from './letter.model';
import { securityLicenceLetterRepository } from './letter.repository';

export const LICENCE_LETTER_VIEW = 'securityLicenceLetter.view';
export const LICENCE_LETTER_GENERATE = 'securityLicenceLetter.generate';

const entityRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'licenceLetter',
  entityId: id,
});

/**
 * The packet's Files category, ensured once per process as contracts ensure theirs.
 *
 * `retentionDays: null` — a filed letter is the record of a request made to a police station, and
 * it is not this slice's business to decide when that stops mattering. The relatives form is the
 * one with a retention answer (§9 Q7), and it is SEC-2b's.
 */
const LETTERS_CATEGORY: CreateFileCategory = {
  key: SECURITY_LICENCE_DOCUMENTS_FILE_CATEGORY,
  name: { ar: 'مستندات تراخيص مزاولة المهنة', en: 'Professional licence documents' },
  allowedMimeTypes: ['application/pdf'],
  maxSizeMb: 20,
  retentionDays: null,
};

let cachedCategoryId: string | null = null;
const resolveCategoryId = async (): Promise<string> => {
  if (cachedCategoryId === null) {
    cachedCategoryId = String((await fileCategoryService.ensure(LETTERS_CATEGORY))._id);
  }
  return cachedCategoryId;
};

const rowDto = (row: SecurityLicenceLetterRow): SecurityLicenceLetterRowDto => ({
  seq: row.seq,
  employeeId: String(row.employeeId),
  code: row.code,
  fullNameAr: row.fullNameAr,
  nationalId: row.nationalId,
  address: row.address,
  jobTitleAr: row.jobTitleAr,
});

/** Which of a row's printed facts are missing — what the clerk is told to go and fix. */
const missingOf = (row: SecurityLicenceLetterRow): SecurityLicenceLetterFact[] => {
  const gaps: SecurityLicenceLetterFact[] = [];
  if (row.nationalId === null || row.nationalId.trim() === '') gaps.push('nationalId');
  if (row.address === null || row.address.trim() === '') gaps.push('address');
  if (row.jobTitleAr === null || row.jobTitleAr.trim() === '') gaps.push('jobTitleAr');
  return gaps;
};

/**
 * The letter's page, rendered from the frozen rows and dated by the letter itself.
 *
 * `doc.createdAt`, never `new Date()`: the company's two letters print their own date, and a
 * reprint of a letter filed last month is that letter, not a new one issued today.
 */
const pageOf = (doc: SecurityLicenceLetterDoc): string =>
  renderLicenceLetterHtml(doc.kind, doc.rows.map(rowDto), doc.createdAt);

export const toLetterDto = (doc: SecurityLicenceLetterDoc): SecurityLicenceLetterDto => ({
  id: String(doc._id),
  kind: doc.kind,
  rows: doc.rows.map(rowDto),
  fileId: doc.fileId === null ? null : String(doc.fileId),
  incomplete: doc.rows
    .map((row) => ({ employeeId: String(row.employeeId), missing: missingOf(row) }))
    .filter((entry) => entry.missing.length > 0),
  generatedAt: doc.createdAt.toISOString(),
  generatedBy: doc.createdBy === null ? null : String(doc.createdBy),
  version: doc.__v,
});

class SecurityLicenceLetterService {
  /**
   * Generate one letter.
   *
   * The ROWS ARE IN THE CALLER'S ORDER. «م» on the owner's sheet is the order the clerk listed
   * them in, not an order we invent — sorting by code would renumber a letter the clerk had
   * already read through.
   */
  async generate(
    input: GenerateSecurityLicenceLetter,
    ctx: AuthContext,
  ): Promise<SecurityLicenceLetterDoc> {
    const employees = await getDirectoryEmployees(input.employeeIds);

    // 3 — unknown ids first: they name nobody, so there is nothing to judge about them.
    const unknown = input.employeeIds.filter((id) => !employees.has(id));
    if (unknown.length > 0) {
      throw new ValidationError(
        unknown.map((id) => ({
          field: 'body.employeeIds',
          code: 'UNKNOWN',
          message: `employee ${id} not found`,
        })),
      );
    }

    // 1 — the scope, for EVERY row, before a single fact is read. The service header says why.
    // The route's own refusal is audited by `authorize`; this one is the same shape as the weapon
    // register's and is reported the same way.
    for (const id of input.employeeIds) {
      const employee = employees.get(id) as DirectoryEmployee;
      if (!mayActForBranch(ctx, LICENCE_LETTER_GENERATE, employee.branchId)) {
        throw new ForbiddenError(
          `${LICENCE_LETTER_GENERATE} does not reach employee ${employee.code}`,
        );
      }
    }

    // 2 — and nobody who has left.
    const exited = input.employeeIds
      .map((id) => employees.get(id) as DirectoryEmployee)
      .filter((employee) => employee.status === 'exited');
    if (exited.length > 0) {
      throw new BusinessRuleError(
        `employees ${exited.map((e) => e.code).join(', ')} have left the company`,
      );
    }

    const facts = await getDirectoryIdentityFactsBatch(input.employeeIds);
    // The seats' names, once for the whole letter rather than once per row.
    const jobTitleIds = [
      ...new Set(
        input.employeeIds
          .map((id) => (employees.get(id) as DirectoryEmployee).jobTitleId ?? null)
          .filter((id): id is string => id !== null),
      ),
    ];
    const jobNames = new Map(
      (await jobTitleRepository.findByIdsSystem(jobTitleIds)).map((title) => [
        String(title._id),
        title.name.ar,
      ]),
    );

    const rows: SecurityLicenceLetterRow[] = input.employeeIds.map((id, index) => {
      const employee = employees.get(id) as DirectoryEmployee;
      const seat = employee.jobTitleId ?? null;
      return {
        seq: index + 1,
        employeeId: new Types.ObjectId(id),
        code: employee.code,
        fullNameAr: employee.fullNameAr,
        nationalId: facts.get(id)?.nationalId ?? null,
        address: employee.address,
        jobTitleAr: seat === null ? null : (jobNames.get(seat) ?? null),
      };
    });

    const first = employees.get(input.employeeIds[0] as string) as DirectoryEmployee;
    const doc = await securityLicenceLetterRepository.create(
      {
        kind: input.kind,
        rows,
        employeeIds: rows.map((row) => row.employeeId),
        fileId: null,
        branchId: first.branchId === null ? null : new Types.ObjectId(first.branchId),
      },
      { by: ctx.userId },
    );

    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'licenceLetterGenerated',
      // The CODES, never the national IDs: an audit trail is read by more people than the letter
      // is, and it must not become the unmasked column nobody granted.
      changes: [
        { field: 'kind', old: null, new: input.kind },
        { field: 'employees', old: null, new: rows.map((row) => row.code).join(', ') },
      ],
    });

    // The log is a page somebody may be watching, so it is told. WITH the branch as well as
    // without: an audit row announces itself to the organization-wide room only, and a
    // branch-scoped reader sits in their branch's room — the same two-signal shape the weapon
    // register takes (`signalLicence`).
    publishAuditedChange({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      at: new Date().toISOString(),
      ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
    });

    // The PDF, in the same request rather than a queued job: a clerk pressed «توليد» and is
    // waiting to carry the paper to a station, and one letter is a page. With no driver (dev, CI,
    // a deployment without chromium) the row is complete without a file and the print view is the
    // export path, exactly as a contract's is.
    await this.attachPdf(doc, ctx);

    // THE PACKET ASSEMBLES ITSELF (SEC-2). Each person this letter names gets it filed against
    // their live licence cycle, so a clerk who picks nine guards and presses «تحرير» finds the
    // paper on all nine files without linking anything by hand. Somebody with no live cycle is
    // skipped: a letter can be produced for anybody, and a cycle is not opened as a side effect
    // of printing.
    //
    // AFTER the PDF, not before: `attachPdf` is what learns the file's id, and a link filed
    // before it would carry a null forever — the letter row would have its PDF and the packet
    // would not.
    await Promise.all(
      rows.map((row) =>
        securityProfessionalLicenceService.attachLetter(String(row.employeeId), {
          id: String(doc._id),
          kind: input.kind,
          fileId: doc.fileId === null ? null : String(doc.fileId),
        }),
      ),
    );

    return (await securityLicenceLetterRepository.getById(
      String(doc._id),
      scopeSelector(ctx, LICENCE_LETTER_VIEW),
    )) as SecurityLicenceLetterDoc;
  }

  /** Renders and stores the PDF. A failure here never loses the letter — the row is already written. */
  private async attachPdf(doc: SecurityLicenceLetterDoc, ctx: AuthContext): Promise<void> {
    try {
      const pdf = await renderPdfFromHtml(pageOf(doc));
      if (pdf === null) {
        if (pdfDriverEnabled())
          logger.warn({ letterId: String(doc._id) }, 'pdf driver returned null');
        return;
      }
      const label = `${LICENCE_LETTER_PAPERS[doc.kind].fileLabel} - ${doc.rows[0]?.code ?? ''}`;
      const file = await fileService.upload(
        ctx,
        {
          moduleId: 'security',
          entityType: 'licenceLetter',
          entityId: String(doc._id),
          categoryId: await resolveCategoryId(),
          displayName: `${label}.pdf`,
          visibility: 'private',
          tags: [],
        },
        {
          originalName: `${label}.pdf`,
          mime: 'application/pdf',
          size: pdf.length,
          buffer: pdf,
        },
      );
      await securityLicenceLetterRepository.setFileId(String(doc._id), file._id as Types.ObjectId);
      doc.fileId = file._id as Types.ObjectId;
    } catch (error) {
      // The letter stands; only its PDF is missing, and the print view still serves it.
      logger.error({ err: error, letterId: String(doc._id) }, 'licence letter pdf failed');
    }
  }

  async list(
    query: ListSecurityLicenceLettersQuery,
    ctx: AuthContext,
  ): Promise<Paginated<SecurityLicenceLetterDoc>> {
    return securityLicenceLetterRepository.listPage(query, scopeSelector(ctx, LICENCE_LETTER_VIEW));
  }

  async get(id: string, ctx: AuthContext): Promise<SecurityLicenceLetterDoc> {
    return securityLicenceLetterRepository.getById(id, scopeSelector(ctx, LICENCE_LETTER_VIEW));
  }

  /** The print view — the letter as it was filed, which is the export path with no PDF driver. */
  async printHtml(id: string, ctx: AuthContext): Promise<string> {
    return pageOf(await this.get(id, ctx));
  }
}

export const securityLicenceLetterService = new SecurityLicenceLetterService();

/** Exported for the spec: the single-person rule the contract enforces at the edge. */
export const singlePersonOnly = isSinglePersonLetter;
