// Query hooks for the Security module. The register keeps the previous page while the next one
// loads (`placeholderData`), so typing in the search box does not blank the table; the
// organization catalogues are cached for five minutes, as every other module caches them.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CloseSecurityEquipmentMovement,
  type MoveSecurityIncident,
  type OpenSecurityIncident,
  type UpdateSecurityIncident,
  type CloseSecurityVisitorVisit,
  type CreateSecurityWeapon,
  type HandOverSecurityWeapon,
  type ReturnSecurityWeapon,
  type UpdateSecurityWeapon,
  type CreateSecurityWeaponLicense,
  type OpenSecurityEquipmentMovement,
  type OpenSecurityVisitorVisit,
  type SaveSecurityLicenceRelatives,
  type UpdateSecurityVisitorVisit,
  type GenerateSecurityLicenceLetter,
  type MoveSecurityProfessionalLicence,
  type OpenSecurityProfessionalLicence,
  type UpdateSecurityProfessionalLicence,
  type UpdateSecurityWeaponLicense,
} from '@ecms/contracts';
import { detailKey, listKey } from '../../../shared/lib/query-keys';
import * as api from './security-api';
import { type SecurityEmployeeListParams, type WeaponLicenceListParams } from './security-api';

const MODULE = 'security';

export const useSecurityEmployees = (params: SecurityEmployeeListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'employees', params),
    queryFn: () => api.listSecurityEmployees(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The filter bar's option lists. Cached for five minutes, as every catalogue read here is: they
 * move when somebody is hired into a new department, which is not a thing a screen has to notice
 * within the minute.
 */
export const useSecurityEmployeeFilterOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'employeeFilterOptions', {}),
    queryFn: () => api.getSecurityEmployeeFilterOptions(),
    staleTime: 300_000,
  });

export const useSecurityEmployee = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: detailKey(MODULE, 'employees', employeeId),
    queryFn: () => api.getSecurityEmployee(employeeId),
    enabled: enabled && employeeId !== '',
    staleTime: 60_000,
  });

export const useSecurityBranchOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'branchOptions'),
    queryFn: api.listBranchOptions,
    staleTime: 5 * 60_000,
  });

export const useSecurityDepartmentOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'departmentOptions'),
    queryFn: api.listDepartmentOptions,
    staleTime: 5 * 60_000,
  });

export const useSecurityJobTitleOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'jobTitleOptions'),
    queryFn: api.listJobTitleOptions,
    staleTime: 5 * 60_000,
  });

// ── «عهدة السلاح» (SEC-7) ────────────────────────────────────────────────────

const WEAPONS = [MODULE, 'weapons'] as const;

export const useWeapons = (params: api.WeaponListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weapons', params),
    queryFn: () => api.listWeapons(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * What the filters may be set to. ONE read per screen, not per page turn: the options are the
 * register's own values and do not move as the reader filters — options that shrank under a
 * filter would take away the pick somebody is reading (SEC-1b's rule).
 */
export const useWeaponFilterOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'weaponFilterOptions', {}),
    queryFn: api.listWeaponFilterOptions,
    staleTime: 5 * 60_000,
  });

export const useWeapon = (id: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weapon', { id }),
    queryFn: () => api.getWeapon(id),
    enabled: enabled && id !== '',
  });

/**
 * Every write invalidates the whole register AND the filter options: entering a weapon of a model
 * nobody owned yet is exactly the case where a stale option list would hide the row the clerk
 * just created.
 */
const useWeaponMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WEAPONS });
      void qc.invalidateQueries({ queryKey: listKey(MODULE, 'weaponFilterOptions', {}) });
      void qc.invalidateQueries({ queryKey: [MODULE, 'weapon'] });
    },
  });
};

export const useCreateWeapon = () =>
  useWeaponMutation((body: CreateSecurityWeapon) => api.createWeapon(body));

export const useUpdateWeapon = () =>
  useWeaponMutation(({ id, body }: { id: string; body: UpdateSecurityWeapon }) =>
    api.updateWeapon(id, body),
  );

export const useHandOverWeapon = () =>
  useWeaponMutation(({ id, body }: { id: string; body: HandOverSecurityWeapon }) =>
    api.handOverWeapon(id, body),
  );

export const useReturnWeapon = () =>
  useWeaponMutation(({ id, body }: { id: string; body: ReturnSecurityWeapon }) =>
    api.returnWeapon(id, body),
  );

export const useDeleteWeapon = () => useWeaponMutation((id: string) => api.deleteWeapon(id));

// ── «رخص السلاح» (SEC-3w) ────────────────────────────────────────────────────

/** The key prefix the realtime invalidation registry names for `security.weaponLicense`. */
const WEAPON_LICENCES = [MODULE, 'weaponLicenses'] as const;

