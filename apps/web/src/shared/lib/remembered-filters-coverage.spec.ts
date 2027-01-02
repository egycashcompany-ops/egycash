// The persistence census: every screen in the application, classified exactly once.
//
// The guard this replaces proved that the screens on a list were correct. It could not prove the
// list was the application — a page in neither the covered nor the excluded list was not a failure,
// it was invisible. So a developer could add `useSearchParams` and a `<SearchInput>` to a new list
// page and ship it with no persistence and a green suite.
//
// This one is a PARTITION. Every `*Page.tsx` in the app belongs to exactly one of four lists, and
// the union must equal what is on disk. A new page file is in none of them, so the suite fails
// until somebody decides which it is. That guarantee needs no heuristic and has no blind spot for
// new screens; the detector below is only a second opinion about the ones already classified.
//
// The four states, and what each means:
//
//   COVERED             calls `useRememberedFilters`, and every param it reads is either
//                       remembered or named here as deliberately excluded.
//   EXCLUDED            has query state a reader can change, which must NOT survive a visit.
//                       Every entry carries the reason, and every reason is a fact about the code.
//   MIGRATION_PENDING   filters a list but keeps them in local state, so there is nothing to
//                       remember yet. Empty — the twelve that were here have been migrated.
//   NOT_FILTER_CAPABLE  everything else: forms, detail pages, dashboards, wizards.
//
// `page` is excluded everywhere and needs no per-screen entry: it is derived, not chosen, and every
// screen's own `patch()` already drops it whenever a filter changes.
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scopedView } from './useRememberedFilters';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../');
const text = (rel: string): string => readFileSync(join(SRC, rel), 'utf8');

/** Every page file on disk — the census this partition must exactly cover. */
const pageFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(full);
    return entry.name.endsWith('Page.tsx') && !entry.name.endsWith('.spec.tsx')
      ? [relative(SRC, full)]
      : [];
  });

