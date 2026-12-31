// The Contract lifecycle engine (frozen design D2/D3 + Revisions 1–2).
// draft → [approval gate A7] → generate (A13: sync freeze + async PDF) → active → signed
// → amended / renewed / terminated / expired → archived. The generated snapshot is
// immutable (A2/A3/A20); signed/archived contracts refuse every direct edit (A4).
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  HrContractEvents,
  HrContractSettingKeys,
  HrContractTemplates,
  type AddContractAttachment,
  type AmendOrRenewContract,
  type ContractDto,
  type ContractPreviewDto,
  type CreateContract,
  type DecideContractApproval,
  type ListContractsQuery,
  type Paginated,
  type ContractVariableIssueDto,
  type ContractTemplateKind,
  type ContractVariableSource,
  type PreviewContract,
  type SignatureBlock,
  type TemplateSections,
  type SignContractBlock,
  type TerminateContract,
  type UpdateContractDraft,
} from '@ecms/contracts';
import { BusinessRuleError, NotFoundError } from '../../../../shared/errors';
import { hasPermission, scopeSelector, type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { settingsService } from '../../../../platform/settings';
import { notificationsService } from '../../../../platform/notifications';
import { emit } from '../../../../platform/kernel/event-bus';
import { fileService, type UploadedBinary } from '../../../../platform/files';
import { fileCategoryService } from '../../../../platform/files';
import { employeeRepository, employeeService } from '../../employee-management/employees';
import { contractBrandingService } from '../branding';
import { contractTypeService } from '../contract-types';
import { contractTemplateService } from '../contract-templates';
import { printSettings } from '../contract-templates/contract-template.model';
import { extractPlaceholders, sanitizeTemplateHtml } from '../shared/template-html';
import { CATALOG_KEYS, CONTRACT_VARIABLE_CATALOG, isCompanyFact } from '../shared/variable-catalog';
import { DEFAULT_CONTRACT_NUMBER_FORMAT, nextContractNumber } from './contract-number';
import { resolveContractVariables } from './contract-variables';
import { renderContractHtml, renderFormHtml } from './contract-render';
import { letterheadFor } from './letterhead';
import { contractRepository } from './contract.repository';
import { fromOverridePairs, type ContractDoc, type ContractVariableValue } from './contract.model';
import { APP_VERSION } from '../../../../platform/kernel/app-version';

/**
 * A29 — the overrides a draft keeps: never one of the company's facts (`company.*`), which are the
 * company's and the same on every paper; the resolver ignores one anyway, and nothing stores it as
 * this person's (owner decision 8).
 */
const personalOverrides = <T extends { key: string }>(overrides: readonly T[]): T[] =>
  overrides.filter((override) => !isCompanyFact(override.key));

// Stamped into every generated contract's integrity line: the release that produced it, from the
// platform's one version number — not typed here, where it would fall behind the next release.
const GENERATOR_VERSION = `ecms-api/${APP_VERSION}`;

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'contract', entityId: id });
const employeeRef = (id: string) => ({ moduleId: 'hr', entityType: 'employee', entityId: id });

const IMMUTABLE_STATUSES = new Set(['signed', 'archived']);
const dateOnly = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const isoOf = (d: Date | null): string | null => (d === null ? null : d.toISOString().slice(0, 10));

class ContractService {
  private async settings(): Promise<{ format: string; requireApproval: boolean; noticeDays: number }> {
    const subject = { userId: null, branchId: null };
    return {
      format:
        (await settingsService
          .resolve<string>(HrContractSettingKeys.NumberFormat, subject)
          .catch(() => DEFAULT_CONTRACT_NUMBER_FORMAT)) ?? DEFAULT_CONTRACT_NUMBER_FORMAT,
      requireApproval: await settingsService
        .resolve<boolean>(HrContractSettingKeys.RequireApproval, subject)
        .catch(() => true),
      noticeDays: await settingsService
        .resolve<number>(HrContractSettingKeys.ExpiryNoticeDays, subject)
        .catch(() => 30),
    };
  }

  /** A8 — every lifecycle event also lands on the EMPLOYEE timeline. */
  private async recordEmployeeActivity(doc: ContractDoc, messageKey: string): Promise<void> {
    await auditService.recordActivity({
      entityRef: employeeRef(String(doc.employeeId)),
      messageKey,
      params: { code: doc.code, contractVersion: String(doc.contractVersion) },
    });
  }

