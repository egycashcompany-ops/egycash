// «مستندات التعيين» — everything one employee signs on joining, printed in one go (A27).
//
// «عاوز يجبلي كل الحاجه اللي هتتطبع للشخص دا علي حسب وظيفتو … سواق كانت من العقد او نمازج التعيين
// الخاصة بيه». The set is the employee's CONTRACT first, then every PUBLISHED form whose jobs
// include the employee's job (or that is for every job), in each form's print order.
//
// THE CONTRACT IS THE REAL ONE. When the employee already has a generated contract, its pinned
// template version and its FROZEN variables are printed — the same content as its snapshot (A21),
// never a fresh resolution against data that has moved since. When there is none, the set makes
// one, the way HR would by hand: from the contract template of the employee's job, starting on the
// employment's start date, for one year when the type is fixed-term («اه بس على حسب وظيفته») —
// through the ordinary create and generate, so numbering, approval and every A16 check apply.
// Whatever stops that (no template for the job, approval required, a required value missing, a
// caller who may not create contracts) is reported beside the set, and the forms still print.
// «اعتماد وطباعة» approves it on the way, for a caller who may approve contracts.
//
// A FORM IS NOT A CONTRACT. It is rendered fresh each time, keeps no snapshot and fails nothing:
// a value the record lacks prints as a dotted line to fill in by hand.
import {
  ErrorCodes,
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  copiesFor,
  isGrossPart,
  type CandidateValueDto,
  type ContractOverride,
  type EmployeeBulkPersonDto,
  type EmployeePaperDto,
  type EmployeePapersDto,
  type HiringPackContractNote,
  type HiringPackDto,
  type JobPaperDto,
  type PaperCopies,
  type PreviewEmployeePaperDto,
  type RenderEmployeeBulk,
  type RenderEmployeeBulkDto,
  type UpdateEmployeePaperValues,
} from '@ecms/contracts';
import { AppError, ConflictError, ValidationError } from '../../../../shared/errors';
import { hasPermission, type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { jobTitleService } from '../../../../platform/organization';
import { addDays, dateOnlyIso } from '../../shared/business-date';
import { employeeService } from '../../employee-management/employees';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { contractBrandingService } from '../branding';
import { contractTypeService } from '../contract-types';
import { contractTemplateService } from '../contract-templates';
import { type ContractTemplateDoc } from '../contract-templates/contract-template.model';
import { resolveContractVariables } from './contract-variables';
import { renderHiringPackHtml, type HiringPackPart } from './contract-render';
import { letterheadFor } from './letterhead';
import { contractService } from './contract.service';
import { type ContractDoc } from './contract.model';
import { papersOfPerson } from '../job-papers/person-papers';
import { type JobPaper } from '../job-papers/job-papers.rules';
import { CONTRACT_VARIABLE_CATALOG, isCompanyFact, shownValueKeys } from '../shared/variable-catalog';
// The repositories alone — the candidates' service reads this one.
import { candidateDraftRepository } from '../candidates/candidate-draft.repository';
import { employeePaperValuesRepository } from '../employee-papers/employee-paper-values.repository';
import { type EmployeePaperValuesDoc } from '../employee-papers/employee-paper-values.model';
import { type ContractVariableValue } from './contract.model';

/** A28 — the term and typed-in values a candidate's contract is made with at the hire. */
export interface ContractTerms {
  startDate: string;
  endDate: string | null;
  overrides: ContractOverride[];
}

/**
 * Values never typed in on the employee's tab: their code is theirs, and the contract's number and
 * term are the contract's own — printed as the record holds them, never as typed.
 */
export const NOT_TYPED_FOR_EMPLOYEE = new Set(['employee.employeeCode', 'contract.code', 'contract.startDate', 'contract.endDate']);

/**
 * Typed in on the employee's tab? Neither those, nor one of the company's facts (A29), nor a part of
 * the salary: only the gross is typed, the rest is counted from it.
 */
const typedForEmployee = (key: string): boolean =>
  !NOT_TYPED_FOR_EMPLOYEE.has(key) && !isCompanyFact(key) && !isGrossPart(key);

/** One value as the tab's form shows it: its label from the catalog, whether it was typed in. */
const valueDto = (v: ContractVariableValue): CandidateValueDto => {
  const entry = CONTRACT_VARIABLE_CATALOG.find((x) => x.key === v.key);
  return {
    key: v.key,
    label: entry?.label ?? { ar: v.key, en: v.key },
    value: v.value,
    overridden: v.source === 'override',
  };
};

/** The employee's papers, the contract they hold and what their contract is made from. */
interface PaperList {
  papers: EmployeePaperDto[];
  held: ContractDoc | null;
  /** The template a contract made now would print from — the one the employee's job ticks. */
  contractTemplate: ContractTemplateDoc | null;
  /** Every one of the job's contract templates, the first the one a contract is made from. */
  contractTemplates: ContractTemplateDoc[];
  forms: ContractTemplateDoc[];
}

/** A generated contract that is still the employee's: printable as it stands. */
const PRINTABLE = new Set(['active', 'signed']);
/** A contract on its way: the set finishes it when it may, or says why it cannot. */
const IN_PROGRESS = new Set(['draft', 'pendingApproval', 'approved']);

/** What was said when a draft's approval was last refused: it is approved again knowingly. */
const rejectionOf = (doc: ContractDoc): { note: string | null } | null => {
  const last = doc.status === 'draft' ? doc.approval?.steps.at(-1) : undefined;
  return last?.decision === 'rejected' ? { note: last.note } : null;
};

// What a job's templates give it, and a person's papers by department and job, live in
// `job-papers.rules.ts`; these two are read here by name as well.
export { appliesToJob, templatesForJob } from '../job-papers/job-papers.rules';

/** One year from `start`, the day before its anniversary: 15/11/2026 → 14/11/2027. */
export const oneYearFrom = (start: Date): Date => {
  const next = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate()));
  return addDays(next, -1);
};

