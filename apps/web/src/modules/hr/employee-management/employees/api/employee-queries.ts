// TanStack Query hooks for the Employees feature (ADR-013). Reads cached by the shared key factory;
// the create write seeds the new detail cache and invalidates only the list subtree. The accepted-
// offer lookup reuses the Job Offer list API (search + status:'accepted'); the org/manager reference
// resolution reuses the Job Offer feature's hooks/component — no new backend API is introduced.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EMPLOYEE_CODE_PATTERN,
  type CancelEmployeeAction,
  type ChangeEmployeeCode,
  type CompensationAction,
  type CreateEmployee,
  type CreateEmployeeLogin,
  type DirectRegisterEmployee,
  type RegisterExternalEmployee,
  type EmployeeActionType,
  type EmployeeDto,
  type EmploymentAction,
  type ExitAction,
  type ExitCorrection,
  type RehireAction,
  type UpdateEmployeeInsurance,
  type UpdateEmployeeOfficer,
  type UpdateEmployeePersonal,
  type UpdateUser,
  type PurgeEmployee,
} from '@ecms/contracts';
import { detailKey, listKey } from '../../../../../shared/lib/query-keys';
import { listJobOffers } from '../../../recruitment/job-offers/api/job-offer-api';
import * as api from './employee-api';
import { type EmployeeListParams } from './employee-api';
import { putProfile } from './profile-cache';

const MODULE = 'hr';
const FEATURE = 'employees';

/**
 * `enabled` defaults to true, so every existing caller is unchanged.
 *
 * P-HR-17 needs it off: the settlement-queue view on the employees list is served by its own
 * endpoint, and leaving this read running underneath it would fetch a page of employees nothing
 * renders.
 */
export const useEmployees = (params: EmployeeListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, FEATURE, params),
    queryFn: () => api.listEmployees(params),
    enabled,
    placeholderData: (prev) => prev,
  });

export const useEmployee = (id: string) =>
  useQuery({
    queryKey: detailKey(MODULE, FEATURE, id),
    queryFn: () => api.getEmployee(id),
    enabled: id !== '',
  });

/**
 * The caller's own employee file — the self-service profile.
 *
 * Keyed on `'me'` rather than on an id the caller does not have: the id lives in the token. That
 * also keeps it out of the detail cache, so signing in as somebody else cannot serve the previous
 * person's file from a key that happens to match.
 */
export const useMyEmployeeProfile = () =>
  useQuery({
    queryKey: detailKey(MODULE, FEATURE, 'me'),
    queryFn: () => api.getMyEmployeeProfile(),
  });

/** Accepted-offer lookup for the create flow (reuses the Job Offer list API). */
export const useAcceptedOfferSearch = (term: string) =>
  useQuery({
    queryKey: [MODULE, 'jobOffers', 'search', 'accepted', term],
    queryFn: () => listJobOffers({ search: term, status: 'accepted', pageSize: 8 }),
    enabled: term.trim().length >= 2,
    staleTime: 30_000,
    select: (page) => page.items,
  });

export const useCreateEmployee = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEmployee) => api.createEmployee(body),
    onSuccess: ({ provisionedLogin: _login, ...employee }) => {
      putProfile(qc, employee);
      void qc.invalidateQueries({ queryKey: listKey(MODULE, FEATURE) });
    },
  });
};

// ── Platform Identity (ADR-017) ──────────────────────────────────────────────
/** The employee's linked login account, if any. */
export const useLinkedUser = (userId: string | null) =>
  useQuery({
    queryKey: [MODULE, 'users', 'detail', userId ?? ''],
    queryFn: () => api.getUser(userId ?? ''),
    enabled: userId !== null,
    retry: false,
  });

/** The linked account's data scopes (from its role assignments); degrades to empty on denial. */
export const useUserAssignments = (userId: string | null) =>
  useQuery({
    queryKey: [MODULE, 'roleAssignments', 'list', userId ?? ''],
    queryFn: () => api.listUserAssignments(userId ?? ''),
    enabled: userId !== null,
    retry: false,
    select: (page) => page.items,
  });

export const useCreateEmployeeLogin = (employeeId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEmployeeLogin) => api.createEmployeeLogin(employeeId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: detailKey(MODULE, FEATURE, employeeId) });
    },
  });
};

export const useUpdateUser = (userId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateUser) => api.updateUser(userId, body),
    onSuccess: (updated) => {
      qc.setQueryData([MODULE, 'users', 'detail', userId], updated);
    },
  });
};

// ── Employee registry additions (frozen design) ─────────────────────────────

export const useRegisterEmployeeDirect = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DirectRegisterEmployee) => api.registerEmployeeDirect(body),
    onSuccess: ({ provisionedLogin: _login, ...employee }) => {
      putProfile(qc, employee);
      void qc.invalidateQueries({ queryKey: listKey(MODULE, FEATURE) });
    },
  });
};

