// TanStack Query hooks for the Contracts app (ADR-013). Contract mutations invalidate the
// whole hr subtree (lists, the detail, the employee tab and the templates all move together);
// the contract detail polls while an async generation is in flight (A13 UI progress).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EMPLOYEE_CODE_PATTERN,
  type AddContractAttachment,
  type AmendOrRenewContract,
  type CloneContractTemplate,
  type ContractDto,
  type CreateContract,
  type CreateContractTemplate,
  type CreateContractType,
  type DecideContractApproval,
  type HiringPackDto,
  type PaperCopies,
  type PreviewContract,
  type RenderCandidateBulk,
  type RenderEmployeeBulk,
  type SaveHiringPaperSettingsInput,
  type UpdateJobPapers,
  type UpdateInsuranceJobTitle,
  type RenderCandidatePapers,
  type SignContractBlock,
  type TerminateContract,
  type UpdateCandidateDraft,
  type UpdateEmployeePaperValues,
  type UpdateContractBranding,
  type UpdateContractDraft,
  type UpdateContractTemplate,
  type UpdateContractType,
} from '@ecms/contracts';
import { toastFailure, toastUnlessUnanswered } from '../../../../shared/lib/query-client';
import { detailKey, listKey } from '../../../../shared/lib/query-keys';
import * as api from './contract-api';
import { type ContractListParams } from './contract-api';

const MODULE = 'hr';
const FEATURE = 'contracts';
const ROOT = [MODULE, FEATURE] as const;

const generationInFlight = (c: ContractDto | undefined): boolean =>
  c !== undefined && (c.generation.status === 'queued' || c.generation.status === 'rendering');

export const useContracts = (params: ContractListParams) =>
  useQuery({
    queryKey: listKey(MODULE, FEATURE, params),
    queryFn: () => api.listContracts(params),
    placeholderData: (prev) => prev,
  });

export const useContract = (id: string) =>
  useQuery({
    queryKey: detailKey(MODULE, FEATURE, id),
    queryFn: () => api.getContract(id),
    enabled: id !== '',
    // A13 — keep the generation progress live without manual refreshes.
    refetchInterval: (query) => (generationInFlight(query.state.data) ? 2500 : false),
  });

export const useEmployeeContracts = (employeeId: string) =>
  useQuery({
    queryKey: [...ROOT, 'byEmployee', employeeId],
    queryFn: () => api.listContracts({ employeeId, pageSize: 50 }),
    enabled: employeeId !== '',
  });

export const useContractVariables = () =>
  useQuery({ queryKey: [...ROOT, 'variables'], queryFn: api.listContractVariables, staleTime: 5 * 60_000 });

export const useContractTypes = () =>
  useQuery({ queryKey: listKey(MODULE, 'contractTypes', {}), queryFn: api.listContractTypes, staleTime: 60_000 });

export const useContractTemplates = (enabled = true) =>
  useQuery({ queryKey: listKey(MODULE, 'contractTemplates', {}), queryFn: api.listContractTemplates, enabled });

export const useContractTemplate = (id: string) =>
  useQuery({
    queryKey: detailKey(MODULE, 'contractTemplates', id),
    queryFn: () => api.getContractTemplate(id),
    enabled: id !== '',
  });

export const useTemplateVersions = (key: string) =>
  useQuery({
    queryKey: [...ROOT, 'templateVersions', key],
    queryFn: () => api.listTemplateVersions(key),
    enabled: key !== '',
  });

const useContractsInvalidation = () => {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: [MODULE] });
  };
};

// ── Contract lifecycle mutations ────────────────────────────────────────────

export const useCreateContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({ mutationFn: (body: CreateContract) => api.createContract(body), onSuccess: invalidate });
};

// The previews below are drawn by the page itself, after each edit or as the paper opens: one that
// met no answer while not online is not toasted (the offline banner says it once), while a print, a
// tap, still is (ADR-044 decision 5, `toastUnlessUnanswered`).
export const usePreviewContract = () =>
  useMutation({
    mutationFn: (body: PreviewContract) => api.previewContract(body),
    onError: toastUnlessUnanswered,
  });

export const useUpdateContractDraft = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateContractDraft }) => api.updateContractDraft(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useDeleteContractDraft = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({ mutationFn: (id: string) => api.deleteContractDraft(id), onSuccess: invalidate });
};

export const useSubmitContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.submitContract(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

export const useDecideContractApproval = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: DecideContractApproval }) => api.decideContractApproval(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useGenerateContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.generateContract(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

/** A print that made a contract, or may have left one behind as a draft: the lists of contracts changed. */
const touchedContract = (set: HiringPackDto): boolean =>
  set.contract?.created === true || set.contractNote !== null;

/** The printed hiring set — invalidates contracts, since it may have made and generated one. */
export const useHiringPack = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (employeeId: string) => api.hiringPack(employeeId),
    onSuccess: (set) => {
      if (touchedContract(set)) invalidate();
    },
  });
};

/** A28 — an employee's papers and the contract they hold, for their «طباعة العقد والمستندات» tab. */
export const useEmployeePapers = (employeeId: string) =>
  useQuery({
    queryKey: ['hr', 'contracts', 'employeePapers', employeeId],
    queryFn: () => api.employeePapers(employeeId),
  });