/** Screens that remember their filters, with the params each deliberately does NOT remember. */
const COVERED: readonly (readonly [string, readonly string[]])[] = [
  // `kind`: the catalogs' tab — a link to the categories opens the categories (as IT's catalogs).
  ['modules/administration/pages/CatalogsPage.tsx', ['kind']],
  // A purchase order is what one link asked about, here and among what is still to come.
  ['modules/administration/pages/GoodsReceiptsPage.tsx', ['purchaseOrderId']],
  // The item is what a link asked about, and the days open on the last thirty every time.
  ['modules/administration/pages/ItemCardPage.tsx', ['item', 'from', 'to']],
  ['modules/administration/pages/ItemsPage.tsx', []],
  ['modules/administration/pages/MaterialRequestsPage.tsx', []],
  ['modules/administration/pages/OpeningBalancesPage.tsx', []],
  // An RFQ or a purchase request is what one link asked about: kept, it would narrow every later visit.
  ['modules/administration/pages/PurchaseOrdersPage.tsx', ['rfqId', 'purchaseRequestId']],
  ['modules/administration/pages/PurchaseRequestsPage.tsx', []],
  ['modules/administration/pages/ReceivableLinesPage.tsx', ['purchaseOrderId']],
  ['modules/administration/pages/RfqsPage.tsx', []],
  ['modules/administration/pages/StockAdjustmentsPage.tsx', []],
  // The request is what one link asked about, and a chip names it.
  ['modules/administration/pages/StockIssuesPage.tsx', ['materialRequestId']],
  // The item is what a balance's row asked about, and the days open on the last thirty every time.
  ['modules/administration/pages/StockMovementsPage.tsx', ['item', 'from', 'to']],
  // An item is what one link asked about.
  ['modules/administration/pages/StockPage.tsx', ['item']],
  // An issue is what one link asked about.
  ['modules/administration/pages/StockReturnsPage.tsx', ['stockIssueId']],
  // A receipt is what one link asked about.
  ['modules/administration/pages/SupplierReturnsPage.tsx', ['goodsReceiptId']],
  ['modules/administration/pages/SuppliersPage.tsx', []],
  // The days open on the last thirty every time.
  ['modules/administration/pages/WarehouseCardPage.tsx', ['from', 'to']],
  ['modules/administration/pages/WarehousesPage.tsx', []],
  ['modules/compliance/pages/ComplianceFilesPage.tsx', []],
  // What was looked for on the negative lists names people and cases, and is not the browser's next
  // reader's to find: only the page's size and order are kept. The four choices are read
  // through the module's `CHOICE_PARAM`, and are not kept either.
  ['modules/compliance/pages/NegativeListsPage.tsx', ['tab', 'q', 'from', 'to']],
  // Marketing and Contracts: the register's tab and the reference lists' are the address's.
  ['modules/marketing/pages/BranchAreasPage.tsx', []],
  ['modules/marketing/pages/ClientsPage.tsx', ['tab']],
  ['modules/marketing/pages/ContractsPage.tsx', []],
  ['modules/marketing/pages/SetupPage.tsx', ['tab']],
  // Senior management. The branch and the department read are remembered, one memory a page; the
  // period opens on «اليوم» every time, and so does the diary's day.
  ['modules/executive/pages/ExecutiveOverviewPage.tsx', ['period']],
  ['modules/executive/pages/ExecutiveBranchesPage.tsx', ['period']],
  ['modules/executive/pages/ExecutiveDepartmentsPage.tsx', ['period']],
  ['modules/executive/pages/ExecutiveFollowUpsPage.tsx', ['day']],
  // The security register (SEC-1b) — the same five as IT's employees register, and `page`, which
  // is excluded everywhere.
  ['modules/security/pages/SecurityEmployeesPage.tsx', []],
  // The dashboard (SEC-6) — a dashboard with a period. Its three params ARE filters a reader
  // chooses and expects to find again: somebody who works one branch works it tomorrow too, and
  // re-typing «من/إلى» on every visit is the thing remembered filters exist to stop. The four
  // standing figures ignore the dates by design, which is why there is nothing else to remember.
  ['modules/security/pages/SecurityDashboardPage.tsx', []],
  // The two gate logs (SEC-5). `view` is the question the book is being read with — «من بالداخل
  // الآن», «تحت الإصلاح» — and a guard who set it at the start of a shift should not have to set
  // it again on every visit they log.
  ['modules/security/pages/SecurityVisitorsPage.tsx', []],
  ['modules/security/pages/SecurityEquipmentPage.tsx', []],
  // «المواقف الأمنية» (SEC-5b): the period is a filter a supervisor reads a month with, so it is
  // remembered like the rest.
  ['modules/security/pages/SecurityIncidentsPage.tsx', []],
  // The letters' log (SEC-2a): the kind and the page size. Nothing else to remember — a log of
  // what has been filed has no search of its own, because its rows are found by the person.
  ['modules/security/pages/SecurityLicenceLettersPage.tsx', []],
  // The practising-licence register (SEC-2) — the same shape as the weapon register beside it.
  ['modules/security/pages/SecurityProfessionalLicencesPage.tsx', []],
  ['modules/security/pages/SecurityWeaponLicensesPage.tsx', []],
  // «عهدة السلاح» (SEC-7): the serial search, the state, and the model and branch lists. Nothing
  // deliberately excluded — every box on its bar is a filter, and `page` is excluded everywhere.
  ['modules/security/pages/SecurityWeaponsPage.tsx', []],
  ['modules/atm/pages/DataEditPage.tsx', ['tab']],
  // `q`: the free-text search from before the column filters (banks, codes, name, areas — all
  // remembered), only ever deleted so an old link or remembered view sheds it.
  ['modules/atm/pages/MachinesPage.tsx', ['q']],
  // `q`: the fly-to search, and `machine`: a link that opens one machine's popup — neither filters
  // the map (docs/12-planning/atm-map-zones.md §7.5).
  ['modules/atm/pages/MachineMapPage.tsx', ['q', 'machine']],
  // `q`: the list's search; `branch`: handed over by the map's links and checked against the
  // screen's own context, never remembered (§7.5).
  ['modules/atm/pages/UnlocatedMachinesPage.tsx', ['q', 'branch']],
  // `date` opens on tomorrow (docs/12-planning/atm-settlements-phase1.md DS-25); `line` is a
  // selection.
  ['modules/atm/pages/SettlementPlanPage.tsx', ['date', 'line']],
  // `q`: the list's search, as `UnlocatedMachinesPage.tsx`; `machine`: a link that opens one
  // machine's editor (settlements §9.8).
  ['modules/atm/pages/CassetteLayoutsPage.tsx', ['q', 'machine']],
  // `date` is the server's suggested day (DS-25); `line` is a selection.
  ['modules/atm/pages/PreparationPage.tsx', ['date', 'line']],
  ['modules/atm/pages/MaintenancePage.tsx', []],
  // The mail pages' filter row (2026-10-28). The log keeps its filters but not its range: `from`
  // opens on cairoToday() — a day of mail, not a chosen narrowing — and `to` follows it.
  ['modules/atm/pages/MailTicketsPage.tsx', []],
  ['modules/atm/pages/MailLogPage.tsx', ['from', 'to']],
  ['modules/atm/pages/RegisterPage.tsx', []],
  ['modules/atm/pages/ReplenishmentsPage.tsx', []],
  // «لوحة تشغيلة الصراف الآلي» — «الفرع» (`branch`, docs/12-planning/atm-crew-board.md §10.1) is
  // remembered; `date` is not: it resolves server-side to tomorrow — the day the board IS.
  ['modules/atm/pages/AtmCrewBoardPage.tsx', ['date']],
  // «القادة والأخصائيون» — «الفرع» and the search (`branch`, `q`) are both remembered; a role is no
  // day's, so the screen reads nothing else (§10.1 step 3).
  ['modules/atm/pages/AtmCrewRolesPage.tsx', []],
  // «الطاقم الثابت للصراف الآلي» — «الفرع» is remembered; no day, the standing crew is no day's
  // (docs/12-planning/atm-crew-board.md §22.10.2). `crew` is a view, the first or the second: the
  // screen opens on the first, the one the days show by themselves (§26).
  ['modules/atm/pages/AtmStandingCrewPage.tsx', ['crew']],
  // «القطاعات والخطوط» — «الفرع» is remembered; `tab` is a view: a link to the types opens the types
  // (docs/12-planning/atm-crew-lists.md §6.1).
  ['modules/atm/pages/AtmCrewListsPage.tsx', ['tab']],
  ['modules/fleet/pages/AccidentsPage.tsx', []],
  ['modules/fleet/pages/AttendancePage.tsx', ['date']],
  // «إضافي السائقين»: the driver, the period and the duty are all remembered. The period summary's
  // default month is computed, not written to the address bar, so there is nothing to exclude.
  ['modules/fleet/pages/DriverExtrasPage.tsx', []],
  ['modules/fleet/pages/CatalogsPage.tsx', ['kind']],
  ['modules/fleet/pages/DealershipPage.tsx', []],
  ['modules/hr/contracts/pages/InsuranceJobTitlesPage.tsx', []],
  // «الإجازات المتوقعة»: `view` is the list or the month, a way of looking at the same people.
  ['modules/hr/leave-management/pages/LeavePlansPage.tsx', ['view']],
  ['modules/hr/leave-management/pages/LeaveSubstitutesPage.tsx', []],
  // «لوحة تحكم الحركة»: `tab` is a view, and a link names its own tab. The period opens on «هذا
  // الشهر» on every visit — a chosen period stays in the address bar between tabs, for the rest of
  // the visit only (DECISIONS §0c); type, operation and codes are remembered, ONE state for «أرقام
  // الفترة» and the period parts of the seven mixed panels (TAB_SHARED below).
  ['modules/fleet/pages/FleetDashboardPage.tsx', ['tab', 'period', 'from', 'to']],
  ['modules/fleet/pages/FuelCardsPage.tsx', []],
  ['modules/fleet/pages/FuelChargingPage.tsx', []],
  ['modules/fleet/pages/ReceiptsPage.tsx', []],
  ['modules/fleet/pages/CustodyPage.tsx', []],
  ['modules/fleet/pages/CustodyMemosPage.tsx', []],
  // `open`: a link that opens one operation's drawer, and `letter`: that drawer opened on its
  // printed letter — each names a record, not a narrowing of the list.
  ['modules/fleet/pages/CustodyLedgerPage.tsx', ['open', 'letter']],
  // `open`: a link that opens one deleted operation's drawer — it names a record, not a narrowing
  // of the list.
  ['modules/fleet/pages/CustodyDeletedPage.tsx', ['open']],
  ['modules/fleet/pages/DriversListPage.tsx', []],
  ['modules/fleet/pages/FixedRosterPage.tsx', []],
  ['modules/fleet/pages/LicenseExpensesPage.tsx', []],
  ['modules/fleet/pages/LicensingPage.tsx', []],
  // `vehicleCodes`: the dashboard's «فتح» and the odometer reason card's one-car link — read, never
  // kept (D4, owner 2026-12-08: «أيوه صلّحهم كلهم»): a car looked at once is not a view to come
  // back to. `branch` is remembered.
  ['modules/fleet/pages/MaintenanceAlarmsPage.tsx', ['vehicleCodes']],
  ['modules/fleet/pages/NoticesPage.tsx', []],
  ['modules/fleet/pages/MaintenancePage.tsx', []],
  // `period`: `all` is the vehicle profile's link to a car's whole history, never kept — a later
  // bare visit opens on the month again.
  ['modules/fleet/pages/OdometerPage.tsx', ['period']],
  ['modules/fleet/pages/RosterPage.tsx', ['date']],
  // `licenseMonth`: the one-month link from before `licenseMonths`, read once and never kept.
  ['modules/fleet/pages/VehiclesListPage.tsx', ['code', 'licenseMonth']],
  ['modules/fleet/pages/VehicleContractsPage.tsx', []],
  ['modules/fleet/pages/ViolationsPage.tsx', []],
  ['modules/gold/pages/GoldBarsPage.tsx', []],
  ['modules/gold/pages/GoldCompaniesPage.tsx', []],
  ['modules/gold/pages/GoldDeliveryPage.tsx', []],
  ['modules/gold/pages/GoldKeysPage.tsx', []],
  ['modules/gold/pages/GoldPortalAccountsPage.tsx', []],
  ['modules/gold/pages/GoldReceivingPage.tsx', []],
  ['modules/gold/pages/GoldRepresentativesPage.tsx', []],
  ['modules/gold/pages/GoldTransfersPage.tsx', []],
  ['modules/gold/portal/pages/PortalBarsPage.tsx', []],
  ['modules/gold/portal/pages/PortalReportsPage.tsx', ['tab']],
  // «الحسابات والبصمة»: `day` opens on today; `q` narrows the figures too, and one person's would be
  // read as the company's on the next visit.
  ['modules/hr/attendance/accounts/pages/EmployeeAccountsPage.tsx', ['day', 'q']],
  // `area`, like `employee`, is one question asked of the summary above the list.
  [
    'modules/hr/attendance/mobile/pages/RefusedAttemptsPage.tsx',
    ['from', 'to', 'employee', 'area'],
  ],
  // Who has a way to check in is what one link asked about: kept, it would narrow every later visit.
  ['modules/hr/attendance/pages/DailySheetPage.tsx', ['at', 'registered']],
  ['modules/hr/attendance/pages/RegularizationQueuePage.tsx', ['tab']],
  ['modules/hr/contracts/pages/ContractsListPage.tsx', []],
  ['modules/hr/dashboard/pages/HrDashboardPage.tsx', []],
  ['modules/hr/employee-loans/pages/EmployeeLoansAdminPage.tsx', ['tab']],
  ['modules/hr/employee-management/employee-files/pages/EmployeeFilesListPage.tsx', []],
  // When somebody came or left, and how, is what one figure of the HR home page asked about.
  [
    'modules/hr/employee-management/employees/pages/EmployeesListPage.tsx',
    ['hiredfrom', 'hiredto', 'leftfrom', 'leftto', 'exittype', 'service'],
  ],
  ['modules/hr/employee-management/employees/pages/EmployeesReadyPage.tsx', []],
  ['modules/hr/employee-management/employees/pages/HiredEmployeesPage.tsx', []],
  ['modules/hr/leave-management/pages/AllRequestsPage.tsx', []],
  ['modules/hr/medical/pages/InsuranceCardsPage.tsx', []],
  ['modules/hr/medical/pages/MedicalProfilesPage.tsx', []],
  ['modules/hr/payroll/pages/PayItemsPage.tsx', []],
  ['modules/hr/payroll/pages/PayrollAdjustmentsPage.tsx', ['tab']],
  ['modules/hr/performance/pages/PerformanceCyclesPage.tsx', []],
  ['modules/hr/performance/pages/PerformanceReviewsPage.tsx', []],
  ['modules/hr/recruitment/applicant-documents/pages/ApplicantDocumentsQueuePage.tsx', ['tab']],
  ['modules/hr/recruitment/applicant-sources/pages/ApplicantSourcesPage.tsx', []],
  // The days they applied are what a link asked about: kept, last month's would narrow this one.
  ['modules/hr/recruitment/applicants/pages/ApplicantsListPage.tsx', ['cf', 'ct']],
  ['modules/hr/recruitment/past-applications/pages/PastApplicationsPage.tsx', []],
  ['modules/hr/recruitment/evaluation-batches/pages/EvaluationBatchesPage.tsx', []],
  ['modules/hr/recruitment/evaluations/pages/EvaluationPhaseQueuePage.tsx', []],
  ['modules/hr/recruitment/evaluations/pages/EvaluationQueuePage.tsx', []],
  ['modules/hr/recruitment/hiring-documents/pages/HiringDocsListPage.tsx', []],
  ['modules/hr/recruitment/interviews/pages/InterviewQueuePage.tsx', []],
  ['modules/hr/recruitment/interviews/pages/InterviewStageQueuePage.tsx', []],
  ['modules/hr/recruitment/job-offers/pages/JobOffersListPage.tsx', []],
  ['modules/hr/recruitment/screening/pages/ScreeningQueuePage.tsx', []],
  ['modules/hr/training/pages/TrainingCoursesPage.tsx', []],
  ['modules/hr/training/pages/TrainingNominationsPage.tsx', []],
  ['modules/hr/training/pages/TrainingRecordsPage.tsx', []],
  ['modules/hr/training/pages/TrainingSessionsPage.tsx', []],
  ['modules/it/pages/AssetsListPage.tsx', []],
  ['modules/it/pages/ConsumableMovementsPage.tsx', []],
  ['modules/it/pages/ConsumablesPage.tsx', []],
  ['modules/it/pages/CustodyPage.tsx', []],
  // «مهمات الموظفين» (FR-23): the view, the search, the program, the assignee and «عرض الملغاة» —
  // `view`, `q`, `program`, `assignee`, `cancelled` — all remembered, as on IT's other lists.
  ['modules/it/pages/EmployeeTasksPage.tsx', []],
  ['modules/it/pages/HelpDeskSettingsPage.tsx', []],
  ['modules/it/pages/ItCatalogsPage.tsx', ['kind']],
  ['modules/it/pages/ItEmployeesPage.tsx', []],
  // The `/it` dashboard — «أقدر أفلتر بـالفئة»: its categories and branch, the register's names.
  ['modules/it/pages/ItHomePage.tsx', []],
  ['modules/it/pages/LicensesPage.tsx', []],
  ['modules/it/pages/MaintenanceOrdersPage.tsx', []],
  ['modules/it/pages/MaintenancePlansPage.tsx', []],
  ['modules/it/pages/MobileLinesPage.tsx', []],
  ['modules/it/pages/SoftwarePage.tsx', ['tab']],
  ['modules/it/pages/SparePartsPage.tsx', []],
  ['modules/it/pages/TicketsListPage.tsx', []],
  // FR-21 — the vehicle checks dashboard: the period, the branch, the car (typed, or by id from a
  // report), «بها عطل» and the device, all remembered.
  ['modules/it/pages/VehicleChecksPage.tsx', []],
  ['modules/it/pages/VendorsPage.tsx', []],
  // `date`: the old day picker's, only ever deleted — the board is always today, and an old link
  // or bookmark sheds it.
  ['modules/operations/pages/DailyOperationsPage.tsx', ['date']],
  // «سجل الشحنات»: the day board's filters, remembered alike; `from`/`to` open on this month to
  // date — the range is what the screen IS, as `date` is the day board's.
  ['modules/operations/pages/ShipmentsHistoryPage.tsx', ['from', 'to']],
  // «الشحنات المحصنة» on the day board's board (Round 8): its filters remembered alike, the stage
  // in «التسليم»'s place; there is no period — it is every open محصنة.
  ['modules/operations/pages/SecuredBacklogPage.tsx', []],
  // «شاشة الاستلام من الخزنة … زى شاشة التشغيل اليومى» (Round 9): the secured board's filters,
  // remembered alike; `all` («الكل») is not — the screen opens on the vault's work, the shipments
  // with the captain and today's receipts, and «الكل» is a look further for the moment.
  ['modules/operations/pages/VaultReceivePage.tsx', ['all']],
  // «صرف الخزينة» on the same board (Round 10): its filters remembered alike; `date` is not — the
  // screen IS every محصنة in the vault («كله يبقى موجود فى تاريخ يتفلتر»), and a delivery day looked
  // at once is not where the next visit starts.
  ['modules/operations/pages/SecuredDispatchPage.tsx', ['date']],
  // Round 33 B — «الشحنات المسلَّمة» on the day board's board: its filters remembered alike,
  // «حالة التأكيد» (`confirmed`) in «التسليم»'s place; `date` is not — the screen opens on today
  // («الافتراضى يكون اليوم»), and a past day looked at once is not where the next visit starts.
  // Round 33 C — nor «رقم الإيصال» (`receipt`, read by the board, not by the page): a one-off
  // lookup that would hide every row awaiting its ✓ if it came back (`BOARD_LOOKUP_PARAMS`).
  ['modules/operations/pages/DeliveredShipmentsPage.tsx', ['date']],
  ['modules/operations/pages/StandingCrewPage.tsx', []],
  // «لوحة التشغيلة» — «الفرع» (`branch`, docs/12-planning/atm-crew-board.md §10.1) is remembered;
  // `date` is not: it resolves server-side to tomorrow — the day the board IS.
  ['modules/operations/pages/CrewBoardPage.tsx', ['date']],
  // Round 19 — «كشف طاقم العمليات» in the boards' look: its four filters remembered as the boards'
  // are. It reads no `date` any more — the roster is the same every day. Round 19b: `code` and
  // `name`, the two boxes before «الاسم أو الكود» (`q`), are read only to fold an old link or a
  // remembered view into `q`, and are taken off the address at once.
  ['modules/operations/pages/RequirementsPage.tsx', ['code', 'name']],
  // Round 12 — both reports gained «اسم القائد» / «اسم البنك» (`name`), remembered as the boards'
  // filters are; `from`/`to` are not — they open on the current month, the period the report IS.
  ['modules/operations/pages/CaptainReportPage.tsx', ['from', 'to']],
  // Round 14 — «تقرير البنوك» is the vault roll-up that was «تجميع الخزينة» (`VaultReportPage`), moved
  // with its filters: `name` remembered, the period not.
  ['modules/operations/pages/BankReportPage.tsx', ['from', 'to']],
  // Round 12 — «سجل الخزينة» is «سجل الشحنات» for the محصنات: the secured board's filters remembered
  // alike; `from`/`to` open on this month to date, as the history's.
  ['modules/operations/pages/VaultInventoryPage.tsx', ['from', 'to']],
  ['modules/organization/application-categories/pages/ApplicationCategoriesListPage.tsx', []],
  ['modules/organization/applications/pages/ApplicationsListPage.tsx', []],
  ['modules/organization/branches/pages/BranchesListPage.tsx', []],
  ['modules/organization/cost-centers/pages/CostCentersListPage.tsx', []],
  ['modules/organization/departments/pages/DepartmentsListPage.tsx', []],
  ['modules/organization/job-titles/pages/JobTitlesListPage.tsx', []],
  ['modules/organization/sections/pages/SectionsListPage.tsx', []],
  // `day`: the page opens on today; a past day looked at once is not where the next visit starts.
  ['modules/system-admin/active-users/pages/ActiveUsersPage.tsx', ['day']],
  ['modules/system-admin/audit/pages/ActivityLogPage.tsx', []],
  ['modules/system-admin/audit/pages/AuditLogPage.tsx', ['actorUserId', 'moduleId']],
  ['modules/system-admin/notification-templates/pages/TemplatesListPage.tsx', []],
  ['modules/system-admin/roles/pages/PermissionCatalogPage.tsx', []],
  ['modules/system-admin/roles/pages/RolesListPage.tsx', []],
  ['modules/system-admin/settings/pages/SettingsPage.tsx', []],
  // «البرمجيات والإصدارات»: the search, the category, where it runs, and the problems shown.
  ['modules/system-admin/stack/pages/SoftwareStackPage.tsx', []],
  ['modules/system-admin/users/pages/UsersListPage.tsx', []],
];

