// HR module manifest — THE single integration point between the HR business module and
// the Platform Core (Module Structure §2.1). The kernel validates it at boot (unique id,
// permission naming, `hr_` collection prefix, `/hr` route prefix) and fails the boot on
// violation. Ships the Recruitment sub-module: Stage 1 (Applicants), Stage 2 (Initial
// Screening), Stage 3 (Interviews), Stage 4 (Job Offer), Stage 5 (Employee Creation),
// Stage 6 (Hiring Documents), and Stage 7 (Electronic Employee File) — the final stage of the
// approved seven-stage workflow and the handoff artifact to the Employee module (BD-008).
import { buildRecruitmentFilesRouter } from './recruitment/recruitment-files';
import {
  EmployeeActionAppliedPayloadV1,
  HolidayChangedPayloadV1,
  HrEmployeeEvents,
  HrHolidayEvents,
  HrPerformanceEvents,
  HrReportingSettingKeys,
  PlatformEvents,
  declarePermissions,
  type PageDef,
  type PermissionDef,
} from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import {
  applicantService,
  buildApplicantSourcesRouter,
  buildApplicantsRouter,
  cardAutoFixJobHandlers,
} from './recruitment/applicants';
import { applicantPortalService, APPLICANT_PORTAL_PREFIX } from './recruitment/applicant-portal';
import {
  buildApplicantDocumentsRouter,
  buildApplicantPortalDocumentsRouter,
  cardAutoFixRunJobHandlers,
  hrApplicantDocumentFileAuthorizers,
} from './recruitment/applicant-documents';
import { hrApplicantCardScanFileAuthorizers } from './recruitment/applicants/national-id-scan.files';
import { logger } from '../../infrastructure/logging/logger';
import {
  buildPublicRecruitmentFormRouter,
  buildRecruitmentFormRouter,
} from './recruitment/recruitment-form';
import { buildScreeningsRouter } from './recruitment/screening';
import { buildInterviewStagesRouter, buildInterviewsRouter } from './recruitment/interviews';
import { buildEvaluationPhasesRouter, buildEvaluationsRouter } from './recruitment/evaluations';
import {
  buildEvaluationBatchesRouter,
  buildEvaluationBatchPackage,
  evaluationBatchPreviewJobHandlers,
  registerBatchHireFollow,
  registerBatchMotherNameFollow,
  registerBatchPositionFollow,
  registerBatchReturnFollow,
} from './recruitment/evaluation-batches';
import { registerApplicantNameFollow } from './recruitment/applicant-name-follow';
import { buildPastApplicationsRouter } from './recruitment/past-applications';
import { buildHrDashboardRouter } from './dashboard';
import { buildInquiryRouter } from './inquiry';
import { buildRecruitmentCountersRouter } from './recruitment/counters';
import { buildReturnToStageRouter } from './recruitment/return-to-stage';
import { buildRecruitmentTimelineRouter } from './recruitment/timeline/recruitment-timeline.routes';
import { buildJobOffersRouter, jobOfferService } from './recruitment/job-offers';
import {
  buildJobRequisitionsRouter,
  jobRequisitionReferenceValidator,
  recordHireAgainstRequisition,
} from './recruitment/job-requisitions';
import { setRequisitionValidator } from './recruitment/applicants';
import {
  buildEmployeesRouter,
  employeeService,
  hrEmployeePhotoFileAuthorizers,
} from './employee-management/employees';
import {
  buildEmployeeActionsRouter,
  hrFileEntityAuthorizers,
  employeeActionRepository,
  employeeActionService,
} from './employee-management/employee-actions';
import {
  buildIdCardSettingsRouter,
  hrIdCardSignatureFileAuthorizers,
} from './employee-management/employees/id-card';
import {
  buildHiringDocumentTypesRouter,
  buildHiringDocumentsRouter,
  registerEmployeeDocumentsSeam,
} from './recruitment/hiring-documents';
import { buildEmployeeFilesRouter } from './employee-management/employee-file';
import { buildAnnouncementsRouter } from './announcements';
import { buildNotificationRulesRouter, ruleEventSubscriptions } from './notification-rules';
import {
  buildHolidaysRouter,
  buildWorkCalendarRouter,
  registerHrWorkCalendarSettings,
} from './work-calendar';
import {
  attendanceBackfillJobHandlers,
  attendanceQuarantineJobHandlers,
  buildAttendanceAreasRouter,
  buildAttendanceAssignmentsRouter,
  buildAttendanceBackfillsRouter,
  buildAttendanceDaysRouter,
  buildAttendanceDecisionsRouter,
  buildAttendanceExportRouter,
  buildAttendanceAccountsRouter,
  buildAttendanceMobileDevicesRouter,
  buildAttendanceMobileRouter,
  buildAttendanceOvertimeRouter,
  buildAttendanceDevicesRouter,
  buildAttendanceEnrollmentsRouter,
  buildAttendancePunchAttemptsRouter,
  buildAttendancePunchesRouter,
  buildAttendanceQuarantineRouter,
  buildAttendanceRegularizationsRouter,
  buildAttendanceShiftsRouter,
  buildAttendanceWorkingHoursRouter,
  buildAttendanceWorkingTimesRouter,
  attendanceSweepService,
  dayRecordService,
  registerHrAttendanceSettings,
} from './attendance';
import {
  buildStatusOfficerDecisionsRouter,
  buildStatusOfficerGroupsRouter,
  loadLeaveCoverage,
  statusOfficerReminderService,
  syncOfficerGrants,
} from './attendance/status-officers';
import {
  buildCompensationRouter,
  buildEmployeePayItemsRouter,
  buildPayItemsRouter,
  buildPayrollRunsRouter,
  buildPayslipsRouter,
  buildRunPayslipsRouter,
  buildEmployeePayslipsRouter,
  buildReconciliationRouter,
  buildCostBreakdownRouter,
  buildCostReportRouter,
  buildReportBuilderRouter,
  buildEmployeeAdjustmentsRouter,
  buildPayrollAdjustmentsRouter,
  hrAdjustmentFileAuthorizers,
} from './payroll';
import {
  buildEmployeeLoansRouter,
  buildEmployeeLoansAdminRouter,
  employeeLoanService,
  hrEmployeeLoanFileAuthorizers,
} from './employee-loans';
import {
  buildTrainingCoursesRouter,
  buildTrainingEnrollmentsRouter,
  buildTrainingNominationsRouter,
  buildTrainingRecordsRouter,
  buildTrainingSessionsRouter,
  hrTrainingCertificateAuthorizers,
  trainingNominationService,
} from './training';
import {
  buildPerformanceCyclesRouter,
  buildPerformanceGoalsRouter,
  buildPerformanceReviewsRouter,
  performanceReviewService,
  tellRoundEvaluators,
} from './performance';
import {
  buildMedicalEventsRouter,
  buildMedicalInsuranceRouter,
  buildMedicalProfilesRouter,
  hrMedicalDocumentAuthorizers,
} from './medical';
import { buildSettlementRouter } from './settlement';
import { addDays, cairoToday } from './shared/business-date';
import { registerHrIdentitySeams } from './employee-management/employees/identity-seams';
import { registerHrShiftLabelSeam } from './attendance/shifts/shift-label-seams';
import { buildEmployeeCostCentersRouter } from './employee-management/cost-center-assignments';
import { registerHrDirectorySeams } from './directory-seams';
import {
  dispatchPendingWorkflowEvents,
  registerRecruitmentWorkflowConsumers,
} from './recruitment/workflow';
import { reconcileRecruitmentTimeline } from './recruitment/recruitment.reconciler';
import { registerQueueMaterializer } from './recruitment/materializer';
import { registerNationalIdOcrProvider } from './recruitment/applicants';
import {
  registerDefaultJobAtFirstInterview,
  registerPlacementReassignment,
} from './recruitment/placement';
import { buildLeaveTypesRouter } from './leave-management/leave-types';
import { buildLeaveSubstituteDepartmentsRouter } from './leave-management/leave-substitutes';
import { buildLeaveBalancesRouter, leaveBalanceService } from './leave-management/leave-balances';
import { buildLeavePlansRouter, leavePlanService } from './leave-management/leave-plans';
import {
  buildLeaveCalendarRouter,
  buildLeaveRequestsRouter,
  leaveRequestFileAuthorizer,
  leaveRequestService,
  registerLeaveRequestDesk,
  setLeaveCoverage,
} from './leave-management/leave-requests';
import { buildContractTypesRouter } from './contracts/contract-types';
import { buildContractTemplatesRouter } from './contracts/contract-templates';
import { buildContractsRouter, contractService, renderContractPdf } from './contracts/contracts';
import { registerHrContractSettings } from './contracts/contracts.settings';
import {
  buildReportingLinesRouter,
  registerHrReportingSettings,
  registerReportingGuard,
  returningReportsService,
} from './reporting-lines';
import { registerHrCompanyFigures } from './company-figures';
import { seedHrRecruitment } from './hr.seed';

// Business-calendar + leave settings enter the registry at module load, before boot resolves
// any value (Leave design C2).
registerHrWorkCalendarSettings();
// Attendance settings (frozen attendance design v1.1 §9).
registerHrAttendanceSettings();
// Contracts settings (frozen contracts design A1/A7/D11).
registerHrContractSettings();
// The switch over the org chart's reporting lines (P-ORG-4 E-1).
registerHrReportingSettings();
// Nobody makes themselves a manager by a change of the org chart (P-ORG-4 §6).
registerReportingGuard();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerHrCompanyFigures();
// «تشمل طلبات الإجازة»: a group's officers decide its members' leave (P-ORG-4 §4.7).
setLeaveCoverage(loadLeaveCoverage);
// The leave requests that wait on management, on its own page (§5 of the same design).
registerLeaveRequestDesk();
// Auth design 4.3/4.4 — employee-code login + NID temp-password source (platform seams).
registerHrIdentitySeams();
// P-HR-22 / D-JOB-6 C — the platform Job catalog renders shift NAMES without an HR grant.
registerHrShiftLabelSeam();
registerHrDirectorySeams();
// SEC-4 / design §2.2, owner decision D2 — «مستندات التعيين» are read, and a missing paper filed,
// by the Security module's attachments screen through a platform seam. Registered at module load
// like the seams above, so the screen works on the first request rather than after somebody has
// opened an HR screen. Every HR rule stays inside the closures: see `hiring-documents.seam.ts`.
registerEmployeeDocumentsSeam();
// P-HR-REQ §6 — the applicants' requisition seam gets its real answer. Registered here, at module
// load, exactly as the directory and shift-label seams are: the applicants feature still does not
// import the requisitions feature, it asks an interface, and this line decides who answers. Until
// this existed the permissive default accepted any well-formed id; from here a reference must name
// a requisition that exists and is still open.
setRequisitionValidator(jobRequisitionReferenceValidator);
// Workflow consumers (I15): the timeline projection and the audit trail react to published
// workflow events; the engine itself performs no side effects.
registerRecruitmentWorkflowConsumers();
registerQueueMaterializer();
// OQ-30 — the local OCR provider, only when a sidecar URL is configured; otherwise the null
// stub stays and National-ID OCR keeps reporting `available: false`.
registerNationalIdOcrProvider();
// RW2 — reassignment spans every stage, so it registers itself through the Applicants seam.
registerPlacementReassignment();
registerDefaultJobAtFirstInterview();
// «الوظيفة» on an open security / driving batch follows the applicant's job.
registerBatchPositionFollow();
// «اسم الأم» typed on the security-check queue reaches the open batches holding the applicant.
registerBatchMotherNameFollow();
// Somebody hired while on an open batch comes off it.
registerBatchHireFollow();
// Somebody back in the pipeline can still be decided in the batch they went out in.
registerBatchReturnFollow();
// A name corrected on the applicant file reaches every recruitment table and open batch.
registerApplicantNameFollow();

const applicantPermissions = declarePermissions(
  'hr',
  'applicant',
  { en: 'applicants', ar: 'المتقدمين' },
  ['view', 'create', 'edit', 'delete', 'export'],
  [
    {
      action: 'verifyIdentity',
      name: { en: 'Verify applicant identity', ar: 'توثيق هوية المتقدم' },
    },
    // Offer eligibility is never automatic: HR explicitly moves an applicant to the Job Offer stage.
    {
      action: 'moveToOffer',
      name: { en: 'Move applicant to job offer', ar: 'نقل المتقدم لمرحلة عرض العمل' },
    },
    // RW2 — Position/Branch stay editable until the offer is accepted, but only through this
    // explicit grant: an `applicant.edit` holder can correct data, not move a candidate.
    {
      action: 'reassign',
      name: { en: 'Reassign applicant position or branch', ar: 'إعادة تعيين وظيفة أو فرع المتقدم' },
    },
    // «رفع المتقدمين السابقين» — the old applicants' sheet. Its own key: one press files thousands
    // of people, which registering one at the desk never does.
    {
      action: 'importPast',
      name: { en: 'Upload past applicants', ar: 'رفع المتقدمين السابقين' },
    },
    {
      /**
       * «مسح نهائي» — the candidate leaves the recruitment cycle entirely, with no undo.
       *
       * ITS OWN KEY, beside `applicant.delete` rather than inside it, and the distance between
       * them is the point: `delete` sets `isDeleted` and the candidate can be brought back, which
       * is what HR means by removing somebody from a list. This erases the record, the screening,
       * both interview rounds, the evaluations, the offer, the portal login and the photographs of
       * their ID card. One of those is reversible and one is not.
       *
       * Break-glass, and implied by nothing: holding every other applicant authority moves a
       * candidate through the pipeline and off it. None of them makes the candidate never have
       * applied.
       */
      action: 'purge',
      name: { en: 'Permanently delete an applicant', ar: 'مسح نهائي للمتقدم' },
      breakGlass: true,
    },
  ],
  'hr.applicants',
);

/**
 * «إرجاع إلى مرحلة سابقة» — send a candidate back to an earlier stage (RW13).
 *
 * ITS OWN RESOURCE, AND A NEW KEY. It used to be `applicant.returnToStage`, sitting among the
 * ordinary applicant authorities, and it was offered as a button on the candidate's own page beside
 * «تعديل» — which is how it came to be pressed. It is not an ordinary authority: it supersedes every
 * record made after the target stage, re-opens that stage on a fresh attempt, and withdraws a live
 * offer on the way. Everything it retires stays readable, so nothing is lost; but the pipeline the
 * rest of the system reasons about is rewound, and a recruiter correcting a typo has no business
 * next to it.
 *
 * A NEW KEY rather than a rename, deliberately: retiring the old one means whatever roles hold it
 * today stop holding this, so the capability starts from nobody rather than from whoever happened
 * to be granted the old name. The button is gone from every screen, the route still works, and the
 * mechanism waits behind a key an administrator has to hand out on purpose.
 *
 * Break-glass for the same reason `applicant.purge` is: the act is not undoable by another act of
 * the same kind. Note that the Super Admin role holds every registered key by design — the boot
 * registry sync keeps it equal to the catalog — so «no role holds it» means no role BELOW that one.
 */