/** «تعديل» on the employee's tab — keep what was typed in; the tab is drawn from what comes back. */
export const useSaveEmployeePaperValues = (employeeId: string) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEmployeePaperValues) => api.saveEmployeePaperValues(employeeId, body),
    onSuccess: (papers) => client.setQueryData(['hr', 'contracts', 'employeePapers', employeeId], papers),
  });
};

/** One of the employee's papers as it would print now — «تعديل»'s side. */
export const usePreviewEmployeePaper = (employeeId: string) =>
  useMutation({
    mutationFn: (key: string) => api.previewEmployeePaper(employeeId, key),
    onError: toastUnlessUnanswered,
  });

/** Print the chosen papers of an employee — the contract made first if they hold none. */
export const usePrintEmployeePapers = () => {
  const invalidate = useContractsInvalidation();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: { employeeId: string; keys: string[]; copies: PaperCopies; approve?: boolean }) =>
      api.hiringPack(vars.employeeId, vars.keys, vars.copies, vars.approve),
    onSuccess: (set, vars) => {
      if (vars.approve === true || touchedContract(set)) invalidate();
      void client.invalidateQueries({ queryKey: ['hr', 'contracts', 'employeePapers', vars.employeeId] });
    },
  });
};

/** A28 — the candidate's papers page: its saved state, made on the first visit. */
export const useCandidateDraft = (offerId: string) =>
  useQuery({
    queryKey: ['hr', 'contracts', 'candidate', offerId],
    queryFn: () => api.openCandidate(offerId),
    enabled: offerId !== '',
    // The page's own saves keep it fresh; a refetch on focus would undo a choice in flight. Opened
    // again it is read again: the code may have been typed on «جاهزون للتعيين» by somebody else.
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
  });

/**
 * The last employee's code, kept current while the page is open. Under the employees' key, so the
 * live signal of anybody hired or changed re-reads it; the interval serves a reader who may print
 * contracts but not view employees, whom that signal does not reach.
 */
export const useContractLastEmployeeCode = () =>
  useQuery({
    queryKey: ['hr', 'employees', 'last-code', 'contract'],
    queryFn: api.lastEmployeeCode,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });

/** Whether the code typed for the candidate is free — asked only once it has the company's shape. */
export const useCandidateCodeCheck = (offerId: string, code: string) =>
  useQuery({
    queryKey: ['hr', 'contracts', 'candidateCode', offerId, code],
    queryFn: () => api.checkCandidateCode(offerId, code),
    enabled: EMPLOYEE_CODE_PATTERN.test(code),
    staleTime: 10_000,
  });

/** «جاهزون للتعيين» shows each candidate's code: read again once one was typed, or taken at a print. */
const CODES_ON_LIST = ['hr', 'jobOffers', 'list'] as const;

export const useUpdateCandidate = (offerId: string) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateCandidateDraft) => api.updateCandidate(offerId, body),
    // A read still on its way holds the record as it was: it must not land over what is saved here.
    onMutate: () => client.cancelQueries({ queryKey: ['hr', 'contracts', 'candidate', offerId] }),
    onSuccess: (draft, body) => {
      client.setQueryData(['hr', 'contracts', 'candidate', offerId], draft);
      if (body.employeeCode !== undefined) void client.invalidateQueries({ queryKey: CODES_ON_LIST });
    },
  });
};

export const useRenderCandidate = (offerId: string) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RenderCandidatePapers) => api.renderCandidate(offerId, body),
    onSuccess: (out, body) => {
      client.setQueryData(['hr', 'contracts', 'candidate', offerId], out.draft);
      if (body.print) void client.invalidateQueries({ queryKey: CODES_ON_LIST });
    },
    // The preview the page redraws by itself is quiet offline when no answer came; a print is a tap.
    onError: (error, body) => (body.print ? toastFailure(error) : toastUnlessUnanswered(error)),
  });
};

/** «طباعة لكل المحدد» — the ticked people, each with their own job's papers. */
export const useBulkOpenCandidates = () => useMutation({ mutationFn: (offerIds: string[]) => api.bulkOpenCandidates(offerIds) });

/** Print the chosen papers for every ticked person; each one's page then shows the print. */
export const useBulkRenderCandidates = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RenderCandidateBulk) => api.bulkRenderCandidates(body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['hr', 'contracts', 'candidate'] });
      void client.invalidateQueries({ queryKey: CODES_ON_LIST });
    },
  });
};

/** «المعينون» — each ticked employee with their job's papers, as their own tab lists them. */
export const useBulkOpenEmployees = () => useMutation({ mutationFn: (employeeIds: string[]) => api.bulkOpenEmployees(employeeIds) });

/** Print the chosen papers for every ticked employee; a contract made for one shows on their page. */
export const useBulkRenderEmployees = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RenderEmployeeBulk) => api.bulkRenderEmployees(body),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['hr', 'contracts'] }),
  });
};