/** Screens whose query state must not survive a visit. Every reason is a fact about the code. */
const EXCLUDED: readonly (readonly [string, string])[] = [
  [
    'modules/administration/pages/StockIntegrityPage.tsx',
    '`warehouse` narrows one press of the check — kept, the next visit would check one warehouse and look like the whole company',
  ],
  [
    'modules/executive/pages/ExecutiveDecisionsPage.tsx',
    '`tab` is the half of the page being read \u2014 a remembered \u00abالتنبيهات\u00bb would open the page on the half that hides the requests awaiting a decision',
  ],
  [
    'modules/hr/inquiry/pages/InquiryPage.tsx',
    '`q`, `group` and `state` look somebody up now — the page opens on everybody, and a remembered pick would hide people the reader never asked to hide',
  ],
  [
    'modules/hr/attendance/mobile/pages/MobileDevicesPage.tsx',
    '`q` is the employee at the HR desk now \u2014 a remembered name would hide the next person\u2019s request; `tab` and `status` are the worklist being read',
  ],
  [
    'modules/hr/attendance/pages/StatusDecisionsPage.tsx',
    '`day`, `group` and `q` narrow the status officer\u2019s worklist \u2014 the morning notification counts the whole list, and a remembered narrowing would show fewer days than it promised, or an empty list while days wait (attendance-status-officers-design.md \u00a74.9)',
  ],
  [
    'modules/atm/pages/DailyReportPage.tsx',
    '`date` opens on cairoToday() \u2014 the day the report IS',
  ],
  [
    'modules/atm/pages/ControlPage.tsx',
    '`date` is the server\u2019s suggested day \u2014 the day being dispatched (DS-25); `tab` is a view',
  ],
  [
    'modules/atm/pages/MaintenanceDonePage.tsx',
    '`from` opens on cairoToday() \u2014 a day of finished work, not a chosen range',
  ],
  [
    'modules/atm/pages/ReplenishmentsDonePage.tsx',
    '`from` opens on cairoToday() \u2014 a day of finished work, not a chosen range',
  ],
  ['modules/operations/mobile/CaptainDayPage.tsx', '`date` is the day being driven'],
  [
    'modules/fleet/pages/NoticeEditorPage.tsx',
    '`id` names the saved notice open in the form \u2014 a record, not a filter',
  ],
  [
    'modules/operations/pages/CatalogsPage.tsx',
    '`kind` selects which catalogue renders \u2014 navigation, not a filter; its search and filters (`q`, `status`, `bank`, Round 34 B) belong to one kind and are dropped whenever the kind changes (`withCatalogKind`), so they live in the address bar for a reload or a shared link and never cross a visit',
  ],
  ['modules/operations/pages/CrewAttendancePage.tsx', '`date` is the day being recorded'],
  // Round 12 — «توزيع المحصنات» and «تسليم المحصنات»: the day IS the screen (its vans and its
  // محصنات); nothing else is read from the URL.
  [
    'modules/operations/pages/SecuredDistributionPage.tsx',
    '`date` opens on cairoToday() — the day being distributed',
  ],
  [
    'modules/operations/pages/VaultHandoverPage.tsx',
    '`date` opens on cairoToday() — the day being handed over',
  ],
];