class HiringPackService {
  /** The employee's papers — their department's and job's, as «مستندات الوظائف» set them. */
  private async papersOfEmployee(employee: EmployeeDoc): Promise<JobPaper[]> {
    const jobTitleId = String(employee.employment.jobTitleId);
    const job = await jobTitleService.getById(jobTitleId).catch(() => null);
    return papersOfPerson(await contractTemplateService.listPublished(), {
      departmentId: String(employee.employment.departmentId),
      jobTitleId,
      jobName: job?.name.ar ?? null,
    });
  }

  /**
   * The employee's contract for the set: one already generated, or one this request finishes or
   * makes. Never throws for a reason the HR clerk can act on — it reports it as the note.
   */
  private async contractFor(
    ctx: AuthContext,
    employee: EmployeeDoc,
    contractTemplates: readonly ContractTemplateDoc[],
    scope: ScopeSelector,
    /** A28 — the term and values the candidate's papers were printed with; else the employment's. */
    terms: ContractTerms | null = null,
    /** A28 — the values typed in on the employee's tab, when the contract is made from it. */
    typed: readonly ContractOverride[] = [],
    /** «اعتماد وطباعة» — approve it on the way, when it awaits approval. */
    approve = false,
  ): Promise<{ doc: ContractDoc | null; created: boolean; note: HiringPackContractNote | null }> {
    const id = String(employee._id);
    const contracts = await contractService.listForEmployee(id);
    const printable = contracts.find((c) => PRINTABLE.has(c.status) && c.renderedHtml !== null);
    if (printable !== undefined) return { doc: printable, created: false, note: null };

    const mayMake = hasPermission(ctx, 'contract.create') && hasPermission(ctx, 'contract.generate');
    let pending = contracts.find((c) => IN_PROGRESS.has(c.status)) ?? null;
    let created = false;
    if (pending === null) {
      const template = contractTemplates[0];
      if (template === undefined || template.contractTypeId === null) {
        return { doc: null, created: false, note: 'noTemplate' };
      }
      if (!mayMake) return { doc: null, created: false, note: 'notPermitted' };
      const type = await contractTypeService.getById(String(template.contractTypeId));
      const start = employee.employment.startDate;
      try {
        pending = await contractService.createDraft(
          ctx,
          {
            employeeId: id,
            typeId: String(template.contractTypeId),
            templateId: String(template._id),
            startDate: terms?.startDate ?? dateOnlyIso(start),
            endDate: type.allowsEndDate ? (terms === null ? dateOnlyIso(oneYearFrom(start)) : terms.endDate) : null,
            referenceNumber: null,
            // Only what the contract prints: an override of a form's value is no contract's business.
            overrides: (terms?.overrides ?? typed).filter((o) => template.placeholders.includes(o.key)),
          },
          scope,
        );
        created = true;
      } catch (error) {
        if (error instanceof AppError && error.httpStatus < 500) {
          return { doc: null, created: false, note: 'notCreated' };
        }
        throw error;
      }
    }

    if (!mayMake) return { doc: null, created, note: 'notPermitted' };
    const needsApproval = pending.approval !== null && pending.status !== 'approved';
    if (needsApproval && !(approve && (await contractService.mayApprove(ctx, String(pending._id))))) {
      return { doc: null, created, note: 'approvalRequired' };
    }
    try {
      if (needsApproval) pending = await contractService.approveToIssue(ctx, String(pending._id), pending.__v, scope);
      const generated = await contractService.generate(ctx, String(pending._id), pending.__v, scope);
      return { doc: generated, created, note: null };
    } catch (error) {
      if (error instanceof AppError && error.code === ErrorCodes.CONTRACT_VARIABLES_MISSING) {
        // A29 — the contract's first party is the company's, set on «بيانات الشركة في أوراق
        // التعيين»: nothing on the employee's record or the contract completes it.
        const company = (error.details ?? []).some(
          (detail) => detail.field !== undefined && HIRING_PAPER_SETTING_PLACEHOLDERS.includes(detail.field),
        );
        return { doc: null, created, note: company ? 'missingCompanyFacts' : 'missingValues' };
      }
      if (error instanceof AppError && error.httpStatus < 500) {
        return { doc: null, created, note: 'notCreated' };
      }
      throw error;
    }
  }

