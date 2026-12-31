// Router: authenticate → authorize → validate → thin handlers (ADR-003). Reads under
// contract.view (branch-scoped), lifecycle actions each under their own grant; the
// document/PDF exports are audited under contract.print (A12 list search included).
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ErrorCodes,
  AddContractAttachmentSchema,
  AmendOrRenewContractSchema,
  ContractVersionOnlySchema,
  CreateContractSchema,
  DecideContractApprovalSchema,
  CandidateBulkSchema,
  EmployeeCodeCheckQuerySchema,
  type EmployeeCodeCheckQuery,
  EmployeeBulkSchema,
  RenderEmployeeBulkSchema,
  type EmployeeBulk,
  type RenderEmployeeBulk,
  UpdateJobPapersSchema,
  type UpdateJobPapers,
  UpdateInsuranceJobTitleSchema,
  type UpdateInsuranceJobTitle,
  HireCandidateSchema,
  RenderCandidateBulkSchema,
  type CandidateBulk,
  type RenderCandidateBulk,
  HiringPackRequestSchema,
  RenderCandidatePapersSchema,
  UpdateEmployeePaperValuesSchema,
  PreviewEmployeePaperSchema,
  type UpdateEmployeePaperValues,
  type PreviewEmployeePaper,
  UpdateCandidateDraftSchema,
  type HireCandidate,
  type RenderCandidatePapers,
  type UpdateCandidateDraft,
  ListContractsQuerySchema,
  PreviewContractSchema,
  SignContractBlockSchema,
  TerminateContractSchema,
  UpdateContractDraftSchema,
  objectId,
  type AddContractAttachment,
  type AmendOrRenewContract,
  type ContractVersionOnly,
  type CreateContract,
  type DecideContractApproval,
  type HiringPackRequest,
  type ListContractsQuery,
  type PreviewContract,
  type SignContractBlock,
  type TerminateContract,
  type UpdateContractDraft,
  VerifyContractQuerySchema,
  type VerifyContractQuery,
  integer,
  zod3CoercedNumber,
  zod3Number,
} from '@ecms/contracts';
import { AppError, BusinessRuleError } from '../../../../shared/errors';
import { asyncHandler, created, ok, okPage, validate, validated } from '../../../../platform/web';
import { authContext, authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { fileService } from '../../../../platform/files';
import { scopeSelector } from '../../../../shared/types';
import { CONTRACT_VARIABLE_CATALOG } from '../shared/variable-catalog';
import { employeeService } from '../../employee-management/employees';
import { contractTypeService } from '../contract-types';
import { contractService } from './contract.service';
import { hiringPackService } from './hiring-pack.service';
import { candidateDraftService } from '../candidates';
import { jobPapersService } from '../job-papers';
import { insuranceJobTitleService } from '../insurance-job-titles';
import { verifyContract } from './contract-verify';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();
/** Multipart fields arrive as strings — coerce the concurrency version. */
const UploadAttachmentFieldsSchema = AddContractAttachmentSchema.omit({ fileId: true }).extend({
  version: zod3CoercedNumber().check(integer()).min(0),
});

const ATTACHMENT_MAX_MB = 20;
const multipartSingle = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ATTACHMENT_MAX_MB * 1024 * 1024, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(ErrorCodes.FILE_TOO_LARGE, 422, `File exceeds the ${ATTACHMENT_MAX_MB} MB cap`));
        return;
      }
      next(error);
    });
  };
};

type IdParam = { id: string };

/** DTO + the type name filled from the catalog (kept out of the hot mapper). */
const withTypeName = async (docId: string, ctx: ReturnType<typeof authContext>) => {
  const doc = await contractService.getById(docId, scopeSelector(ctx, 'contract.view'));
  const dto = contractService.toDto(doc);
  const type = await contractTypeService.getById(dto.typeId).catch(() => null);
  if (type !== null) dto.typeName = type.name;
  return dto;
};

const listContracts = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListContractsQuery>(req);
  const page = await contractService.list(query, scopeSelector(ctx, 'contract.view'));
  const types = new Map((await contractTypeService.listAll()).map((t) => [String(t._id), t.name]));
  okPage(res, page, (doc) => {
    const dto = contractService.toDto(doc);
    dto.typeName = types.get(dto.typeId) ?? dto.typeName;
    return dto;
  });
};