/**
 * Screens that filter a list from local state, so there is nothing to remember yet.
 *
 * Empty, and that is the point: it is where a screen waits when it has been found but not yet
 * migrated, so "we know about it" and "it works" stay different claims.
 */
const MIGRATION_PENDING: readonly string[] = [];

/**
 * Everything else — forms, detail pages, dashboards, wizards.
 *
 * A second element is the note left by whoever looked: it is REQUIRED for any page the detector
 * below finds filter-shaped, so "the heuristic is wrong here" has to be written down by a person
 * rather than assumed. Those that carry one are selects that edit a record, editors whose address or
 * boxes only look like a filter, report windows with no control on the page, and `page`-only lists.
 */
const NOT_FILTER_CAPABLE: readonly (readonly [string, string?])[] = [
  ['modules/executive/pages/ExecutiveBriefPage.tsx'],
  ['modules/administration/pages/AdministrationHomePage.tsx'],
  [
    'modules/administration/pages/AwaitingDecisionPage.tsx',
    'a `page`-only list: what awaits a decision in the reader\u2019s reach takes a page and a page size, and offers no filter, sort or search',
  ],
  [
    'modules/administration/pages/AwaitingSourcingPage.tsx',
    'a `page`-only list: what is still to be bought takes a page and a page size, and offers no filter, sort or search',
  ],
  ['modules/administration/pages/GoodsReceiptDetailPage.tsx'],
  [
    'modules/administration/pages/GoodsReceiptEditorPage.tsx',
    'an editor: its address names the order and the store a new receipt is of, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/administration/pages/ItemDetailPage.tsx'],
  ['modules/administration/pages/MaterialRequestDetailPage.tsx'],
  [
    'modules/administration/pages/MaterialRequestEditorPage.tsx',
    'an editor: its one select is the store a request asks, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/administration/pages/OpeningBalanceDetailPage.tsx'],
  ['modules/administration/pages/OpeningBalanceEditorPage.tsx'],
  ['modules/administration/pages/ProcurementPolicyPage.tsx'],
  ['modules/administration/pages/PurchaseOrderDetailPage.tsx'],
  [
    'modules/administration/pages/PurchaseOrderEditorPage.tsx',
    'an editor: its one select is the way an order\u2019s adjustment goes, and its `rows` are its lines and its boxes\u2019 height',
  ],
  ['modules/administration/pages/PurchaseRequestDetailPage.tsx'],
  ['modules/administration/pages/PurchaseRequestEditorPage.tsx'],
  [
    'modules/administration/pages/QuotationEditorPage.tsx',
    'an editor: its two selects are a quotation\u2019s supplier and the way its adjustment goes, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/administration/pages/RfqDetailPage.tsx'],
  ['modules/administration/pages/RfqEditorPage.tsx'],
  ['modules/administration/pages/StockAdjustmentDetailPage.tsx'],
  ['modules/administration/pages/StockAdjustmentEditorPage.tsx'],
  ['modules/administration/pages/StockIssueDetailPage.tsx'],
  [
    'modules/administration/pages/StockIssueEditorPage.tsx',
    'an editor: its address names the request a new issue is of, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/administration/pages/StockReturnDetailPage.tsx'],
  [
    'modules/administration/pages/StockReturnEditorPage.tsx',
    'an editor: its address names the issue a new return is of, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/administration/pages/SupplierDetailPage.tsx'],
  ['modules/administration/pages/SupplierReturnDetailPage.tsx'],
  [
    'modules/administration/pages/SupplierReturnEditorPage.tsx',
    'an editor: its address names the receipt a new return is of, and its `rows` is the notes box\u2019s height',
  ],
  ['modules/marketing/pages/ClientDetailPage.tsx'],
  ['modules/marketing/pages/AnnexDetailPage.tsx'],
  ['modules/marketing/pages/ContractDetailPage.tsx'],
  ['modules/marketing/pages/PriceTablePage.tsx'],
  ['modules/atm/pages/AtmOverviewPage.tsx'],
  // AT-D4 has no filters to remember, and the detector does not flag it — so no note either, which
  // this file's own rule calls a stale look. It is the WHOLE list of machine ids nothing in ECMS
  // answers to, short by nature and shorter every time one is linked or ignored, beside the
  // backfill's progress. Narrowing it would only hide the thing it exists to show.
  ['modules/hr/attendance/pages/DeviceHealthPage.tsx'],
  // «ساعات العمل» is an EDITOR, not a list: one row per department, each with its own hours, and a
  // Save. Its search box narrows what is on screen while somebody edits, so there is no chosen view
  // of stored data to carry between visits — remembering it would restore a filter over a form.
  ['modules/hr/attendance/pages/WorkingHoursPage.tsx'],
  ['modules/atm/pages/AtmSettingsPage.tsx'],
  [
    'modules/atm/pages/LayoutImportPage.tsx',
    'an upload form: the bank select picks the file\u2019s profile and the table previews one upload; nothing narrows a stored list',
  ],
  ['modules/system-admin/approvals/pages/ApprovalWorkflowsPage.tsx'],
  ['modules/atm/pages/RegisterImportPage.tsx'],
  ['modules/atm/pages/RegisterReportPage.tsx'],
  ['modules/fleet/pages/CustodyFundDashboardPage.tsx'],
  ['modules/fleet/pages/CustodyMemoEditorPage.tsx'],
  ['modules/fleet/pages/CustodyPapersSetupPage.tsx'],
  ['modules/fleet/pages/DriverProfilePage.tsx'],
  ['modules/fleet/pages/FleetSettingsPage.tsx'],
  ['modules/fleet/pages/FuelReconcilePage.tsx'],
  ['modules/fleet/pages/FuelNumberRepairPage.tsx'],
  ['modules/fleet/pages/LicenseExpenseEditorPage.tsx'],
  ['modules/fleet/pages/LicenseExpenseSetupPage.tsx'],
  ['modules/fleet/pages/NoticeSetupPage.tsx'],
  ['modules/fleet/pages/VehicleContractEditorPage.tsx'],
  ['modules/fleet/pages/VehicleContractPage.tsx'],
  ['modules/fleet/pages/VehicleDetailPage.tsx'],
  [
    'modules/gold/pages/GoldDashboardPage.tsx',
    'a dashboard: its owner picker chooses which owners the chart draws, not rows of a list',
  ],
  ['modules/gold/pages/GoldReportsPage.tsx'],
  ['modules/gold/pages/GoldVaultSettingsPage.tsx'],
  ['modules/gold/pages/GoldVaultsBoardPage.tsx'],
  ['modules/gold/portal/PortalLoginPage.tsx'],
  ['modules/gold/portal/pages/PortalDrawersPage.tsx'],
  ['modules/gold/portal/pages/PortalKeysPage.tsx'],
  ['modules/gold/portal/pages/PortalOverviewPage.tsx'],
  ['modules/gold/portal/pages/PortalReceiptsPage.tsx'],
  ['modules/gold/portal/pages/PortalRepresentativesPage.tsx'],
  ['modules/gold/portal/pages/PortalSecurityPage.tsx'],
  ['modules/gold/portal/pages/PortalTransfersPage.tsx'],
  ['modules/hr/announcements/pages/ComposeAnnouncementPage.tsx'],
  // A wizard: a device, a person, a finger, a transfer. Every visit starts a new registration.
  ['modules/hr/attendance/fingerprint/pages/FingerprintRegistrationPage.tsx'],
  ['modules/hr/attendance/mobile/pages/AttendanceAreasPage.tsx'],
  [
    'modules/hr/attendance/pages/AssignmentsPage.tsx',
    'its search and selects are fields of the "add assignment" dialog, reset on success',
  ],
  [
    'modules/hr/attendance/pages/EmployeeMonthPage.tsx',
    '`month` is the month being read on one employee, on a :id route',
  ],
  ['modules/hr/attendance/pages/MyAttendancePage.tsx'],
  ['modules/hr/attendance/pages/ShiftsPage.tsx'],
  ['modules/hr/contracts/pages/CandidateContractPage.tsx'],
  ['modules/hr/contracts/pages/ContractCreatePage.tsx'],
  [
    'modules/hr/contracts/pages/ContractDetailPage.tsx',
    'the select assigns a category to this contract',
  ],
  ['modules/hr/contracts/pages/TemplateEditorPage.tsx'],
  [
    'modules/hr/contracts/pages/TemplatesListPage.tsx',
    'the select edits one template\u2019s language',
  ],
  ['modules/hr/contracts/pages/VerifyContractPage.tsx'],
  ['modules/hr/employee-loans/pages/MyLoansPage.tsx'],
  ['modules/hr/employee-management/employee-files/pages/EmployeeFileDetailPage.tsx'],
  ['modules/hr/employee-management/employees/pages/DirectRegisterPage.tsx'],
  ['modules/hr/employee-management/employees/pages/EmployeeCreatePage.tsx'],
  ['modules/hr/employee-management/employees/pages/EmployeeProfilePage.tsx'],
  ['modules/hr/employee-management/employees/pages/MyProfilePage.tsx'],
  ['modules/hr/leave-management/pages/ApprovalsInboxPage.tsx'],
  ['modules/hr/leave-management/pages/HolidaysPage.tsx'],
  ['modules/hr/leave-management/pages/LeaveRequestDetailPage.tsx'],
  [
    'modules/hr/leave-management/pages/LeaveTypesPage.tsx',
    'the selects are fields of the leave-type form',
  ],
  ['modules/hr/leave-management/pages/MyLeavePage.tsx'],
  ['modules/hr/leave-management/pages/TeamCalendarPage.tsx'],
  ['modules/hr/medical/pages/MyMedicalPage.tsx'],
  ['modules/hr/notification-rules/pages/NotificationRulesPage.tsx'],
  ['modules/hr/payroll/pages/MyAdjustmentsPage.tsx'],
  ['modules/hr/payroll/pages/MyPayslipsPage.tsx'],
  ['modules/hr/payroll/pages/PayrollReportsPage.tsx'],
  ['modules/hr/payroll/pages/PayrollRunsPage.tsx'],
  ['modules/hr/performance/pages/MyPerformancePage.tsx'],
  ['modules/hr/recruitment/applicant-portal/ApplicantPortalLoginPage.tsx'],
  ['modules/hr/recruitment/applicant-portal/pages/ApplicantPortalPage.tsx'],
  ['modules/hr/inquiry/pages/InquiryPersonPage.tsx'],
  ['modules/hr/recruitment/applicants/pages/ApplicantDetailPage.tsx'],
  ['modules/hr/recruitment/applicants/pages/ApplicantFormPage.tsx'],
  [
    'modules/hr/recruitment/evaluation-batches/pages/EvaluationBatchDetailPage.tsx',
    'the select records a grade',
  ],
  [
    'modules/hr/recruitment/evaluations/pages/EvaluationDetailPage.tsx',
    'the select records a decision',
  ],
  ['modules/hr/recruitment/evaluations/pages/EvaluationPhasesPage.tsx'],
  ['modules/hr/recruitment/hiring-documents/pages/HiringDocsDetailPage.tsx'],
  ['modules/hr/recruitment/interviews/pages/InterviewDetailPage.tsx'],
  ['modules/hr/recruitment/interviews/pages/InterviewStagesPage.tsx'],
  ['modules/hr/recruitment/job-offers/pages/JobOfferDetailPage.tsx'],
  ['modules/hr/recruitment/job-offers/pages/JobOfferFormPage.tsx'],
  ['modules/hr/recruitment/job-requisitions/pages/JobRequisitionDetailPage.tsx'],
  [
    'modules/hr/recruitment/job-requisitions/pages/JobRequisitionsListPage.tsx',
    'its search, status and priority live in the page\u2019s own state; a link only opens it at a status \u2014 nothing there to remember',
  ],
  ['modules/hr/recruitment/recruitment-form/pages/PublicApplyPage.tsx'],
  ['modules/hr/recruitment/recruitment-form/pages/RecruitmentFormPage.tsx'],
  ['modules/hr/recruitment/screening/pages/ScreeningDetailPage.tsx'],
  ['modules/hr/settings/HiringRequirementsPage.tsx'],
  // «مسؤولو المواقف»: a tab of HR's settings listing the groups, with no search and no filter; the
  // filter inside a group's editor is the group's own data, saved with it.
  ['modules/hr/status-officers/pages/StatusOfficersPage.tsx'],
  ['modules/it/mobile/VehicleCheckPage.tsx'],
  ['modules/it/pages/AssetDetailPage.tsx'],
  ['modules/it/pages/AssetScanPage.tsx'],
  ['modules/it/pages/AssetsImportPage.tsx'],
  // One employee task, read as a post and its thread (FR-23): it remembers nothing.
  ['modules/it/pages/EmployeeTaskPage.tsx'],
  // «شبكة أجهزة البصمة»: the network's dashboard — machine tiles by branch, no list table — and one
  // machine's record, whose `?tab` opens a tab and whose searches narrow that machine's own people
  // and records in memory.
  ['modules/it/pages/FingerprintMachinePage.tsx'],
  ['modules/it/pages/FingerprintMachinesPage.tsx'],
  // «فحص من انتهت خدمتهم»: its four controls narrow, IN MEMORY, a list recomputed at the moment of
  // the visit — and they must not be carried across one. The page exists to show everyone who
  // should not be on the machines, and a narrowing restored from last week would let somebody
  // press «select all» over a subset while the count, the confirmation and the typed number all
  // agreed with each other and with the wrong thing. No note on the entry: the controls live in
  // `components/fp-leavers.tsx`, so the detector does not flag the page, and this file's own rule
  // calls a note it would not flag a stale look.
  [
    'modules/it/pages/FingerprintLeaversPage.tsx',
    'a check read afresh on every visit: its filters and its person search narrow that one reading, and start empty with it',
  ],
  ['modules/it/pages/ItEmployeeHistoryPage.tsx'],
  ['modules/it/pages/LicenseDetailPage.tsx'],
  ['modules/it/pages/MaintenanceOrderDetailPage.tsx'],
  ['modules/it/pages/TicketDetailPage.tsx'],
  ['modules/operations/mobile/StopDetailPage.tsx'],
  // Round 14 — «إدارات العمليات»: one setting edited in place; its search narrows the tiles in
  // memory and is not a filter of a stored list.
  ['modules/operations/pages/CrewDepartmentsPage.tsx'],
  // P-ORG-3: `?dept` is which department is open, not a filter; the tile search is local.
  // A FORM for one person — the detector does not flag it and there is nothing to explain: the one
  // query param is whose form is open, and the page's own header says why that is not a filter.
  ['modules/security/pages/SecurityRelativesPage.tsx'],
  [
    'modules/security/pages/SecurityAttachmentsPage.tsx',
    'a per-person file, not a list: the one query param is WHOSE documents are open \u2014 the subject, which is why a row on the security register can link straight to it \u2014 and the search box beside it is component state for picking that person, so there is no filter to remember',
  ],
  ['modules/organization/org-chart/pages/OrgChartPage.tsx'],
  ['modules/operations/pages/OperationsOverviewPage.tsx'],
  ['modules/organization/application-categories/pages/ApplicationCategoryDetailPage.tsx'],
  ['modules/organization/application-categories/pages/ApplicationCategoryFormPage.tsx'],
  ['modules/organization/application-sections/pages/OrganizeApplicationsPage.tsx'],
  ['modules/organization/applications/pages/ApplicationDetailPage.tsx'],
  ['modules/organization/applications/pages/ApplicationFormPage.tsx'],
  ['modules/organization/branches/pages/BranchDetailPage.tsx'],
  ['modules/organization/company/CompanyPage.tsx'],
  ['modules/organization/cost-centers/pages/CostCenterDetailPage.tsx'],
  ['modules/organization/cost-centers/pages/CostCenterFormPage.tsx'],
  ['modules/organization/departments/pages/DepartmentDetailPage.tsx'],
  ['modules/organization/job-titles/pages/JobTitleDetailPage.tsx'],
  ['modules/organization/job-titles/pages/JobTitleFormPage.tsx'],
  ['modules/organization/sections/pages/SectionDetailPage.tsx'],
  ['modules/organization/shared/UnitFormPage.tsx'],
  // A settings form: the phone box sends one test message and narrows nothing.
  ['modules/system-admin/messaging/pages/MessagingSettingsPage.tsx'],
  ['modules/system-admin/notification-templates/pages/TemplateDetailPage.tsx'],
  [
    'modules/system-admin/roles/pages/RoleDetailPage.tsx',
    '`tab` and `page` on one role, on a :id route',
  ],
  ['modules/system-admin/users/pages/UserDetailPage.tsx'],
  ['platform/account/PreferencesPage.tsx'],
  ['platform/account/SecurityPage.tsx'],
  ['platform/app/pages/ForbiddenPage.tsx'],
  ['platform/app/pages/LandingPage.tsx'],
  ['platform/app/pages/NotFoundPage.tsx'],
  ['platform/home/WelcomePage.tsx'],
  ['platform/auth/ActivationPage.tsx'],
  ['platform/auth/ForcePasswordChangePage.tsx'],
  ['platform/auth/LoginPage.tsx'],
  // «تفعيل الحساب»: three fields a person fills in once to get a login. A form, and one nobody
  // should return to — remembering what was typed here would be remembering a national ID.
  ['platform/auth/SelfActivationPage.tsx'],
  ['platform/notifications/pages/NotificationsInboxPage.tsx'],
];