  private assertMutable(doc: ContractDoc): void {
    if (IMMUTABLE_STATUSES.has(doc.status)) {
      throw new BusinessRuleError(
        'a signed/archived contract is immutable — amend or renew instead',
        ErrorCodes.CONTRACT_IMMUTABLE,
      );
    }
  }

  // ── Draft ──────────────────────────────────────────────────────────────────

  async createDraft(ctx: AuthContext, input: CreateContract, scope: ScopeSelector): Promise<ContractDoc> {
    const employee = await employeeService.getById(input.employeeId, scope);
    const type = await contractTypeService.getById(input.typeId);
    if (type.status !== 'active') throw new BusinessRuleError('the contract type is archived');
    if (input.endDate !== null && !type.allowsEndDate) {
      throw new BusinessRuleError('this contract type does not allow an end date');
    }
    if (!type.multipleActiveAllowed) {
      const blocking = await contractRepository.findBlockingActive(input.employeeId, input.typeId);
      if (blocking !== null) {
        throw new BusinessRuleError(
          `employee already has a ${blocking.status} contract of this type (${blocking.code})`,
        );
      }
    }
    const template = await contractTemplateService.contractTemplateById(input.templateId);
    const { format, requireApproval } = await this.settings();
    const code = await nextContractNumber(format, new Date().getUTCFullYear());

    const doc = await contractRepository.create(
      {
        code,
        referenceNumber: input.referenceNumber,
        employeeId: new Types.ObjectId(input.employeeId),
        employeeName: employee.personal.fullNameAr,
        employeeCode: employee.code,
        branchId: employee.employment.branchId,
        typeId: new Types.ObjectId(input.typeId),
        templateKey: template.key,
        templateId: new Types.ObjectId(input.templateId),
        pinnedTemplateVersion: null,
        templateLanguage: template.language,
        status: 'draft',
        contractVersion: 1,
        parentContractId: null,
        supersededById: null,
        startDate: dateOnly(input.startDate),
        endDate: input.endDate === null ? null : dateOnly(input.endDate),
        overrides: personalOverrides(input.overrides),
        variables: [],
        renderedHtml: null,
        generation: { status: 'idle', error: null, requestedAt: null, completedAt: null, integrity: null, pdfFileId: null },
        signers: [],
        approval: requireApproval ? { required: true, steps: [] } : null,
        attachments: [],
        terminatedAt: null,
        terminatedBy: null,
        terminationReason: null,
        expiryNoticeSentAt: null,
      },
      { by: ctx.userId },
    );
    await auditService.record({ entityRef: entityRef(String(doc._id)), action: 'create' });
    await this.recordEmployeeActivity(doc, 'hr.contract.created');
    return doc;
  }

  async updateDraft(ctx: AuthContext, id: string, input: UpdateContractDraft, scope: ScopeSelector): Promise<ContractDoc> {
    const before = await contractRepository.getById(id, scope);
    this.assertMutable(before);
    if (before.status !== 'draft') throw new BusinessRuleError('only a draft contract can be edited');
    const set: Record<string, unknown> = {};
    if (input.typeId !== undefined) set.typeId = new Types.ObjectId(input.typeId);
    if (input.templateId !== undefined) {
      const template = await contractTemplateService.contractTemplateById(input.templateId);
      set.templateId = new Types.ObjectId(input.templateId);
      set.templateKey = template.key;
      set.templateLanguage = template.language;
    }
    if (input.startDate !== undefined) set.startDate = dateOnly(input.startDate);
    if (input.endDate !== undefined) set.endDate = input.endDate === null ? null : dateOnly(input.endDate);
    if (input.referenceNumber !== undefined) set.referenceNumber = input.referenceNumber;
    if (input.overrides !== undefined) set.overrides = personalOverrides(input.overrides);
    const after = await contractRepository.updateById(id, set, { by: ctx.userId, version: input.version });
    await auditService.record({ entityRef: entityRef(id), action: 'update' });
    return after;
  }