  /**
   * A28 — the contract of a candidate just hired from «عقد جديد»: made and generated from the
   * contract template of the job, with the term and values the papers were printed with. Whatever
   * stops that is returned as the note, as the printed set returns it; the hire stands regardless.
   */
  async contractForHire(
    ctx: AuthContext,
    employeeId: string,
    scope: ScopeSelector,
    terms: ContractTerms,
  ): Promise<{ doc: ContractDoc | null; note: HiringPackContractNote | null }> {
    const employee = await employeeService.getById(employeeId, scope);
    const papers = await this.papersOfEmployee(employee);
    const contracts = papers.filter((paper) => paper.group === 'contract').map((paper) => paper.template);
    const made = await this.contractFor(ctx, employee, contracts, scope, terms);
    return { doc: made.doc, note: made.note };
  }

  /**
   * The contract an employee holds now — a generated one still theirs, else one on its way — and
   * the template key it prints from: the paper «العقد» stands for on their tab.
   */
  private async heldContract(
    employeeId: string,
    contractTemplates: readonly ContractTemplateDoc[],
  ): Promise<{ held: ContractDoc | null; key: string | null }> {
    const contracts = await contractService.listForEmployee(employeeId);
    const held =
      contracts.find((c) => PRINTABLE.has(c.status) && c.renderedHtml !== null) ??
      contracts.find((c) => IN_PROGRESS.has(c.status)) ??
      null;
    return { held, key: held?.templateKey ?? contractTemplates[0]?.key ?? null };
  }

  /**
   * The employee's papers in print order — their contract (the one they hold, else the one their job's
   * template would make), the forms every job signs, their job's own — and what each prints.
   */
  private async paperList(employee: EmployeeDoc): Promise<PaperList> {
    const mine = await this.papersOfEmployee(employee);
    const contractTemplates = mine.filter((paper) => paper.group === 'contract').map((paper) => paper.template);
    const forms = mine.filter((paper) => paper.group !== 'contract');
    const { held, key } = await this.heldContract(String(employee._id), contractTemplates);
    const contractTemplate =
      key === null ? null : ((await contractTemplateService.publishedOf(key)) ?? contractTemplates[0] ?? null);
    const papers: EmployeePaperDto[] = [];
    if (key !== null) {
      papers.push({
        key,
        name: contractTemplate?.name ?? { ar: 'العقد', en: 'Contract' },
        kind: 'contract',
        group: 'contract',
        optional: false,
        placeholders: contractTemplate?.placeholders ?? [],
        locked: held !== null,
      });
    }
    for (const { template, group, optional } of forms) {
      papers.push({
        key: template.key,
        name: template.name,
        kind: 'form',
        group,
        optional,
        placeholders: template.placeholders,
        locked: false,
      });
    }
    return { papers, held, contractTemplate, contractTemplates, forms: forms.map((paper) => paper.template) };
  }