const getContract = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await withTypeName(params.id, ctx));
};

const listContractVariables = async (_req: Request, res: Response): Promise<void> => {
  ok(res, CONTRACT_VARIABLE_CATALOG);
};

/** A23 — PUBLIC document verification (the QR target). Non-PII by design. */
const verifyContractHandler = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, VerifyContractQuery>(req);
  ok(res, await verifyContract(query.code, query.key));
};

const createContract = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateContract>(req);
  const doc = await contractService.createDraft(ctx, body, scopeSelector(ctx, 'contract.create'));
  created(res, contractService.toDto(doc), `/api/v1/hr/contracts/${String(doc._id)}`);
};

const previewContract = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<PreviewContract>(req);
  ok(res, await contractService.preview(ctx, body, scopeSelector(ctx, 'contract.create')));
};

const act =
  <T>(fn: (ctx: ReturnType<typeof authContext>, id: string, body: T) => Promise<unknown>) =>
  async (req: Request, res: Response): Promise<void> => {
    const ctx = authContext(req);
    const { body, params } = validated<T, never, IdParam>(req);
    await fn(ctx, params.id, body);
    ok(res, await withTypeName(params.id, ctx));
  };

/**
 * «مستندات التعيين» (A27) — the employee's contract and every form for the job, as one printable
 * document. A POST because it may MAKE the contract when there is none yet (create + generate,
 * under the caller's own contract keys).
 */
const hiringPack = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<HiringPackRequest>(req);
  ok(
    res,
    await hiringPackService.build(
      ctx,
      body.employeeId,
      scopeSelector(ctx, 'contract.print'),
      body.keys,
      body.copies,
      body.approve,
    ),
  );
};

/** A28 — the employee's «طباعة العقد والمستندات» tab: their job's papers and their contract. */
const employeePapers = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, { employeeId: string }>(req);
  ok(res, await hiringPackService.papersFor(ctx, params.employeeId, scopeSelector(ctx, 'contract.print')));
};

/** A28 — «تعديل» on the employee's tab: keep the values typed in for their papers. */
const saveEmployeePaperValues = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateEmployeePaperValues, never, { employeeId: string }>(req);
  ok(res, await hiringPackService.saveValues(ctx, params.employeeId, body, scopeSelector(ctx, 'contract.print')));
};

/** A28 — one of the employee's papers as it would print now; nothing is made or recorded. */
const previewEmployeePaper = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<PreviewEmployeePaper, never, { employeeId: string }>(req);
  ok(res, await hiringPackService.preview(ctx, params.employeeId, body.key, scopeSelector(ctx, 'contract.print')));
};

// ── A28 — «عقد جديد» for a candidate, before the hire ─────────────────────────

const OfferParamSchema = z.object({ offerId: objectId() }).strict();
const EmployeeParamSchema = z.object({ employeeId: objectId() }).strict();
type OfferParam = { offerId: string };

const openCandidate = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, OfferParam>(req);
  ok(res, await candidateDraftService.open(ctx, params.offerId, scopeSelector(ctx, 'contract.print')));
};

/** The last employee's code as it stands now. Read on its own, so an open page can keep it current. */
const lastEmployeeCode = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await employeeService.lastRegisteredCode());
};

/** Is the code typed for this candidate free? Behind the page's own key, not the register screen's. */
const checkCandidateCode = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query, params } = validated<never, EmployeeCodeCheckQuery, OfferParam>(req);
  ok(res, await candidateDraftService.checkCode(params.offerId, query.code, scopeSelector(ctx, 'contract.print')));
};

const updateCandidate = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateCandidateDraft, never, OfferParam>(req);
  ok(res, await candidateDraftService.update(ctx, params.offerId, body, scopeSelector(ctx, 'contract.print')));
};

const renderCandidate = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<RenderCandidatePapers, never, OfferParam>(req);
  ok(res, await candidateDraftService.render(ctx, params.offerId, body, scopeSelector(ctx, 'contract.print')));
};