  async deleteDraft(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<void> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.status !== 'draft') throw new BusinessRuleError('only a draft contract can be deleted');
    await contractRepository.softDeleteById(id, { by: ctx.userId, scope });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
  }

  // ── Approval gate (A7 — workflow-shaped) ───────────────────────────────────

  async submitForApproval(ctx: AuthContext, id: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.status !== 'draft') throw new BusinessRuleError('only a draft can be submitted');
    if (doc.approval === null) throw new BusinessRuleError('approval is not required — generate directly');
    const after = await contractRepository.updateById(id, { status: 'pendingApproval' }, { by: ctx.userId, version });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: 'draft', new: 'pendingApproval' }],
    });
    await emit(HrContractEvents.ApprovalRequested, { contractId: id, code: doc.code });
    return after;
  }

  async decideApproval(ctx: AuthContext, id: string, input: DecideContractApproval, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.status !== 'pendingApproval') throw new BusinessRuleError('the contract is not awaiting approval');
    const step = {
      step: (doc.approval?.steps.length ?? 0) + 1,
      decidedBy: new Types.ObjectId(ctx.userId),
      decision: input.decision,
      note: input.note ?? null,
      at: new Date(),
    };
    const after = await contractRepository.updateById(
      id,
      {
        status: input.decision === 'approved' ? 'approved' : 'draft',
        approval: { required: true, steps: [...(doc.approval?.steps ?? []), step] },
      },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: 'pendingApproval', new: after.status }],
    });
    await emit(HrContractEvents.ApprovalDecided, { contractId: id, code: doc.code, decision: input.decision });
    if (input.decision === 'approved') await this.recordEmployeeActivity(after, 'hr.contract.approved');
    return after;
  }

  /** Whether a contract made now must be approved before it is issued. */
  async newContractNeedsApproval(): Promise<boolean> {
    return (await this.settings()).requireApproval;
  }

  /** Whether this caller may approve this contract: the key, and the contract within its reach. */
  async mayApprove(ctx: AuthContext, id: string): Promise<boolean> {
    if (!hasPermission(ctx, 'contract.approve')) return false;
    return (await contractRepository.findById(id, scopeSelector(ctx, 'contract.approve'))) !== null;
  }

  /**
   * «اعتماد وطباعة» — the gate's two steps at once, for somebody who `mayApprove`: submitted, if it
   * is still a draft, then approved. One that lacks a required value is refused first and stays a
   * draft, where the value can be filled in: an approved contract is no longer edited.
   */
  async approveToIssue(ctx: AuthContext, id: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    await this.valuesToIssue(ctx, doc, scope);
    const awaiting = doc.status === 'draft' ? (await this.submitForApproval(ctx, id, version, scope)).__v : version;
    return this.decideApproval(
      ctx,
      id,
      { decision: 'approved', version: awaiting },
      scopeSelector(ctx, 'contract.approve'),
    );
  }

  // ── Generation (A13 sync freeze + async PDF) ───────────────────────────────

  /**
   * What the contract would be issued with now: its template's published version and every value.
   * Throws when a required one is missing.
   */
  private async valuesToIssue(
    ctx: AuthContext,
    doc: ContractDoc,
    scope: ScopeSelector,
  ): Promise<{
    pinned: Awaited<ReturnType<typeof contractTemplateService.publishedVersionOf>>;
    values: Awaited<ReturnType<typeof resolveContractVariables>>['values'];
  }> {
    // A17 — pin the PUBLISHED version of the chosen template key.
    const pinned = await contractTemplateService.publishedVersionOf(String(doc.templateId));
    const employee = await employeeService.getById(String(doc.employeeId), scope);
    const overrides = fromOverridePairs(doc.overrides);
    const { values, issues } = await resolveContractVariables(pinned.placeholders, {
      employee,
      code: doc.code,
      startDate: isoOf(doc.startDate) ?? '',
      endDate: isoOf(doc.endDate),
      language: pinned.language,
      overrides,
      overriddenBy: new Types.ObjectId(ctx.userId),
    });
    if (issues.length > 0) {
      // A16 — fail loud with the structured report in the message, and in the details: one per
      // empty value (`field` its placeholder), so a client can say where to fill it — the
      // company's facts (A29) on their card, anything else on the draft.
      throw new BusinessRuleError(
        `missing required values: ${issues.map((i) => i.placeholder).join(', ')}`,
        ErrorCodes.CONTRACT_VARIABLES_MISSING,
        issues.map((issue) => ({
          field: issue.placeholder,
          code: HIRING_PAPER_SETTING_PLACEHOLDERS.includes(issue.placeholder)
            ? 'COMPANY_FACT_MISSING'
            : 'VALUE_MISSING',
          message: issue.reason,
        })),
      );
    }
    return { pinned, values };
  }

  async generate(ctx: AuthContext, id: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    this.assertMutable(doc);
    const approvalPending = doc.approval !== null && doc.status !== 'approved';
    if (doc.status !== 'draft' && doc.status !== 'approved') {
      throw new BusinessRuleError('the contract is already generated');
    }
    if (doc.status === 'draft' && approvalPending) {
      throw new BusinessRuleError('the contract requires approval before generation');
    }

    const { pinned, values } = await this.valuesToIssue(ctx, doc, scope);
    const branding = await contractBrandingService.resolveRenderBranding(ctx, pinned.language);
    const renderedHtml = renderContractHtml(pinned, values, { branding });
    const sha256 = createHash('sha256').update(renderedHtml).digest('hex');
    const now = new Date();
    const after = await contractRepository.updateById(
      id,
      {
        status: 'active',
        pinnedTemplateVersion: pinned.templateVersion,
        templateId: pinned._id,
        variables: values,
        renderedHtml,
        signers: pinned.signatures.map((block) => ({
          key: block.key,
          label: block.label,
          status: 'pending' as const,
          method: 'manual' as const,
          signedAt: null,
          recordedBy: null,
          evidenceFileId: null,
          note: null,
        })),
        generation: {
          status: 'queued',
          error: null,
          requestedAt: now,
          completedAt: null,
          integrity: {
            sha256,
            generatedAt: now,
            generatorVersion: GENERATOR_VERSION,
            templateVersion: pinned.templateVersion,
            contractVersion: doc.contractVersion,
          },
          pdfFileId: null,
        },
      },
      { by: ctx.userId, version },
    );

    // Supersede the predecessor in the amend/renew chain (D3/A4).
    if (doc.contractVersion > 1) {
      const chain = await contractRepository.listForEmployee(String(doc.employeeId));
      const predecessor = chain.find((c) => c.code === doc.code && c.contractVersion === doc.contractVersion - 1);
      if (predecessor !== undefined && !IMMUTABLE_STATUSES.has(predecessor.status)) {
        await contractRepository.systemSet(String(predecessor._id), {
          status: 'amended',
          supersededById: after._id,
        });
        await auditService.record({ entityRef: entityRef(String(predecessor._id)), action: 'contractAmended' });
      } else if (predecessor !== undefined) {
        await contractRepository.systemSet(String(predecessor._id), { supersededById: after._id });
      }
    } else if (doc.parentContractId !== null) {
      await contractRepository.systemSet(String(doc.parentContractId), {
        status: 'renewed',
        supersededById: after._id,
      });
      await auditService.record({ entityRef: entityRef(String(doc.parentContractId)), action: 'contractRenewed' });
    }

    await auditService.record({
      entityRef: entityRef(id),
      action: 'contractGenerated',
      changes: [
        { field: 'templateVersion', old: null, new: pinned.templateVersion },
        { field: 'sha256', old: null, new: sha256 },
      ],
    });
    await this.recordEmployeeActivity(after, 'hr.contract.generated');
    await emit(HrContractEvents.Generated, {
      contractId: id,
      code: after.code,
      employeeId: String(after.employeeId),
      contractVersion: after.contractVersion,
    });
    // Internal reliable hop → the worker renders the PDF from the STORED snapshot (D8/A11).
    await emit('hr.contract.renderRequested', { contractId: id }, { reliable: true });
    return after;
  }

  async retryPdf(ctx: AuthContext, id: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.renderedHtml === null) throw new BusinessRuleError('the contract has no snapshot yet');
    if (doc.generation.status !== 'failed') throw new BusinessRuleError('PDF generation has not failed');
    const after = await contractRepository.updateById(
      id,
      { 'generation.status': 'queued', 'generation.error': null, 'generation.requestedAt': new Date() },
      { by: ctx.userId, version },
    );
    await emit('hr.contract.renderRequested', { contractId: id }, { reliable: true });
    return after;
  }

  // ── Signing (A5 — manual driver) ───────────────────────────────────────────

  async signBlock(ctx: AuthContext, id: string, input: SignContractBlock, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.status !== 'active') throw new BusinessRuleError('only an active (generated) contract can be signed');
    const signers = doc.signers.map((s) =>
      s.key === input.key
        ? {
            ...s,
            status: 'signed' as const,
            signedAt: new Date(),
            recordedBy: new Types.ObjectId(ctx.userId),
            evidenceFileId: input.evidenceFileId === undefined ? null : new Types.ObjectId(input.evidenceFileId),
            note: input.note ?? null,
          }
        : s,
    );
    if (!doc.signers.some((s) => s.key === input.key)) throw new NotFoundError('signature block not found');
    const allSigned = signers.every((s) => s.status === 'signed');
    const after = await contractRepository.updateById(
      id,
      { signers, ...(allSigned ? { status: 'signed' } : {}) },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'contractSigned',
      changes: [{ field: 'block', old: null, new: input.key }],
    });
    if (allSigned) {
      await this.recordEmployeeActivity(after, 'hr.contract.signed');
      await emit(HrContractEvents.Signed, { contractId: id, code: doc.code });
    }
    return after;
  }

  // ── Amend / renew / terminate / archive (D3/A4) ────────────────────────────

  private async spawnVersion(
    ctx: AuthContext,
    source: ContractDoc,
    input: AmendOrRenewContract,
    mode: 'amend' | 'renew',
  ): Promise<ContractDoc> {
    const template =
      input.templateId === undefined
        ? await contractTemplateService.getById(String(source.templateId))
        : await contractTemplateService.contractTemplateById(input.templateId);
    const { format } = await this.settings();
    const code = mode === 'amend' ? source.code : await nextContractNumber(format, new Date().getUTCFullYear());
    const doc = await contractRepository.create(
      {
        code,
        referenceNumber: source.referenceNumber,
        employeeId: source.employeeId,
        employeeName: source.employeeName,
        employeeCode: source.employeeCode,
        branchId: source.branchId,
        typeId: source.typeId,
        templateKey: template.key,
        templateId: template._id,
        pinnedTemplateVersion: null,
        templateLanguage: template.language,
        status: 'draft',
        contractVersion: mode === 'amend' ? source.contractVersion + 1 : 1,
        parentContractId: mode === 'renew' ? source._id : source.parentContractId,
        supersededById: null,
        startDate: dateOnly(input.startDate),
        endDate: input.endDate === null ? null : dateOnly(input.endDate),
        overrides: personalOverrides(input.overrides),
        variables: [],
        renderedHtml: null,
        generation: { status: 'idle', error: null, requestedAt: null, completedAt: null, integrity: null, pdfFileId: null },
        signers: [],
        approval: (await this.settings()).requireApproval ? { required: true, steps: [] } : null,
        attachments: [],
        terminatedAt: null,
        terminatedBy: null,
        terminationReason: null,
        expiryNoticeSentAt: null,
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: mode === 'amend' ? 'contractAmended' : 'contractRenewed',
      changes: [{ field: 'sourceContractId', old: null, new: String(source._id) }],
    });
    await this.recordEmployeeActivity(doc, mode === 'amend' ? 'hr.contract.amendDrafted' : 'hr.contract.renewDrafted');
    await emit(mode === 'amend' ? HrContractEvents.Amended : HrContractEvents.Renewed, {
      contractId: String(doc._id),
      sourceContractId: String(source._id),
      code: doc.code,
    });
    return doc;
  }

  async amend(ctx: AuthContext, id: string, input: AmendOrRenewContract, scope: ScopeSelector): Promise<ContractDoc> {
    const source = await contractRepository.getById(id, scope);
    if (!['active', 'signed'].includes(source.status)) {
      throw new BusinessRuleError('only an active or signed contract can be amended');
    }
    if (source.supersededById !== null) throw new BusinessRuleError('this version is already superseded');
    return this.spawnVersion(ctx, source, input, 'amend');
  }

  async renew(ctx: AuthContext, id: string, input: AmendOrRenewContract, scope: ScopeSelector): Promise<ContractDoc> {
    const source = await contractRepository.getById(id, scope);
    if (!['active', 'signed', 'expired'].includes(source.status)) {
      throw new BusinessRuleError('only an active, signed or expired contract can be renewed');
    }
    if (source.supersededById !== null) throw new BusinessRuleError('this contract is already superseded');
    return this.spawnVersion(ctx, source, input, 'renew');
  }

  async terminate(ctx: AuthContext, id: string, input: TerminateContract, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (!['active', 'signed'].includes(doc.status)) {
      throw new BusinessRuleError('only an active or signed contract can be terminated');
    }
    const after = await contractRepository.updateById(
      id,
      {
        status: 'terminated',
        terminatedAt: dateOnly(input.date),
        terminatedBy: new Types.ObjectId(ctx.userId),
        terminationReason: input.reason,
      },
      { by: ctx.userId, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: doc.status, new: 'terminated' }],
    });
    await this.recordEmployeeActivity(after, 'hr.contract.terminated');
    await emit(HrContractEvents.Terminated, { contractId: id, code: doc.code, reason: input.reason });
    return after;
  }

  async archive(ctx: AuthContext, id: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    if (!['amended', 'renewed', 'terminated', 'expired'].includes(doc.status)) {
      throw new BusinessRuleError('only a superseded, terminated or expired contract can be archived');
    }
    const after = await contractRepository.updateById(id, { status: 'archived' }, { by: ctx.userId, version });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: doc.status, new: 'archived' }],
    });
    return after;
  }

  // ── Attachments (A6) ───────────────────────────────────────────────────────

  async addAttachment(ctx: AuthContext, id: string, input: AddContractAttachment, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    const attachment = {
      attachmentId: new Types.ObjectId(),
      fileId: new Types.ObjectId(input.fileId),
      category: input.category,
      label: input.label,
      addedBy: new Types.ObjectId(ctx.userId),
      addedAt: new Date(),
    };
    const after = await contractRepository.updateById(
      id,
      { attachments: [...doc.attachments, attachment] },
      { by: ctx.userId, version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'attachment', old: null, new: `${input.category}:${input.label}` }],
    });
    return after;
  }

  /** Multipart path: store the binary via the platform Files service, then attach (A6). */
  async uploadAttachment(
    ctx: AuthContext,
    id: string,
    input: Omit<AddContractAttachment, 'fileId'>,
    version: number,
    binary: UploadedBinary,
    scope: ScopeSelector,
  ): Promise<ContractDoc> {
    await contractRepository.getById(id, scope); // scope check before storing bytes
    const category = await fileCategoryService.ensure({
      key: 'hr.contractAttachments',
      name: { ar: 'مرفقات العقود', en: 'Contract attachments' },
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      maxSizeMb: 20,
      retentionDays: null,
    });
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'contract',
        entityId: id,
        categoryId: String(category._id),
        displayName: input.label,
        visibility: 'private',
        tags: [],
      },
      binary,
    );
    return this.addAttachment(
      ctx,
      id,
      { fileId: String(file._id), category: input.category, label: input.label },
      version,
      scope,
    );
  }

  async removeAttachment(ctx: AuthContext, id: string, attachmentId: string, version: number, scope: ScopeSelector): Promise<ContractDoc> {
    const doc = await contractRepository.getById(id, scope);
    this.assertMutable(doc); // A6 — removal is blocked once signed/archived
    const after = await contractRepository.updateById(
      id,
      { attachments: doc.attachments.filter((a) => String(a.attachmentId) !== attachmentId) },
      { by: ctx.userId, version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'attachmentRemoved', old: attachmentId, new: null }],
    });
    return after;
  }

  // ── Preview (D6/A18) + reads ───────────────────────────────────────────────

  async preview(ctx: AuthContext, input: PreviewContract, scope: ScopeSelector): Promise<ContractPreviewDto> {
    const overrides = fromOverridePairs(input.overrides);
    const issues: ContractVariableIssueDto[] = [];

    // The render source: a SAVED version, or the editor's UNSAVED form state — the
    // preview never requires saving first; problems are reported, never blocking.
    let source: { sections: TemplateSections; signatures: SignatureBlock[]; language: 'ar' | 'en' };
    let placeholders: string[];
    let kind: ContractTemplateKind = 'contract';
    if (input.inlineTemplate !== undefined) {
      const sections = {
        header: sanitizeTemplateHtml(input.inlineTemplate.sections.header),
        body: sanitizeTemplateHtml(input.inlineTemplate.sections.body),
        footer: sanitizeTemplateHtml(input.inlineTemplate.sections.footer),
      };
      placeholders = extractPlaceholders(`${sections.header}\n${sections.body}\n${sections.footer}`);
      for (const key of placeholders.filter((k) => !CATALOG_KEYS.has(k))) {
        issues.push({
          placeholder: key,
          source: 'template',
          reason: 'unknown placeholder — not in the variable catalog',
        });
      }
      placeholders = placeholders.filter((k) => CATALOG_KEYS.has(k));
      source = {
        sections,
        signatures: input.inlineTemplate.signatures,
        language: input.inlineTemplate.language,
      };
      kind = input.inlineTemplate.kind;
    } else {
      if (input.templateId === undefined) {
        throw new BusinessRuleError('templateId or inlineTemplate is required'); // schema-guaranteed
      }
      // A form previews like a contract — the editor shows both the same way (A27).
      const template = await contractTemplateService.getById(input.templateId);
      source = template;
      placeholders = template.placeholders;
      kind = printSettings(template).kind;
    }
    // A27 — a form previews inside the letterhead it prints in; a contract as it generates.
    const render = async (values: ContractVariableValue[]): Promise<string> =>
      kind === 'form'
        ? renderFormHtml(source, values, await letterheadFor(source.language))
        : renderContractHtml(source, values, { branding });

    const branding = await contractBrandingService.resolveRenderBranding(ctx, source.language);
    if (input.employeeId === undefined) {
      // Template-editor sample render: catalog sample values through the SAME renderer,
      // so the A18 preview ≡ final guarantee extends to template authoring.
      const values = placeholders.map((key) => {
        const entry = CONTRACT_VARIABLE_CATALOG.find((v) => v.key === key);
        return {
          key,
          value: overrides[key] ?? entry?.sample ?? '',
          source: (entry?.source ?? 'contract') as ContractVariableSource,
          overriddenBy: null,
        };
      });
      return { html: await render(values), issues };
    }
    const employee = await employeeService.getById(input.employeeId, scope);
    const { values, issues: resolutionIssues } = await resolveContractVariables(placeholders, {
      employee,
      code: '—',
      startDate: input.startDate ?? '',
      endDate: input.endDate ?? null,
      language: source.language,
      overrides,
      overriddenBy: null,
    });
    return { html: await render(values), issues: [...issues, ...resolutionIssues] };
  }

  /** The immutable snapshot (A20) — every export reads THIS, never a fresh render. */
  async documentHtml(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<string> {
    const doc = await contractRepository.getById(id, scope);
    if (doc.renderedHtml === null) throw new NotFoundError('the contract has no generated document yet');
    await auditService.record({
      entityRef: entityRef(id),
      action: 'export',
      changes: [{ field: 'format', old: null, new: 'html' }],
      actor: { userId: ctx.userId, ip: null, userAgent: null },
    });
    return doc.renderedHtml;
  }

  async getById(id: string, scope: ScopeSelector): Promise<ContractDoc> {
    return contractRepository.getById(id, scope);
  }

  async list(query: ListContractsQuery, scope: ScopeSelector): Promise<Paginated<ContractDoc>> {
    return contractRepository.listPage(query, scope);
  }

  async listForEmployee(employeeId: string): Promise<ContractDoc[]> {
    return contractRepository.listForEmployee(employeeId);
  }

  // ── Sweeps (D11) ───────────────────────────────────────────────────────────

  /**
   * The leavers among a batch of contracts (P-HR-SEP F1) — ONE read for the whole sweep.
   *
   * Both sweeps below filter on the CONTRACT's status and its end date, and neither of those
   * facts changes when the holder leaves. So a contract running to June, held by somebody who
   * resigned in March, is still «active, ending soon» as far as this collection is concerned —
   * and the sweeps would say two false things about it: a renewal notice in May to everybody
   * holding `contract.view`, and an `expired` stamp in June, when the contract did not run to its
   * end at all. It ended when the employment did.
   *
   * WHAT THIS DOES NOT DO IS CHANGE THE CONTRACT'S STATUS (P-HR-SEP D3). `terminate` records a
   * person, a date and a required reason, and emits `hr.contract.terminated` — it is a legal act
   * on a document that may be produced in a dispute, and a sweep is not a signatory. Whether an
   * exit should terminate the contract is a Business decision, recorded as §6 Q1 and not taken
   * here. Stopping the system from asserting something untrue needs no such decision.
   */
  private async exitedHolders(docs: readonly ContractDoc[]): Promise<Set<string>> {
    if (docs.length === 0) return new Set<string>();
    return employeeRepository.listExitedIdsSystem([
      ...new Set(docs.map((doc) => String(doc.employeeId))),
    ]);
  }

  async expireOverdue(): Promise<number> {
    const candidates = await contractRepository.findOverdue(new Date());
    const exited = await this.exitedHolders(candidates);
    const overdue = candidates.filter((doc) => !exited.has(String(doc.employeeId)));
    for (const doc of overdue) {
      await contractRepository.systemSet(String(doc._id), { status: 'expired' });
      await auditService.record({
        entityRef: entityRef(String(doc._id)),
        action: 'statusChange',
        changes: [{ field: 'status', old: doc.status, new: 'expired' }],
      });
      await this.recordEmployeeActivity(doc, 'hr.contract.expired');
      await emit(HrContractEvents.Expired, { contractId: String(doc._id), code: doc.code });
    }
    return overdue.length;
  }

  async notifyExpiring(): Promise<number> {
    const { noticeDays } = await this.settings();
    const candidates = await contractRepository.findExpiringSoon(noticeDays);
    const exited = await this.exitedHolders(candidates);
    // A leaver's contract is skipped WITHOUT stamping `expiryNoticeSentAt`: the marker means «this
    // one has been noticed», and writing it here would mean a rehire's contract could never be
    // noticed again. Skipping costs one query per sweep; a wrongly-consumed marker is permanent.
    const soon = candidates.filter((doc) => !exited.has(String(doc.employeeId)));
    for (const doc of soon) {
      await notificationsService
        .notify({
          template: HrContractTemplates.ExpiringSoon,
          to: { permission: 'contract.view', scope: 'organization' },
          data: { code: doc.code, employeeName: doc.employeeName, endDate: isoOf(doc.endDate) ?? '' },
          entityRef: entityRef(String(doc._id)),
        })
        .catch(() => undefined);
      await contractRepository.systemSet(String(doc._id), { expiryNoticeSentAt: new Date() });
    }
    return soon.length;
  }

  // ── DTO ────────────────────────────────────────────────────────────────────

  toDto(doc: ContractDoc): ContractDto {
    const overrides = fromOverridePairs(doc.overrides);
    return {
      id: String(doc._id),
      code: doc.code,
      referenceNumber: doc.referenceNumber,
      employeeId: String(doc.employeeId),
      employeeName: doc.employeeName,
      employeeCode: doc.employeeCode,
      typeId: String(doc.typeId),
      typeName: { ar: '', en: '' }, // filled by the controller via the type catalog
      templateId: String(doc.templateId),
      pinnedTemplateVersion: doc.pinnedTemplateVersion,
      templateLanguage: doc.templateLanguage,
      status: doc.status,
      contractVersion: doc.contractVersion,
      parentContractId: doc.parentContractId === null ? null : String(doc.parentContractId),
      supersededById: doc.supersededById === null ? null : String(doc.supersededById),
      startDate: isoOf(doc.startDate) ?? '',
      endDate: isoOf(doc.endDate),
      variables: doc.variables.map((v) => ({
        key: v.key,
        value: v.value,
        source: v.source,
        overriddenBy: v.overriddenBy === null ? null : String(v.overriddenBy),
      })),
      overrides,
      generation: {
        status: doc.generation.status,
        error: doc.generation.error,
        requestedAt: doc.generation.requestedAt?.toISOString() ?? null,
        completedAt: doc.generation.completedAt?.toISOString() ?? null,
        integrity:
          doc.generation.integrity === null
            ? null
            : {
                sha256: doc.generation.integrity.sha256,
                generatedAt: doc.generation.integrity.generatedAt.toISOString(),
                generatorVersion: doc.generation.integrity.generatorVersion,
                templateVersion: doc.generation.integrity.templateVersion,
                contractVersion: doc.generation.integrity.contractVersion,
              },
        pdfFileId: doc.generation.pdfFileId === null ? null : String(doc.generation.pdfFileId),
      },
      signers: doc.signers.map((s) => ({
        key: s.key,
        label: s.label,
        status: s.status,
        method: s.method,
        signedAt: s.signedAt?.toISOString() ?? null,
        recordedBy: s.recordedBy === null ? null : String(s.recordedBy),
        evidenceFileId: s.evidenceFileId === null ? null : String(s.evidenceFileId),
        note: s.note,
      })),
      approval:
        doc.approval === null
          ? null
          : {
              required: doc.approval.required,
              steps: doc.approval.steps.map((s) => ({
                step: s.step,
                decidedBy: String(s.decidedBy),
                decision: s.decision,
                note: s.note,
                at: s.at.toISOString(),
              })),
            },
      attachments: doc.attachments.map((a) => ({
        id: String(a.attachmentId),
        fileId: String(a.fileId),
        category: a.category,
        label: a.label,
        addedBy: String(a.addedBy),
        addedAt: a.addedAt.toISOString(),
      })),
      terminatedAt: doc.terminatedAt?.toISOString() ?? null,
      terminatedBy: doc.terminatedBy === null ? null : String(doc.terminatedBy),
      terminationReason: doc.terminationReason,
      hasSnapshot: doc.renderedHtml !== null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      version: doc.__v,
    };
  }
}

export const contractService = new ContractService();
