// A28 — «عقد جديد» for a CANDIDATE: print everything an accepted candidate signs, then hire.
//
// «هنستبدل زرار التعيين بزرار اسمو طباعه العقد و المستندات … و زرار جمبو علطول اللي هو التعيين …
// الزرار ميبقاش active الا لما يطبع اول». The candidate is not an employee yet, so the papers print
// from the employee the offer WOULD make (`employeeService.candidateFromOffer`): the offer's terms
// and the applicant's personal data, exactly as the hire will copy them.
//
//   · THE PAPERS are the job's: its contract template first, then the forms every job signs, then
//     the forms of this job only — the same published templates the employee's printed set uses.
//   · «تعديل» types a value in for this candidate (an address, a date…). It is kept here and used
//     by every paper that prints it; no template changes.
//   · THE EMPLOYEE CODE is typed by HR («كود الموظف»), the last one issued stated under its box. Left
//     empty, THE FIRST PRINT keeps the next one for the candidate; either way the bank letter carries
//     the code the hire will give. A candidate never hired leaves that number unused. A code changed
//     after a print asks for the papers to be printed again: the ones out carry the old code.
//   · THE HIRE is refused until the papers were printed. It makes the employee with the kept code,
//     then the contract — made and generated from the job's contract template with the term and
//     values the papers were printed with. Whatever stops the contract is returned as a note; the
//     hire stands.
//   · Everything the page changes is saved as it changes («يتعملو ريكورد»): a closed tab or an
//     expired session resumes where it stopped.
//   · MANY AT ONCE («طباعة لكل المحدد» on «جاهزون للتعيين»): the people ticked, each on a line of
//     their own with their own job's papers, chosen for that person alone; all in one document,
//     each print recorded as a single person's is.
import { Types } from 'mongoose';
import {
  copiesFor,
  employeeCodeBranchPrefix,
  employeeCodeSerial,
  isGrossPart,
  type CandidateBulkPersonDto,
  type CandidateCodeCheckDto,
  type CandidateDraftDto,
  type ContractOverride,
  type HireCandidate,
  type HireCandidateDto,
  type PaperCopies,
  type RenderCandidateBulk,
  type RenderCandidateBulkDto,
  type RenderCandidatePapers,
  type RenderCandidatePapersDto,
  type UpdateCandidateDraft,
} from '@ecms/contracts';
import { AppError, BusinessRuleError, ConflictError, ValidationError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { jobTitleService } from '../../../../platform/organization';
import { dateOnlyIso } from '../../shared/business-date';
import { employeeService } from '../../employee-management/employees';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { contractBrandingService } from '../branding';
import { contractTypeService } from '../contract-types';
import { contractTemplateService } from '../contract-templates';
import { printSettings } from '../contract-templates/contract-template.model';
import { renderHiringPackHtml, type HiringPackPart } from '../contracts/contract-render';
import { resolveContractVariables } from '../contracts/contract-variables';
import { hiringPackService, oneYearFrom } from '../contracts/hiring-pack.service';
import { letterheadFor } from '../contracts/letterhead';
import { choiceFor, isTickedForPerson, type JobPaper } from '../job-papers/job-papers.rules';
import { papersOfPerson } from '../job-papers/person-papers';
import { CONTRACT_VARIABLE_CATALOG, isCompanyFact, shownValueKeys } from '../shared/variable-catalog';
import { candidateDraftRepository } from './candidate-draft.repository';
import { type CandidateDraftDoc } from './candidate-draft.model';

/** Values the papers print that are never typed in for a candidate. */
const NOT_TYPED = new Set(['employee.employeeCode']);
/**
 * Typed in for a candidate? Not the employee code, never one of the company's facts (A29) — they are
 * «بيانات الشركة في أوراق التعيين», the same on every paper — and no part of the salary: only the
 * gross is typed, the rest is counted from it.
 */
const typedForCandidate = (key: string): boolean => !NOT_TYPED.has(key) && !isCompanyFact(key) && !isGrossPart(key);

/** What was typed in for the candidate, as the papers and the contract take it. */
const typedOf = (draft: CandidateDraftDoc): ContractOverride[] => draft.overrides.filter((o) => typedForCandidate(o.key));

const offerRef = (offerId: string) => ({ moduleId: 'hr', entityType: 'jobOffer', entityId: offerId });

/** One of the candidate's papers — their department's and job's (`job-papers.rules.ts`). */
type Paper = JobPaper;

/** Everything the page is drawn from: the draft, the would-be employee, the job's papers. */
interface Context {
  draft: CandidateDraftDoc;
  employee: EmployeeDoc;
  branch: { code: string; name: { ar: string; en: string } };
  offerCode: string | null;
  applicantName: string;
  hiredEmployeeId: string | null;
  papers: Paper[];
  allowsEndDate: boolean;
  /** The job the candidate is hired into, when it can be read. */
  jobTitle: { ar: string; en: string } | null;
}

const dateOf = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

// The papers of a candidate's department and job, and which start ticked, are read here by name too.
export { isTickedForJob, papersOfJob } from '../job-papers/job-papers.rules';

class CandidateDraftService {
  /** The page's context; with `create`, the draft is made on the first visit, from the offer. */
  private async context(ctx: AuthContext, offerId: string, scope: ScopeSelector, create: boolean): Promise<Context> {
    let draft = await candidateDraftRepository.findByOffer(offerId);
    const candidate = await employeeService.candidateFromOffer(offerId, scope, {
      employeeNumber: draft?.employeeNumber ?? null,
      hiredAt: draft === null ? new Date() : dateOf(draft.hiringDate),
    });
    const { employee } = candidate;
    const jobTitleId = String(employee.employment.jobTitleId);
    const job = await jobTitleService.getById(jobTitleId).catch(() => null);
    const papers = await papersOfPerson(await contractTemplateService.listPublished(), {
      departmentId: String(employee.employment.departmentId),
      jobTitleId,
      jobName: job?.name.ar ?? null,
    });
    const contract = papers.find((paper) => paper.group === 'contract');
    const allowsEndDate =
      contract?.template.contractTypeId == null
        ? false
        : (await contractTypeService.getById(String(contract.template.contractTypeId)).catch(() => null))
            ?.allowsEndDate ?? false;

    if (draft === null) {
      if (!create) throw new BusinessRuleError('the candidate\'s papers were never opened');
      const start = employee.employment.startDate;
      const startDate = dateOnlyIso(start);
      try {
        draft = await candidateDraftRepository.create(
          {
            offerId: new Types.ObjectId(offerId),
            added: [],
            removed: [],
            overrides: [],
            startDate,
            endDate: allowsEndDate ? dateOnlyIso(oneYearFrom(start)) : null,
            hiringDate: startDate,
            employeeNumber: null,
            printedAt: null,
            printedBy: null,
            printCount: 0,
            employeeId: null,
          },
          { by: ctx.userId },
        );
      } catch (error) {
        // Two tabs opening the same candidate at once: the other one's draft is this one's.
        const again = await candidateDraftRepository.findByOffer(offerId);
        if (again === null) throw error;
        draft = again;
      }
    }
    // The would-be employee is hired on the draft's hiring date.
    (employee as { hiredAt: Date }).hiredAt = dateOf(draft.hiringDate);
    return {
      draft,
      employee,
      branch: candidate.branch,
      offerCode: candidate.offerCode,
      applicantName: candidate.applicantName,
      hiredEmployeeId: candidate.hiredEmployeeId,
      papers,
      allowsEndDate,
      jobTitle: job === null ? null : { ar: job.name.ar, en: job.name.en },
    };
  }

  /** The values one set of placeholders prints for the candidate, typed-in values applied. */
  private async valuesFor(c: Context, placeholders: string[]) {
    return resolveContractVariables(placeholders, {
      employee: c.employee,
      code: '',
      startDate: c.draft.startDate,
      endDate: c.draft.endDate,
      language: 'ar',
      overrides: Object.fromEntries(typedOf(c.draft).map((o) => [o.key, o.value])),
      overriddenBy: null,
    });
  }

  private async toDto(c: Context): Promise<CandidateDraftDto> {
    const { draft } = c;
    const keys = shownValueKeys(c.papers.flatMap((paper) => paper.template.placeholders));
    const { values } = await this.valuesFor(c, keys);
    // The papers the job ticks, but for what HR ticked or unticked for this candidate.
    const choice = { added: draft.added, removed: draft.removed };
    return {
      id: String(draft._id),
      offerId: String(draft.offerId),
      offerCode: c.offerCode,
      applicantName: c.applicantName,
      jobTitle: c.jobTitle,
      startDate: draft.startDate,
      endDate: draft.endDate,
      hiringDate: draft.hiringDate,
      allowsEndDate: c.allowsEndDate,
      papers: c.papers.map(({ template, group, optional }) => ({
        key: template.key,
        name: template.name,
        kind: printSettings(template).kind,
        group,
        optional,
        placeholders: template.placeholders,
        selected: isTickedForPerson({ template, optional }, choice),
      })),
      // The company's facts print, but are not offered for typing: they are the company's.
      values: values.filter((v) => !isCompanyFact(v.key)).map((v) => {
        const entry = CONTRACT_VARIABLE_CATALOG.find((x) => x.key === v.key);
        return {
          key: v.key,
          label: entry?.label ?? { ar: v.key, en: v.key },
          value: v.value,
          overridden: v.source === 'override',
        };
      }),
      employeeCode: c.employee.code === '' ? null : c.employee.code,
      branch: c.branch,
      printedAt: draft.printedAt === null ? null : draft.printedAt.toISOString(),
      printCount: draft.printCount,
      employeeId:
        draft.employeeId !== null ? String(draft.employeeId) : c.hiredEmployeeId,
      updatedAt: draft.updatedAt.toISOString(),
      version: draft.__v,
    };
  }

  /** The candidate's page — opened, and its record made, on the first visit. */
  async open(ctx: AuthContext, offerId: string, scope: ScopeSelector): Promise<CandidateDraftDto> {
    return this.toDto(await this.context(ctx, offerId, scope, true));
  }

  /** Whether a code typed for this candidate is free — answered as it is typed; refuses nothing. */
  async checkCode(offerId: string, code: string, scope: ScopeSelector): Promise<CandidateCodeCheckDto> {
    // Reads the candidate first, so the answer is given only to somebody who may open their page.
    await employeeService.candidateFromOffer(offerId, scope, { employeeNumber: null, hiredAt: new Date() });
    return this.codeUse(offerId, code);
  }

  private async codeUse(offerId: string, code: string): Promise<CandidateCodeCheckDto> {
    const { takenBy } = await employeeService.checkCode(code);
    return {
      code,
      takenBy,
      keptForAnother: await candidateDraftRepository.isNumberKeptForAnother(offerId, employeeCodeSerial(code)),
    };
  }

  /** Refuse a code whose number an employee holds, or another candidate has kept. */
  private async assertCodeFree(offerId: string, code: string): Promise<void> {
    const use = await this.codeUse(offerId, code);
    if (use.takenBy !== null) {
      throw new ConflictError(`the employee number in ${code} is already held by ${use.takenBy}`);
    }
    if (use.keptForAnother) {
      throw new ConflictError(`the employee number in ${code} is kept for another candidate`);
    }
  }

  /** What a code typed for the candidate (or cleared) changes on their record. */
  private async codeChange(c: Context, code: string | null): Promise<Partial<CandidateDraftDoc>> {
    if (c.draft.employeeId !== null || c.hiredEmployeeId !== null) {
      throw new ConflictError('this candidate is already hired');
    }
    if (code !== null && employeeCodeBranchPrefix(code) !== c.branch.code) {
      throw new ValidationError([
        { field: 'body.employeeCode', code: 'INVALID', message: `the code must start with the branch's code ${c.branch.code}` },
      ]);
    }
    const employeeNumber = code === null ? null : code.slice(c.branch.code.length);
    if (employeeNumber === c.draft.employeeNumber) return {};
    if (code !== null) await this.assertCodeFree(String(c.draft.offerId), code);
    // The papers already printed carry the code that was there: the hire waits for a new print.
    return { employeeNumber, printedAt: null, printedBy: null };
  }

  /** The next employee number that no other candidate has kept for them. */
  private async nextFreeNumber(offerId: string): Promise<string> {
    for (;;) {
      const number = await employeeService.reserveEmployeeNumber();
      if (!(await candidateDraftRepository.isNumberKeptForAnother(offerId, Number(number)))) return number;
    }
  }

  /** Save what the page changed — the code, the papers chosen, the values typed in, the dates. */
  async update(
    ctx: AuthContext,
    offerId: string,
    input: UpdateCandidateDraft,
    scope: ScopeSelector,
  ): Promise<CandidateDraftDto> {
    const c = await this.context(ctx, offerId, scope, false);
    const set: Partial<CandidateDraftDoc> = {};
    // The page sends every paper ticked; what is kept is how that differs from the job's.
    if (input.selected !== undefined) Object.assign(set, choiceFor(c.papers, input.selected));
    if (input.overrides !== undefined) {
      // A blank value gives the record's own back; only what was typed is kept. The employee code
      // is never one of these: it has its own box, and the hire gives exactly that. Nor is a company
      // fact (A29).
      set.overrides = input.overrides.filter((o) => o.value.trim() !== '' && typedForCandidate(o.key));
    }
    if (input.startDate !== undefined) set.startDate = input.startDate;
    if (input.endDate !== undefined) set.endDate = c.allowsEndDate ? input.endDate : null;
    if (input.hiringDate !== undefined) set.hiringDate = input.hiringDate;
    if (input.employeeCode !== undefined) Object.assign(set, await this.codeChange(c, input.employeeCode));
    const end = set.endDate === undefined ? c.draft.endDate : set.endDate;
    const start = set.startDate ?? c.draft.startDate;
    if (end !== null && end < start) {
      throw new ValidationError([
        { field: 'body.endDate', code: 'INVALID', message: 'the contract cannot end before it starts' },
      ]);
    }
    const draft = await candidateDraftRepository.updateById(String(c.draft._id), set, {
      by: ctx.userId,
      version: input.version,
    });
    // On the offer, whose list shows the code: the entry also tells the open lists to read it again.
    if (set.employeeNumber !== undefined) {
      await auditService.record({
        entityRef: offerRef(offerId),
        action: 'update',
        changes: [{ field: 'employeeNumber', old: c.draft.employeeNumber, new: set.employeeNumber }],
        actor: { userId: ctx.userId, ip: null, userAgent: null },
      });
    }
    return this.open(ctx, String(draft.offerId), scope);
  }

  /**
   * The chosen papers as one document. A PREVIEW changes nothing. A PRINT keeps the employee code
   * for the candidate if none is kept yet, and records the print — what lets the hire through.
   */
  async render(
    ctx: AuthContext,
    offerId: string,
    input: RenderCandidatePapers,
    scope: ScopeSelector,
  ): Promise<RenderCandidatePapersDto> {
    let c = await this.context(ctx, offerId, scope, false);
    const wanted = new Set(input.keys);
    const papers = c.papers.filter((paper) => wanted.has(paper.template.key));
    if (papers.length !== wanted.size) {
      throw new ValidationError([
        { field: 'body.keys', code: 'INVALID', message: 'a paper that is not one of the candidate\'s papers' },
      ]);
    }
    if (input.print) c = await this.markPrinted(ctx, c, papers, scope);
    const parts = await this.partsFor(ctx, c, papers, input.print ? (input.copies ?? []) : null);
    const html = renderHiringPackHtml(parts, 'ar', await letterheadFor('ar'));
    return { html, draft: await this.toDto(c) };
  }

  /**
   * The rendered parts of `papers`, filled for the candidate, each as many times as `copies` says,
   * else as many as the paper is printed (`paperCopies`). A preview (null) shows each once.
   */
  private async partsFor(
    ctx: AuthContext,
    c: Context,
    papers: readonly Paper[],
    copies: PaperCopies | null,
  ): Promise<HiringPackPart[]> {
    const rendered: HiringPackPart[] = [];
    for (const { template } of papers) {
      const { values } = await this.valuesFor(c, template.placeholders);
      const { kind } = printSettings(template);
      const times = copies === null ? 1 : copiesFor({ key: template.key, kind }, copies);
      if (kind === 'contract') {
        rendered.push({
          kind,
          copies: times,
          template,
          values,
          options: { branding: await contractBrandingService.resolveRenderBranding(ctx, template.language) },
        });
      } else {
        rendered.push({ kind, copies: times, template, values });
      }
    }
    return rendered;
  }

  /**
   * Record a print of `papers`: the employee code kept for the candidate if none is yet, the first
   * print's time and author, the count, and an audit entry on the offer. Returns the context as it
   * now is — the papers print the kept code.
   */
  private async markPrinted(ctx: AuthContext, c: Context, papers: readonly Paper[], scope: ScopeSelector): Promise<Context> {
    const offerId = String(c.draft.offerId);
    const employeeNumber = c.draft.employeeNumber ?? (await this.nextFreeNumber(offerId));
    if (c.draft.employeeNumber !== null) await employeeService.keepEmployeeNumber(employeeNumber);
    await candidateDraftRepository.updateById(
      String(c.draft._id),
      {
        employeeNumber,
        printedAt: c.draft.printedAt ?? new Date(),
        printedBy: c.draft.printedBy ?? new Types.ObjectId(ctx.userId),
        printCount: c.draft.printCount + 1,
      },
      { by: ctx.userId, version: c.draft.__v },
    );
    await auditService.record({
      entityRef: offerRef(offerId),
      action: 'export',
      changes: [
        { field: 'format', old: null, new: 'candidatePapers' },
        { field: 'documents', old: null, new: papers.map((paper) => paper.template.key).join(',') },
      ],
      actor: { userId: ctx.userId, ip: null, userAgent: null },
    });
    return this.context(ctx, offerId, scope, false);
  }

  /**
   * «طباعة لكل المحدد» — each ticked person with their own papers (their department's and job's),
   * opened (and their record made) as one is when their page is opened. A person who cannot be printed for — the offer
   * no longer accepted, out of the caller's reach — is listed with why, not dropped.
   */
  async bulkOpen(ctx: AuthContext, offerIds: readonly string[], scope: ScopeSelector): Promise<CandidateBulkPersonDto[]> {
    const out: CandidateBulkPersonDto[] = [];
    for (const offerId of new Set(offerIds)) {
      try {
        const c = await this.context(ctx, offerId, scope, true);
        out.push({
          offerId,
          applicantName: c.applicantName,
          offerCode: c.offerCode,
          jobTitle: c.jobTitle,
          papers: c.papers.map(({ template, group, optional }) => ({
            key: template.key,
            name: template.name,
            kind: printSettings(template).kind,
            group,
            optional,
          })),
          error: null,
        });
      } catch (error) {
        if (!(error instanceof AppError) || error.httpStatus >= 500) throw error;
        out.push({ offerId, applicantName: '', offerCode: null, jobTitle: null, papers: [], error: error.message });
      }
    }
    return out;
  }

  /**
   * Print the papers chosen for each person, as ONE document: each person in turn, with those of the
   * papers chosen for them that are their own (their department's and job's), in print order — a
   * paper not theirs is never printed for them. Each print is recorded as a single person's is (the
   * code kept, the print counted and audited). A person with nothing to print, or who cannot be
   * printed for, is reported and skipped; the others print.
   */
  async bulkRender(ctx: AuthContext, input: RenderCandidateBulk, scope: ScopeSelector): Promise<RenderCandidateBulkDto> {
    // Each person's own choice; a person listed twice prints what both lines chose, once.
    const chosen = new Map<string, Set<string>>();
    const copies = new Map<string, PaperCopies>();
    for (const person of input.people) {
      const keys = chosen.get(person.offerId) ?? new Set<string>();
      for (const key of person.keys) keys.add(key);
      chosen.set(person.offerId, keys);
      copies.set(person.offerId, [...(copies.get(person.offerId) ?? []), ...(person.copies ?? [])]);
    }
    const parts: HiringPackPart[] = [];
    const results: RenderCandidateBulkDto['results'] = [];
    for (const [offerId, wanted] of chosen) {
      try {
        let c = await this.context(ctx, offerId, scope, true);
        const papers = c.papers.filter((paper) => wanted.has(paper.template.key));
        if (papers.length === 0) {
          results.push({ offerId, printed: 0, error: 'none of the chosen papers is one of this person\'s papers' });
          continue;
        }
        c = await this.markPrinted(ctx, c, papers, scope);
        parts.push(...(await this.partsFor(ctx, c, papers, copies.get(offerId) ?? [])));
        results.push({ offerId, printed: papers.length, error: null });
      } catch (error) {
        if (!(error instanceof AppError) || error.httpStatus >= 500) throw error;
        results.push({ offerId, printed: 0, error: error.message });
      }
    }
    const html = parts.length === 0 ? '' : renderHiringPackHtml(parts, 'ar', await letterheadFor('ar'));
    return { html, results };
  }

  /** Hire the candidate — only once the papers were printed — and record the contract. */
  async hire(
    ctx: AuthContext,
    offerId: string,
    input: HireCandidate,
    scopes: { employee: ScopeSelector; contract: ScopeSelector },
  ): Promise<HireCandidateDto> {
    const c = await this.context(ctx, offerId, scopes.employee, false);
    const { draft } = c;
    if (draft.__v !== input.version) throw new ConflictError('the page is out of date — reopen it');
    if (draft.employeeId !== null || c.hiredEmployeeId !== null) {
      throw new ConflictError('this candidate is already hired');
    }
    if (draft.printedAt === null) {
      throw new BusinessRuleError('print the contract and the papers before the hire');
    }
    // Somebody may have been registered under this number since it was typed.
    if (c.employee.code !== '') await this.assertCodeFree(offerId, c.employee.code);
    const { doc } = await employeeService.create(
      ctx,
      { jobOfferId: offerId, hiringDate: dateOf(draft.hiringDate) },
      scopes.employee,
      draft.employeeNumber === null ? {} : { employeeNumber: draft.employeeNumber },
    );
    await candidateDraftRepository.updateById(
      String(draft._id),
      { employeeId: doc._id },
      { by: ctx.userId, version: draft.__v },
    );
    const contract = await hiringPackService.contractForHire(ctx, String(doc._id), scopes.contract, {
      startDate: draft.startDate,
      endDate: draft.endDate,
      overrides: typedOf(draft),
    });
    return {
      employeeId: String(doc._id),
      employeeCode: doc.code,
      contract: contract.doc === null ? null : { id: String(contract.doc._id), code: contract.doc.code },
      contractNote: contract.note,
    };
  }
}

export const candidateDraftService = new CandidateDraftService();