/** Registering an external person. Same cache moves as a direct registration, minus the login. */
export const useRegisterEmployeeExternal = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RegisterExternalEmployee) => api.registerEmployeeExternal(body),
    onSuccess: (employee: EmployeeDto) => {
      putProfile(qc, employee);
      void qc.invalidateQueries({ queryKey: listKey(MODULE, FEATURE) });
    },
  });
};

export const useUpdateEmployeePersonal = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEmployeePersonal) => api.updateEmployeePersonal(id, body),
    onSuccess: (updated: EmployeeDto) => {
      putProfile(qc, updated);
      void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'timeline', id] });
    },
  });
};

/**
 * Both blocks answer with the WHOLE employee, so the detail cache is replaced from the response
 * rather than invalidated — the server has just told us the new state, and a refetch would ask it
 * the same question again. The timeline moves too: each write is an audited change.
 */
export const useUpdateEmployeeInsurance = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEmployeeInsurance) => api.updateEmployeeInsurance(id, body),
    onSuccess: (updated: EmployeeDto) => {
      putProfile(qc, updated);
      void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'timeline', id] });
    },
  });
};

/**
 * The Employee Code, changed by hand. `onError` is the dialog's own: a taken code is answered there,
 * beside the field, in words about codes — not by the global «conflicts with the current state».
 */
export const useChangeEmployeeCode = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ChangeEmployeeCode) => api.changeEmployeeCode(id, body),
    onSuccess: ({ data }) => {
      putProfile(qc, data);
      void qc.invalidateQueries({ queryKey: [MODULE, FEATURE] });
    },
    onError: () => undefined,
  });
};

/**
 * The permanent delete. On success the employee no longer exists, so the detail entry is REMOVED
 * from the cache rather than replaced — leaving it would serve a profile for somebody the server
 * will 404 on — and every list is invalidated, because the person was on an unknown number of them.
 */
export const usePurgeEmployee = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PurgeEmployee) => api.purgeEmployee(id, body),
    onSuccess: () => {
      qc.removeQueries({ queryKey: detailKey(MODULE, FEATURE, id) });
      void qc.invalidateQueries({ queryKey: [MODULE, FEATURE] });
    },
    onError: () => undefined,
  });
};

export const useUpdateEmployeeOfficer = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEmployeeOfficer) => api.updateEmployeeOfficer(id, body),
    onSuccess: (updated: EmployeeDto) => {
      putProfile(qc, updated);
      void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'timeline', id] });
    },
  });
};

export const useRehireCheck = (nationalId: string) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'rehireCheck', nationalId],
    queryFn: () => api.rehireCheck(nationalId),
    enabled: nationalId.trim().length >= 5,
    staleTime: 30_000,
  });

/** «تكتب تحته آخر كود موجود» — fresh on every visit, since another clerk may have just issued one. */
export const useLastEmployeeCode = () =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'last-code'],
    queryFn: api.lastEmployeeCode,
    staleTime: 0,
  });

/** The last external code issued — like the hint above it, read fresh so two clerks do not clash. */
export const useLastExternalEmployeeCode = (enabled: boolean) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'external', 'last-code'],
    queryFn: api.lastExternalEmployeeCode,
    staleTime: 0,
    enabled,
  });

/** What a typed code means — asked only once it has the company's shape. */
export const useEmployeeCodeCheck = (code: string) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'code-check', code],
    queryFn: () => api.checkEmployeeCode(code),
    enabled: EMPLOYEE_CODE_PATTERN.test(code),
    staleTime: 10_000,
  });

/** Where each job title's people sit in a branch — asked once the branch is known. */
export const useJobTitlePlacements = (branchId: string) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'job-title-placements', branchId],
    queryFn: () => api.jobTitlePlacements(branchId),
    enabled: branchId !== '',
    staleTime: 60_000,
  });

export const useEmployeeNationalIdCard = (id: string) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'national-id-card', id],
    queryFn: () => api.getEmployeeNationalIdCard(id),
    enabled: id !== '',
  });

const MANAGER_REPORTS = [MODULE, FEATURE, 'manager-reports'] as const;
const RETURNING_REPORTS = [MODULE, FEATURE, 'returning-reports'] as const;

/**
 * Asked by a dialog that is about to move or lose this employee — '' asks nothing. Read afresh each
 * time: a line set on the org chart a moment ago changes who answers to them.
 */
export const useManagerReports = (id: string, move: api.ManagerMove | null = null) =>
  useQuery({
    queryKey: [...MANAGER_REPORTS, id, move],
    queryFn: () => api.getManagerReports(id, move),
    enabled: id !== '',
    staleTime: 0,
  });

/** «هل يعودون إليها؟», for whoever may answer it; '' asks nothing. */
export const useReturningReports = (id: string) =>
  useQuery({
    queryKey: [...RETURNING_REPORTS, id],
    queryFn: () => api.getReturningReports(id),
    enabled: id !== '',
    // The question stands beside a profile that is whole without it.
    meta: { pageShows: () => true },
  });