  /** Whether their contract — the one on its way, else the one a print would make — awaits approval. */
  private async needsApproval({ held, contractTemplates }: PaperList): Promise<boolean> {
    if (held !== null) return IN_PROGRESS.has(held.status) && held.approval !== null && held.status !== 'approved';
    return (contractTemplates[0]?.contractTypeId ?? null) !== null && contractService.newContractNeedsApproval();
  }

  /**
   * The values typed in for the employee's papers. Before anything is typed on their tab: what was
   * typed for them as a candidate on «عقد جديد», so a paper printed again prints as it first did.
   */
  private async typedFor(employee: EmployeeDoc): Promise<{ record: EmployeePaperValuesDoc | null; overrides: ContractOverride[] }> {
    const record = await employeePaperValuesRepository.findByEmployee(String(employee._id));
    const draft =
      record !== null || employee.jobOfferId === null
        ? null
        : await candidateDraftRepository.findByOffer(String(employee.jobOfferId));
    const overrides = (record?.overrides ?? draft?.overrides ?? []).filter(
      (o) => o.value.trim() !== '' && typedForEmployee(o.key),
    );
    return { record, overrides };
  }

  /** The term a contract made now runs for: from the employment's start, a year when fixed-term. */
  private async newContractTerm(
    employee: EmployeeDoc,
    template: ContractTemplateDoc | null,
  ): Promise<{ startDate: string; endDate: string | null }> {
    const start = employee.employment.startDate;
    const type =
      template?.contractTypeId == null
        ? null
        : await contractTypeService.getById(String(template.contractTypeId)).catch(() => null);
    return { startDate: dateOnlyIso(start), endDate: type?.allowsEndDate === true ? dateOnlyIso(oneYearFrom(start)) : null };
  }

  /**
   * The contract the employee holds, as it prints: a generated one with its pinned template and
   * frozen values; one on its way with the values it would be generated with.
   */
  private async heldContractPart(
    ctx: AuthContext,
    employee: EmployeeDoc,
    held: ContractDoc,
  ): Promise<{ part: HiringPackPart; values: ContractVariableValue[] } | null> {
    if (held.pinnedTemplateVersion !== null && held.variables.length > 0) {
      const pinned = await contractTemplateService.pinnedVersion(held.templateKey, held.pinnedTemplateVersion);
      return {
        part: {
          kind: 'contract',
          template: pinned,
          values: held.variables,
          options: { branding: await contractBrandingService.resolveRenderBranding(ctx, pinned.language) },
        },
        values: held.variables,
      };
    }
    const template = await contractTemplateService.publishedOf(held.templateKey);
    if (template === null) return null;
    const { values } = await resolveContractVariables(template.placeholders, {
      employee,
      code: held.code,
      startDate: dateOnlyIso(held.startDate),
      endDate: held.endDate === null ? null : dateOnlyIso(held.endDate),
      language: template.language,
      overrides: Object.fromEntries(held.overrides.map((o) => [o.key, o.value])),
      overriddenBy: null,
    });
    return {
      part: {
        kind: 'contract',
        template,
        values,
        options: { branding: await contractBrandingService.resolveRenderBranding(ctx, template.language) },
      },
      values,
    };
  }

  /**
   * A28 — the employee's «طباعة العقد والمستندات» tab: their job's papers (their contract first,
   * then the forms every job signs, then their job's own), the contract they hold, and every value
   * the papers print — what «تعديل» changes for them.
   */
  async papersFor(ctx: AuthContext, employeeId: string, scope: ScopeSelector): Promise<EmployeePapersDto> {
    const employee = await employeeService.getById(employeeId, scope);
    const list = await this.paperList(employee);
    const { record, overrides } = await this.typedFor(employee);
    const { held } = list;
    const heldValues = held === null ? [] : ((await this.heldContractPart(ctx, employee, held))?.values ?? []);
    const term = await this.newContractTerm(employee, list.contractTemplate);
    const keys = shownValueKeys(list.papers.filter((paper) => !paper.locked).flatMap((paper) => paper.placeholders));
    const { values } = await resolveContractVariables(keys, {
      employee,
      code: held?.code ?? '',
      ...term,
      language: 'ar',
      overrides: Object.fromEntries(overrides.map((o) => [o.key, o.value])),
      overriddenBy: null,
    });
    return {
      // The contract they hold shows what it carries.
      papers: list.papers.map((paper) =>
        paper.locked ? { ...paper, placeholders: heldValues.map((v) => v.key) } : paper,
      ),
      contract:
        held === null
          ? null
          : {
              id: String(held._id),
              code: held.code,
              status: held.status,
              startDate: dateOnlyIso(held.startDate),
              endDate: held.endDate === null ? null : dateOnlyIso(held.endDate),
              version: held.__v,
              rejection: rejectionOf(held),
            },
      contractNeedsApproval: await this.needsApproval(list),
      // The company's facts print, but are not offered for typing (A29).
      values: values.filter((v) => !isCompanyFact(v.key)).map(valueDto),
      contractValues: heldValues.map(valueDto),
      valuesVersion: record?.__v ?? 0,
      valuesUpdatedAt: record === null ? null : record.updatedAt.toISOString(),
    };
  }