const applicantReturnPermissions = declarePermissions(
  'hr',
  'applicantReturn',
  { en: 'return to an earlier stage', ar: 'الإرجاع لمرحلة سابقة' },
  [],
  [
    {
      action: 'execute',
      name: { en: 'Return a candidate to an earlier stage', ar: 'إرجاع المتقدم لمرحلة سابقة' },
      breakGlass: true,
    },
  ],
  'hr.applicants',
);

/**
 * «الرئيسية» — the HR manager's home page (docs/12-planning/hr-dashboard.md). It opens the page and
 * nothing more: each panel still needs the key of the list it counts, and is narrowed by its reach.
 * Granted to no role here.
 */
const hrDashboardPermissions = declarePermissions(
  'hr',
  'hrDashboard',
  { en: 'HR home page', ar: 'لوحة الموارد البشرية' },
  ['view'],
  [],
  'hr.dashboard',
);

/**
 * «استعلام عن أشخاص» — one search over applicants, employees and past applicants. It opens the page and
 * nothing more: each group still needs its own key (`applicant.view`, `employee.view`), and is
 * narrowed by both. Whoever may open a person there reads the notes on them and may write one
 * (the owner, 2026-12-23). Granted to no role here.
 */
const inquiryPermissions = declarePermissions(
  'hr',
  'inquiry',
  { en: 'inquiry', ar: 'الاستعلام' },
  ['view'],
  [],
  'hr.inquiry',
);

const recruitmentFormPermissions = declarePermissions(
  'hr',
  'recruitmentForm',
  { en: 'recruitment form', ar: 'نموذج التقديم' },
  [],
  [
    {
      action: 'manage',
      name: { en: 'Manage the recruitment form and its links', ar: 'إدارة نموذج التقديم وروابطه' },
    },
  ],
  'hr.application-form',
);

/**
 * «مستندات مطلوبة للتعيين» — the documents a hire must bring.
 *
 * ITS OWN KEY, for a screen that is still a placeholder, and the reason is the platform's own rule
 * rather than ambition: a hub tab needs a page, and `validatePageRegistry` refuses a page that no
 * permission administers (`empty-page`). Borrowing `recruitmentForm.manage` would have left the
 * role matrix saying this screen is administered by the key that administers the application form,
 * which is not true and would stop being harmless the moment the screen does something.
 *
 * Nobody holds it yet, so the tab shows to nobody yet — which is the right default for a screen
 * with nothing on it. Granting this key is what reveals it, deliberately.
 */
const hiringRequirementPermissions = declarePermissions(
  'hr',
  'hiringRequirement',
  { en: 'hiring requirements', ar: 'مستندات التعيين' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Manage the documents required for hiring',
        ar: 'إدارة المستندات المطلوبة للتعيين',
      },
    },
  ],
  'hr.hiring-requirements',
);

const applicantSourcePermissions = declarePermissions(
  'hr',
  'applicantSource',
  { en: 'applicant sources', ar: 'مصادر التوظيف' },
  [],
  [{ action: 'manage', name: { en: 'Manage applicant sources', ar: 'إدارة مصادر التوظيف' } }],
  'hr.applicant-sources',
);

// Stage 2 — Initial Screening. `decide` is the terminal accept/reject action (OQ-32),
// separate from `edit` (which only appends notes to a pending screening).
const screeningPermissions = declarePermissions(
  'hr',
  'screening',
  { en: 'screenings', ar: 'الفرز المبدئي' },
  ['view', 'create', 'edit'],
  [
    {
      action: 'decide',
      name: { en: 'Decide applicant screening', ar: 'اتخاذ قرار الفرز المبدئي' },
    },
  ],
  'hr.screening',
);

// Stage 3 — Interviews. `create` schedules a round; `edit` reschedules; `cancel`, `evaluate`
// (a panel member records their own assessment), and `decide` (the terminal pass/fail) are
// each their own grant. Stage config is admin-managed under `interviewStage.manage`.
const interviewPermissions = declarePermissions(
  'hr',
  'interview',
  { en: 'interviews', ar: 'المقابلات' },
  ['view', 'create', 'edit'],
  [
    { action: 'cancel', name: { en: 'Cancel interview', ar: 'إلغاء المقابلة' } },
    { action: 'evaluate', name: { en: 'Evaluate interview', ar: 'تقييم المقابلة' } },
    { action: 'decide', name: { en: 'Decide interview outcome', ar: 'اتخاذ قرار المقابلة' } },
  ],
  'hr.interviews',
);

const interviewStagePermissions = declarePermissions(
  'hr',
  'interviewStage',
  { en: 'interview stages', ar: 'مراحل المقابلات' },
  [],
  [{ action: 'manage', name: { en: 'Manage interview stages', ar: 'إدارة مراحل المقابلات' } }],
  'hr.interview-stages',
);

// Evaluation phases — the post-interview, file-based approval checks (Security Check, Medical
// Examination, Driving Test, …). `view` reads phases + records; `manage` opens/uploads/decides an
// applicant's evaluation. The phase catalog itself is admin-managed under `evaluationPhase.manage`.
const evaluationPermissions = declarePermissions(
  'hr',
  'evaluation',
  { en: 'evaluations', ar: 'التقييمات' },
  ['view'],
  [
    { action: 'manage', name: { en: 'Manage evaluations', ar: 'إدارة التقييمات' } },
    // «إرجاع إلى مسودة» on an ISSUED batch (owner, 2026-12-17: «a super admin only could bring it
    // back from صادرة … not appearing to any hr»). Its own key, granted to no HR role: the Super
    // Admin holds it because that role holds the whole catalogue.
    {
      action: 'reopenIssued',
      name: { en: 'Return an issued batch to draft', ar: 'إرجاع الدفعة الصادرة إلى مسودة' },
    },
  ],
  'hr.evaluations',
);

// RW7 — one concrete resource per business check, so a security officer, a driving examiner and
// a company doctor each see only their own phase. A phase row points at its resource through
// `permissionResource`; admin-created phases keep the generic `evaluation` resource.
//
// Back-compat: the generic `evaluation.view` / `evaluation.manage` grants are a SUPERSET —
// holding one satisfies any phase's check, so existing roles keep working with no migration.
const securityCheckPermissions = declarePermissions(
  'hr',
  'securityCheck',
  { en: 'security checks', ar: 'التحريات الأمنية' },
  ['view'],
  [
    { action: 'manage', name: { en: 'Manage security checks', ar: 'إدارة التحريات الأمنية' } },
    {
      action: 'manageBatch',
      name: { en: 'Manage security check batches', ar: 'إدارة دفعات التحريات الأمنية' },
    },
    { action: 'export', name: { en: 'Export security checks', ar: 'تصدير التحريات الأمنية' } },
    // A person typed in by hand onto ONE security-check list (never an applicant). Its own key, on
    // top of `manageBatch`: managing a batch is not the same as putting a stranger on the sheet that
    // goes to the security authority. Held by the system administrator only until granted by hand.
    {
      action: 'addToList',
      name: { en: 'Add a person to the security check list', ar: 'إضافة شخص لكشف الفحص الأمني' },
    },
    // That person's national-ID card photo — on top of `view`: seeing the list is not seeing the card.
    {
      action: 'viewIdCard',
      name: {
        en: 'View the ID card of a person added to the security list',
        ar: 'عرض صورة بطاقة الشخص المضاف للكشف',
      },
    },
  ],
);

/**
 * The applicant portal (P-HR-APP). ONE key, held only by portal accounts themselves — it is not a
 * staff permission and grants nothing wide: every portal read is confined to the caller's own
 * `subjectId` regardless of scope (D-APP-9), and the surface gate refuses everything else.
 */
const applicantPortalPermissions = declarePermissions(
  'hr',
  'applicantPortal',
  { en: 'applicant portal', ar: 'بوابة المتقدمين' },
  ['view'],
);

/** Sending a candidate their portal link by hand (D-APP-3ب) — a staff act, audited and rationed. */
const applicantPortalAdminPermissions = declarePermissions(
  'hr',
  'applicantPortalAdmin',
  { en: 'applicant portal administration', ar: 'إدارة بوابة المتقدمين' },
  [],
  [{ action: 'sendLink', name: { en: 'Send the portal link', ar: 'إرسال رابط البوابة' } }],
);

/**
 * The documents a candidate hands in (P-HR-APP §5).
 *
 * `view` and `review` are separate grants for the reason the whole review exists: looking at what
 * somebody uploaded and RULING on it are different acts, and a refusal reopens the slot and asks
 * that person to go and get another document. Whoever may do that should have been given the key
 * on purpose.
 *
 * Note there is no `upload` key here at all — uploading is the CANDIDATE'S act, authorized by
 * their own portal session, and minting a staff key for it would create a door for HR to file a
 * certificate in somebody else's name.
 */
const applicantDocumentPermissions = declarePermissions(
  'hr',
  'applicantDocument',
  { en: 'applicant documents', ar: 'مستندات المتقدمين' },
  // `delete` empties one candidate's folder — the card, what they handed in, and what HR attached
  // — and it is separate from `review` for the same reason `review` is separate from `view`:
  // ruling on a document and throwing a person's file away are not the same act, and the second is
  // refused outright for anybody who was hired or is being hired (their card is a kept record).
  ['view', 'delete'],
  [
    {
      action: 'review',
      name: { en: 'Review applicant documents', ar: 'مراجعة مستندات المتقدمين' },
    },
    // One run over EVERY applicant's National-ID card photos, cutting and turning each one. Its own
    // key, not `review`: fixing one card is a reviewer's act; changing everybody's at once is not.
    {
      action: 'fixAllCards',
      name: { en: 'Fix every ID card photo', ar: 'إصلاح صور بطاقات الرقم القومي جميعها' },
    },
  ],
  'hr.applicant-documents',
);

/** The catalogue of what is asked for (D-APP-4) — administered, like every other catalogue. */
const applicantDocumentTypePermissions = declarePermissions(
  'hr',
  'applicantDocumentType',
  { en: 'applicant document types', ar: 'أنواع مستندات المتقدمين' },
  [],
  [
    {
      action: 'manage',
      name: { en: 'Manage applicant document types', ar: 'إدارة أنواع مستندات المتقدمين' },
    },
  ],
  'hr.applicant-documents',
);

const drivingTestPermissions = declarePermissions(
  'hr',
  'drivingTest',
  { en: 'driving tests', ar: 'اختبارات القيادة' },
  ['view'],
  [
    { action: 'manage', name: { en: 'Manage driving tests', ar: 'إدارة اختبارات القيادة' } },
    {
      action: 'manageBatch',
      name: { en: 'Manage driving test batches', ar: 'إدارة دفعات اختبارات القيادة' },
    },
    { action: 'export', name: { en: 'Export driving tests', ar: 'تصدير اختبارات القيادة' } },
  ],
);

const medicalCheckPermissions = declarePermissions(
  'hr',
  'medicalCheck',
  { en: 'medical checks', ar: 'الفحوصات الطبية' },
  ['view'],
  [
    { action: 'manage', name: { en: 'Manage medical checks', ar: 'إدارة الفحوصات الطبية' } },
    { action: 'export', name: { en: 'Export medical checks', ar: 'تصدير الفحوصات الطبية' } },
  ],
);

const evaluationPhasePermissions = declarePermissions(
  'hr',
  'evaluationPhase',
  { en: 'evaluation phases', ar: 'مراحل التقييم' },
  [],
  [{ action: 'manage', name: { en: 'Manage evaluation phases', ar: 'إدارة مراحل التقييم' } }],
  'hr.evaluation-phases',
);

// Stage 4 — Job Offer. `send` issues a draft; `respond` records the applicant's
// accept/reject; `withdraw` retracts — each its own grant, separate from `edit` (which
// revises the package while draft/sent).
const jobOfferPermissions = declarePermissions(
  'hr',
  'jobOffer',
  { en: 'job offers', ar: 'عروض العمل' },
  ['view', 'create', 'edit'],
  [
    { action: 'send', name: { en: 'Send job offer', ar: 'إرسال عرض العمل' } },
    { action: 'respond', name: { en: 'Record job offer response', ar: 'تسجيل رد عرض العمل' } },
    { action: 'withdraw', name: { en: 'Withdraw job offer', ar: 'سحب عرض العمل' } },
  ],
  'hr.job-offers',
);

/**
 * Job Requisitions (P-HR-REQ, ADR-030) — the request to hire. FIVE keys, and the two worth stating
 * are the one that is here and the one that is not.
 *
 * `approve` decides BOTH steps, and the service decides which of them a caller may act on: the
 * manager step authorizes by relationship (the department's effective manager), the HR step by this
 * key. A holder of it may also act at step one — the deadlock escape for an absent manager — and
 * never skips step two. The requester is refused at either step, whatever they hold.
 *
 * There is NO `close` key (D-REQ-12): ending a live requisition early is the same authority that
 * opened it, and a sixth key would split one act between two people for no business reason.
 */
const jobRequisitionPermissions = declarePermissions(
  'hr',
  'jobRequisition',
  { en: 'job requisitions', ar: 'طلبات التوظيف' },
  ['view', 'create', 'edit', 'delete'],
  [
    {
      action: 'approve',
      name: { en: 'Approve job requisitions', ar: 'اعتماد طلبات التوظيف' },
    },
  ],
  'hr.job-requisitions',
);