/**
 * A second opinion, never the source of truth: does this page look like it filters a list?
 *
 * It renders rows AND offers something to narrow them with. Over-flagging is harmless — it only
 * forces a decision. Under-flagging is the residual risk, and it is why the partition above, not
 * this function, is what actually holds the guarantee.
 */
const looksFilterCapable = (src: string): boolean =>
  /<DataTable\b|<Table\b|\.items\.map\(|rows=\{/.test(src) &&
  /<SearchInput\b|<FilterBar\b|<MultiSelect\b|<Select\b|sp\.get\('|readList\(/.test(src);

/** Params a screen reads, however it reads them — inline, through `readList`, or via a helper. */
const viaHelper = (src: string): string => {
  const call = /read(\w*)Filters\(/.exec(src);
  if (call === null || !/read\w*Filters[^}]*\} from '/.test(src)) return '';
  const helper = text('modules/system-admin/audit/lib/audit-filters.ts');
  const body = new RegExp(`export const read${call[1] as string}Filters =[\\s\\S]*?\\n};`).exec(
    helper,
  );
  return body === null ? '' : body[0];
};

const paramsRead = (pageSrc: string): Set<string> => {
  const src = `${pageSrc}\n${viaHelper(pageSrc)}`;
  const found = new Set<string>();
  const add = (re: RegExp): void => {
    for (const m of src.matchAll(re)) if (m[1] !== undefined) found.add(m[1]);
  };
  add(/(?:sp|params|searchParams)\.get\('([^']+)'\)/g);
  add(/readList\(\s*\w+\s*,\s*'([^']+)'\)/g);
  add(/(?:trimmed|dateFrom)\(params, '([^']+)'\)/g);
  add(/(?:next|sp|params|nextParams)\.(?:set|delete)\('([^']+)'/g);
  for (const block of src.matchAll(/patch\(\{([^}]*)\}/gs)) {
    for (const m of (block[1] ?? '').matchAll(/(\w+):/g)) found.add(m[1] as string);
  }
  return found;
};

/** What a screen declared, read out of its own `REMEMBERED_FILTERS`. */
const declared = (src: string): string[] => {
  const block = /const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/.exec(src);
  return block === null
    ? []
    : [...(block[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
};

describe('the persistence census covers the whole application', () => {
  const onDisk = pageFiles(SRC).sort();
  const classified = [
    ...COVERED.map(([path]) => path),
    ...EXCLUDED.map(([path]) => path),
    ...MIGRATION_PENDING,
    ...NOT_FILTER_CAPABLE.map(([path]) => path),
  ].sort();

  it('classifies every page file, and classifies nothing that is not one', () => {
    // A new filtered screen fails HERE, before any heuristic gets a say.
    expect(classified.filter((p) => !onDisk.includes(p))).toEqual([]);
    expect(onDisk.filter((p) => !classified.includes(p))).toEqual([]);
  });

  it('puts every page in exactly one state', () => {
    const seen = new Set<string>();
    const twice = classified.filter((p) => (seen.has(p) ? true : (seen.add(p), false)));
    expect(twice).toEqual([]);
  });

  it('has nothing left waiting to be migrated', () => {
    expect(MIGRATION_PENDING).toEqual([]);
  });
});

describe('every covered screen declares what it remembers', () => {
  it.each(COVERED.map(([path, excluded]) => ({ path, excluded })))(
    'leaves no param undecided in $path',
    ({ path, excluded }) => {
      const src = text(path);
      const kept = declared(src);
      expect(kept.length, `${path} declares no REMEMBERED_FILTERS`).toBeGreaterThan(0);
      // TOTALITY: read ⊆ remembered ∪ excluded ∪ {page}.
      const decided = new Set([...kept, ...excluded, 'page']);
      expect([...paramsRead(src)].filter((p) => !decided.has(p)).sort()).toEqual([]);
    },
  );

  it('never remembers `page`, which the app treats as derived everywhere', () => {
    expect(COVERED.filter(([p]) => declared(text(p)).includes('page')).map(([p]) => p)).toEqual([]);
  });

  it('remembers no param it names as excluded — the two lists decide the same param twice', () => {
    const both = COVERED.flatMap(([path, excluded]) => {
      const kept = declared(text(path));
      return excluded.filter((p) => kept.includes(p)).map((p) => `${path}: ${p}`);
    });
    expect(both).toEqual([]);
  });

  it('excludes only params the screen actually reads — a stale exclusion is a stale decision', () => {
    const stale = COVERED.flatMap(([path, excluded]) => {
      const read = paramsRead(text(path));
      return excluded.filter((p) => !read.has(p)).map((p) => `${path}: ${p}`);
    });
    expect(stale).toEqual([]);
  });
});

describe('the excluded screens stay excluded', () => {
  it('none of them quietly adopted the hook', () => {
    const adopted = EXCLUDED.filter(([path]) => text(path).includes('useRememberedFilters('));
    expect(adopted.map(([path, why]) => `${path} — ${why}`)).toEqual([]);
  });

  it('each names a reason', () => {
    expect(EXCLUDED.filter(([, why]) => why.trim() === '').map(([p]) => p)).toEqual([]);
  });
});

describe('the detector agrees with the partition', () => {
  it('leaves no filter-shaped page unexplained', () => {
    // A second opinion on the classifications already made. It cannot see everything — some real
    // filter screens render rows without a table — which is why the partition, not this, is the
    // guarantee. What it CAN do is refuse to let a filter-shaped page sit in this list unexamined:
    // flagged and unexplained fails, and the note has to be written by whoever looked.
    const unexplained = NOT_FILTER_CAPABLE.filter(
      ([path, why]) => why === undefined && looksFilterCapable(text(path)),
    ).map(([path]) => path);
    expect(unexplained).toEqual([]);
  });

  it('keeps no note on a page it would not flag — a stale note is a stale look', () => {
    const stale = NOT_FILTER_CAPABLE.filter(
      ([path, why]) => why !== undefined && !looksFilterCapable(text(path)),
    ).map(([path]) => path);
    expect(stale).toEqual([]);
  });
});

/**
 * The screens whose TAB lives in the query string, with the tab's default value.
 *
 * One URL, several lists that share nothing: the archive tab of the loans ledger filters by status
 * and type, the queue tab does not offer those controls at all. A single memory per path would hand
 * each tab the previous tab's narrowing — and, worse, hand it back on the NEXT visit to a tab that
 * renders no control to clear it. So these keep one memory per (pathname, tab).
 */
const TAB_SCOPED: readonly (readonly [string, string])[] = [
  ['modules/atm/pages/AtmCrewListsPage.tsx', 'sectors'],
  ['modules/atm/pages/DataEditPage.tsx', 'machines'],
  ['modules/compliance/pages/NegativeListsPage.tsx', 'persons'],
  ['modules/gold/portal/pages/PortalReportsPage.tsx', 'movement'],
  ['modules/hr/attendance/pages/RegularizationQueuePage.tsx', 'queue'],
  ['modules/hr/employee-loans/pages/EmployeeLoansAdminPage.tsx', 'queue'],
  ['modules/hr/payroll/pages/PayrollAdjustmentsPage.tsx', 'queue'],
  // 'folders' since P-HR-APP: the folder wall is the tab the screen now opens on.
  ['modules/hr/recruitment/applicant-documents/pages/ApplicantDocumentsQueuePage.tsx', 'folders'],
  ['modules/it/pages/SoftwarePage.tsx', 'products'],
  ['modules/marketing/pages/ClientsPage.tsx', 'register'],
  ['modules/marketing/pages/SetupPage.tsx', 'services'],
];

/**
 * The screens whose tab lives in the query string but whose tabs SHARE one filter state, each with
 * the reason that is a fact about the screen.
 *
 * The opposite case to TAB_SCOPED: here every tab offers the same filter bar over the same things,
 * and the owner asked for the filters to stay put while he moves between the tabs. One memory for
 * the path is then exactly right — and the tab itself is still never remembered.
 */
const TAB_SHARED: readonly (readonly [string, string])[] = [
  [
    'modules/fleet/pages/FleetDashboardPage.tsx',
    'the seven mixed panels («الصيانة والورش»، «العدادات والكيلومترات»، «الحوادث ومطالبات التأمين»، «المخالفات المرورية والتسويات»، «الوقود والمصروفات»، «العهدة»، «التراخيص والتجديدات» — the last with its period choices only) draw one filter bar over one read, R2 — «الفلاتر ثابتة بين التبويبات»; type, operation and codes are remembered, the period is not (it stays in the address bar between tabs)',
  ],
];

describe('a tabbed screen keeps one memory per tab', () => {
  it('covers every screen whose tab lives in the query string', () => {
    // Kept in step with the exclusion lists above: a screen that excludes `tab` is a screen whose
    // tab is in the URL, and every one of those must be scoped — or, by a written decision, share —
    // or its filters cross tabs unseen.
    const excludesTab = COVERED.filter(([, ex]) => ex.includes('tab'))
      .map(([p]) => p)
      .sort();
    expect([...TAB_SCOPED, ...TAB_SHARED].map(([p]) => p).sort()).toEqual(excludesTab);
    expect(TAB_SCOPED).toHaveLength(11);
    // A screen is one or the other, never both.
    const scoped = new Set(TAB_SCOPED.map(([p]) => p));
    expect(TAB_SHARED.filter(([p]) => scoped.has(p)).map(([p]) => p)).toEqual([]);
  });

  it.each(TAB_SCOPED.map(([path, fallback]) => ({ path, fallback })))(
    '$path reads its tab from the URL and passes it as the scope',
    ({ path, fallback }) => {
      const src = text(path);
      // The tab comes from the URL, not from local state — held locally it would reset to the
      // default on every visit while the filters came back, which is the leak itself.
      expect(src).toMatch(/sp\.get\('tab'\)/);
      expect(src).not.toMatch(/useState<Tab>/);
      expect(src).toContain(`useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab)`);
      // The default tab stays OFF the URL, so a bare arrival still means what it always meant.
      expect(src).toContain(`'${fallback}' ? null :`);
      // And the tab is never itself a remembered filter.
      expect(declared(src)).not.toContain('tab');
    },
  );

  it.each(TAB_SCOPED.map(([path]) => ({ path })))(
    'filters set on one tab of $path cannot follow the reader to another',
    ({ path }) => {
      const keep = declared(text(path));
      const onTabA = new URLSearchParams([
        ['tab', 'a'],
        ...keep.map((k): [string, string] => [k, 'x']),
      ]);
      // Switching to a tab that has saved nothing leaves the tab and nothing else.
      expect(scopedView(onTabA, keep, '')).toBe('tab=a');
      // Switching to a tab that saved something gets THAT, never the tab being left.
      const arriving = `${keep[0] as string}=y`;
      expect(scopedView(onTabA, keep, arriving)).toBe(`tab=a&${arriving}`);
    },
  );

  it('the negative lists, which remember no filter, take them off as the list changes', () => {
    // What the hook does not remember it does not clear either: the tab's own button must.
    expect(text('modules/compliance/pages/NegativeListsPage.tsx')).toContain(
      "patch({ ...NO_FILTERS, tab: one === 'persons' ? null : one })",
    );
  });

  it.each(TAB_SHARED.map(([path, why]) => ({ path, why })))(
    '$path reads its tab from the URL and keeps ONE memory for every tab, by decision',
    ({ path, why }) => {
      expect(why.trim()).not.toBe('');
      const src = text(path);
      // The tab comes from the URL, like a scoped screen's…
      expect(src).toMatch(/sp\.get\('tab'\)/);
      expect(src).not.toMatch(/useState<Tab>/);
      // …but the hook is called with NO scope: one memory for the pathname, shared by the tabs.
      expect(src).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
      expect(src).not.toMatch(/useRememberedFilters\(\[sp, setSp\], REMEMBERED_FILTERS, /);
      // And the tab is never itself a remembered filter: a link names its tab, memory never does.
      expect(declared(src)).not.toContain('tab');
    },
  );

  it.each(TAB_SHARED.map(([path]) => ({ path })))(
    'filters set on one tab of $path stay with the reader on the next, and the tab stays the URL’s',
    ({ path }) => {
      const keep = declared(text(path));
      const onTabA = new URLSearchParams([
        ['tab', 'a'],
        ...keep.map((k): [string, string] => [k, 'x']),
      ]);
      // One memory: what was saved on any tab is what any tab gets back; the tab is not in it.
      const saved = keep.map((k) => `${k}=y`).join('&');
      expect(scopedView(onTabA, keep, saved)).toBe(`tab=a&${saved}`);
    },
  );

  it('leaves every other covered screen keyed by pathname alone', () => {
    const scoped = new Set(TAB_SCOPED.map(([p]) => p));
    const strays = COVERED.filter(
      ([p]) => !scoped.has(p) && /REMEMBERED_FILTERS, '', /.test(text(p)),
    ).map(([p]) => p);
    expect(strays).toEqual([]);
  });
});

/**
 * The IT registers' category and name lists («وعايز الأتنين دول يبقوا Multiselect») are read by a
 * shared hook (`it/components/useCategoryNameFilter.ts`) under a parameter the screen passes it, so
 * the census's scan of the page cannot see them read. Pinned here instead: each screen hands the
 * hook a parameter it remembers, and remembers the categories too.
 */
describe('the IT registers remember both of their lists', () => {
  it.each([
    { path: 'modules/it/pages/AssetsListPage.tsx', names: 'names' },
    { path: 'modules/it/pages/CustodyPage.tsx', names: 'asset' },
  ])('$path remembers `category` and `$names`', ({ path, names }) => {
    const src = text(path);
    expect(src).toContain(`useCategoryNameFilter([sp, setSp], '${names}', patch`);
    expect(declared(src)).toEqual(expect.arrayContaining(['category', names]));
  });

  it('the hook reads the categories from `category`, as both screens remember them', () => {
    expect(text('modules/it/components/useCategoryNameFilter.ts')).toContain(
      "readCategoryIds(sp.get('category'))",
    );
  });

  // The `/it` dashboard writes its filters under the registers' own names and opens them with two
  // more — «حالة المستلِم» on the custody register, «الضمان» on the asset list — each remembered
  // by the screen that reads it.
  it('the dashboard remembers `category` and `branch`, and the registers the filters it opens them with', () => {
    expect(declared(text('modules/it/pages/ItHomePage.tsx'))).toEqual(['branch', 'category']);
    expect(declared(text('modules/it/pages/CustodyPage.tsx'))).toContain('holderExited');
    expect(declared(text('modules/it/pages/AssetsListPage.tsx'))).toContain(
      'warrantyEndsWithinDays',
    );
  });

  // «مهمات الموظفين» keeps its view and every filter it offers (it-employee-tasks-design.md §3.1).
  it('the employee tasks board remembers its view and each of its filters', () => {
    expect(declared(text('modules/it/pages/EmployeeTasksPage.tsx'))).toEqual([
      'assignee',
      'cancelled',
      'program',
      'q',
      'view',
    ]);
  });

  // The vehicle checks dashboard keeps every filter it offers — a bare arrival from the rail or the
  // IT home opens the view the reader left.
  it('the vehicle checks dashboard remembers each of its filters', () => {
    expect(declared(text('modules/it/pages/VehicleChecksPage.tsx'))).toEqual([
      'branch',
      'car',
      'device',
      'faults',
      'period',
      'vehicle',
    ]);
  });
});