  /**
   * «تعديل» — keep the values typed in for the employee's papers: the whole list each time; a blank
   * one gives the record's own back. The employee's file and the contract they hold do not change.
   */
  async saveValues(
    ctx: AuthContext,
    employeeId: string,
    input: UpdateEmployeePaperValues,
    scope: ScopeSelector,
  ): Promise<EmployeePapersDto> {
    const employee = await employeeService.getById(employeeId, scope);
    const overrides = input.overrides
      .map((o) => ({ key: o.key, value: o.value.trim() }))
      .filter((o) => o.value !== '' && typedForEmployee(o.key));
    const record = await employeePaperValuesRepository.findByEmployee(employeeId);
    const before = record?.overrides ?? [];
    if (record === null) {
      if (input.version !== 0) throw new ConflictError('the page is out of date — reopen it');
      await employeePaperValuesRepository.create({ employeeId: employee._id, overrides }, { by: ctx.userId });
    } else {
      await employeePaperValuesRepository.updateById(String(record._id), { overrides }, {
        by: ctx.userId,
        version: input.version,
      });
    }
    // On the employee's own record: which values were typed in, from what to what.
    const was = new Map(before.map((o) => [o.key, o.value]));
    const now = new Map(overrides.map((o) => [o.key, o.value]));
    const changes = [...new Set([...was.keys(), ...now.keys()])]
      .filter((key) => was.get(key) !== now.get(key))
      .map((key) => ({ field: `paperValues.${key}`, old: was.get(key) ?? null, new: now.get(key) ?? null }));
    if (changes.length > 0) {
      await auditService.record({
        entityRef: { moduleId: 'hr', entityType: 'employee', entityId: employeeId },
        action: 'update',
        changes,
        actor: { userId: ctx.userId, ip: null, userAgent: null },
      });
    }
    return this.papersFor(ctx, employeeId, scope);
  }

  /**
   * One of the employee's papers as it would print now, for «تعديل»'s side — nothing is made,
   * printed or recorded: a contract they do not hold yet shows as it would be made.
   */
  async preview(ctx: AuthContext, employeeId: string, key: string, scope: ScopeSelector): Promise<PreviewEmployeePaperDto> {
    const employee = await employeeService.getById(employeeId, scope);
    const list = await this.paperList(employee);
    const paper = list.papers.find((p) => p.key === key);
    if (paper === undefined) {
      throw new ValidationError([
        { field: 'body.key', code: 'INVALID', message: 'not one of this employee\'s papers' },
      ]);
    }
    const { overrides } = await this.typedFor(employee);
    const typed = Object.fromEntries(overrides.map((o) => [o.key, o.value]));
    let part: HiringPackPart | null = null;
    if (paper.kind === 'contract') {
      if (list.held !== null) {
        part = (await this.heldContractPart(ctx, employee, list.held))?.part ?? null;
      } else if (list.contractTemplate !== null) {
        const template = list.contractTemplate;
        const { values } = await resolveContractVariables(template.placeholders, {
          employee,
          code: '',
          ...(await this.newContractTerm(employee, template)),
          language: template.language,
          overrides: typed,
          overriddenBy: null,
        });
        part = {
          kind: 'contract',
          template,
          values,
          options: { branding: await contractBrandingService.resolveRenderBranding(ctx, template.language) },
        };
      }
    } else {
      const template = list.forms.find((t) => t.key === key);
      if (template !== undefined) {
        const { values } = await resolveContractVariables(template.placeholders, {
          employee,
          code: list.held?.code ?? '',
          startDate: dateOnlyIso(employee.employment.startDate),
          endDate: null,
          language: template.language,
          overrides: typed,
          overriddenBy: null,
        });
        part = { kind: 'form', template, values };
      }
    }
    if (part === null) return { html: '' };
    const language = part.template.language;
    return { html: renderHiringPackHtml([part], language, await letterheadFor(language)) };
  }