// Employee Management — the registry (frozen design docs/12-planning/employee-module-design.md).
// `create` hires from an accepted offer; `registerDirect` onboards without a pipeline (D4);
// `editPersonal` maintains the owned personal data; the Personnel Actions engine is gated per
// group: `manageActions` (promotion/transfer/probation/suspension/leave), `manageCompensation` +
// `viewCompensation` (salary write/read split), `exit` (typed exits), `rehire` +
// `rehireOverride` (D2). `changeStatus` remains for the deprecated status alias (one release).
// `viewSensitive` is declared for the future unmasked-NID surface (unmasked egress is deferred
// platform-wide, OQ-27); the owner opened one such egress on 2026-12-23, `export`, its own key.
const employeePermissions = declarePermissions(
  'hr',
  'employee',
  { en: 'employees', ar: 'الموظفين' },
  ['view', 'create'],
  [
    {
      action: 'registerDirect',
      name: { en: 'Register employee directly', ar: 'تسجيل موظف مباشرة' },
    },
    {
      // ITS OWN KEY, not `registerDirect`. One upload adds people, rewrites personal data and moves
      // staff between departments across the whole registry at once — that is a different amount of
      // authority from onboarding one walk-in hire, and it should be grantable and revocable on its
      // own. Nothing else in HR writes to thousands of records from a single click.
      action: 'importRoster',
      name: { en: 'Import the workforce roster', ar: 'استيراد ملف الموظفين' },
    },
    {
      // «استخراج البيانات Excel» (2026-12-23). ITS OWN KEY, not `view`: the file carries everybody
      // the filters match at once, with phones, addresses and the national ID whole — the list
      // masks it. Each export is audited (`employee-export.ts`).
      action: 'export',
      name: {
        en: 'Export employees to Excel (full national IDs)',
        ar: 'تصدير الموظفين إلى Excel (بالرقم القومي كاملاً)',
      },
    },
    {
      action: 'editPersonal',
      name: { en: 'Edit employee personal data', ar: 'تعديل البيانات الشخصية للموظف' },
    },
    {
      action: 'manageActions',
      name: { en: 'Manage personnel actions', ar: 'إدارة الإجراءات الوظيفية' },
    },
    {
      action: 'manageCompensation',
      name: { en: 'Manage employee compensation', ar: 'إدارة أجر الموظف' },
    },
    {
      action: 'viewCompensation',
      name: { en: 'View employee compensation', ar: 'عرض أجر الموظف' },
    },
    { action: 'exit', name: { en: 'Record employee exit', ar: 'تسجيل انتهاء خدمة الموظف' } },
    {
      action: 'rehire',
      name: { en: 'Rehire an exited employee', ar: 'إعادة تعيين موظف منتهي الخدمة' },
    },
    {
      action: 'rehireOverride',
      name: { en: 'Override rehire ineligibility', ar: 'تجاوز عدم أهلية إعادة التعيين' },
    },
    {
      action: 'viewSensitive',
      name: { en: 'View sensitive employee data', ar: 'عرض البيانات الحساسة للموظف' },
    },
    // The social-insurance file and the officer profile are split view/manage for the same reason
    // compensation is: the figures on the insurance file are wage brackets, and the officer profile
    // names weapon licences and military ranks. Neither rides along with `employee.view`.
    {
      action: 'viewInsurance',
      name: { en: 'View social insurance file', ar: 'عرض بيانات التأمينات الاجتماعية' },
    },
    {
      action: 'manageInsurance',
      name: { en: 'Manage social insurance file', ar: 'إدارة بيانات التأمينات الاجتماعية' },
    },
    {
      action: 'viewOfficer',
      name: { en: 'View officer profile', ar: 'عرض بيانات الضباط' },
    },
    {
      action: 'manageOfficer',
      name: { en: 'Manage officer profile', ar: 'إدارة بيانات الضباط' },
    },
    // Changing the Employee Code by hand. Its own key, held by few: a code is printed on badges and
    // contracts and is how the roster file names a person, so the power to change it is not a
    // side effect of being allowed to edit personal data (ADR-017, amended 2026-11-01).
    {
      action: 'changeCode',
      name: { en: 'Change employee code', ar: 'تغيير كود الموظف' },
    },
    {
      action: 'changeStatus',
      name: {
        en: 'Change employee status (deprecated alias)',
        ar: 'تغيير حالة الموظف (مسار قديم)',
      },
    },
    {
      /**
       * «مسح نهائي» — the person leaves the system, everywhere, with no undo.
       *
       * BREAK-GLASS, and the only hard delete of a person the product has. Everything else that
       * ends an employment is a STATE: terminated, resigned. This is for the record that should
       * never have existed — somebody entered twice, a test row, a wrong person — and it takes
       * their pay and contract history with them, which is exactly why it is not `employee.delete`
       * sitting quietly beside `edit`.
       *
       * It is deliberately NOT implied by any other key. Holding every other employee authority
       * grants the power to hire, pay, transfer and dismiss; none of them grants the power to make
       * somebody never have been.
       */
      action: 'purge',
      name: { en: 'Permanently delete an employee', ar: 'مسح نهائي للموظف' },
      breakGlass: true,
    },
  ],
  'hr.employees',
);

/**
 * Announcements — writing to everybody's screen at once.
 *
 * Its own resource rather than an employee action, because reading the registry and MESSAGING
 * everybody in it are different powers: plenty of people may legitimately list employees, and very
 * few should be able to put a notification on all their screens simultaneously. How FAR a sender
 * reaches is still bounded by their `employee.view` scope — this key only decides whether they may
 * announce at all.
 */
const announcementPermissions = declarePermissions(
  'hr',
  'announcement',
  { en: 'announcements', ar: 'الإعلانات' },
  ['view'],
  [{ action: 'send', name: { en: 'Send an announcement', ar: 'إرسال إعلان' } }],
  'hr.announcements',
);

/**
 * Notification rules — "when this happens, tell these people", standing.
 *
 * A separate resource from `announcement`, and `manage` is separate from `announcement.send`, for
 * a reason worth stating plainly: sending an announcement is one act by a person who is present.
 * A rule is a STANDING power for the system to message people on its own, repeatedly, with nobody
 * watching at the moment it happens — nearer to granting a permission than to sending a message.
 * Anyone who may announce should not automatically be able to install one.
 *
 * The routes add a second condition this declaration cannot express: `manage` must be held at
 * organization scope, because a rule resolves its audience with no caller to narrow it by.
 */
const notificationRulePermissions = declarePermissions(
  'hr',
  'notificationRule',
  { en: 'notification rules', ar: 'قواعد الإشعارات' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Manage notification rules', ar: 'إدارة قواعد الإشعارات' },
    },
  ],
  'hr.notification-rules',
);

// Stage 6 — Hiring Documents. `upload` covers first upload + versioned replacement; `complete`
// is the mandatory-completion gate — each its own grant. The document-type catalog is
// admin-managed under `hiringDocumentType.manage`.
const hiringDocumentsPermissions = declarePermissions(
  'hr',
  'hiringDocuments',
  { en: 'hiring documents', ar: 'مستندات التعيين' },
  ['view', 'create'],
  [
    { action: 'upload', name: { en: 'Upload hiring document', ar: 'رفع مستند تعيين' } },
    { action: 'complete', name: { en: 'Complete hiring documents', ar: 'إكمال مستندات التعيين' } },
  ],
  'hr.hiring-documents',
);

const hiringDocumentTypePermissions = declarePermissions(
  'hr',
  'hiringDocumentType',
  { en: 'hiring document types', ar: 'أنواع مستندات التعيين' },
  [],
  [
    {
      action: 'manage',
      name: { en: 'Manage hiring document types', ar: 'إدارة أنواع مستندات التعيين' },
    },
  ],
  'hr.hiring-documents',
);

// Stage 7 — Electronic Employee File. `create` assembles the file from a completed hiring case
// (BD-008), copying the hiring documents as independent copies; `view` reads it; `edit` appends
// notes to the Employee Timeline; `upload` adds/removes custom documents (never touching the
// originals). This stage assembles and reads only — the post-hire employee lifecycle belongs to
// the Employee module.
const employeeFilePermissions = declarePermissions(
  'hr',
  'employeeFile',
  { en: 'employee files', ar: 'ملفات الموظفين' },
  ['view', 'create', 'edit'],
  [{ action: 'upload', name: { en: 'Upload employee file document', ar: 'رفع مستند ملف الموظف' } }],
  'hr.employee-files',
);

// Leave Management (frozen design docs/12-planning/leave-management-design.md §8). `view` +
// `request` at OWN scope form the seeded Employee Self-Service role (L7). `approve` is the HR
// step + override — line managers act by RELATIONSHIP, not permission (R9). The calendar is
// its own resource: Attendance will share it (C2).
const leavePermissions = declarePermissions(
  'hr',
  'leave',
  { en: 'leave', ar: 'الإجازات' },
  ['view'],
  [
    { action: 'request', name: { en: 'Request own leave', ar: 'طلب إجازة' } },
    {
      action: 'requestForOthers',
      name: { en: 'File leave for others', ar: 'تسجيل إجازة لموظف آخر' },
    },
    {
      action: 'approve',
      name: { en: 'Approve leave (HR step + override)', ar: 'اعتماد الإجازات' },
    },
    { action: 'cancelApproved', name: { en: 'Cancel approved leave', ar: 'إلغاء إجازة معتمدة' } },
    { action: 'manageTypes', name: { en: 'Manage leave types', ar: 'إدارة أنواع الإجازات' } },
    { action: 'adjustBalances', name: { en: 'Adjust leave balances', ar: 'تعديل أرصدة الإجازات' } },
    { action: 'viewLedger', name: { en: 'View the leave ledger', ar: 'عرض سجل حركات الإجازات' } },
  ],
  'hr.leave',
);

// «البديل في الإجازات» (docs/12-planning/leave-management-design.md §17.1) — the settings key: whose
// regular and casual leave names a substitute. Its own key, as every settings tab has, and not the
// leave types' («خلينى أختار أنا الإدارات والمسميات الوظيفية»). HELD BY NOBODY ELSE at first: the
// deploy gives it to the super admin alone, who grants it from the roles screen.
const leaveSubstitutePermissions = declarePermissions(
  'hr',
  'leave',
  { en: 'leave', ar: 'الإجازات' },
  [],
  [
    {
      action: 'manageSubstitutes',
      name: { en: 'Manage leave substitutes', ar: 'إدارة البديل في الإجازات' },
    },
  ],
  'hr.leave-substitutes',
);

const workCalendarPermissions = declarePermissions(
  'hr',
  'workCalendar',
  { en: 'work calendar', ar: 'تقويم العمل' },
  [],
  [{ action: 'manage', name: { en: 'Manage the work calendar', ar: 'إدارة تقويم العمل' } }],
  'hr.holidays',
);

// Attendance (frozen design v1.1 §6 — keys settled in P-HR-01, two-segment per D-PR-01).
// One resource whose actions genuinely split across surfaces, expressed as three declarations —
// the call-site override the `declarePermissions` docstring names. The shifts catalog and the
// assignments screen ship with AT-1, so their keys sit on those pages; the punch and day-record
// keys have NO screen until AT-6 and stay deliberately unassigned — the page arrives with the
// change that builds the screen, never ahead of it.
const attendanceShiftAdminPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [{ action: 'manageShifts', name: { en: 'Manage shifts', ar: 'إدارة الورديات' } }],
  'hr.attendance-shifts',
);

/**
 * «ساعات العمل» — the hours each department owes, and the log of who changed them.
 *
 * ITS OWN KEY, on the `hiringRequirement` precedent: a hub tab needs a page, and
 * `validatePageRegistry` refuses a page that no permission administers (`empty-page`). Borrowing
 * `attendance.manageShifts` would have left the role matrix saying the company's working hours are
 * administered by the key that administers the shift catalog — and they are not the same power.
 * The hours are an input to the derivation: saving them re-prices every unfrozen day of the month
 * for a whole department, and payroll reads what that writes. The catalog does nothing of the kind.
 *
 * A NEW KEY IS HELD BY NOBODY, so the deploy hands it out once rather than leaving the screen
 * dark. «ساعات العمل» replaces what HR set through the shift catalog until now (a shift carries the
 * start, the end and the break), so every role and delegated grant holding `attendance.manageShifts`
 * is given this key by `go-live/working-hours-grants.ts` — the `grantAlongside` mechanism, which
 * widens nobody because a holder gains it only beside the key it already exercised the same power
 * under, in the same grant and the same scope. `super-admin` is widened separately by
 * `attendance.migration.ts`, since a seeded system role is frozen at its first seed. From then on
 * the two screens are given and taken separately on the roles screen.
 */
const attendanceWorkingHoursPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    {
      action: 'manageWorkingHours',
      name: { en: 'Manage working hours', ar: 'إدارة ساعات العمل' },
    },
  ],
  'hr.working-hours',
);

const attendanceAssignPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    {
      action: 'assign',
      name: { en: 'Assign shifts to employees', ar: 'إسناد الورديات للموظفين' },
    },
  ],
  'hr.attendance-assignments',
);

// The daily sheet is the reading surface (AT-6): `attendance.view` opens it, and the CSV is its
// own key beside it — the audit-screen shape, where reading and exporting are separate grants.
const attendanceDailyPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  ['view', 'export'],
  [],
  'hr.attendance-daily',
);

// The regularization queue's own screen (AT-6): the decision grant lives there, and stage 3's two
// day-decision grants join it, because the same screen now carries both queues.
//
// `decide` and `decideApprove` ARE DELIBERATELY SEPARATE, and the split is a separation of duty
// rather than a habit. Deciding a recent day is a manager's ordinary authority; clearing the
// OLD-day queue exists precisely so that somebody other than the deciding manager looks at it, and
// one grant covering both would let a single person do the whole thing. The service enforces the
// rest — nobody decides their own attendance, and nobody approves their own decision.
//
// NEITHER IS BREAK-GLASS, and neither ever goes on the `svc.attendance` integration role: the
// branch servers import punches and recompute, they do not judge anybody's day.
const attendanceQueuePermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    {
      action: 'decideRegularization',
      name: { en: 'Decide attendance regularizations', ar: 'البت في تسويات الحضور' },
    },
    {
      action: 'decide',
      name: { en: 'Decide an attendance day', ar: 'البت في يوم حضور' },
    },
    {
      action: 'decideApprove',
      name: { en: 'Approve an old-day attendance decision', ar: 'اعتماد قرار يوم حضور قديم' },
    },
  ],
  'hr.attendance-regularizations',
);

// «مسؤولو المواقف» (docs/12-planning/attendance-status-officers-design.md §4.2) — the settings key.
//
// It opens the HR settings tab where groups are written: who settles the days nobody punched for,
// and for whom. That is a power over who decides attendance, so every route asks for it at
// organization scope, and a holder may not name THEMSELVES an officer (the group service refuses
// it) — otherwise this one key would do what `decide` and `decideApprove` are split above to stop.
//
// A NEW KEY IS HELD BY NOBODY, so the deploy hands it out once, to every role and delegated grant
// that already clears the old-day decision queue (`attendance.decideApprove`,
// `go-live/status-officer-grants.ts`): the owner's decision D-SO-6, "HR's attendance managers".
// The officer's own key is the block below.
const attendanceStatusOfficerAdminPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    {
      action: 'manageStatusOfficers',
      name: { en: 'Manage status and leave officers', ar: 'إدارة مسؤولي المواقف والإجازات' },
    },
  ],
  'hr.status-officers',
);