export const useWeaponLicences = (params: WeaponLicenceListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weaponLicenses', params),
    queryFn: () => api.listWeaponLicences(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useEmployeeWeaponLicences = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weaponLicenses', { employeeId }),
    queryFn: () => api.listEmployeeWeaponLicences(employeeId),
    enabled: enabled && employeeId !== '',
  });

/**
 * Every weapon-licence write invalidates the whole register, not one row: a filed licence moves
 * the renewal queue and the counts, and the register is a page the server cut.
 */
const useWeaponLicenceMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WEAPON_LICENCES });
    },
  });
};

export const useCreateWeaponLicence = () =>
  useWeaponLicenceMutation((body: CreateSecurityWeaponLicense) => api.createWeaponLicence(body));

export const useUpdateWeaponLicence = () =>
  useWeaponLicenceMutation(({ id, body }: { id: string; body: UpdateSecurityWeaponLicense }) =>
    api.updateWeaponLicence(id, body),
  );

export const useDeleteWeaponLicence = () =>
  useWeaponLicenceMutation((id: string) => api.deleteWeaponLicence(id));

// ── «أوراق ترخيص مزاولة المهنة» (SEC-2a) ────────────────────────────────────────────────────────

const LICENCE_LETTERS = [MODULE, 'licenceLetters'] as const;

export const useLicenceLetters = (params: api.LicenceLetterListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'licenceLetters', params),
    queryFn: () => api.listLicenceLetters(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Generating a letter adds a row to the register, so the register is invalidated — and nothing
 * else is: a letter is written once and changes no employee, no licence and no count elsewhere.
 */
export const useGenerateLicenceLetter = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GenerateSecurityLicenceLetter) => api.generateLicenceLetter(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LICENCE_LETTERS });
    },
  });
};

// ── «رخص مزاولة المهنة» (SEC-2) ──────────────────────────────────────────────────────────────────

/** The key prefix the realtime invalidation registry names for `security.professionalLicence`. */
const PROFESSIONAL_LICENCES = [MODULE, 'professionalLicences'] as const;

export const useProfessionalLicences = (
  params: api.ProfessionalLicenceListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: listKey(MODULE, 'professionalLicences', params),
    queryFn: () => api.listProfessionalLicences(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useEmployeeProfessionalLicences = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'professionalLicences', { employeeId }),
    queryFn: () => api.listEmployeeProfessionalLicences(employeeId),
    enabled: enabled && employeeId !== '',
  });

/**
 * Every write invalidates the whole register, not one row: a step taken moves the stage counts and
 * the renewal queue, and the register is a page the server cut.
 */
const useLicenceMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PROFESSIONAL_LICENCES });
    },
  });
};

export const useOpenProfessionalLicence = () =>
  useLicenceMutation((body: OpenSecurityProfessionalLicence) => api.openProfessionalLicence(body));

export const useUpdateProfessionalLicence = () =>
  useLicenceMutation(({ id, body }: { id: string; body: UpdateSecurityProfessionalLicence }) =>
    api.updateProfessionalLicence(id, body),
  );

export const useMoveProfessionalLicence = () =>
  useLicenceMutation(({ id, body }: { id: string; body: MoveSecurityProfessionalLicence }) =>
    api.moveProfessionalLicence(id, body),
  );

// ── «مستندات الموظف» (SEC-4) ─────────────────────────────────────────────────────────────────────

export const employeeDocumentsKey = (employeeId: string) =>
  detailKey(MODULE, 'employeeDocuments', employeeId);

export const useEmployeeDocuments = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: employeeDocumentsKey(employeeId),
    queryFn: () => api.getEmployeeDocuments(employeeId),
    enabled: enabled && employeeId !== '',
    // A 503 means this deployment has no module that owns hiring documents, and a 403 means the
    // caller's grant does not reach the branch. Neither improves on a retry, and both are worth
    // SHOWING rather than hiding behind three failed attempts.
    retry: false,
  });

/**
 * Filing a paper writes the set back into the cache from the response.
 *
 * `setQueryData` and not an invalidation: the endpoint answers with the whole set as it now stands,
 * so a refetch would ask for what we are already holding — and in the window before it landed the
 * screen would show the paper as still missing, which is the one thing a clerk watching the row is
 * looking at.
 */
export const useUploadEmployeeDocument = (employeeId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => api.uploadEmployeeDocument(employeeId, form),
    onSuccess: (set) => {
      qc.setQueryData(employeeDocumentsKey(employeeId), set);
    },
  });
};

// ── «نموذج اقارب طالب الترخيص» (SEC-2b) ──────────────────────────────────────────────────────────

export const licenceRelativesKey = (employeeId: string) =>
  detailKey(MODULE, 'licenceRelatives', employeeId);

export const useLicenceRelatives = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: licenceRelativesKey(employeeId),
    queryFn: () => api.getLicenceRelatives(employeeId),
    enabled: enabled && employeeId !== '',
    // A 403 means this reader holds the employee register but not the form's own grant (§4.1
    // point 2), and a retry answers the same. Worth SHOWING rather than hiding behind attempts.
    retry: false,
  });