  async build(
    ctx: AuthContext,
    employeeId: string,
    scope: ScopeSelector,
    /** A28 — only these papers (template keys); absent, the whole set. */
    keys?: readonly string[],
    copies: PaperCopies = [],
    /** «اعتماد وطباعة» — approve the contract on the way, when it awaits approval. */
    approve = false,
  ): Promise<HiringPackDto> {
    const employee = await employeeService.getById(employeeId, scope);
    const { parts, documents, contract } = await this.assemble(ctx, employee, scope, keys, copies, approve);
    const language = parts[0]?.template.language ?? 'ar';
    const html = renderHiringPackHtml(parts, language, await letterheadFor(language));
    await this.recordPrint(ctx, employeeId, documents);
    return {
      html,
      contract:
        contract.doc === null
          ? null
          : { id: String(contract.doc._id), code: contract.doc.code, created: contract.created },
      contractNote: contract.note,
      documents,
    };
  }

  /**
   * A28 — «المعينون»'s «طباعة لكل المحدد»: each ticked employee with their papers, as their own
   * «طباعة العقد والمستندات» tab lists them. An employee who cannot be printed for (out of the
   * caller's reach, gone) is listed with why, not dropped.
   */
  async bulkOpen(employeeIds: readonly string[], scope: ScopeSelector): Promise<EmployeeBulkPersonDto[]> {
    const out: EmployeeBulkPersonDto[] = [];
    for (const employeeId of new Set(employeeIds)) {
      try {
        const employee = await employeeService.getById(employeeId, scope);
        const job = await jobTitleService.getById(String(employee.employment.jobTitleId)).catch(() => null);
        out.push({
          employeeId,
          employeeName: employee.personal.fullNameAr,
          employeeCode: employee.code,
          jobTitle: job === null ? null : { ar: job.name.ar, en: job.name.en },
          papers: (await this.paperList(employee)).papers.map(
            ({ key, name, kind, group, optional }): JobPaperDto => ({ key, name, kind, group, optional }),
          ),
          error: null,
        });
      } catch (error) {
        if (!(error instanceof AppError) || error.httpStatus >= 500) throw error;
        out.push({ employeeId, employeeName: '', employeeCode: null, jobTitle: null, papers: [], error: error.message });
      }
    }
    return out;
  }

  /**
   * Print the papers chosen for each employee as ONE document: each in turn, with those of the
   * papers chosen for them that are their own — a paper not theirs is never printed for them — in
   * print order, their contract made first if they hold none (as their tab makes it). Each print is
   * audited on the employee's own record. An employee with nothing to print, or who cannot be
   * printed for, is reported and skipped; the others print.
   */
  async bulkRender(ctx: AuthContext, input: RenderEmployeeBulk, scope: ScopeSelector): Promise<RenderEmployeeBulkDto> {
    // Each employee's own choice; one listed twice prints what both lines chose, once.
    const chosen = new Map<string, Set<string>>();
    const copies = new Map<string, PaperCopies>();
    for (const person of input.people) {
      const keys = chosen.get(person.employeeId) ?? new Set<string>();
      for (const key of person.keys) keys.add(key);
      chosen.set(person.employeeId, keys);
      copies.set(person.employeeId, [...(copies.get(person.employeeId) ?? []), ...(person.copies ?? [])]);
    }
    const parts: HiringPackPart[] = [];
    const results: RenderEmployeeBulkDto['results'] = [];
    for (const [employeeId, wanted] of chosen) {
      try {
        const employee = await employeeService.getById(employeeId, scope);
        const own = (await this.paperList(employee)).papers.map((paper) => paper.key);
        const keys = own.filter((key) => wanted.has(key));
        if (keys.length === 0) {
          results.push({ employeeId, printed: 0, error: 'none of the chosen papers is one of this employee\'s papers' });
          continue;
        }
        const assembled = await this.assemble(ctx, employee, scope, keys, copies.get(employeeId));
        if (assembled.parts.length === 0) {
          results.push({ employeeId, printed: 0, error: assembled.contract.note ?? 'nothing could be printed' });
          continue;
        }
        parts.push(...assembled.parts);
        await this.recordPrint(ctx, employeeId, assembled.documents);
        results.push({ employeeId, printed: assembled.documents.length, error: null });
      } catch (error) {
        if (!(error instanceof AppError) || error.httpStatus >= 500) throw error;
        results.push({ employeeId, printed: 0, error: error.message });
      }
    }
    const html = parts.length === 0 ? '' : renderHiringPackHtml(parts, 'ar', await letterheadFor('ar'));
    return { html, results };
  }