// «تحديد موقف الموظفين» (design §4.2) — the officer's key, and the only key of the managed role
// `hr-status-officer`. NOBODY IS MEANT TO HAND IT OUT: the module gives the role, at `own` scope,
// to every login with somebody's days to settle, by a group or by the org chart, and takes it back
// from anybody who has none (`status-officers/officer-role.ts`). The key opens the officer's routes;
// what is on them is decided on every request, never by the grant's scope.
//
// Its page is the officer's worklist, `hr.attendance-status-decisions` («تحديد موقف الموظفين»),
// which part 5 of the design (§10) built for the key part 3 declared without one.
//
// Not break-glass, and never on the `svc.attendance` integration role.
const attendanceStatusOfficerPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    {
      action: 'decideAsStatusOfficer',
      name: { en: "Set employees' status", ar: 'تحديد موقف الموظفين' },
    },
  ],
  'hr.attendance-status-decisions',
);

const attendanceUnassignedPermissions = declarePermissions(
  'hr',
  'attendance',
  { en: 'attendance', ar: 'الحضور والانصراف' },
  [],
  [
    { action: 'recordPunch', name: { en: 'Record a punch manually', ar: 'تسجيل بصمة يدويًا' } },
    { action: 'importPunches', name: { en: 'Import device punches', ar: 'استيراد بصمات الأجهزة' } },
    {
      action: 'recompute',
      name: { en: 'Recompute attendance days', ar: 'إعادة احتساب أيام الحضور' },
    },
    // Self-service and the overtime release act on surfaces the employee already stands on (My
    // Attendance, the day row inside the daily sheet) rather than on administration screens of
    // their own — so they stay deliberately unassigned, like the punch and recompute keys.
    {
      action: 'requestRegularization',
      name: { en: 'Request an attendance regularization', ar: 'طلب تسوية حضور' },
    },
    {
      action: 'approveOvertime',
      name: { en: 'Approve overtime minutes', ar: 'اعتماد دقائق العمل الإضافي' },
    },
  ],
);

// Payroll (P-HR-02 / PY-1): the pay-item catalog. Four keys, all of them used by the CRUD this
// phase ships — nothing is declared here for a run, a payslip or a statutory rule that does not
// exist yet.
const payItemPermissions = declarePermissions(
  'hr',
  'payItem',
  { en: 'pay items', ar: 'بنود الأجر' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'hr.pay-items',
);

/**
 * The payroll run (PY-6). TWO keys, and the split is a separation of duty rather than a habit.
 *
 * Seeing whether a month is frozen is an everyday question for anyone working on pay; freezing one
 * is irreversible and covers the whole organization. And no existing key fits: the registry holds
 * nothing at PERIOD level, so the alternative would be `employee.manageCompensation` — which would
 * let anyone able to edit one employee's allowance freeze the entire company's month.
 */
const payrollRunPermissions = declarePermissions(
  'hr',
  'payrollRun',
  { en: 'payroll runs', ar: 'دورات الرواتب' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Manage payroll runs', ar: 'إدارة دورات الرواتب' },
    },
    /**
     * P-HR-10 — the two transitions that are not administration.
     *
     * `manage` creates, freezes, closes and cancels: those are acts on a PERIOD. Agreeing that a
     * whole company's figures are right, and saying the money went out, are decisions about money,
     * and the split is the same one P-HR-04 and P-HR-05 made for the same reason — one key held by
     * one person is not a governed lifecycle. The service additionally refuses an approval by
     * whoever froze the run, because a permission says what you MAY do, not who you are.
     */
    {
      action: 'approve',
      name: { en: 'Approve payroll runs', ar: 'اعتماد دورات الرواتب' },
    },
    {
      action: 'pay',
      name: { en: 'Record payroll payment', ar: 'تسجيل صرف الرواتب' },
    },
  ],
  'hr.payroll-runs',
);

/**
 * Payroll adjustments — bonuses and penalties (P-HR-04). THREE keys, and the split is the design.
 *
 * `create` records, edits a draft and cancels; `approve` decides. One key held by one person is
 * not a two-person rule, which is the whole of D1 — and no existing key fits: `payItem.*` governs
 * the CATALOG (what kinds of pay exist), while this governs a decision to pay one person once, and
 * `employee.manageCompensation` would let whoever edits an allowance approve their own bonus.
 */
const payrollAdjustmentPermissions = declarePermissions(
  'hr',
  'payrollAdjustment',
  { en: 'payroll adjustments', ar: 'مؤثرات الرواتب' },
  ['view', 'create'],
  [
    {
      action: 'approve',
      name: { en: 'Approve payroll adjustments', ar: 'اعتماد مؤثرات الرواتب' },
    },
  ],
  'hr.payroll-adjustments',
);

/**
 * The payroll report builder (scope B1). TWO keys, and NEITHER of them grants sight of a figure.
 *
 * `view` opens the builder and lists the definitions somebody saved; `manage` writes them. The
 * split is the ordinary one — reading a catalog is not editing it — but the part worth stating is
 * what these keys deliberately do NOT do: **running a report also demands
 * `employee.viewCompensation`**, because the rows it returns are somebody's pay in aggregate.
 *
 * Without that second key, `payrollReport.view` would become a way to read payroll without holding
 * the payroll key — a permission bypass wearing the costume of a feature. The router chains two
 * `authorize` middlewares to say so, and a guard holds it there.
 *
 * A page cannot exist without a permission (`validatePageRegistry` refuses `empty-page`), which is
 * why reusing an existing key alone was never an option here.
 */
const payrollReportPermissions = declarePermissions(
  'hr',
  'payrollReport',
  { en: 'payroll reports', ar: 'تقارير الرواتب' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Manage payroll report definitions', ar: 'إدارة تعريفات تقارير الرواتب' },
    },
  ],
  'hr.payroll-reports',
);

/**
 * Employee loans and advances (P-HR-05). THREE keys, and the split is the same one P-HR-04 made
 * for the same reason — one key held by one person is not a two-person rule (D2).
 *
 * `create` proposes, edits a draft and withdraws it. `approve` decides, records the payment,
 * reschedules and closes a balance: each of those moves real money, which is the seniority of act
 * that agreeing to lend it already is. No existing key fits — `payrollAdjustment.*` governs a
 * decision about one month's pay, while this governs a debt that outlives any month.
 *
 * `pageId` WAS null, and P-HR-06-B is what changed that. Phase A shipped the tab on the employee
 * profile and said so honestly: there was no administration screen to point at. There is one now —
 * `/payroll/employee-loans`, the organization-wide list — so the keys name it. The tab stays
 * exactly where it was; a page id records where a permission is ADMINISTERED, not its only surface.
 */
const employeeLoanPermissions = declarePermissions(
  'hr',
  'employeeLoan',
  { en: 'employee loans', ar: 'قروض وسلف الموظفين' },
  ['view', 'create'],
  [
    {
      action: 'approve',
      name: { en: 'Approve and disburse employee loans', ar: 'اعتماد وصرف قروض الموظفين' },
    },
  ],
  'hr.employee-loans',
);

/**
 * Training (P-HR-TRN). Two resources, because they are two jobs.
 *
 * `trainingCourse.manage` administers the CATALOGUE — configuration, and a small group's work.
 * `trainingSession.*` schedules and runs DELIVERIES, which is a larger group's daily business.
 *
 * `conduct` is separate from `edit` on purpose: completing a session is what will qualify the
 * people in it and write their permanent records (D7), and that is a heavier act than correcting
 * a room booking. A key that could do both would make the two indistinguishable in the matrix.
 */
const trainingCoursePermissions = declarePermissions(
  'hr',
  'trainingCourse',
  { en: 'training courses', ar: 'دورات التدريب' },
  [],
  [{ action: 'manage', name: { en: 'Manage the training catalogue', ar: 'إدارة كتالوج التدريب' } }],
  'hr.training-courses',
);

const trainingSessionPermissions = declarePermissions(
  'hr',
  'trainingSession',
  { en: 'training sessions', ar: 'جلسات التدريب' },
  ['view', 'create', 'edit'],
  [
    {
      action: 'conduct',
      name: {
        en: 'Start, complete or cancel a training session',
        ar: 'بدء أو إنهاء أو إلغاء جلسة تدريب',
      },
    },
  ],
  'hr.training-sessions',
);

/**
 * Nominations (P-HR-TRN D3). Two keys and not one, because one key held by one person is not a
 * two-person rule: `create` asks, `decide` answers, and the service additionally refuses the
 * nominator their own decision.
 *
 * Seats have no key of their own. Putting somebody in directly and approving a nomination for them
 * are the same act with and without the paperwork, and taking a seat back is that authority
 * reversing itself — so all three sit on `decide`. A third key would suggest three powers where
 * there is one.
 */
const trainingNominationPermissions = declarePermissions(
  'hr',
  'trainingNomination',
  { en: 'training nominations', ar: 'ترشيحات التدريب' },
  ['view', 'create'],
  [
    {
      action: 'decide',
      name: {
        en: 'Decide training nominations and seats',
        ar: 'البتّ في ترشيحات التدريب والمقاعد',
      },
    },
  ],
  'hr.training-nominations',
);

/**
 * The record (P-HR-TRN D8). ONE KEY, and it is a read.
 *
 * There is no `trainingRecord.create` because nobody creates one directly — a record is written by
 * completing a session, and a key that could mint one would be a way to claim somebody was taught
 * something without a session ever having run. There is no `edit` and no `delete` either: a record
 * says what somebody was taught, and that is not a thing anybody later revises.
 *
 * The certificate is attached on `trainingSession.conduct`, because it is the last step of running
 * the session rather than a power over the record.
 */
const trainingRecordPermissions = declarePermissions(
  'hr',
  'trainingRecord',
  { en: 'training records', ar: 'سجلات التدريب' },
  ['view'],
  [],
  'hr.training-records',
);

/**
 * P-HR-PRF. Three keys, and the split is between DEFINING a round, RUNNING it, and reading the
 * rows it opened.
 *
 * `performanceCycle.manage` writes a draft — a name, a period, a scope, a scale. It is planning.
 *
 * `performanceCycle.conduct` OPENS and CLOSES, and opening writes a row for every employee in
 * scope while closing ends the round for good. That is a heavier act than editing a draft's dates,
 * so it is not folded into `manage` — the same reasoning that kept `trainingSession.conduct`
 * separate from `trainingSession.edit`.
 *
 * `performanceReview.view` is its own key rather than part of the cycle's, because the two are
 * about different things: a ROUND is a company object anybody planning one may read, and a REVIEW
 * names a person. Somebody who may see that «H1 2026» exists is not thereby somebody who may see
 * who is being assessed and by whom.
 *
 * THERE IS NO KEY THAT WRITES AN ASSESSMENT, deliberately. Submitting, returning and finalizing
 * are P4, and a grant declared before the thing it guards exists reads in the permission matrix
 * like a capability somebody has already been given.
 */
const performanceCyclePermissions = declarePermissions(
  'hr',
  'performanceCycle',
  { en: 'performance cycles', ar: 'دورات تقييم الأداء' },
  ['view', 'manage'],
  [
    {
      action: 'conduct',
      name: {
        en: 'Open and close a performance cycle',
        ar: 'فتح وإغلاق دورة تقييم الأداء',
      },
    },
  ],
  'hr.performance-cycles',
);

/**
 * One write key, for CLOSING THE RECORD (D6): `finalize` carries `return` and `excuse` too, because all
 * three are the same act from the same chair — deciding what happens to somebody else's assessment.
 *
 * WRITING an assessment has no key: the review names its evaluator, and only they may submit it.
 */
const performanceReviewPermissions = declarePermissions(
  'hr',
  'performanceReview',
  { en: 'performance reviews', ar: 'مراجعات الأداء' },
  ['view'],
  [
    {
      action: 'finalize',
      name: {
        en: 'Finalize, return or excuse a review',
        ar: 'اعتماد المراجعة أو إرجاعها أو الإعفاء منها',
      },
    },
  ],
  'hr.performance-reviews',
);

/**
 * P3. The goal gets its own two keys rather than riding on the cycle's, because the audiences are
 * different sizes: setting and moving a goal is a line manager working with ONE person, while
 * `performanceCycle.conduct` opens and closes company rounds. Folding the first into the second
 * would hand every line manager the power to close a cycle so they could write a goal.
 *
 * Both goal pages ride the REVIEWS page id — a goal is worked inside the review it hangs off, and
 * a page id with no screen behind it is the `hr.employee-loans` mistake again.
 */
const performanceGoalPermissions = declarePermissions(
  'hr',
  'performanceGoal',
  { en: 'performance goals', ar: 'أهداف الأداء' },
  ['view', 'manage'],
  [],
  'hr.performance-reviews',
);

/**
 * P-HR-MED. TWO KEYS, AND NEITHER IS IMPLIED BY ANY OTHER PERMISSION IN THIS SYSTEM (D3).
 *
 * This is the only resource in HR where holding `employee.view` — or `employee.viewCompensation`,
 * or every key in the module — grants nothing. A line manager who may read somebody's attendance,
 * salary band and contract may not read their blood type, and that is not a scope decision but a
 * different question entirely: those are facts about work, and this is a fact about a body.
 *
 * `medicalCheck.*` already exists and is RECRUITMENT's, about an applicant's pre-employment exam
 * (D1). Same word, different subject, different door.
 *
 * §8 Q1 — RULED. These keys are held by the seeded `hr-medical-officer` role and by nothing else
 * in HR (`hr.seed.ts`). Before that ruling they were declared and granted to no named role at all,
 * which meant the only account that could open a medical record was the Super Admin — holding them
 * the way it holds everything, by being seeded the whole registry. The seed creates the role and
 * assigns it to nobody: which people read bodies is an owner's decision, not a naming convention's.
 */
const medicalRecordPermissions = declarePermissions(
  'hr',
  'medicalRecord',
  { en: 'medical records', ar: 'السجلات الطبية' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Record and correct medical data', ar: 'تسجيل البيانات الطبية وتصحيحها' },
    },
  ],
  'hr.medical-profiles',
);