/** «مسميات الوظائف لدى التأمينات» — each job's title at the insurance authority. */
export const useInsuranceJobTitles = () =>
  useQuery({ queryKey: ['hr', 'contracts', 'insuranceJobTitles'], queryFn: api.getInsuranceJobTitles });

/** «تعديل» on one job: its insurance title and occupation code. */
export const useSaveInsuranceJobTitle = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ jobTitleId, body }: { jobTitleId: string; body: UpdateInsuranceJobTitle }) =>
      api.saveInsuranceJobTitle(jobTitleId, body),
    onSuccess: (saved) => client.setQueryData(['hr', 'contracts', 'insuranceJobTitles'], saved),
  });
};

/** «مستندات الوظائف» — every job beside every paper, the papers it prints ticked. */
export const useJobPapers = (enabled: boolean) =>
  useQuery({ queryKey: ['hr', 'contracts', 'jobPapers'], queryFn: api.getJobPapers, enabled });

/** Save what each changed job prints; every person's page and popup tick from it from now on. */
export const useSaveJobPapers = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateJobPapers) => api.saveJobPapers(body),
    onSuccess: (saved) => {
      client.setQueryData(['hr', 'contracts', 'jobPapers'], saved);
      void client.invalidateQueries({ queryKey: ['hr', 'contracts', 'candidate'] });
    },
  });
};

/** The hire: a new employee and contract, and the offer leaves «جاهزون للتعيين». */
export const useHireCandidate = (offerId: string) => {
  const client = useQueryClient();
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (version: number) => api.hireCandidate(offerId, version),
    onSuccess: () => {
      invalidate();
      void client.invalidateQueries({ queryKey: ['hr', 'contracts', 'candidate', offerId] });
      void client.invalidateQueries({ queryKey: ['hr', 'jobOffers'] });
      void client.invalidateQueries({ queryKey: ['hr', 'employees'] });
    },
  });
};

export const useRetryContractPdf = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.retryContractPdf(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

export const useSignContractBlock = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: SignContractBlock }) => api.signContractBlock(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useAmendContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: AmendOrRenewContract }) => api.amendContract(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useRenewContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: AmendOrRenewContract }) => api.renewContract(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useTerminateContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: TerminateContract }) => api.terminateContract(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useArchiveContract = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.archiveContract(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

export const useAddContractAttachment = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: AddContractAttachment & { version: number } }) =>
      api.addContractAttachment(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useUploadContractAttachment = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; fields: { category: string; label: string; version: number }; file: File }) =>
      api.uploadContractAttachment(vars.id, vars.fields, vars.file),
    onSuccess: invalidate,
  });
};

export const useRemoveContractAttachment = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; attachmentId: string; version: number }) =>
      api.removeContractAttachment(vars.id, vars.attachmentId, vars.version),
    onSuccess: invalidate,
  });
};

// ── Types + templates administration ────────────────────────────────────────

export const useCreateContractType = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({ mutationFn: (body: CreateContractType) => api.createContractType(body), onSuccess: invalidate });
};

export const useUpdateContractType = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateContractType }) => api.updateContractType(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useCreateContractTemplate = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (body: CreateContractTemplate) => api.createContractTemplate(body),
    onSuccess: invalidate,
  });
};

export const useUpdateContractTemplate = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateContractTemplate }) => api.updateContractTemplate(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const usePublishContractTemplate = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.publishContractTemplate(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

export const useCloneContractTemplate = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: CloneContractTemplate }) => api.cloneContractTemplate(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useArchiveContractTemplate = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; version: number }) => api.archiveContractTemplate(vars.id, vars.version),
    onSuccess: invalidate,
  });
};

// ── Branding profile (A24) ──────────────────────────────────────────────────

export const useContractBranding = (enabled = true) =>
  useQuery({ queryKey: [...ROOT, 'branding'], queryFn: api.getContractBranding, enabled });

export const useUpdateContractBranding = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({
    mutationFn: (body: UpdateContractBranding) => api.updateContractBranding(body),
    onSuccess: invalidate,
  });
};

export const useUploadContractBrandingLogo = () => {
  const invalidate = useContractsInvalidation();
  return useMutation({ mutationFn: (file: File) => api.uploadContractBrandingLogo(file), onSuccess: invalidate });
};

// ── «بيانات الشركة في أوراق التعيين» (A29) ──────────────────────────────────

/** The card's cache key — under the contracts subtree, so a save's realtime signal refreshes it. */
export const hiringPaperSettingsKey = [...ROOT, 'hiringPaperSettings'] as const;

export const useHiringPaperSettings = (enabled = true) =>
  useQuery({ queryKey: hiringPaperSettingsKey, queryFn: api.getHiringPaperSettings, enabled });

/**
 * The saved facts go straight into the cache, their new version with them, so the next save carries
 * the version the server holds. The card says every failure itself, in place — a stale save is
 * read afresh there — so this hook raises no global toast.
 */
export const useSaveHiringPaperSettings = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveHiringPaperSettingsInput) => api.saveHiringPaperSettings(body),
    onSuccess: (saved) => client.setQueryData(hiringPaperSettingsKey, saved),
    onError: () => undefined,
  });
};