const bulkOpenCandidates = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CandidateBulk>(req);
  ok(res, await candidateDraftService.bulkOpen(ctx, body.offerIds, scopeSelector(ctx, 'contract.print')));
};

const bulkRenderCandidates = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<RenderCandidateBulk>(req);
  ok(res, await candidateDraftService.bulkRender(ctx, body, scopeSelector(ctx, 'contract.print')));
};

// A28 — «المعينون»: the same «طباعة لكل المحدد», for people already employed.
const bulkOpenEmployees = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<EmployeeBulk>(req);
  ok(res, await hiringPackService.bulkOpen(body.employeeIds, scopeSelector(ctx, 'contract.print')));
};

const bulkRenderEmployees = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<RenderEmployeeBulk>(req);
  ok(res, await hiringPackService.bulkRender(ctx, body, scopeSelector(ctx, 'contract.print')));
};

const hireCandidate = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<HireCandidate, never, OfferParam>(req);
  ok(
    res,
    await candidateDraftService.hire(ctx, params.offerId, body, {
      employee: scopeSelector(ctx, 'employee.create'),
      contract: scopeSelector(ctx, 'contract.create'),
    }),
  );
};

const documentHtml = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const html = await contractService.documentHtml(ctx, params.id, scopeSelector(ctx, 'contract.view'));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
};

const pdfTicket = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const doc = await contractService.getById(params.id, scopeSelector(ctx, 'contract.view'));
  if (doc.generation.pdfFileId === null) {
    ok(res, { ready: false, ticket: null });
    return;
  }
  ok(res, { ready: true, ticket: await fileService.issueDownloadTicket(ctx, String(doc.generation.pdfFileId)) });
};

const deleteDraft = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await contractService.deleteDraft(ctx, params.id, scopeSelector(ctx, 'contract.create'));
  res.status(204).end();
};

const uploadAttachment = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<
    Omit<AddContractAttachment, 'fileId'> & { version: number },
    never,
    IdParam
  >(req);
  const file = req.file;
  if (file === undefined) throw new BusinessRuleError('a file part named "file" is required');
  await contractService.uploadAttachment(
    ctx,
    params.id,
    { category: body.category, label: body.label },
    body.version,
    { originalName: file.originalname, mime: file.mimetype, size: file.size, buffer: file.buffer },
    scopeSelector(ctx, 'contract.create'),
  );
  ok(res, await withTypeName(params.id, ctx));
};

const removeAttachment = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<ContractVersionOnly, never, { id: string; attachmentId: string }>(req);
  await contractService.removeAttachment(
    ctx, params.id, params.attachmentId, body.version, scopeSelector(ctx, 'contract.terminate'),
  );
  ok(res, await withTypeName(params.id, ctx));
};

const listInsuranceJobTitles = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await insuranceJobTitleService.list());
};

const saveInsuranceJobTitle = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateInsuranceJobTitle, never, { jobTitleId: string }>(req);
  ok(res, await insuranceJobTitleService.update(ctx, params.jobTitleId, body));
};

const listJobPapers = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await jobPapersService.list());
};

const saveJobPapers = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<UpdateJobPapers>(req);
  ok(res, await jobPapersService.update(ctx, body));
};