/**
 * P-HR-MED M4. THE CARD GETS ITS OWN KEYS, and the first draft of this module got that wrong.
 *
 * The insurance card was going to ride `medicalRecord.*`, on the reasoning that whoever
 * administers medical benefits is the same small group D3 creates. That reasoning is backwards, and
 * the page registry's «a page cannot exist without a permission» rule is what surfaced it.
 *
 * D4 scopes the card by branch PRECISELY BECAUSE benefits administration is delegable — an HR
 * officer in Maadi should be able to run Maadi's cards. But if the card is gated by the CLINICAL
 * key, delegating that work means handing out clinical access: the person who files a card number
 * would thereby be able to read everybody's conditions. The whole of D3 would leak through the
 * benefits desk.
 *
 * So administrative and clinical are two gates, which is what they were all along — the design just
 * had not noticed it needed to say so twice.
 */
const medicalInsurancePermissions = declarePermissions(
  'hr',
  'medicalInsurance',
  { en: 'medical insurance', ar: 'التأمين الطبي' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Issue and end insurance cards', ar: 'إصدار بطاقات التأمين وإنهاؤها' },
    },
  ],
  'hr.medical-insurance',
);

/**
 * The punch-device registry (design v1.3 §17.2, D12.5).
 *
 * THESE WERE DELIBERATELY PAGE-LESS, and the note here said why: the screen they belong on is the
 * device health screen, and assigning them to an unrelated page to make a counter look tidy would
 * have made the permission matrix say something untrue about where the key is used.
 *
 * `hr.attendance-devices` is that screen, built because production needed it: 17 machine ids on
 * the المهندسين wall answer to no employee and hold 353 scans, 306 enrolments point at people who
 * have left, and nothing in the product showed HR either fact. It lists the unmatched ids with
 * their row counts and first/last scan, offers «ربط» and «تجاهل» per id, and carries the backfill's
 * progress — so the two keys now name the page they govern.
 */
const attendanceDevicePermissions = declarePermissions(
  'hr',
  'attendanceDevice',
  { en: 'punch devices', ar: 'أجهزة البصمة' },
  [],
  [
    { action: 'view', name: { en: 'View punch devices', ar: 'عرض أجهزة البصمة' } },
    {
      action: 'manage',
      name: { en: 'Register and edit punch devices', ar: 'تسجيل أجهزة البصمة وتعديلها' },
    },
  ],
  'hr.attendance-devices',
);

/**
 * «تسجيل البصمات» — registering people and their fingers on the fingerprint machines, and nothing
 * else (owner, 2026-12-22). ONE key: whoever holds it registers at the branches it reaches; deleting,
 * machine admins and settings stay with IT's `itFingerprint.manage`. The routes are IT's
 * (`it/fingerprint-fleet/registration.routes.ts`), since the machines are.
 */
const attendanceFingerprintPermissions = declarePermissions(
  'hr',
  'attendanceFingerprint',
  { en: 'fingerprint registration', ar: 'تسجيل البصمات' },
  [],
  [
    {
      action: 'register',
      name: { en: 'Register fingerprints on the machines', ar: 'تسجيل البصمات على الأجهزة' },
    },
  ],
  'hr.fingerprint-registration',
);

/**
 * D13 — the phone check-in's three HR screens, each with its own keys on its own page.
 *
 * The employee's own endpoints (`/hr/attendance/mobile/me…`) need NONE of these: they are own by
 * construction — the employee is the token's — so the self-service role gains nothing here, and a
 * person registering their phone or punching holds no HR key.
 *
 * NO APPROVE KEY on the phones (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي ! الغيه ..
 * هو يسجل بالموبايل واحنا نسجل موبايله وخلاص»): a phone is the person's the moment they register
 * it, and HR's one power over it is to remove it so the next one can be registered.
 */
const attendanceAreaPermissions = declarePermissions(
  'hr',
  'attendanceArea',
  { en: 'attendance areas', ar: 'مناطق الحضور' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Draw and edit attendance areas', ar: 'رسم مناطق الحضور وتعديلها' },
    },
  ],
  'hr.attendance-areas',
);

const attendanceMobileDevicePermissions = declarePermissions(
  'hr',
  'attendanceMobileDevice',
  { en: 'attendance phones', ar: 'موبايلات الحضور' },
  ['view'],
  [
    {
      action: 'revoke',
      name: { en: 'Remove a registered attendance phone', ar: 'حذف موبايل حضور مسجّل' },
    },
  ],
  'hr.attendance-mobile-devices',
);

const attendanceAttemptPermissions = declarePermissions(
  'hr',
  'attendanceAttempt',
  { en: 'refused attendance attempts', ar: 'محاولات الحضور المرفوضة' },
  ['view'],
  [],
  'hr.attendance-punch-attempts',
);

/**
 * «الحسابات والبصمة» (owner, 2026-12-24): who has a login, who activated it and who punched. ONE key,
 * and it only reads: «بدون أى Action عليهم». Its own, not `user.view`, which opens every account in
 * the company with the actions on it, nor `attendance.view`, which every employee holds.
 */
const attendanceAccountPermissions = declarePermissions(
  'hr',
  'attendanceAccount',
  { en: 'employee accounts and punches', ar: 'حسابات الموظفين والبصمة' },
  ['view'],
  [],
  'hr.attendance-accounts',
);

const attendancePermissions = [
  ...attendanceShiftAdminPermissions,
  ...attendanceWorkingHoursPermissions,
  ...attendanceDevicePermissions,
  ...attendanceFingerprintPermissions,
  ...attendanceAreaPermissions,
  ...attendanceMobileDevicePermissions,
  ...attendanceAttemptPermissions,
  ...attendanceAccountPermissions,
  ...attendanceAssignPermissions,
  ...attendanceDailyPermissions,
  ...attendanceQueuePermissions,
  ...attendanceStatusOfficerAdminPermissions,
  ...attendanceStatusOfficerPermissions,
  ...attendanceUnassignedPermissions,
];

// Contracts module (frozen design docs/12-planning/contracts-module-design.md §2 D10):
// lifecycle actions are each their own grant; print/download is separately auditable;
// templates and the type catalog are admin surfaces.
const contractPermissions = declarePermissions(
  'hr',
  'contract',
  { en: 'contracts', ar: 'العقود' },
  ['view', 'create'],
  [
    { action: 'approve', name: { en: 'Approve contracts', ar: 'اعتماد العقود' } },
    {
      action: 'generate',
      name: { en: 'Generate contracts & record signatures', ar: 'إصدار العقود وتسجيل التوقيعات' },
    },
    { action: 'amend', name: { en: 'Amend contracts', ar: 'تعديل العقود' } },
    { action: 'renew', name: { en: 'Renew contracts', ar: 'تجديد العقود' } },
    { action: 'terminate', name: { en: 'Terminate contracts', ar: 'إنهاء العقود' } },
    { action: 'print', name: { en: 'Print & download contracts', ar: 'طباعة وتنزيل العقود' } },
  ],
  'hr.contracts',
);

const contractTemplatePermissions = declarePermissions(
  'hr',
  'contractTemplate',
  { en: 'contract templates', ar: 'قوالب العقود' },
  [],
  [{ action: 'manage', name: { en: 'Manage contract templates', ar: 'إدارة قوالب العقود' } }],
  'hr.contract-templates',
);

// A28 — «مسميات الوظائف لدى التأمينات»: each job's title at the insurance authority, what «نموذج رقم (1)»
// prints. A tab of «الإعدادات», beside «نموذج التقديم».
const insuranceJobTitlePermissions = declarePermissions(
  'hr',
  'insuranceJobTitle',
  { en: 'job titles at social insurance', ar: 'مسميات الوظائف لدى التأمينات' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Manage the job titles at social insurance',
        ar: 'إدارة مسميات الوظائف لدى التأمينات',
      },
    },
  ],
  'hr.insurance-job-titles',
);

const contractTypePermissions = declarePermissions(
  'hr',
  'contractType',
  { en: 'contract types', ar: 'أنواع العقود' },
  [],
  [{ action: 'manage', name: { en: 'Manage contract types', ar: 'إدارة أنواع العقود' } }],
  'hr.contracts',
);

export const hrPermissions: PermissionDef[] = [
  ...contractPermissions,
  ...contractTemplatePermissions,
  ...contractTypePermissions,
  ...insuranceJobTitlePermissions,
  ...applicantPermissions,
  ...applicantReturnPermissions,
  ...hrDashboardPermissions,
  ...inquiryPermissions,
  ...applicantSourcePermissions,
  ...recruitmentFormPermissions,
  ...hiringRequirementPermissions,
  ...screeningPermissions,
  ...interviewPermissions,
  ...interviewStagePermissions,
  ...evaluationPermissions,
  ...securityCheckPermissions,
  ...drivingTestPermissions,
  ...applicantPortalPermissions,
  ...applicantPortalAdminPermissions,
  ...applicantDocumentPermissions,
  ...applicantDocumentTypePermissions,
  ...medicalCheckPermissions,
  ...evaluationPhasePermissions,
  ...jobOfferPermissions,
  ...jobRequisitionPermissions,
  ...employeePermissions,
  ...announcementPermissions,
  ...notificationRulePermissions,
  ...hiringDocumentsPermissions,
  ...hiringDocumentTypePermissions,
  ...employeeFilePermissions,
  ...leavePermissions,
  ...leaveSubstitutePermissions,
  ...workCalendarPermissions,
  ...attendancePermissions,
  ...payItemPermissions,
  ...payrollRunPermissions,
  ...payrollAdjustmentPermissions,
  ...employeeLoanPermissions,
  ...payrollReportPermissions,
  ...trainingCoursePermissions,
  ...trainingSessionPermissions,
  ...trainingNominationPermissions,
  ...trainingRecordPermissions,
  ...performanceCyclePermissions,
  ...performanceReviewPermissions,
  ...performanceGoalPermissions,
  ...medicalRecordPermissions,
  ...medicalInsurancePermissions,
];

/**
 * The administration surfaces this module owns — the middle layer of the role matrix.
 * Organizational only: nothing authorizes on a page, and declaring one grants nobody anything.
 * Declared here rather than derived from the navigation catalogue, which is runtime data an
 * administrator can edit.
 *
 * The six configuration screens live under «الإعدادات» now (`HR_SETTINGS_HUB`), so their routes
 * are the tabs' addresses — the role matrix links straight to the screen, not to a redirect.
 */