  /**
   * The employee's papers to print, in order — their contract (made if need be), then the forms —
   * each as many times as `copies` says, else as many as the paper is printed (`paperCopies`).
   */
  private async assemble(
    ctx: AuthContext,
    employee: EmployeeDoc,
    scope: ScopeSelector,
    keys?: readonly string[],
    copies: PaperCopies = [],
    approve = false,
  ): Promise<{
    parts: HiringPackPart[];
    documents: HiringPackDto['documents'];
    contract: { doc: ContractDoc | null; created: boolean; note: HiringPackContractNote | null };
  }> {
    const employeeId = String(employee._id);
    const mine = await this.papersOfEmployee(employee);
    const wanted = keys === undefined ? null : new Set(keys);
    const contracts = mine.filter((paper) => paper.group === 'contract').map((paper) => paper.template);
    // The whole set is what is ticked for the employee; a choice may take a paper only offered too.
    const forms = mine
      .filter((paper) => paper.group !== 'contract' && (wanted === null ? !paper.optional : wanted.has(paper.template.key)))
      .map((paper) => paper.template);
    const contractKey = wanted === null ? null : (await this.heldContract(employeeId, contracts)).key;
    const withContract = wanted === null || (contractKey !== null && wanted.has(contractKey));

    const parts: HiringPackPart[] = [];
    const documents: HiringPackDto['documents'] = [];
    // What was typed in on the employee's tab: every form prints it, and a contract made now too.
    const { overrides: typed } = await this.typedFor(employee);
    const contract = withContract
      ? await this.contractFor(ctx, employee, contracts, scope, null, typed, approve)
      : { doc: null, created: false, note: null };
    if (contract.doc !== null && contract.doc.pinnedTemplateVersion !== null) {
      const pinned = await contractTemplateService.pinnedVersion(
        contract.doc.templateKey,
        contract.doc.pinnedTemplateVersion,
      );
      parts.push({
        kind: 'contract',
        copies: copiesFor({ key: pinned.key, kind: 'contract' }, copies),
        template: pinned,
        values: contract.doc.variables,
        options: { branding: await contractBrandingService.resolveRenderBranding(ctx, pinned.language) },
      });
      documents.push({ key: pinned.key, name: pinned.name, kind: 'contract' });
    }

    for (const form of forms) {
      // A form fails nothing: whatever is missing prints as a line to fill in by hand.
      const { values } = await resolveContractVariables(form.placeholders, {
        employee,
        code: contract.doc?.code ?? '',
        startDate: dateOnlyIso(employee.employment.startDate),
        endDate: null,
        language: form.language,
        overrides: Object.fromEntries(typed.map((o) => [o.key, o.value])),
        overriddenBy: null,
      });
      parts.push({
        kind: 'form',
        copies: copiesFor({ key: form.key, kind: 'form' }, copies),
        template: form,
        values,
      });
      documents.push({ key: form.key, name: form.name, kind: 'form' });
    }

    return { parts, documents, contract };
  }

  /** A print, on the employee's own record: which papers, by whom. */
  private async recordPrint(
    ctx: AuthContext,
    employeeId: string,
    documents: HiringPackDto['documents'],
  ): Promise<void> {
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'employee', entityId: employeeId },
      action: 'export',
      changes: [
        { field: 'format', old: null, new: 'hiringPack' },
        { field: 'documents', old: null, new: documents.map((d) => d.key).join(',') },
      ],
      actor: { userId: ctx.userId, ip: null, userAgent: null },
    });
  }
}

export const hiringPackService = new HiringPackService();