export const buildContractsRouter = (): Router => {
  const router = Router();
  const guard = (permission: string) => [authenticate, authorize(permission)] as const;

  router.get('/', ...guard('contract.view'), validate({ query: ListContractsQuerySchema }), asyncHandler(listContracts));
  router.get('/variables', ...guard('contract.view'), asyncHandler(listContractVariables));
  // A23 — public (no authenticate): anyone scanning the QR can verify authenticity.
  router.get('/verify', validate({ query: VerifyContractQuerySchema }), asyncHandler(verifyContractHandler));
  router.post('/', ...guard('contract.create'), validate({ body: CreateContractSchema }), asyncHandler(createContract));
  // Preview also serves the template editor's sample render (no employeeId in the body).
  router.post('/preview', authenticate, authorizeAny('contract.create', 'contractTemplate.manage'),
    validate({ body: PreviewContractSchema }), asyncHandler(previewContract));
  router.post('/hiring-pack', ...guard('contract.print'), validate({ body: HiringPackRequestSchema }),
    asyncHandler(hiringPack));
  router.get('/employee-papers/:employeeId', ...guard('contract.print'),
    validate({ params: EmployeeParamSchema }), asyncHandler(employeePapers));
  router.patch('/employee-papers/:employeeId/values', ...guard('contract.print'),
    validate({ body: UpdateEmployeePaperValuesSchema, params: EmployeeParamSchema }), asyncHandler(saveEmployeePaperValues));
  router.post('/employee-papers/:employeeId/preview', ...guard('contract.print'),
    validate({ body: PreviewEmployeePaperSchema, params: EmployeeParamSchema }), asyncHandler(previewEmployeePaper));
  // A28 — «مسميات الوظائف لدى التأمينات»: each job's title at the insurance authority. Before '/:id'.
  router.get('/insurance-job-titles', ...guard('insuranceJobTitle.manage'), asyncHandler(listInsuranceJobTitles));
  router.patch('/insurance-job-titles/:jobTitleId', ...guard('insuranceJobTitle.manage'),
    validate({ body: UpdateInsuranceJobTitleSchema, params: z.object({ jobTitleId: objectId() }).strict() }),
    asyncHandler(saveInsuranceJobTitle));
  // A28 — «مستندات الوظائف»: every job beside every paper; what each job prints. Before '/:id'.
  router.get('/job-papers', ...guard('contractTemplate.manage'), asyncHandler(listJobPapers));
  router.patch('/job-papers', ...guard('contractTemplate.manage'), validate({ body: UpdateJobPapersSchema }),
    asyncHandler(saveJobPapers));
  // Before the `:offerId` routes, so «bulk» is never read as an offer id.
  router.post('/candidates/bulk/open', ...guard('contract.print'), validate({ body: CandidateBulkSchema }),
    asyncHandler(bulkOpenCandidates));
  router.post('/candidates/bulk/render', ...guard('contract.print'), validate({ body: RenderCandidateBulkSchema }),
    asyncHandler(bulkRenderCandidates));
  router.post('/employees/bulk/open', ...guard('contract.print'), validate({ body: EmployeeBulkSchema }),
    asyncHandler(bulkOpenEmployees));
  router.post('/employees/bulk/render', ...guard('contract.print'), validate({ body: RenderEmployeeBulkSchema }),
    asyncHandler(bulkRenderEmployees));
  router.post('/candidates/:offerId/open', ...guard('contract.print'), validate({ params: OfferParamSchema }),
    asyncHandler(openCandidate));
  router.get('/candidates/last-code', ...guard('contract.print'), asyncHandler(lastEmployeeCode));
  router.get('/candidates/:offerId/code-check', ...guard('contract.print'),
    validate({ query: EmployeeCodeCheckQuerySchema, params: OfferParamSchema }), asyncHandler(checkCandidateCode));
  router.patch('/candidates/:offerId', ...guard('contract.print'),
    validate({ body: UpdateCandidateDraftSchema, params: OfferParamSchema }), asyncHandler(updateCandidate));
  router.post('/candidates/:offerId/render', ...guard('contract.print'),
    validate({ body: RenderCandidatePapersSchema, params: OfferParamSchema }), asyncHandler(renderCandidate));
  router.post('/candidates/:offerId/hire', ...guard('employee.create'),
    validate({ body: HireCandidateSchema, params: OfferParamSchema }), asyncHandler(hireCandidate));
  router.get('/:id', ...guard('contract.view'), validate({ params: IdParamSchema }), asyncHandler(getContract));
  router.patch('/:id', ...guard('contract.create'), validate({ body: UpdateContractDraftSchema, params: IdParamSchema }),
    asyncHandler(act<UpdateContractDraft>((ctx, id, body) => contractService.updateDraft(ctx, id, body, scopeSelector(ctx, 'contract.create')))));
  router.delete('/:id', ...guard('contract.create'), validate({ params: IdParamSchema }), asyncHandler(deleteDraft));
  router.post('/:id/submit', ...guard('contract.create'), validate({ body: ContractVersionOnlySchema, params: IdParamSchema }),
    asyncHandler(act<ContractVersionOnly>((ctx, id, body) => contractService.submitForApproval(ctx, id, body.version, scopeSelector(ctx, 'contract.create')))));
  router.post('/:id/approval', ...guard('contract.approve'), validate({ body: DecideContractApprovalSchema, params: IdParamSchema }),
    asyncHandler(act<DecideContractApproval>((ctx, id, body) => contractService.decideApproval(ctx, id, body, scopeSelector(ctx, 'contract.approve')))));
  router.post('/:id/generate', ...guard('contract.generate'), validate({ body: ContractVersionOnlySchema, params: IdParamSchema }),
    asyncHandler(act<ContractVersionOnly>((ctx, id, body) => contractService.generate(ctx, id, body.version, scopeSelector(ctx, 'contract.generate')))));
  router.post('/:id/generate/retry', ...guard('contract.generate'), validate({ body: ContractVersionOnlySchema, params: IdParamSchema }),
    asyncHandler(act<ContractVersionOnly>((ctx, id, body) => contractService.retryPdf(ctx, id, body.version, scopeSelector(ctx, 'contract.generate')))));
  router.post('/:id/sign', ...guard('contract.generate'), validate({ body: SignContractBlockSchema, params: IdParamSchema }),
    asyncHandler(act<SignContractBlock>((ctx, id, body) => contractService.signBlock(ctx, id, body, scopeSelector(ctx, 'contract.generate')))));
  router.post('/:id/amend', ...guard('contract.amend'), validate({ body: AmendOrRenewContractSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const ctx = authContext(req);
      const { body, params } = validated<AmendOrRenewContract, never, IdParam>(req);
      const doc = await contractService.amend(ctx, params.id, body, scopeSelector(ctx, 'contract.amend'));
      created(res, contractService.toDto(doc), `/api/v1/hr/contracts/${String(doc._id)}`);
    }));
  router.post('/:id/renew', ...guard('contract.renew'), validate({ body: AmendOrRenewContractSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const ctx = authContext(req);
      const { body, params } = validated<AmendOrRenewContract, never, IdParam>(req);
      const doc = await contractService.renew(ctx, params.id, body, scopeSelector(ctx, 'contract.renew'));
      created(res, contractService.toDto(doc), `/api/v1/hr/contracts/${String(doc._id)}`);
    }));
  router.post('/:id/terminate', ...guard('contract.terminate'), validate({ body: TerminateContractSchema, params: IdParamSchema }),
    asyncHandler(act<TerminateContract>((ctx, id, body) => contractService.terminate(ctx, id, body, scopeSelector(ctx, 'contract.terminate')))));
  router.post('/:id/archive', ...guard('contract.terminate'), validate({ body: ContractVersionOnlySchema, params: IdParamSchema }),
    asyncHandler(act<ContractVersionOnly>((ctx, id, body) => contractService.archive(ctx, id, body.version, scopeSelector(ctx, 'contract.terminate')))));
  router.post('/:id/attachments', ...guard('contract.create'),
    validate({ body: AddContractAttachmentSchema.extend({ version: zod3Number().check(integer()).min(0) }), params: IdParamSchema }),
    asyncHandler(act<AddContractAttachment & { version: number }>((ctx, id, body) =>
      contractService.addAttachment(ctx, id, body, body.version, scopeSelector(ctx, 'contract.create')))));
  router.post('/:id/attachments/upload', ...guard('contract.create'), multipartSingle(),
    validate({ body: UploadAttachmentFieldsSchema, params: IdParamSchema }), asyncHandler(uploadAttachment));
  router.delete('/:id/attachments/:attachmentId', ...guard('contract.terminate'),
    validate({ body: ContractVersionOnlySchema, params: AttachmentParamSchema }), asyncHandler(removeAttachment));
  router.get('/:id/document', ...guard('contract.print'), validate({ params: IdParamSchema }), asyncHandler(documentHtml));
  router.get('/:id/pdf', ...guard('contract.print'), validate({ params: IdParamSchema }), asyncHandler(pdfTicket));

  return router;
};