/** Either answer changes who manages somebody, or that they are asked about: every profile may name another. */
export const useAnswerReturningReports = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (back: boolean) => api.answerReturningReports(id, back),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [MODULE, FEATURE] }),
  });
};

export const useEmployeeTimeline = (id: string) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'timeline', id],
    queryFn: () => api.getEmployeeTimeline(id),
    enabled: id !== '',
  });

export const useEmployeeActions = (id: string, params: Record<string, string | number | undefined>) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'actions', id, params],
    queryFn: () => api.listEmployeeActions(id, params),
    enabled: id !== '',
    placeholderData: (prev) => prev,
  });

/**
 * The overlap warning (C1). Asked by the dialog shell, which mounts it only while a dialog is
 * actually open — a profile nobody is acting on asks nothing.
 *
 * The key sits UNDER the actions subtree on purpose: creating or cancelling an action is exactly
 * what changes the answer, and `useInvalidateAfterAction` already invalidates that whole subtree.
 */
export const useActionOverlaps = (id: string, type: EmployeeActionType) =>
  useQuery({
    queryKey: [MODULE, FEATURE, 'actions', id, 'overlaps', type],
    queryFn: () => api.listActionOverlaps(id, type),
    enabled: id !== '',
  });

/**
 * Upload an action's supporting document (HR3-C).
 *
 * Nothing to invalidate: the file belongs to no action yet — it is an input to the create call
 * that follows, and THAT call refreshes the history.
 */
export const useAttachActionDocument = (id: string) =>
  useMutation({ mutationFn: (file: File) => api.attachActionDocument(id, file) });

/** Invalidate everything the actions engine may have touched (profile, actions, timeline, list). */
const useInvalidateAfterAction = (id: string) => {
  const qc = useQueryClient();
  return () => {
    // Every profile, not this one alone: whoever they manage, or managed, answers to somebody else now.
    void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'detail'] });
    void qc.invalidateQueries({ queryKey: MANAGER_REPORTS });
    void qc.invalidateQueries({ queryKey: RETURNING_REPORTS });
    void qc.invalidateQueries({ queryKey: listKey(MODULE, FEATURE) });
    void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'actions', id] });
    void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'timeline', id] });
    // A corrected hire date works this year's leave balance out again, a moment after the save.
    for (const ms of [0, 2500]) {
      setTimeout(
        () => void qc.invalidateQueries({ queryKey: [MODULE, 'leave', 'balances', id] }),
        ms,
      );
    }
  };
};

/** A refused action may have met people who came under the employee since the dialog asked: ask again. */
const useAskReportsAgain = () => {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: MANAGER_REPORTS });
};

export const useEmploymentAction = (id: string) => {
  const invalidate = useInvalidateAfterAction(id);
  const askAgain = useAskReportsAgain();
  return useMutation({
    mutationFn: (body: EmploymentAction) => api.createEmploymentAction(id, body),
    onSuccess: invalidate,
    onSettled: askAgain,
  });
};

export const useCompensationAction = (id: string) => {
  const invalidate = useInvalidateAfterAction(id);
  return useMutation({
    mutationFn: (body: CompensationAction) => api.createCompensationAction(id, body),
    onSuccess: invalidate,
  });
};

export const useExitAction = (id: string) => {
  const invalidate = useInvalidateAfterAction(id);
  const askAgain = useAskReportsAgain();
  return useMutation({
    mutationFn: (body: ExitAction) => api.createExitAction(id, body),
    onSuccess: invalidate,
    onSettled: askAgain,
  });
};

export const useCorrectExit = (id: string) => {
  const qc = useQueryClient();
  const invalidate = useInvalidateAfterAction(id);
  return useMutation({
    mutationFn: (body: ExitCorrection) => api.correctExit(id, body),
    onSuccess: () => {
      invalidate();
      // «المستحقات» is worked out from the exit.
      void qc.invalidateQueries({ queryKey: [MODULE, 'settlement'] });
    },
  });
};

export const useRehireAction = (id: string) => {
  const invalidate = useInvalidateAfterAction(id);
  return useMutation({
    mutationFn: (body: RehireAction) => api.createRehireAction(id, body),
    onSuccess: invalidate,
  });
};

export const useCancelEmployeeAction = (id: string) => {
  const invalidate = useInvalidateAfterAction(id);
  return useMutation({
    mutationFn: ({ actionId, body }: { actionId: string; body: CancelEmployeeAction }) =>
      api.cancelEmployeeAction(id, actionId, body),
    onSuccess: invalidate,
  });
};

// ── Account security administration (auth design 4.4/4.5) ──────────────────
export const useResetUserPassword = (userId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.resetUserPassword(userId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hr'] }),
  });
};

export const useResendUserCredentials = (userId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.resendUserCredentials(userId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hr'] }),
  });
};

export const useResetUserTotp = (userId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.resetUserTotp(userId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hr'] }),
  });
};

export const useRequireUserTotp = (userId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (required: boolean) => api.requireUserTotp(userId, required),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hr'] }),
  });
};