/**
 * Saving writes the response back into the cache.
 *
 * The server answers with the whole form as it now stands — MASKED, whatever the writer holds —
 * so a `setQueryData` here would hand a sensitive-key reader masked numbers and make the screen
 * look as though it had lost them. An invalidation instead: the refetch asks with this reader's
 * own grants and gets what they are allowed to see.
 */
export const useSaveLicenceRelatives = (employeeId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, licenceId }: { body: SaveSecurityLicenceRelatives; licenceId?: string }) =>
      api.saveLicenceRelatives(employeeId, body, licenceId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: licenceRelativesKey(employeeId) });
    },
  });
};

// ── The gate logs (SEC-5) ────────────────────────────────────────────────────────────────────────

const VISITOR_VISITS = ['security', 'visitorVisits'] as const;
const EQUIPMENT_MOVEMENTS = ['security', 'equipmentMovements'] as const;

export const useVisitorVisits = (params: api.VisitorVisitListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'visitorVisits', params),
    queryFn: () => api.listVisitorVisits(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Every write invalidates the whole feature, not one row.
 *
 * One exit changes three reads of the same collection — the day's sheet, «من بالداخل الآن», and
 * «البطاقات المحتجزة» — and a guard watching the «inside» list at the gate has to see the name
 * come off it. The server's realtime topic does the same for the OTHER desk.
 */
const useGateMutation = <TInput>(
  key: readonly string[],
  mutationFn: (input: TInput) => Promise<unknown>,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
    },
  });
};

export const useOpenVisitorVisit = () =>
  useGateMutation(VISITOR_VISITS, (body: OpenSecurityVisitorVisit) => api.openVisitorVisit(body));

export const useExitVisitorVisit = () =>
  useGateMutation(VISITOR_VISITS, ({ id, body }: { id: string; body: CloseSecurityVisitorVisit }) =>
    api.exitVisitorVisit(id, body),
  );

export const useUpdateVisitorVisit = () =>
  useGateMutation(
    VISITOR_VISITS,
    ({ id, body }: { id: string; body: UpdateSecurityVisitorVisit }) =>
      api.updateVisitorVisit(id, body),
  );

export const useEquipmentMovements = (params: api.EquipmentMovementListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'equipmentMovements', params),
    queryFn: () => api.listEquipmentMovements(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useOpenEquipmentMovement = () =>
  useGateMutation(EQUIPMENT_MOVEMENTS, (body: OpenSecurityEquipmentMovement) =>
    api.openEquipmentMovement(body),
  );

export const useReturnEquipmentMovement = () =>
  useGateMutation(
    EQUIPMENT_MOVEMENTS,
    ({ id, body }: { id: string; body: CloseSecurityEquipmentMovement }) =>
      api.returnEquipmentMovement(id, body),
  );

// ── «المواقف الأمنية» (SEC-5b) ───────────────────────────────────────────────────────────────────

const INCIDENTS = ['security', 'incidents'] as const;

export const useSecurityIncidents = (params: api.SecurityIncidentListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'incidents', params),
    queryFn: () => api.listSecurityIncidents(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Every write invalidates the whole log.
 *
 * A step taken on another desk moves the open list and the period count at once, and a supervisor
 * reading «ما لم يُغلق» has to see an incident arrive — which is what the log is for.
 */
const useIncidentMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: INCIDENTS });
    },
  });
};

export const useOpenSecurityIncident = () =>
  useIncidentMutation((body: OpenSecurityIncident) => api.openSecurityIncident(body));

export const useUpdateSecurityIncident = () =>
  useIncidentMutation(({ id, body }: { id: string; body: UpdateSecurityIncident }) =>
    api.updateSecurityIncident(id, body),
  );

export const useMoveSecurityIncident = () =>
  useIncidentMutation(({ id, body }: { id: string; body: MoveSecurityIncident }) =>
    api.moveSecurityIncident(id, body),
  );

// ── «التقارير ولوحة المتابعة» (SEC-6) ────────────────────────────────────────────────────────────

/**
 * The dashboard's ten figures, in one query.
 *
 * `placeholderData` keeps the figures on screen while a new period loads, so moving the dates
 * redraws the numbers rather than blanking the page — the same bargain every register here takes
 * with its table.
 *
 * A SHORT `staleTime` AND NO MORE. Every figure is counted at read time, so the screen is only as
 * fresh as its last fetch; thirty seconds is long enough that switching tabs does not re-count ten
 * collections, and short enough that a guard watching «من بالداخل الآن» is not reading a figure
 * from a different shift. Anything a colleague changes arrives sooner than that anyway — the
 * realtime map refetches this key on a visit, a movement, an incident or a licence.
 */
export const useSecurityReports = (params: api.SecurityReportsParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'reports', params),
    queryFn: () => api.getSecurityReports(params),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
    enabled,
  });