export const hrPages: PageDef[] = [
  {
    id: 'hr.dashboard',
    moduleId: 'hr',
    name: { en: 'Home', ar: 'الرئيسية' },
    route: '/hr-dashboard',
    sortOrder: 0,
  },
  {
    id: 'hr.announcements',
    moduleId: 'hr',
    name: { en: 'Announcements', ar: 'الإعلانات' },
    route: '/hr-settings/announcements',
    sortOrder: 5,
  },
  {
    id: 'hr.notification-rules',
    moduleId: 'hr',
    name: { en: 'Notification rules', ar: 'قواعد الإشعارات' },
    route: '/hr-settings/notification-rules',
    sortOrder: 6,
  },
  {
    id: 'hr.working-hours',
    moduleId: 'hr',
    name: { en: 'Working hours', ar: 'ساعات العمل' },
    route: '/hr-settings/working-hours',
    sortOrder: 7,
  },
  {
    id: 'hr.status-officers',
    moduleId: 'hr',
    name: { en: 'Status and leave officers', ar: 'مسؤولو المواقف والإجازات' },
    route: '/hr-settings/status-officers',
    sortOrder: 8,
  },
  {
    id: 'hr.inquiry',
    moduleId: 'hr',
    name: { en: 'People inquiry', ar: 'استعلام عن أشخاص' },
    route: '/inquiry',
    sortOrder: 9,
  },
  {
    id: 'hr.applicants',
    moduleId: 'hr',
    name: { en: 'Applicants', ar: 'المتقدمون' },
    route: '/applicants',
    sortOrder: 10,
  },
  {
    id: 'hr.applicant-sources',
    moduleId: 'hr',
    name: { en: 'Applicant sources', ar: 'مصادر التقديم' },
    route: '/hr-settings/applicant-sources',
    sortOrder: 20,
  },
  {
    id: 'hr.application-form',
    moduleId: 'hr',
    name: { en: 'Application form', ar: 'نموذج التقديم' },
    route: '/hr-settings/recruitment-form',
    sortOrder: 30,
  },
  {
    id: 'hr.insurance-job-titles',
    moduleId: 'hr',
    name: { en: 'Job titles at social insurance', ar: 'مسميات الوظائف لدى التأمينات' },
    route: '/hr-settings/insurance-job-titles',
    sortOrder: 35,
  },
  {
    id: 'hr.screening',
    moduleId: 'hr',
    name: { en: 'Initial screening', ar: 'الفرز المبدئي' },
    route: '/screening',
    sortOrder: 40,
  },
  {
    id: 'hr.interviews',
    moduleId: 'hr',
    name: { en: 'Interviews', ar: 'المقابلات' },
    route: '/interviews',
    sortOrder: 50,
  },
  {
    id: 'hr.interview-stages',
    moduleId: 'hr',
    name: { en: 'Interview stages', ar: 'مراحل المقابلات' },
    route: '/hr-settings/interview-stages',
    sortOrder: 60,
  },
  {
    id: 'hr.evaluations',
    moduleId: 'hr',
    name: { en: 'Evaluations', ar: 'التقييمات' },
    route: '/evaluations',
    sortOrder: 70,
  },
  {
    id: 'hr.evaluation-phases',
    moduleId: 'hr',
    name: { en: 'Evaluation phases', ar: 'مراحل التقييم' },
    route: '/hr-settings/evaluation-phases',
    sortOrder: 80,
  },
  {
    // The tab is reserved and the screen behind it is still a placeholder, but the page is
    // declared all the same: the role matrix administers authority PER SCREEN, so a tab missing
    // from here is a tab nobody can be granted or refused deliberately — and `seed-navigation`
    // refuses to let a hub tab exist without one.
    id: 'hr.hiring-requirements',
    moduleId: 'hr',
    name: { en: 'Documents required for hiring', ar: 'مستندات مطلوبة للتعيين' },
    route: '/hr-settings/hiring-requirements',
    sortOrder: 85,
  },
  {
    id: 'hr.job-offers',
    moduleId: 'hr',
    name: { en: 'Job offers', ar: 'عروض العمل' },
    route: '/job-offers',
    sortOrder: 90,
  },
  {
    id: 'hr.job-requisitions',
    moduleId: 'hr',
    name: { en: 'Job requisitions', ar: 'طلبات التوظيف' },
    route: '/job-requisitions',
    sortOrder: 95,
  },
  {
    id: 'hr.employees',
    moduleId: 'hr',
    name: { en: 'Employees', ar: 'الموظفون' },
    route: '/employees',
    sortOrder: 100,
  },
  {
    id: 'hr.employee-files',
    moduleId: 'hr',
    name: { en: 'Employee files', ar: 'ملفات الموظفين' },
    route: '/employee-files',
    sortOrder: 110,
  },
  {
    // P-HR-APP §5 — the reviewer's worklist for what CANDIDATES hand in, which is a different
    // population and a different moment from the hiring documents a new employee provides.
    id: 'hr.applicant-documents',
    moduleId: 'hr',
    name: { en: 'Applicant documents', ar: 'مستندات المتقدمين' },
    route: '/applicant-documents',
    sortOrder: 118,
  },
  {
    id: 'hr.hiring-documents',
    moduleId: 'hr',
    name: { en: 'Hiring documents', ar: 'مستندات التعيين' },
    route: '/hiring-documents',
    sortOrder: 120,
  },
  {
    id: 'hr.contracts',
    moduleId: 'hr',
    name: { en: 'Contracts', ar: 'العقود' },
    route: '/contracts',
    sortOrder: 130,
  },
  {
    id: 'hr.contract-templates',
    moduleId: 'hr',
    name: { en: 'Contract templates', ar: 'قوالب العقود' },
    route: '/contracts/templates',
    sortOrder: 140,
  },
  {
    id: 'hr.leave',
    moduleId: 'hr',
    name: { en: 'Leave', ar: 'الإجازات' },
    route: '/leave',
    sortOrder: 150,
  },
  {
    id: 'hr.leave-substitutes',
    moduleId: 'hr',
    name: { en: 'Leave substitutes', ar: 'البديل في الإجازات' },
    route: '/hr-settings/leave-substitutes',
    sortOrder: 155,
  },
  {
    id: 'hr.holidays',
    moduleId: 'hr',
    name: { en: 'Work calendar', ar: 'تقويم العمل' },
    route: '/leave/holidays',
    sortOrder: 160,
  },
  {
    id: 'hr.attendance-shifts',
    moduleId: 'hr',
    name: { en: 'Shifts', ar: 'الورديات' },
    route: '/attendance/shifts',
    sortOrder: 170,
  },
  {
    id: 'hr.attendance-assignments',
    moduleId: 'hr',
    name: { en: 'Shift assignments', ar: 'إسناد الورديات' },
    route: '/attendance/assignments',
    sortOrder: 180,
  },
  {
    id: 'hr.attendance-daily',
    moduleId: 'hr',
    name: { en: 'Daily attendance', ar: 'الحضور اليومي' },
    route: '/attendance/daily',
    sortOrder: 190,
  },
  {
    id: 'hr.attendance-regularizations',
    moduleId: 'hr',
    name: { en: 'Attendance regularizations', ar: 'تسويات الحضور' },
    route: '/attendance/regularizations',
    sortOrder: 200,
  },
  // The status officer's worklist (attendance-status-officers-design.md §4.9): the days nobody
  // punched for and nothing answers, beside the other attendance queue.
  {
    id: 'hr.attendance-status-decisions',
    moduleId: 'hr',
    name: { en: "Set employees' status", ar: 'تحديد موقف الموظفين' },
    route: '/attendance/status-decisions',
    sortOrder: 201,
  },
  // D13 — the phone check-in's three HR screens, after the attendance surfaces they serve.
  {
    id: 'hr.attendance-areas',
    moduleId: 'hr',
    name: { en: 'Attendance areas', ar: 'مناطق الحضور' },
    route: '/attendance/areas',
    sortOrder: 202,
  },
  {
    id: 'hr.attendance-mobile-devices',
    moduleId: 'hr',
    name: { en: 'Attendance phones', ar: 'موبايلات الحضور' },
    route: '/attendance/mobile-devices',
    sortOrder: 204,
  },
  {
    id: 'hr.attendance-punch-attempts',
    moduleId: 'hr',
    name: { en: 'Refused attendance attempts', ar: 'محاولات الحضور المرفوضة' },
    route: '/attendance/punch-attempts',
    sortOrder: 206,
  },
  {
    id: 'hr.attendance-devices',
    moduleId: 'hr',
    name: { en: 'Punch devices', ar: 'أجهزة البصمة' },
    route: '/attendance/devices',
    sortOrder: 205,
  },
  {
    id: 'hr.fingerprint-registration',
    moduleId: 'hr',
    name: { en: 'Fingerprint registration', ar: 'تسجيل البصمات' },
    route: '/attendance/fingerprint-registration',
    sortOrder: 207,
  },
  {
    id: 'hr.attendance-accounts',
    moduleId: 'hr',
    name: { en: 'Accounts and punches', ar: 'الحسابات والبصمة' },
    route: '/attendance/accounts',
    sortOrder: 208,
  },
  {
    id: 'hr.pay-items',
    moduleId: 'hr',
    name: { en: 'Pay items', ar: 'بنود الأجر' },
    route: '/payroll/pay-items',
    sortOrder: 210,
  },
  {
    id: 'hr.payroll-runs',
    moduleId: 'hr',
    name: { en: 'Payroll runs', ar: 'دورات الرواتب' },
    route: '/payroll/runs',
    sortOrder: 220,
  },
  {
    id: 'hr.payroll-adjustments',
    moduleId: 'hr',
    name: { en: 'Payroll adjustments', ar: 'مؤثرات الرواتب' },
    route: '/payroll/adjustments',
    sortOrder: 230,
  },
  // P-HR-06-B. Sits under Payroll rather than beside the employee list because that is where the
  // money is administered — the same reasoning that put the adjustments queue above it.
  {
    id: 'hr.employee-loans',
    moduleId: 'hr',
    name: { en: 'Employee loans', ar: 'قروض وسلف الموظفين' },
    route: '/payroll/employee-loans',
    sortOrder: 240,
  },
  // Scope B1. Last under Payroll: a report is read from what the surfaces above produced.
  {
    id: 'hr.payroll-reports',
    moduleId: 'hr',
    name: { en: 'Payroll reports', ar: 'تقارير الرواتب' },
    route: '/payroll/reports',
    sortOrder: 250,
  },
  // P-HR-TRN. The sessions screen first: it is the daily work, and the catalogue behind it is
  // configuration somebody visits when the programme changes.
  {
    id: 'hr.training-sessions',
    moduleId: 'hr',
    name: { en: 'Training sessions', ar: 'جلسات التدريب' },
    route: '/training/sessions',
    sortOrder: 300,
  },
  {
    id: 'hr.training-courses',
    moduleId: 'hr',
    name: { en: 'Training catalogue', ar: 'كتالوج التدريب' },
    route: '/training/courses',
    sortOrder: 310,
  },
  // Between the two: a nomination is worked daily like a session, and is not configuration.
  {
    id: 'hr.training-nominations',
    moduleId: 'hr',
    name: { en: 'Training nominations', ar: 'ترشيحات التدريب' },
    route: '/training/nominations',
    sortOrder: 305,
  },
  // Last: a record is read from what the three above produced.
  {
    id: 'hr.training-records',
    moduleId: 'hr',
    name: { en: 'Training records', ar: 'سجلات التدريب' },
    route: '/training/records',
    sortOrder: 320,
  },
  // P-HR-PRF. The cycles screen first, because nothing exists without a round (D1); the reviews
  // queue is what the round produces and is read second.
  {
    id: 'hr.performance-cycles',
    moduleId: 'hr',
    name: { en: 'Performance cycles', ar: 'دورات تقييم الأداء' },
    route: '/performance/cycles',
    sortOrder: 330,
  },
  {
    id: 'hr.performance-reviews',
    moduleId: 'hr',
    name: { en: 'Performance reviews', ar: 'مراجعات الأداء' },
    route: '/performance/reviews',
    sortOrder: 340,
  },
  // P-HR-MED. One screen, and it is a LIST OF PEOPLE rather than of conditions — the only way to
  // reach a record is to name the person (D12, D13).
  {
    id: 'hr.medical-profiles',
    moduleId: 'hr',
    name: { en: 'Medical records', ar: 'السجلات الطبية' },
    route: '/medical/profiles',
    sortOrder: 350,
  },
  // The card is administrative, so it gets a screen of its own — unlike the medical HISTORY, which
  // is read inside a person's record because it is clinical and only means anything beside them.
  {
    id: 'hr.medical-insurance',
    moduleId: 'hr',
    name: { en: 'Medical insurance', ar: 'التأمين الطبي' },
    route: '/medical/insurance',
    sortOrder: 360,
  },
];

export const hrModule: ModuleManifest = {
  id: 'hr',
  name: { en: 'Human Resources', ar: 'الموارد البشرية' },
  version: '0.25.0',
  requiresPlatform: '^2.1',
  permissions: hrPermissions,
  pages: hrPages,
  routes: [
    { prefix: '/hr/announcements', router: buildAnnouncementsRouter() },
    { prefix: '/hr/notification-rules', router: buildNotificationRulesRouter() },
    { prefix: '/hr/applicants', router: buildRecruitmentTimelineRouter() },
    { prefix: '/hr/applicants', router: buildReturnToStageRouter() },
    { prefix: '/hr/applicants', router: buildApplicantsRouter() },
    { prefix: '/hr/past-applications', router: buildPastApplicationsRouter() },
    { prefix: '/hr/dashboard', router: buildHrDashboardRouter() },
    { prefix: '/hr/inquiry', router: buildInquiryRouter() },
    { prefix: '/hr/applicant-sources', router: buildApplicantSourcesRouter() },
    { prefix: '/hr/recruitment-form', router: buildRecruitmentFormRouter() },
    // Unauthenticated by design — the token in the path is the credential (see the router).
    { prefix: '/hr/public/apply', router: buildPublicRecruitmentFormRouter() },
    { prefix: '/hr/screenings', router: buildScreeningsRouter() },
    { prefix: '/hr/interviews', router: buildInterviewsRouter() },
    { prefix: '/hr/interview-stages', router: buildInterviewStagesRouter() },
    { prefix: '/hr/evaluations', router: buildEvaluationsRouter() },
    { prefix: '/hr/evaluation-phases', router: buildEvaluationPhasesRouter() },
    { prefix: '/hr/evaluation-batches', router: buildEvaluationBatchesRouter() },
    { prefix: '/hr/recruitment', router: buildRecruitmentCountersRouter() },
    { prefix: '/hr/job-offers', router: buildJobOffersRouter() },
    { prefix: '/hr/job-requisitions', router: buildJobRequisitionsRouter() },
    { prefix: '/hr/employees', router: buildCompensationRouter() },
    { prefix: '/hr/employees', router: buildEmployeePayItemsRouter() },
    { prefix: '/hr/employees', router: buildEmployeeCostCentersRouter() },
    { prefix: '/hr/employees', router: buildEmployeeActionsRouter() },
    // …and the per-employee surface, because a bonus is that person's money.
    { prefix: '/hr/employees', router: buildEmployeeAdjustmentsRouter() },
    // P-HR-20 — this employee's payslips across every run. The mirror of the run's list, behind
    // the same compensation key, adding no permission of its own.
    { prefix: '/hr/employees', router: buildEmployeePayslipsRouter() },
    { prefix: '/hr/employees', router: buildEmployeeLoansRouter() },
    // P-HR-11 — the leaver's assembled read, beside the other per-employee readers. It adds no
    // collection below, because it stores nothing: every figure it states belongs to another feature.
    { prefix: '/hr/employees', router: buildSettlementRouter() },
    { prefix: '/hr/employees', router: buildLeaveBalancesRouter() },
    { prefix: '/hr/employees', router: buildEmployeesRouter() },
    // Who each job on the org chart answers to (P-ORG-4) — the lines' write, preview and state.
    { prefix: '/hr/reporting-lines', router: buildReportingLinesRouter() },
    // «إعدادات الكارنيه» — the ID card's signer and its private signature, behind the print grant.
    { prefix: '/hr/id-card', router: buildIdCardSettingsRouter() },
    // P-HR-APP §5 — two prefixes, two audiences. The candidate's router is mounted under the ONE
    // prefix their write surface declares, and it is the only router in ECMS an external applicant
    // account can reach; HR's review surface is an ordinary permissioned HR route.
    { prefix: APPLICANT_PORTAL_PREFIX, router: buildApplicantPortalDocumentsRouter() },
    { prefix: '/hr/applicant-documents', router: buildApplicantDocumentsRouter() },
    // Applicant images and recruitment PDFs, read under the HR permission for their owner rather
    // than the platform-wide `file.download` (see the file).
    { prefix: '/hr/recruitment-files', router: buildRecruitmentFilesRouter() },
    { prefix: '/hr/hiring-documents', router: buildHiringDocumentsRouter() },
    { prefix: '/hr/hiring-document-types', router: buildHiringDocumentTypesRouter() },
    { prefix: '/hr/employee-files', router: buildEmployeeFilesRouter() },
    { prefix: '/hr/leave-types', router: buildLeaveTypesRouter() },
    { prefix: '/hr/leave-substitute-departments', router: buildLeaveSubstituteDepartmentsRouter() },
    { prefix: '/hr/leave-requests', router: buildLeaveRequestsRouter() },
    { prefix: '/hr/leave-calendar', router: buildLeaveCalendarRouter() },
    { prefix: '/hr/leave-plans', router: buildLeavePlansRouter() },
    { prefix: '/hr/holidays', router: buildHolidaysRouter() },
    { prefix: '/hr/work-calendar', router: buildWorkCalendarRouter() },
    { prefix: '/hr/contracts', router: buildContractsRouter() },
    { prefix: '/hr/contract-templates', router: buildContractTemplatesRouter() },
    { prefix: '/hr/contract-types', router: buildContractTypesRouter() },
    // D13 — the employee's own phone check-in («الحضور بالبصمة من الموبايل»). Authenticate only:
    // every route resolves the caller's own employee from the token. First among the attendance
    // routers, so no `/:id` route can ever read `mobile` as an id.
    { prefix: '/hr/attendance/mobile', router: buildAttendanceMobileRouter() },
    // D13 — HR's three screens over it: the areas, the registered phones, the refused attempts.
    { prefix: '/hr/attendance/areas', router: buildAttendanceAreasRouter() },
    { prefix: '/hr/attendance/mobile-devices', router: buildAttendanceMobileDevicesRouter() },
    { prefix: '/hr/attendance/punch-attempts', router: buildAttendancePunchAttemptsRouter() },
    // «الحسابات والبصمة»: read only.
    { prefix: '/hr/attendance/accounts', router: buildAttendanceAccountsRouter() },
    { prefix: '/hr/attendance/shifts', router: buildAttendanceShiftsRouter() },
    { prefix: '/hr/attendance/working-hours', router: buildAttendanceWorkingHoursRouter() },
    { prefix: '/hr/attendance/working-times', router: buildAttendanceWorkingTimesRouter() },
    { prefix: '/hr/attendance/status-officers', router: buildStatusOfficerGroupsRouter() },
    // The officer's own reads and write, on the same prefix and after the groups router: that one
    // guards each of its routes rather than the whole router, so the officer's paths fall through.
    { prefix: '/hr/attendance/status-officers', router: buildStatusOfficerDecisionsRouter() },
    { prefix: '/hr/attendance/assignments', router: buildAttendanceAssignmentsRouter() },
    { prefix: '/hr/attendance/devices', router: buildAttendanceDevicesRouter() },
    { prefix: '/hr/attendance/enrollments', router: buildAttendanceEnrollmentsRouter() },
    { prefix: '/hr/attendance/punches', router: buildAttendancePunchesRouter() },
    { prefix: '/hr/attendance/days', router: buildAttendanceDaysRouter() },
    { prefix: '/hr/attendance/regularizations', router: buildAttendanceRegularizationsRouter() },
    { prefix: '/hr/attendance/overtime', router: buildAttendanceOvertimeRouter() },
    { prefix: '/hr/attendance/decisions', router: buildAttendanceDecisionsRouter() },
    { prefix: '/hr/attendance/backfills', router: buildAttendanceBackfillsRouter() },
    { prefix: '/hr/attendance/quarantine', router: buildAttendanceQuarantineRouter() },
    { prefix: '/hr/attendance/export', router: buildAttendanceExportRouter() },
    { prefix: '/hr/payroll/pay-items', router: buildPayItemsRouter() },
    { prefix: '/hr/payroll/runs', router: buildPayrollRunsRouter() },
    // PY-7 — mounted at the same prefix, because a payslip has no existence apart from the run
    // that issued it. Two routers rather than one so the run's own keys stay separate from the
    // compensation key the payslip reads under.
    { prefix: '/hr/payroll/runs', router: buildRunPayslipsRouter() },
    // P-HR-15-A — the run reconciled against its own payslips. Same prefix and the same reason:
    // a reconciliation has no existence apart from the run it reconciles.
    { prefix: '/hr/payroll/runs', router: buildReconciliationRouter() },
    // P-HR-14 / U14-1 — what the run cost, grouped by the dimensions its lines already carry.
    // Same prefix, same reason, and the same compensation key: it names no account and posts
    // nothing, so it needs no key of its own.
    { prefix: '/hr/payroll/runs', router: buildCostBreakdownRouter() },
    { prefix: '/hr/payroll/runs', router: buildCostReportRouter() },
    { prefix: '/hr/payroll/reports', router: buildReportBuilderRouter() },
    { prefix: '/hr/payroll/payslips', router: buildPayslipsRouter() },
    // P-HR-04 — the organization-wide list the approval queue reads.
    { prefix: '/hr/payroll/adjustments', router: buildPayrollAdjustmentsRouter() },
    { prefix: '/hr/employee-loans', router: buildEmployeeLoansAdminRouter() },
    { prefix: '/hr/performance/cycles', router: buildPerformanceCyclesRouter() },
    { prefix: '/hr/performance/reviews', router: buildPerformanceReviewsRouter() },
    { prefix: '/hr/performance/goals', router: buildPerformanceGoalsRouter() },
    { prefix: '/hr/medical/profiles', router: buildMedicalProfilesRouter() },
    { prefix: '/hr/medical/events', router: buildMedicalEventsRouter() },
    { prefix: '/hr/medical/insurance', router: buildMedicalInsuranceRouter() },
    { prefix: '/hr/training/courses', router: buildTrainingCoursesRouter() },
    { prefix: '/hr/training/sessions', router: buildTrainingSessionsRouter() },
    { prefix: '/hr/training/nominations', router: buildTrainingNominationsRouter() },
    { prefix: '/hr/training/enrollments', router: buildTrainingEnrollmentsRouter() },
    { prefix: '/hr/training/records', router: buildTrainingRecordsRouter() },
  ],
  collections: [
    'hr_applicants',
    'hr_applicant_sources',
    'hr_past_applications',
    'hr_applicant_document_types',
    'hr_applicant_document_sets',
    'hr_sequences',
    'hr_screenings',
    'hr_interviews',
    'hr_interview_stages',
    'hr_evaluations',
    'hr_evaluation_phases',
    'hr_evaluation_batches',
    'hr_recruitment_timeline',
    'hr_recruitment_events',
    'hr_job_offers',
    'hr_job_requisitions',
    'hr_job_requisition_fills',
    'hr_employees',
    'hr_employee_actions',
    'hr_announcements',
    'hr_notification_rules',
    'hr_hiring_documents',
    'hr_hiring_document_types',
    'hr_employee_files',
    'hr_leave_types',
    'hr_leave_requests',
    'hr_leave_ledger',
    'hr_leave_balances',
    'hr_leave_plans',
    'hr_holidays',
    'hr_contracts',
    'hr_contract_templates',
    'hr_contract_types',
    'hr_contract_branding',
    // A29 — «بيانات الشركة في أوراق التعيين»: the company's facts the hiring papers print (one row).
    'hr_hiring_paper_settings',
    'hr_candidate_drafts',
    'hr_employee_paper_values',
    'hr_shifts',
    'hr_shift_assignments',
    'hr_attendance_punches',
    'hr_attendance_days',
    'hr_attendance_regularizations',
    'hr_attendance_backfills',
    'hr_attendance_backfill_chunks',
    'hr_attendance_quarantine',
    // D13 — the phone check-in.
    'hr_attendance_areas',
    'hr_attendance_mobile_devices',
    'hr_attendance_punch_attempts',
    'hr_pay_items',
    'hr_employee_pay_items',
    'hr_payroll_runs',
    'hr_payroll_leave_snapshots',
    'hr_payslips',
    'hr_payroll_adjustments',
    'hr_employee_loans',
    'hr_loan_installments',
    'hr_loan_repayments',
    'hr_training_courses',
    'hr_training_sessions',
    'hr_training_nominations',
    'hr_training_enrollments',
    'hr_training_records',
    // The ID card's signer and its private signature (one row).
    'hr_id_card_settings',
    // Operational bookkeeping, not business data (ADR-025) — the owner's one-off changes to the
    // live data, each done once (go-live/go-live-run.model.ts).
    'hr_go_live_runs',
  ],
  // ADR-023 — HR answers the Files service's "may this caller see the owning entity?" for the
  // documents personnel actions are created with (HR3-C). One type, minted by this phase, so no
  // file already filed against an employee changes behaviour.
  fileEntityAuthorizers: [
    ...hrFileEntityAuthorizers,
    // The employee's personal photo: seeing it is seeing the employee — or being them; changing it
    // is a personal-data edit. Its own entity type, so no file already filed changes behaviour.
    ...hrEmployeePhotoFileAuthorizers,
    ...hrAdjustmentFileAuthorizers,
    ...hrEmployeeLoanFileAuthorizers,
    // ADR-023 + D-APP-9 — a candidate reaches their OWN uploads and nothing else, decided against
    // the subject on their session rather than anything in the request.
    ...hrApplicantDocumentFileAuthorizers,
    ...hrApplicantCardScanFileAuthorizers,
    // P-HR-TRN D9 — a certificate is filed against the RECORD it certifies. Reading follows the
    // record's own key; writing follows the conducting key, because the person who taught the
    // session is the person holding the paper.
    ...hrTrainingCertificateAuthorizers,
    // P-HR-MED D3 — a medical certificate is filed against the EVENT it documents, and BOTH intents
    // ask for a medical key. Not the employee's, and not the training record's: this is the one
    // file category in HR that no personnel-file permission reaches.
    ...hrMedicalDocumentAuthorizers,
    // The ID card's signature: reading is the card's print grant; changing it, that grant
    // company-wide.
    ...hrIdCardSignatureFileAuthorizers,
    // A leave request's documents (the sick-leave certificate): read by whoever may open the
    // request, attached while it is pending by its requester, the manager or a covering approver.
    leaveRequestFileAuthorizer,
  ],
  eventSubscriptions: [
    {
      /**
       * A login account was deleted — let go of the employee's back-reference to it.
       *
       * ADR-017 keeps the linkage on HR's side, so the platform cannot clear it without importing
       * this module; it announces the delete instead and this answers. Without it, «إنشاء حساب
       * دخول» never comes back: the card branches on `employee.userId`, which still names a row
       * no read returns, so it draws the account panel over two requests that both 404.
       *
       * It swallows its own failure, like every courtesy attached to an event that already
       * happened — deleting an account must not fail because a back-reference could not be tidied.
       * That is affordable precisely because it is not the only defence: `createLogin` and the
       * account card each test whether the named account still EXISTS rather than trusting the id,
       * so a link this handler never got to is repaired the next time either one is used.
       */
      event: PlatformEvents.UserDeleted,
      handlerId: 'employees.clearLoginLinkOnUserDeleted',
      handler: async (envelope) => {
        const payload = envelope.payload as { userId?: string };
        if (typeof payload.userId !== 'string') return;
        try {
          await employeeService.clearLoginLinkOf(payload.userId);
        } catch (error) {
          logger.error(
            { err: error, userId: payload.userId },
            'clearing the employee login link after a user delete failed',
          );
        }
      },
    },
    {
      // P-HR-REQ D-REQ-13 — fulfilment. The requisition COUNTS hires; it never causes one, and it
      // never writes workflow state back (I15). The handler swallows its own failures for the same
      // reason the rule bridge does: a courtesy attached to an event that already happened must not
      // become a liability for it.
      event: 'hr.applicant.hired',
      handlerId: 'jobRequisitions.recordFill',
      handler: async (envelope) => {
        await recordHireAgainstRequisition(envelope.payload);
      },
    },
    {
      // P-HR-APP D-APP-2 — the portal opens when a candidate CLEARS screening, and never before.
      // Idempotent by construction: a redelivered event, or a screening flipped back to accepted,
      // finds the existing account and does nothing. Like every courtesy attached to an event that
      // already happened, it swallows its own failures — a screening decision must not fail
      // because a portal account could not be made.
      event: 'hr.screening.decided',
      handlerId: 'applicantPortal.openOnScreeningPass',
      handler: async (envelope) => {
        const payload = envelope.payload as { applicantId?: string; outcome?: string };
        if (payload.outcome !== 'accepted' || typeof payload.applicantId !== 'string') return;
        try {
          const applicant = await applicantService.findByIdSystem(payload.applicantId);
          if (applicant === null) return;
          await applicantPortalService.openFor(applicant);
          await applicantPortalService.sendPortalLink(payload.applicantId, 'system');
        } catch (error) {
          logger.error(
            { err: error, applicantId: payload.applicantId },
            'opening the applicant portal failed',
          );
        }
      },
    },
    // Notification rules (stage 3): one subscription per cataloged event, all routed to the same
    // handler, exactly as automation's trigger bridge does it. HR is an ordinary event consumer
    // here — no new bus, no new delivery guarantee, and no change to any publisher. The handler
    // never throws: a rule is a courtesy on top of an event that already happened, and a courtesy
    // that can break what it is attached to is a liability (see `rule-bridge`).
    ...ruleEventSubscriptions(),
    {
      // Contracts A13/D8 — the reliable tier executes in the WORKER: render the PDF
      // from the STORED snapshot and store one immutable file per contract version.
      event: 'hr.contract.renderRequested',
      handlerId: 'contracts.renderPdf',
      handler: async (envelope) => {
        const payload = envelope.payload as { contractId?: string };
        if (typeof payload.contractId === 'string') {
          await renderContractPdf(payload.contractId);
        }
      },
    },
    {
      // RW8b — the reliable tier executes in the WORKER: build the official PDF list and the
      // ZIP export package for an issued batch. Issuing never waits on chromium.
      event: 'hr.evaluationBatch.generated',
      handlerId: 'evaluationBatches.buildPackage',
      handler: async (envelope) => {
        const payload = envelope.payload as { batchId?: string };
        if (typeof payload.batchId === 'string') {
          await buildEvaluationBatchPackage(payload.batchId);
        }
      },
    },
    {
      // Exit settlement (leave design R12): terminate open leave, release, expire balances.
      event: 'hr.employee.exited',
      handlerId: 'leave.exitSettlement',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await leaveRequestService.onEmployeeExited(payload.employeeId);
        }
      },
    },
    {
      // The annual leave they proposed goes with them (leave design §19).
      event: 'hr.employee.exited',
      handlerId: 'leave.planRemoval',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await leavePlanService.onEmployeeExited(payload.employeeId);
        }
      },
    },
    {
      // Loans D8 (P-HR-05-B): withdraw the instalments scheduled after the exit and say plainly
      // whether a balance is left. Nothing is taken from a final salary and nothing is written
      // off — both would be decisions this system has not been granted.
      event: 'hr.employee.exited',
      handlerId: 'loans.exitSettlement',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string; effectiveDate?: string };
        // The DATE is required here, unlike in the two consumers above: they act on the fact that
        // somebody left, this one has to know which months to withdraw.
        if (typeof payload.employeeId === 'string' && typeof payload.effectiveDate === 'string') {
          await employeeLoanService.onEmployeeExited(payload.employeeId, payload.effectiveDate);
        }
      },
    },
    {
      // Own-scope owner-field backfill (leave design C1-R).
      event: 'hr.employee.loginLinked',
      handlerId: 'leave.ownerBackfill',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string; userId?: string };
        if (typeof payload.employeeId === 'string' && typeof payload.userId === 'string') {
          await leaveRequestService.onLoginLinked(payload.employeeId, payload.userId);
        }
      },
    },
    {
      // Mid-year joiners get their pro-rated grant immediately (leave design §4).
      event: 'hr.employee.created',
      handlerId: 'leave.grantOnHire',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await leaveBalanceService.grantCurrentYearFor(payload.employeeId);
        }
      },
    },
    {
      // Rehires open a fresh pro-rated grant in the new employment period (leave design R12) —
      // same-year rehires re-grant via a period-keyed adjustment (the grant key is consumed).
      event: 'hr.employee.rehired',
      handlerId: 'leave.grantOnRehire',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await leaveBalanceService.regrantOnRehire(payload.employeeId);
        }
      },
    },
    {
      // A corrected hire date changes what this leave year grants.
      event: HrEmployeeEvents.EmployeeActionApplied,
      handlerId: 'leave.grantOnHireDateChange',
      handler: async (envelope) => {
        const { employeeId, actionId, type } = EmployeeActionAppliedPayloadV1.parse(
          envelope.payload,
        );
        if (type !== 'dataCorrection') return;
        const action = await employeeActionRepository.getForEmployee(employeeId, actionId);
        const moved = action.changes.find((change) => change.field === 'hiredAt');
        if (moved === undefined) return;
        await leaveBalanceService.regrantOnHireDateChange(
          employeeId,
          new Date(String(moved.from)),
          new Date(String(moved.to)),
        );
      },
    },
    {
      // A corrected leaving date: the days between the two are worked days now, or no longer are.
      event: HrEmployeeEvents.EmployeeActionApplied,
      handlerId: 'attendance.onExitCorrected',
      handler: async (envelope) => {
        const { employeeId, actionId, type } = EmployeeActionAppliedPayloadV1.parse(
          envelope.payload,
        );
        if (type !== 'exitCorrection') return;
        const action = await employeeActionRepository.getForEmployee(employeeId, actionId);
        const moved = action.changes.find((change) => change.field === 'exit.effectiveDate');
        if (moved === undefined) return;
        await dayRecordService.recomputeCoveredDays(
          employeeId,
          new Date(String(moved.from)),
          new Date(String(moved.to)),
        );
      },
    },
    {
      // Attendance §1.4: a day covered by approved leave is `onLeave`, never `absent`. The span
      // events Leave already publishes for this consumer drive a recompute of the covered days —
      // frozen days refuse inside the engine, so a late-decided leave can never restate a paid
      // month from here.
      event: 'hr.leave.started',
      handlerId: 'attendance.onLeaveStarted',
      handler: async (envelope) => {
        const payload = envelope.payload as {
          employeeId?: string;
          startDate?: string | Date;
          endDate?: string | Date;
        };
        if (
          typeof payload.employeeId === 'string' &&
          payload.startDate !== undefined &&
          payload.endDate !== undefined
        ) {
          await dayRecordService.recomputeSpanForEmployee(
            payload.employeeId,
            new Date(payload.startDate),
            new Date(payload.endDate),
          );
        }
      },
    },
    {
      // The mirror of the above: an early return truncates the span, so the tail days flip back
      // from `onLeave` to whatever the punches say they were.
      event: 'hr.leave.ended',
      handlerId: 'attendance.onLeaveEnded',
      handler: async (envelope) => {
        const payload = envelope.payload as {
          employeeId?: string;
          startDate?: string | Date;
          endDate?: string | Date;
        };
        if (
          typeof payload.employeeId === 'string' &&
          payload.startDate !== undefined &&
          payload.endDate !== undefined
        ) {
          await dayRecordService.recomputeSpanForEmployee(
            payload.employeeId,
            new Date(payload.startDate),
            new Date(payload.endDate),
          );
        }
      },
    },
    {
      // A holiday added, moved, switched or removed (leave design §5): the days already written for
      // its dates say what the calendar said then.
      event: HrHolidayEvents.Changed,
      handlerId: 'attendance.onHolidayChanged',
      handler: async (envelope) => {
        const { dates } = HolidayChangedPayloadV1.parse(envelope.payload);
        await dayRecordService.recomputeWrittenDays(dates);
      },
    },
    {
      // Attendance §1.5: stop expecting attendance from the exit date — recomputing around today
      // drops rows the employment-period check no longer supports.
      event: 'hr.employee.exited',
      handlerId: 'attendance.onEmployeeExited',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          const today = cairoToday();
          await dayRecordService.recomputeSpanForEmployee(
            payload.employeeId,
            addDays(today, -7),
            today,
          );
        }
      },
    },
    // WHO HAS DAYS TO SETTLE (`status-officers/officer-role.ts`): the key to the page follows the
    // groups and the org chart, and any of these can change it — for people the event does not name.
    // Each asks for the whole set to be compared again; the runs are coalesced and never throw, and the
    // boot repairs what a process missed.
    //
    // `actionApplied`, not `hr.employee.statusChanged`: that one is emitted before the employee is
    // saved and before the login is reactivated, and an in-process handler starts on the next
    // microtask, so it would read the old place or status. This one is emitted after the save.
    ...(
      [
        ['hr.employee.actionApplied', 'OnPersonnelAction'],
        [HrEmployeeEvents.EmployeeCreated, 'OnHire'],
        [HrEmployeeEvents.EmployeeRosterApplied, 'OnRoster'],
        [HrEmployeeEvents.ManagerLinesChanged, 'OnManagerLines'],
        // An account switched off or back on, and an invited login activated for the first time.
        [PlatformEvents.UserStatusChanged, 'OnAccountStatus'],
        [HrEmployeeEvents.EmployeeLoginLinked, 'OnLoginLinked'],
        [HrEmployeeEvents.EmployeeLoginUnlinked, 'OnLoginUnlinked'],
      ] as const
    ).map(([event, when]) => ({
      event,
      handlerId: `attendance.statusOfficerGrant${when}`,
      handler: async (): Promise<void> => syncOfficerGrants(),
    })),
    // A JOB FILLED AGAIN (P-ORG-4 §4.5): when its people were given to somebody else, HR is told that the
    // new holder's profile asks whether they come back. Whatever filled it.
    ...(
      [
        ['hr.employee.actionApplied', 'OnPersonnelAction'],
        [HrEmployeeEvents.EmployeeCreated, 'OnHire'],
        [HrEmployeeEvents.EmployeeRosterApplied, 'OnRoster'],
      ] as const
    ).map(([event, when]) => ({
      event,
      handlerId: `hr.reportsMayReturn${when}`,
      handler: async (): Promise<void> => returningReportsService.announce(),
    })),
    {
      // A job moved on the chart, its line changed (P-ORG-4), or a department or a section linked to
      // the company's: each can change which job stands above somebody's.
      event: PlatformEvents.OrgUnitChanged,
      handlerId: 'attendance.statusOfficerGrantOnChart',
      handler: async () => syncOfficerGrants(),
    },
    {
      // «بدء العمل بالتبعية», or stopping it.
      event: PlatformEvents.SettingsChanged,
      handlerId: 'attendance.statusOfficerGrantOnLinesActive',
      handler: async (envelope) => {
        if ((envelope.payload as { key?: string }).key === HrReportingSettingKeys.LinesActive) {
          await syncOfficerGrants();
        }
      },
    },
    {
      // The people a round just named as evaluators are told, away from the request that opened it: a
      // company-wide round names hundreds.
      event: HrPerformanceEvents.CycleOpened,
      handlerId: 'performance.tellRoundEvaluators',
      handler: async (envelope) => {
        const payload = envelope.payload as { cycleId?: string };
        if (typeof payload.cycleId === 'string') await tellRoundEvaluators(payload.cycleId);
      },
    },
    {
      // Separation closeout F2 (P-HR-SEP): excuse the leaver's UNWRITTEN reviews.
      //
      // Not tidying — unblocking. `close` refuses while any review is neither finalized nor
      // excused, so one person resigning mid-round leaves the whole company's round stuck behind a
      // row with an evaluator who cannot evaluate them. Opening already excludes people who had
      // left before it; this is the other half of the same rule. D4 keeps it to `draft` rows.
      event: 'hr.employee.exited',
      handlerId: 'performance.excuseReviewsOfExitedEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await performanceReviewService.onEmployeeExited(payload.employeeId);
        }
      },
    },
    {
      // Separation closeout F3 (P-HR-SEP): give back seats in sessions that have not run.
      //
      // The seat, never the nomination (D5): a nomination records a decision that was taken, and
      // `approved` is terminal for exactly that reason. A seat is a chair on a date, counted
      // against capacity — so a leaver's booking denies it to somebody who could use it.
      event: 'hr.employee.exited',
      handlerId: 'training.releaseSeatsOfExitedEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await trainingNominationService.onEmployeeExited(payload.employeeId);
        }
      },
    },
  ],
  scheduledTasks: [
    {
      // I15 — the outbox's crash-recovery net.
      //
      // A workflow event is written in the SAME transaction as the aggregate change and published
      // only after that transaction commits. The gap between those two moments is small but real:
      // a process killed inside it leaves a committed state change whose event was never
      // delivered — no timeline entry, no notification, no projection. Every subsequent transition
      // drains the whole outbox, so the system usually heals itself on the next write; this sweep
      // is what heals it when there is no next write, on a quiet queue or overnight.
      //
      // Safe to run at any time and safe to overlap: delivery is per-event and marked, so an event
      // already dispatched is never dispatched twice, and consumers key on the immutable `eventId`.
      key: 'hr.recruitment.workflowOutbox',
      description: 'Publish committed recruitment workflow events whose dispatch never ran (I15)',
      cron: '*/5 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await dispatchPendingWorkflowEvents();
      },
    },
    {
      // I5 — the timeline's repair task.
      //
      // The timeline is THE history, which makes a missing entry silent: nothing errors, the
      // history is just shorter than the truth. This puts back what should be there — events that
      // were committed but never projected, and the two facts written outside the engine
      // (`applied`, `identityVerified`) whose writer logs and swallows rather than failing the
      // business operation. Every write it makes is keyed on a deterministic `sourceKey`, so a run
      // against a healthy database changes nothing and a rebuilt row keeps its original identity.
      //
      // Hourly rather than by the minute: this is a repair, not a delivery path — the outbox sweep
      // above is what keeps the normal case current.
      key: 'hr.recruitment.timelineReconcile',
      description: 'Rebuild recruitment timeline entries that should exist and do not (I5)',
      cron: '20 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await reconcileRecruitmentTimeline();
      },
    },
    {
      // Contracts D11 — fixed-term contracts past their end date flip to `expired`.
      key: 'hr.contracts.expire',
      description: 'Expire fixed-term contracts past their end date',
      cron: '0 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await contractService.expireOverdue();
      },
    },
    {
      // Contracts D11 — expiring-soon notices (once per contract, window setting-driven).
      key: 'hr.contracts.expiryNotice',
      description: 'Notify contract viewers about contracts ending within the notice window',
      cron: '0 7 * * *',
      ownerService: 'hr',
      handler: async () => {
        await contractService.notifyExpiring();
      },
    },
    {
      // Automatic offer expiration: flip sent offers past their validity to `expired`.
      key: 'hr.jobOffers.expire',
      description: 'Expire sent job offers whose validity has lapsed',
      cron: '*/15 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await jobOfferService.expireOverdue();
      },
    },
    {
      // Personnel Actions: apply due SCHEDULED actions in effective-date order (frozen design §3).
      key: 'hr.employeeActions.applyScheduled',
      description: 'Apply due scheduled personnel actions',
      cron: '*/10 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await employeeActionService.applyDueScheduled();
      },
    },
    {
      // Probation reminders (D1): notify HR + the manager before a probation deadline lapses.
      key: 'hr.employees.probationReminder',
      description: 'Remind about probations ending within the next 7 days',
      cron: '0 6 * * *',
      ownerService: 'hr',
      handler: async () => {
        await employeeService.remindEndingProbations();
      },
    },
    {
      // Leave (§10): approved → active at the Cairo start date (+ leaveStart drive).
      key: 'hr.leave.activateStarted',
      description: 'Activate approved leave whose start date has arrived',
      cron: '*/30 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await leaveRequestService.activateDueStarted();
      },
    },
    {
      // Leave (§10): active → completed after the end date; reservations become consumption.
      key: 'hr.leave.completeEnded',
      description: 'Complete active leave past its end date and finalize consumption',
      cron: '0 1 * * *',
      ownerService: 'hr',
      handler: async () => {
        await leaveRequestService.completeDueEnded();
      },
    },
    {
      // Leave (§10): SLA nudge for stale pending approvals.
      key: 'hr.leave.approvalReminder',
      description: 'Remind approvers about stale pending leave requests',
      cron: '0 6 * * *',
      ownerService: 'hr',
      handler: async () => {
        await leaveRequestService.remindPendingApprovals();
      },
    },
    {
      // Leave (§10): year-end close — carryover, new-year grants, carryover expiry. On the leave
      // year's first day, 25 December: 00:30 UTC is already that day in Cairo.
      key: 'hr.leave.yearEnd',
      description: 'Year-end leave processing: carryover + entitlement grants',
      cron: '30 0 25 12 *',
      ownerService: 'hr',
      handler: async () => {
        await leaveBalanceService.yearEndProcessing();
      },
    },
    {
      // Attendance (v1.1 §9): derive the previous Cairo day. Runs hourly and acts only when the
      // Cairo hour matches `hr.attendance.autoComputeHour` — a fixed cron cannot follow a
      // setting, so the task checks and the unique day key keeps double-runs harmless.
      key: 'hr.attendance.computeDaily',
      description: 'Derive attendance day records for the previous Cairo day',
      cron: '15 * * * *',
      ownerService: 'hr',
      handler: async () => {
        await dayRecordService.computePreviousDayIfDue();
      },
    },
    {
      // Attendance (§9, AT-7): the two morning notices, after the nightly compute has run. Both
      // are idempotent through the notification's deterministic key rather than through a marker
      // on the day, so a retry, a double tick or a manual re-run sends nothing twice.
      key: 'hr.attendance.missingCheckoutSweep',
      description: 'Notify employees whose previous day has a check-in and no check-out',
      cron: '0 6 * * *',
      ownerService: 'hr',
      handler: async () => {
        await attendanceSweepService.sweepMissingCheckouts();
      },
    },
    {
      key: 'hr.attendance.absenceNotifySweep',
      description: 'Notify employees whose previous day was recorded as an absence',
      cron: '10 6 * * *',
      ownerService: 'hr',
      handler: async () => {
        await attendanceSweepService.sweepAbsenceNotices();
      },
    },
    {
      // «مسؤولو المواقف» (attendance-status-officers-design.md §4.7): each status officer's count of
      // the days waiting for them, after the nightly compute and the absence notices. Idempotent
      // through the notice's key (the officer's login and the Cairo date), so the default retry is
      // safe.
      key: 'hr.attendance.statusOfficerReminder',
      description:
        "Tell each status officer how many of their employees' days are waiting for a status",
      cron: '20 6 * * *',
      ownerService: 'hr',
      handler: async () => {
        await statusOfficerReminderService.remindAll();
      },
    },
  ],
  // Task 2 — the history backfill's chunk worker. Declared here rather than registered from the
  // service, like every other piece of wiring this module owns, so the work the worker process can
  // be asked to do is readable in one place.
  jobHandlers: [
    ...attendanceBackfillJobHandlers,
    ...attendanceQuarantineJobHandlers,
    // A National-ID card filed on a new applicant, tidied a moment later; and the run over every card.
    ...cardAutoFixJobHandlers,
    ...cardAutoFixRunJobHandlers,
    // «معاينة الكشف» rendered by the worker, where chromium is, when the API has none.
    ...evaluationBatchPreviewJobHandlers,
  ],
  seed: seedHrRecruitment,
};
