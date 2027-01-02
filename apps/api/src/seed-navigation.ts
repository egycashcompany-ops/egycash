// First-run navigation bootstrap. The sidebar is fully data-driven (it renders only the applications
// GET /platform/me/applications returns), so a fresh install needs this catalog to exist before
// anybody has a sidebar at all. It seeds the default Application Categories and Applications, mapped
// to the real client routes, each declaring the permission that opens it.
//
// NOTHING IS GRANTED HERE. Navigation is the set of applications whose `permissionKey` the caller
// holds, so the System Administrator sees the whole catalog by holding the whole permission
// registry — no per-user rows, and none to keep in step with the roles. Idempotent: categories are
// keyed by their English name and applications by route, so re-running neither duplicates nor errors.
//
// Every row MUST declare a permission. One without a key is entitled to nobody and would simply be
// invisible, which is why `AppDef.permission` is required rather than nullable.
//
// This is default platform configuration (the module catalog), not synthetic dev data: the icon
// strings match the sidebar's icon registry, and the routes are the app's real routes.
import {
  applicationCategoryService,
  applicationCategoryRepository,
  type ApplicationCategoryDoc,
} from './platform/application-categories';
import { applicationService, applicationRepository } from './platform/applications';
import { rbacService } from './platform/rbac';

interface AppDef {
  en: string;
  ar: string;
  route: string;
  icon: string;
  /**
   * The icon this row shipped with BEFORE, where the glyph has been corrected since.
   *
   * `syncNavigationCatalog` does not rewrite an application row that already exists, which is
   * right — the Applications catalog is admin-editable and a boot that stamped its own opinion over
   * a deliberate choice would be a boot that quietly undoes people's work. This is the narrow
   * exception: the icon is corrected only while it still holds the exact value this seed used to
   * ship, so an installation gets the fix and an admin's own choice is left alone. (Module tiles
   * have one further exception, `CategoryDef.iconRevision`.)
   */
  previousIcon?: string;
  /**
   * The key this row shipped with BEFORE, where its permission has been corrected since.
   *
   * The same narrow exception as `previousIcon`, for the permission: corrected only while the
   * stored row still holds exactly this value, so an administrator's own choice survives.
   */
  previousPermission?: string;
  /**
   * The name this row shipped with BEFORE, where the screen has been renamed since.
   *
   * The same narrow exception as `previousIcon`, for the label, and per language: each of `ar` and
   * `en` is corrected only while the stored row still holds exactly this value — so an installation
   * picks up the new name on its next boot, and a name an administrator chose (in either language)
   * survives. Round 12 is its first use: «وعاوز اغير اسم صرف الخزينة ل محصنات الخزينة».
   */
  previousName?: { en: string; ar: string };
  /**
   * The permission opening this page requires — the SAME key the client route guard checks.
   *
   * REQUIRED. Navigation is the set of applications whose key the caller holds, so a row without one
   * is a row nobody can ever see. There is no "open page" case to express here.
   */
  permission: string;
}

interface CategoryDef {
  en: string;
  ar: string;
  icon: string;
  sortOrder: number;
  /**
   * The revision of this module tile's icon, where the icon has been changed on purpose since
   * installations were seeded: an installation whose tile is below it gets `icon`, once.
   *
   * The applications' `previousIcon` corrects a row only while it still holds the old default.
   * That could not reach the live tiles the owner complained about («عايز كل أيقونة تكون بتعبر عن
   * اسم الإدارة»): Operations and Gold Vault still wore the shield this seed shipped, but the
   * Organization tile drew a grid and the ATM tile a building — values set by hand, which no
   * default could match. So a tile below the revision takes `icon` whatever it holds, and the
   * revision is recorded on it; from then on an administrator's own choice is left alone, until the
   * catalog raises the revision again. A tile this seed creates records the revision as it is born.
   */
  iconRevision?: number;
  /**
   * Rows this catalog no longer offers, which a live installation still has.
   *
   * Removing a row from `apps` stops a FRESH install from creating it, and nothing more: the boot
   * sync never deletes, so every installation seeded before keeps showing it. Each entry here makes
   * the named routes INACTIVE on a live installation — once, at its revision, recorded on the module
   * tile — so the sidebar loses them without anything being destroyed, and an administrator who
   * switches one back on afterwards is not overruled by the next boot.
   *
   * Inactive, not deleted: the page itself may still exist and be reached another way, and an
   * inactive row is one click from back in the Applications screen.
   */
  retired?: readonly { revision: number; routes: readonly string[] }[];
  apps: AppDef[];
}

// Grouped to mirror the two route trees (Recruitment `/…`, Organization `/organization/…`) plus the
// platform catalog. Icons are names the sidebar's resolveNavIcon knows.
/**
 * Exported so `seed-navigation.spec.ts` can check the declarations without a database — a row
 * keyed on a permission that does not exist renders for nobody, and nothing at boot says so.
 */
export const NAVIGATION_CATALOG: CategoryDef[] = [
  {
    // Senior management — «الإدارة العليا» (docs/12-planning/executive-module-design.md): the whole
    // company on one screen for the general manager and the secretariat. FIRST in the catalog, for
    // whoever holds it: it is where their day starts, and nobody else is shown the tile.
    en: 'Senior management',
    ar: 'الإدارة العليا',
    // Not the company's building: Organization wears that glyph.
    icon: 'chart',
    sortOrder: 5,
    apps: [
      {
        en: 'Overview',
        ar: 'نظرة عامة',
        route: '/executive',
        icon: 'gauge',
        permission: 'executiveOverview.view',
      },
      // The two readings of the same figures: one branch at a time, one department at a time.
      {
        en: 'Branches',
        ar: 'الفروع',
        route: '/executive/branches',
        icon: 'branch',
        permission: 'executiveOverview.view',
      },
      {
        en: 'Departments',
        ar: 'الإدارات',
        route: '/executive/departments',
        icon: 'department',
        permission: 'executiveOverview.view',
      },
      {
        en: 'Awaiting decision',
        ar: 'بانتظار القرار',
        route: '/executive/decisions',
        icon: 'clipboard',
        permission: 'executiveDecision.view',
      },
      {
        en: 'Appointments and follow-ups',
        ar: 'المواعيد والمتابعات',
        route: '/executive/follow-ups',
        icon: 'calendar',
        permission: 'executiveDiary.view',
      },
      {
        en: 'Daily brief',
        ar: 'الموجز اليومي',
        route: '/executive/brief',
        icon: 'file',
        permission: 'executiveOverview.view',
      },
    ],
  },
  {
    en: 'HR',
    ar: 'الموارد البشرية',
    icon: 'users',
    sortOrder: 10,
    retired: [
      // «شيل بقي دفعات الفحص الأمني ودفعات اختبار القيادة من المينو اللى في الجنب (كدا كدا
      // هنوصلهم بالزرارين من داخل كل صفحة)». Each phase's batches are reached from that phase's
      // own page now, whose button opens exactly that phase's list.
      {
        revision: 1,
        routes: [
          '/evaluation-batches/phase/securityCheck',
          '/evaluation-batches/phase/drivingTest',
        ],
      },
      // «الإعدادات» — these six are the tabs of `/hr-settings` now, and their old addresses
      // redirect into it.
      {
        revision: 2,
        routes: [
          '/recruitment-form',
          '/applicant-sources',
          '/interviews/stages',
          '/evaluations/phases',
          '/announcements',
          '/notification-rules',
        ],
      },
    ],
    apps: [
      // The HR manager's home page, above everything else in the module.
      {
        en: 'HR Home',
        ar: 'الرئيسية',
        route: '/hr-dashboard',
        icon: 'home',
        permission: 'hrDashboard.view',
      },
      // «عايز الجزء اللى فالصورة دا يبقي جوا صفحة واحده أسمها إعدادات وتبقي فوق خالص». The six screens
      // that configure HR rather than run it — the two groups «إعدادات التوظيف» and «التواصل» — are
      // the tabs of this one page now (`HR_SETTINGS_HUB` in the contracts), and their own rows are
      // retired below. Holding ANY tab's key shows this row, and the page shows only the tabs held,
      // so it advertises nothing the six rows did not. The key declared here is the first tab's; it
      // is what the Applications screen displays.
      //
      // FIRST after the home page, and in no section: the sidebar draws a module's unsectioned rows
      // above its groups, and every other HR row is filed in one — which is what puts it «فوق خالص».
      {
        en: 'Settings',
        ar: 'الإعدادات',
        route: '/hr-settings',
        icon: 'cog',
        permission: 'recruitmentForm.manage',
      },
      // «استعلام عن أشخاص»: applicants, employees and past applicants in one search.
      {
        en: 'People inquiry',
        ar: 'استعلام عن أشخاص',
        route: '/inquiry',
        icon: 'search',
        permission: 'inquiry.view',
      },
      {
        en: 'Applicants',
        ar: 'المتقدمون',
        route: '/applicants',
        icon: 'users',
        permission: 'applicant.view',
      },
      {
        en: 'Screening',
        ar: 'الفرز',
        route: '/screening',
        icon: 'clipboard',
        permission: 'screening.view',
      },
      {
        en: 'Interviews',
        ar: 'المقابلات',
        route: '/interviews',
        icon: 'chat',
        permission: 'interview.view',
      },
      {
        en: 'Evaluations',
        ar: 'التقييمات',
        route: '/evaluations',
        icon: 'clipboard',
        permission: 'evaluation.view',
      },
      {
        en: 'Job Offers',
        ar: 'عروض العمل',
        route: '/job-offers',
        icon: 'offer',
        permission: 'jobOffer.view',
      },
      // P-HR-REQ — the request to hire, beside the offer it may end in. Its own row and its own
      // key: reading requests and reading offers are different jobs held by different people.
      {
        en: 'Job Requisitions',
        ar: 'طلبات التوظيف',
        route: '/job-requisitions',
        icon: 'clipboard',
        permission: 'jobRequisition.view',
      },
      {
        en: 'Employees',
        ar: 'الموظفون',
        route: '/employees',
        icon: 'badge',
        permission: 'employee.view',
      },
      { en: 'Leave', ar: 'الإجازات', route: '/leave', icon: 'calendar', permission: 'leave.view' },
      // Attendance (frozen design v1.1). One row per grant, never a shared row: a combined entry
      // would advertise a screen to whoever held any of the four keys. My Attendance carries no
      // row for the same reason My Leave does not — it is the self-service landing, reachable by
      // every employee login rather than by a permission.
      {
        en: 'Daily Attendance',
        ar: 'الحضور اليومي',
        route: '/attendance/daily',
        icon: 'clipboard',
        permission: 'attendance.view',
      },
      {
        en: 'Attendance Regularizations',
        ar: 'تسويات الحضور',
        route: '/attendance/regularizations',
        icon: 'clipboard',
        permission: 'attendance.decideRegularization',
      },
      // The status officer's worklist: the employees of their groups. A glyph of its own, since the
      // two rows above wear `clipboard` and three alike in the collapsed rail cannot be told apart.
      {
        en: "Set Employees' Status",
        ar: 'تحديد موقف الموظفين',
        route: '/attendance/status-decisions',
        icon: 'users',
        permission: 'attendance.decideAsStatusOfficer',
      },
      {
        en: 'Shifts',
        ar: 'الورديات',
        route: '/attendance/shifts',
        icon: 'layers',
        permission: 'attendance.manageShifts',
      },
      {
        en: 'Shift Assignments',
        ar: 'إسناد الورديات',
        route: '/attendance/assignments',
        icon: 'clipboard',
        permission: 'attendance.assign',
      },
      // D13 — the phone check-in's three HR screens, each on its own read key (the same key its
      // web route guard and its server list route check). The employee's own card needs no row:
      // it sits on the welcome page every login opens.
      {
        en: 'Attendance Areas',
        ar: 'مناطق الحضور',
        route: '/attendance/areas',
        icon: 'pin',
        permission: 'attendanceArea.view',
      },
      {
        en: 'Attendance Phones',
        ar: 'موبايلات الحضور',
        route: '/attendance/mobile-devices',
        icon: 'phone',
        permission: 'attendanceMobileDevice.view',
      },
      {
        en: 'Refused Attendance Attempts',
        ar: 'محاولات الحضور المرفوضة',
        route: '/attendance/punch-attempts',
        icon: 'alert',
        permission: 'attendanceAttempt.view',
      },
      // «تسجيل البصمات»: people and fingers onto the reader's own branch's machines, nothing else.
      {
        en: 'Fingerprint Registration',
        ar: 'تسجيل البصمات',
        route: '/attendance/fingerprint-registration',
        icon: 'fingerprint',
        permission: 'attendanceFingerprint.register',
      },
      // «الحسابات والبصمة»: who activated their login, and who punched. Reads only.
      {
        en: 'Accounts and Punches',
        ar: 'الحسابات والبصمة',
        route: '/attendance/accounts',
        icon: 'monitor',
        permission: 'attendanceAccount.view',
      },
      // Payroll (P-HR-02). PY-1 catalogues the pay items; the run, the payslip and the export
      // each bring their own row with the phase that ships them.
      {
        en: 'Pay Items',
        ar: 'بنود الأجر',
        route: '/payroll/pay-items',
        icon: 'file',
        permission: 'payItem.view',
      },
      {
        en: 'Payroll Runs',
        ar: 'دورات الرواتب',
        route: '/payroll/runs',
        icon: 'calendar',
        permission: 'payrollRun.view',
      },
      // The adjustments queue (P-HR-06). Gated on the APPROVE key rather than `view`, which is
      // what makes it a worklist: this row is an invitation to decide, and it belongs in the
      // sidebar of the people who can. Whoever only reads adjustments already sees them on the
      // employee's file, and the route itself stays open to `payrollAdjustment.view`.
      {
        en: 'Payroll Adjustments',
        ar: 'مؤثرات الرواتب',
        route: '/payroll/adjustments',
        icon: 'clipboard',
        permission: 'payrollAdjustment.approve',
      },
      // Employee loans (P-HR-06-B), on the APPROVE key for the same reason as the row above: this
      // list is a worklist — what is waiting for a decision, and what was decided but not yet paid
      // out. Whoever only reads a loan already sees it on the employee's file.
      {
        en: 'Employee Loans',
        ar: 'قروض وسلف الموظفين',
        route: '/payroll/employee-loans',
        icon: 'file',
        permission: 'employeeLoan.approve',
      },
      // MY loans, on the ASK key — the employee's own side of the row above.
      //
      // My Leave and My Attendance carry no row because a row they already hold lands on them:
      // `/leave` IS the self-service page, and `/attendance` likewise. Loans has no such landing —
      // the only route was the decider's worklist above — so an employee who may ask for one had
      // nowhere to be sent. This is that place, and `employeeLoan.create` is exactly the audience:
      // whoever may ask.
      {
        en: 'My Loans',
        ar: 'سلفي وقروضي',
        route: '/payroll/employee-loans/me',
        icon: 'file',
        permission: 'employeeLoan.create',
      },
      // Payroll reports (scope B1) — on `view`, because this row leads to the LIST of saved
      // definitions, which is metadata rather than pay. Running one demands the compensation key
      // as well, and the screen says so rather than the row hiding it.
      {
        en: 'Payroll Reports',
        ar: 'تقارير الرواتب',
        route: '/payroll/reports',
        icon: 'chart',
        permission: 'payrollReport.view',
      },
      // P-HR-TRN. The SESSIONS row on `view` — it is the daily worklist, and everybody who takes
      // part in running training reads it. The CATALOGUE row is on `manage`, because that screen is
      // configuration: somebody who cannot save anything would be shown a page of disabled buttons.
      {
        en: 'Training Sessions',
        ar: 'جلسات التدريب',
        route: '/training/sessions',
        icon: 'clipboard',
        permission: 'trainingSession.view',
      },
      // The queue sits between the two: it is worked daily like a session, and it is not
      // configuration. On `view`, because whoever may nominate must be able to see what they asked
      // for — the DECISION buttons inside it carry the second key.
      {
        en: 'Training Nominations',
        ar: 'ترشيحات التدريب',
        route: '/training/nominations',
        icon: 'clipboard',
        permission: 'trainingNomination.view',
      },
      {
        en: 'Training Catalogue',
        ar: 'كتالوج التدريب',
        route: '/training/courses',
        icon: 'file',
        permission: 'trainingCourse.manage',
      },
      // Last of the four: a record is read from what the three above produced.
      {
        en: 'Training Records',
        ar: 'سجلات التدريب',
        route: '/training/records',
        icon: 'file',
        permission: 'trainingRecord.view',
      },
      // P-HR-PRF. Cycles first — nothing exists without a round (D1) — and the reviews queue
      // second, because it is what a round produces. The reviews row is on `performanceReview.view`
      // rather than on the cycle's key: a round is a company object, and the rows inside it name
      // people.
      {
        en: 'Performance Cycles',
        ar: 'دورات تقييم الأداء',
        route: '/performance/cycles',
        icon: 'clipboard',
        permission: 'performanceCycle.view',
      },
      {
        en: 'Performance Reviews',
        ar: 'مراجعات الأداء',
        route: '/performance/reviews',
        icon: 'clipboard',
        permission: 'performanceReview.view',
      },
      // P-HR-MED. On `medicalRecord.view` and on nothing else (D3): this row is invisible to every
      // holder of every other HR key, which is the whole point. A row keyed on `employee.view`
      // would advertise the screen to everybody who can read a personnel file.
      {
        en: 'Medical Records',
        ar: 'السجلات الطبية',
        route: '/medical/profiles',
        icon: 'file',
        permission: 'medicalRecord.view',
      },
      // Its OWN key, not the clinical one: administering benefit cards must not require — or
      // confer — the ability to read somebody's conditions.
      {
        en: 'Medical Insurance',
        ar: 'التأمين الطبي',
        route: '/medical/insurance',
        icon: 'file',
        permission: 'medicalInsurance.view',
      },
      {
        en: 'Contracts',
        ar: 'العقود',
        route: '/contracts',
        icon: 'file',
        permission: 'contract.view',
      },
      {
        // P-HR-APP §5 — what CANDIDATES hand in, reviewed. Beside hiring documents because they are
        // the same kind of work at two different moments: before the offer and after the hire.
        en: 'Applicant Documents',
        ar: 'مستندات المتقدمين',
        route: '/applicant-documents',
        icon: 'file',
        permission: 'applicantDocument.view',
      },
      {
        en: 'Hiring Documents',
        ar: 'مستندات التعيين',
        route: '/hiring-documents',
        icon: 'file',
        permission: 'hiringDocuments.view',
      },
      {
        en: 'Employee Files',
        ar: 'ملفات الموظفين',
        route: '/employee-files',
        icon: 'folder',
        permission: 'employeeFile.view',
      },
    ],
  },
  {
    en: 'Fleet',
    ar: 'الحركة',
    icon: 'truck',
    sortOrder: 15,
    // OWNER RULE (FW-1 review): only SHIPPED pages appear in navigation — each FW slice
    // appended its rows here as it landed (the boot sync is additive, so existing installs
    // pick them up). With FW-10 the module is COMPLETE: all twelve applications are live.
    apps: [
      {
        // «الرئيسية» opens by its own key since 2026-12-13 («اقدر افتحها لناس معينه وناس لا زى اى
        // شاشة») — the /fleet route guard's. It shipped on the vehicles' key: corrected only while
        // the stored row still holds it (`previousPermission`), so an administrator's choice stays.
        en: 'Fleet Home',
        ar: 'الرئيسية',
        route: '/fleet',
        icon: 'home',
        permission: 'fleetDashboard.view',
        previousPermission: 'fleetVehicle.view',
      },
      {
        en: 'Vehicles',
        ar: 'السيارات',
        route: '/fleet/vehicles',
        icon: 'truck',
        permission: 'fleetVehicle.view',
      },
      {
        en: 'Drivers',
        ar: 'السائقون',
        route: '/fleet/drivers',
        icon: 'users',
        permission: 'fleetDriver.view',
      },
      {
        en: 'Attendance',
        ar: 'التمامات',
        route: '/fleet/attendance',
        icon: 'calendar',
        permission: 'fleetAvailability.view',
      },
      // «إضافي السائقين», right under the attendance it sits beside, behind its own key. A clock:
      // time worked, and a glyph no other Fleet row wears (the web registers `clock`).
      {
        en: 'Drivers extra shifts',
        ar: 'إضافي السائقين',
        route: '/fleet/driver-extras',
        icon: 'clock',
        permission: 'fleetDriverExtra.view',
      },
      {
        en: 'Odometer',
        ar: 'عدادات السيارات',
        route: '/fleet/odometer',
        icon: 'gauge',
        permission: 'fleetOdometer.view',
      },
      {
        en: 'Maintenance',
        ar: 'صيانة السيارات',
        route: '/fleet/maintenance',
        icon: 'wrench',
        permission: 'fleetMaintenance.view',
      },
      {
        en: 'Maintenance Alarms',
        ar: 'إنذارات الصيانة',
        route: '/fleet/maintenance-alarms',
        // An إنذار is a thing that RINGS at you. The hazard triangle it used to wear belongs to
        // the accidents row below, which is where a hazard on the road actually is.
        icon: 'bell',
        previousIcon: 'alert',
        permission: 'fleetOdometer.view',
      },
      {
        en: 'Daily Roster',
        ar: 'تعيين السيارات',
        route: '/fleet/roster',
        icon: 'clipboard',
        permission: 'fleetRoster.view',
      },
      {
        // The standing crew, beside the day it is planned into. Same grant as the daily board:
        // §7 gives one view grant for the whole assignment surface, so no permission is added.
        en: 'Fixed Crew',
        ar: 'الطقم الثابت',
        route: '/fleet/fixed-roster',
        // Not `users` — that is السائقون three rows up, and two identical glyphs in one rail tell
        // a reader the two screens are the same thing. «ثابت» is the whole distinction: this crew
        // is PINNED to its car, where the daily board beside it is planned a day at a time.
        icon: 'pin',
        previousIcon: 'users',
        permission: 'fleetRoster.view',
      },
      {
        en: 'Accidents',
        ar: 'حوادث السيارات',
        route: '/fleet/accidents',
        // The shield carries a TICK — it reads «protected, verified», which is the opposite of
        // what this screen holds. A crash is a hazard, and the triangle is what a road sign uses.
        icon: 'alert',
        previousIcon: 'shield',
        permission: 'fleetAccident.view',
      },
      {
        en: 'Violations',
        ar: 'مخالفات السيارات',
        route: '/fleet/violations',
        // «خلى شاشة المخالفات x». A tag is a label on a thing — which is قوائم الحركة two rows
        // down, not a fine. A مخالفة is a mark AGAINST the car, and the cross says that without
        // anyone having to be taught it.
        icon: 'x',
        previousIcon: 'tag',
        // Opened by `fleetViolation.nameDriver` too — `SHARED_NAVIGATION_ROWS` in the contracts
        // (`FLEET_VIOLATION_READ_KEYS`): a branch user who names an «مجهول» fine's driver.
        permission: 'fleetViolation.view',
      },
      {
        en: 'Licensing',
        ar: 'التراخيص',
        route: '/fleet/licensing',
        // A licence is a CREDENTIAL the authority issues for the car — the badge is the glyph the
        // rail already uses for that idea, and it is the one shape on this rail that is neither a
        // document (`clipboard`, الطقم الثابت) nor a folder of lists two rows down.
        icon: 'badge',
        permission: 'fleetLicensing.view',
      },
      {
        en: 'Vehicle Supply Contracts',
        ar: 'عقود توريد السيارات',
        route: '/fleet/vehicle-contracts',
        // What the supplier offered and the company signed — the offer glyph, worn by no other
        // Fleet row.
        icon: 'offer',
        permission: 'fleetVehicleContract.view',
      },
      {
        en: 'Licensing Expenses',
        ar: 'مصروفات التراخيص',
        route: '/fleet/license-expenses',
        // The department's memo of what licences cost — the receipt glyph, money written on paper.
        icon: 'receipt',
        permission: 'fleetLicenseExpense.view',
      },
      {
        en: 'Insurance Notices',
        ar: 'الإخطارات',
        route: '/fleet/notices',
        // A notice is a FORM filled in for the insurer — the page glyph, which no other row on this
        // rail wears.
        icon: 'file',
        permission: 'fleetNotice.view',
      },
      {
        en: 'Dealership',
        ar: 'التوكيل',
        route: '/fleet/dealership',
        // A bill from the dealership — the briefcase is the money-and-paper glyph no other row on
        // this rail wears.
        icon: 'briefcase',
        permission: 'fleetDealership.view',
      },
      {
        en: 'Fuel Cards',
        ar: 'بطاقات الوقود',
        route: '/fleet/fuel-cards',
        // A card is read by its number — the QR glyph is the one square "scan me" shape on this
        // rail, and nothing else here wears it.
        icon: 'qr',
        permission: 'fleetFuelCard.view',
      },
      {
        en: 'Fuel Card Charging',
        ar: 'شحن الكروت',
        route: '/fleet/fuel-cards/charging',
        // Balances going up and down — the chart.
        icon: 'chart',
        permission: 'fleetFuelCharge.view',
      },
      {
        en: 'Fuel Card Reconciliation',
        ar: 'مطابقة أرصدة الكروت',
        route: '/fleet/fuel-cards/reconcile',
        // The sheet ↔ the system — the link glyph, worn by no other Fleet row.
        icon: 'link',
        permission: 'fleetFuelCharge.view',
      },
      {
        en: 'Custody Receipts',
        ar: 'خصم الإيصالات',
        route: '/fleet/receipts',
        // The papers the driver brings back land in a tray — the inbox, which no other row on
        // this rail wears.
        icon: 'inbox',
        permission: 'fleetReceipt.view',
      },
      {
        en: 'Custody Ledger',
        ar: 'العهدة',
        route: '/fleet/custody',
        // The fund is a pile everything else here stacks onto — the layers glyph.
        icon: 'layers',
        permission: 'fleetCustody.view',
      },
      {
        en: 'Custody Expenses',
        ar: 'مصروفات العهدة',
        route: '/fleet/custody-expenses',
        // What the fund paid, kind by kind — a price tag; no other Fleet row wears it.
        icon: 'tag',
        permission: 'fleetCustody.view',
      },
      {
        en: 'Fleet Catalogs',
        ar: 'قوائم الحركة',
        route: '/fleet/catalogs',
        icon: 'folder',
        permission: 'fleetCatalog.manage',
      },
      {
        en: 'Fleet Settings',
        ar: 'إعدادات الحركة',
        route: '/fleet/settings',
        icon: 'cog',
        permission: 'fleetMaintenanceRule.manage',
      },
    ],
  },
  {
    en: 'Operations',
    ar: 'العمليات',
    // Banknotes: Fleet owns the vehicles, Operations owns the CASH riding in them — «العمليات
    // تبقي ايقونة فلوس». (It wore `shield`, which Gold Vault wore too.) The two modules sit next to
    // each other on purpose — a cash-transfer day is planned against Fleet's duty rows
    // (fleet-module-design §9.4) — so Operations takes 17, between Fleet (15) and Organization
    // (20), without disturbing a single stored sortOrder.
    icon: 'cash',
    sortOrder: 17,
    iconRevision: 1,
    // OWNER RULE (FW-1 review), applied late and stated plainly: only SHIPPED pages appear in
    // navigation, and every slice appends its rows here AS IT LANDS. B1-B6 shipped thirteen
    // routed, permission-gated, API-connected screens and appended NOTHING, so the whole module
    // was reachable only by typing a URL. B7 is that omission being corrected in one go; the
    // boot sync is additive, so existing installs pick these up with no migration.
    //
    // FLAT, like Fleet's twelve. Sections exist for a module that outgrew a single column — HR,
    // at eighteen pages (seed-application-sections.ts) — and thirteen is not that. Grouping this
    // module is an administrator's call to make on a screen built for it, not a default to impose.
    //
    // Every `permission` below is the SAME key the client route guard checks in
    // apps/web/src/modules/operations/routes.tsx. Nothing new is declared: these are the OP-1..OP-7
    // grants the module already registered — and, for «إدارات العمليات», the platform's
    // `setting.edit`, which is what writes the one setting that screen edits.
    retired: [
      // Round 14 — «تجميع الخزينة كشاشه مفيش حاجه اسمها تجميع خزينه، شيلها خالص». Its content is
      // «تقرير البنوك» now, and its address redirects there; the live row goes inactive, once.
      { revision: 1, routes: ['/operations/reports/vault'] },
    ],
    apps: [
      {
        en: 'Operations Home',
        ar: 'الرئيسية',
        route: '/operations',
        icon: 'home',
        // The module's most basic read (as Fleet Home had the vehicles' key until 2026-12-13). The
        // page itself shows only the cards the caller's own grants allow, so it is never a way in.
        permission: 'operationsShipment.view',
      },
      {
        en: 'Daily Operations',
        ar: 'اليوم التشغيلي',
        route: '/operations/shipments',
        icon: 'clipboard',
        permission: 'operationsShipment.view',
      },
      {
        // Round 33 B — «وعاوز اعمل شاشة جديدة زى شاشةاليوم التشغيلى بس يظهر بس اللى اتسلمت»: the
        // shipments that reached their bank, by the day of the delivery, and the ✓ with the paper
        // receipt. Right beneath the day board it is cut from, on the day board's own read grant
        // (the ✓ is `operationsShipment.complete`, the day board's ✓'s, on the server).
        en: 'Delivered Shipments',
        ar: 'الشحنات المسلَّمة',
        route: '/operations/shipments/delivered',
        icon: 'receipt',
        permission: 'operationsShipment.view',
      },
      {
        // «عاوز اعمل dublicat للشاشة دى بس التاريخ هيكون من الى … عشان اقدر امسك الhistory بتاع
        // الشحنات»: the same board over a range of days, right beneath the day it extends.
        en: 'Shipments History',
        ar: 'سجل الشحنات',
        route: '/operations/shipments/history',
        icon: 'calendar',
        permission: 'operationsShipment.view',
      },
      {
        en: 'Crew Board',
        ar: 'لوحة التشغيلة',
        route: '/operations/crew-board',
        icon: 'users',
        permission: 'operationsCrew.view',
      },
      {
        en: 'Standing Crew',
        ar: 'الطاقم الثابت',
        route: '/operations/standing-crew',
        icon: 'truck',
        // Directly beneath the crew board it seeds, and above the roster: the reading order is the
        // working order — who normally crews each vehicle, then what today actually looks like.
        permission: 'operationsCrew.view',
      },
      {
        en: 'Crew Requirements',
        ar: 'متطلبات الطاقم',
        route: '/operations/requirements',
        icon: 'badge',
        permission: 'operationsCrew.view',
      },
      {
        // Round 14 — «انا عاوز افصل ان احدد اداره معايا ولا لا عن تجهيز الطاقم», and asked where:
        // «شاشة لوحدها في القائمة». Which departments ARE the crew, chosen on a screen of its own,
        // right beneath the roster that follows from it.
        //
        // On `setting.edit`, NOT an Operations key: the screen edits one organization setting
        // (`operations.crewDepartmentIds`) and the platform's settings endpoint writes it only for
        // that grant — so a planner without it would see a row that opens onto a card he cannot
        // save, and a settings administrator is exactly who it is for.
        en: 'Operations Departments',
        ar: 'إدارات العمليات',
        route: '/operations/crew-departments',
        icon: 'sitemap',
        permission: 'setting.edit',
      },
      {
        en: 'Crew Attendance',
        ar: 'حضور الطاقم',
        route: '/operations/attendance',
        icon: 'calendar',
        // The page chains TWO guards — `operationsCrew.view` AND HR's own `attendance.view` — and
        // a catalog row carries exactly one key. The OPERATIONS half is the one declared, because
        // the question this row answers is "is this an Operations user?": an HR account holding
        // `attendance.view` and no Operations grant must not be shown an Operations category.
        // The second guard still holds at the route AND at the endpoint, so nothing leaks; an
        // Operations planner without HR's grant sees the row and is refused at the page, which is
        // the ordinary behaviour of every chained guard here and fails closed.
        permission: 'operationsCrew.view',
      },
      {
        en: 'Secured Shipments',
        ar: 'الشحنات المحصنة',
        route: '/operations/secured',
        icon: 'inbox',
        permission: 'operationsShipment.view',
      },
      {
        // Round 12 — «المحصنة اللى يومها هتخرج هتظهر تلقائى فى شاشة توزيع المحصنات … هتبقى العربيات على
        // اليمين والمحصنات على الشمال وهشد المحصنة احطها على العربيه»: the day's محصنات placed on the
        // day's vans. Right beneath the secured screen whose shipments it places. The row rides the
        // secured screen's own read grant; saving is `operationsShipment.edit`, the delivery leg's.
        en: 'Secured Distribution',
        ar: 'توزيع المحصنات',
        route: '/operations/secured/distribution',
        icon: 'link',
        permission: 'operationsShipment.view',
      },
      {
        en: 'Vault Receive',
        ar: 'استلام الخزينة',
        route: '/operations/vault/receive',
        icon: 'shield',
        permission: 'operationsVault.view',
      },
      {
        // Round 12 — «نفس الشاشة هنعمل زيها للخزنة هيكون فوق كل عربيه تسليم وطباعه»: the vault hands
        // each van its load. Beneath the receive screen — what comes in, then what goes out. The
        // vault screens' read grant; the handover itself is the dispatch's `operationsVault.dispatch`.
        en: 'Secured Handover',
        ar: 'تسليم المحصنات',
        route: '/operations/vault/handover',
        icon: 'receipt',
        permission: 'operationsVault.view',
      },
      {
        // Round 12 — «وعاوز اغير اسم صرف الخزينة ل محصنات الخزينة وتكون وظيفتها انها بتعرض اللى موجود
        // دلوقتى فى الخزنة»: the same route, view only now (placing moved to «توزيع المحصنات», the
        // handover to «تسليم المحصنات»). Renamed on live installations too, while the row still
        // carries the old default.
        en: 'Vault Shipments',
        ar: 'محصنات الخزينة',
        previousName: { en: 'Vault Dispatch', ar: 'صرف الخزينة' },
        route: '/operations/vault/dispatch',
        icon: 'truck',
        permission: 'operationsVault.view',
      },
      {
        // Round 12 — «شاشة جرد الخزينة تكون سجل الخزينه المحصنات زى شاشة سجل الشحنات بالظبط واعمل فوق
        // تقرير الخزينة»: the vault's history of محصنات, with what it holds now on top. Same route.
        en: 'Vault History',
        ar: 'سجل الخزينة',
        previousName: { en: 'Vault Inventory', ar: 'جرد الخزينة' },
        route: '/operations/vault',
        icon: 'folder',
        permission: 'operationsVault.view',
      },
      {
        en: 'Captain Report',
        ar: 'تقرير القادة',
        route: '/operations/reports/captains',
        icon: 'chart',
        permission: 'operationsShipment.view',
      },
      {
        // Round 14 — «خلي المحتوى بتاع تجميع خزينه ده يبقى اسمه تقرير بنوك»: the vault roll-up that
        // shipped as «تجميع الخزينة» (retired above) is this screen now. The stored key stays the
        // shipments' read; the vault's readers, who had «تجميع الخزينة», see the row too, through
        // `SHARED_NAVIGATION_ROWS` in the contracts (`OPERATIONS_BANK_REPORT_KEYS`).
        en: 'Bank Report',
        ar: 'تقرير البنوك',
        route: '/operations/reports/banks',
        icon: 'chart',
        permission: 'operationsShipment.view',
      },
      {
        // The captain's phone surface (Phase C). Listed like any other app so it is reachable
        // without typing a URL, and gated by the SAME grant its route checks.
        //
        // The permission decides who may OPEN it, not who is a captain: an employee holding
        // `operationsExecution.own` sees the row every day, and the screen itself answers whether
        // he is rostered today. Filtering the row by captaincy would need a per-day lookup during
        // navigation, and would hide the surface from the very person whose duty had just been
        // assigned.
        en: "Captain's Day",
        ar: 'يوم القائد',
        route: '/operations/my-day',
        icon: 'truck',
        permission: 'operationsExecution.own',
      },
      {
        en: 'Operations Catalogs',
        ar: 'البيانات المرجعية',
        route: '/operations/catalogs',
        icon: 'tag',
        permission: 'operationsCatalog.manage',
      },
    ],
  },
  {
    en: 'Organization',
    ar: 'الهيكل التنظيمي',
    // The building: the owner chose it for this tile (e1166473, «a sitemap reads as a hierarchy
    // diagram rather than the organization itself»), and no other tile wears it now that ATM has
    // its own machine. The revision is for the live tile, which had been set to a grid by hand.
    icon: 'building',
    sortOrder: 20,
    iconRevision: 1,
    apps: [
      {
        en: 'Company',
        ar: 'الشركة',
        route: '/organization/company',
        icon: 'building',
        permission: 'organization.view',
      },
      {
        en: 'Branches',
        ar: 'الفروع',
        route: '/organization/branches',
        icon: 'building',
        permission: 'branch.view',
      },
      {
        en: 'Departments',
        ar: 'الإدارات',
        route: '/organization/departments',
        icon: 'sitemap',
        permission: 'department.view',
      },
      {
        en: 'Sections',
        ar: 'الأقسام',
        route: '/organization/sections',
        icon: 'layers',
        permission: 'section.view',
      },
      {
        en: 'Jobs',
        ar: 'الوظائف',
        route: '/organization/job-titles',
        icon: 'tag',
        permission: 'jobTitle.view',
      },
      // P-ORG-3: the company org chart — every department, its sections and the jobs placed in each.
      {
        en: 'Org chart',
        ar: 'شجرة الهيكل التنظيمي',
        route: '/organization/chart',
        icon: 'sitemap',
        permission: 'department.view',
      },
      {
        en: 'Cost Centers',
        ar: 'مراكز التكلفة',
        route: '/organization/cost-centers',
        icon: 'pie_chart',
        permission: 'costCenter.view',
      },
    ],
  },
  {
    en: 'IT',
    ar: 'تقنية المعلومات',
    icon: 'monitor',
    sortOrder: 25,
    // OWNER RULE: only SHIPPED pages appear in navigation. ITW-1 shipped the IT-1 surface, IT-2
    // appended the custody register, IT-3 appended the help desk and IT-4 appends maintenance and
    // the spare-parts store (the boot sync is additive — existing installs pick new rows up on the
    // next deploy) and IT-5 appends the software register. Dashboards append theirs with IT-6.
    apps: [
      { en: 'IT Home', ar: 'الرئيسية', route: '/it', icon: 'home', permission: 'itAsset.view' },
      {
        en: 'Assets',
        ar: 'الأصول',
        route: '/it/assets',
        icon: 'monitor',
        permission: 'itAsset.view',
      },
      {
        en: 'Scan Asset',
        ar: 'مسح أصل',
        route: '/it/assets/scan',
        icon: 'qr',
        permission: 'itAsset.view',
      },
      {
        en: 'Asset Custody',
        ar: 'عهدة الأصول',
        route: '/it/custody',
        icon: 'clipboard',
        permission: 'itAsset.view',
      },
      {
        // FR-19 — the company's SIM lines on their three networks, under their own read grant since
        // 2026-11-17 («فى الـ IT ظبط صلاحيات الشاشات عشان أقدر أتحكم فيها»). They shipped on the
        // asset grant: corrected only while the stored row still holds it (`previousPermission`).
        en: 'Mobile Lines',
        ar: 'خطوط المحمول',
        route: '/it/mobile-lines',
        icon: 'phone',
        permission: 'itMobileLine.view',
        previousPermission: 'itAsset.view',
      },
      {
        // FR-20 — «شاشة تانية تحت خطوط المحمول تكون للمستهلكات»: right under the lines, and like
        // them on its own read grant since 2026-11-17, corrected the same way. The tray — a store's
        // stock — is a glyph no other IT row wears.
        en: 'Consumables',
        ar: 'المستهلكات',
        route: '/it/consumables',
        icon: 'inbox',
        permission: 'itConsumable.view',
        previousPermission: 'itAsset.view',
      },
      {
        // Everybody HR has, current and departed, each opening their whole IT history. Under the
        // custody grant: the register already names a holder on every row.
        en: 'Employees',
        ar: 'الموظفون',
        route: '/it/employees',
        icon: 'users',
        permission: 'itAsset.view',
      },
      {
        en: 'Help Desk',
        ar: 'الدعم الفني',
        route: '/it/tickets',
        icon: 'chat',
        permission: 'itTicket.view',
      },
      {
        en: 'Help Desk Settings',
        ar: 'إعدادات الدعم الفني',
        route: '/it/helpdesk-settings',
        icon: 'cog',
        permission: 'itSlaPolicy.manage',
      },
      {
        en: 'Maintenance',
        ar: 'الصيانة',
        route: '/it/maintenance',
        icon: 'wrench',
        permission: 'itMaintenance.view',
      },
      {
        en: 'Maintenance Plans',
        ar: 'خطط الصيانة',
        route: '/it/maintenance-plans',
        icon: 'calendar',
        permission: 'itMaintenance.view',
      },
      {
        en: 'Spare Parts',
        ar: 'قطع الغيار',
        route: '/it/spare-parts',
        icon: 'layers',
        permission: 'itSparePart.view',
      },
      {
        en: 'Software',
        ar: 'البرمجيات',
        route: '/it/software',
        icon: 'grid',
        permission: 'itSoftware.view',
      },
      {
        en: 'Licences',
        ar: 'التراخيص',
        route: '/it/licenses',
        icon: 'badge',
        permission: 'itLicense.view',
      },
      {
        en: 'IT Vendors',
        ar: 'موردو تقنية المعلومات',
        route: '/it/vendors',
        icon: 'folder',
        permission: 'itVendor.view',
      },
      {
        en: 'IT Catalogs',
        ar: 'قوائم تقنية المعلومات',
        route: '/it/catalogs',
        icon: 'folder',
        permission: 'itCatalog.manage',
      },
      {
        // FR-21 — «فحص أجهزة السيارات», IT's dashboard over the reports the phone form files
        // («الـ Dashboard مش هتكون عند الحركة .. هتبقي عند الـ IT», 2026-11-10). Right before the
        // form, on the READ grant: a reporter who holds only the form does not see it, and a reader
        // who does not file does not see the form. The gauge, the dashboards' glyph (as the gold
        // vault's), which no other IT row wears.
        en: 'Vehicle device checks',
        ar: 'فحص أجهزة السيارات',
        route: '/it/vehicle-checks',
        icon: 'gauge',
        permission: 'itVehicleCheck.view',
      },
      {
        // FR-21 — «فحص أجهزة السيارة», the phone form (docs/12-planning/it-vehicle-checks-design.md
        // §4): last in the IT list, on its own grant, so a role that holds only the form sees this
        // one row. The car glyph, which no other IT row wears.
        en: 'Vehicle device check',
        ar: 'فحص أجهزة السيارة',
        route: '/it/vehicle-checks/new',
        icon: 'vehicle',
        permission: 'itVehicleCheck.create',
      },
      {
        // «شبكة أجهزة البصمة» — every branch's fingerprint machines, as their branch servers report them
        // (2026-11-29, «put this dashboard on IT module»). Last in the IT list, after the vehicle
        // checks' pair, on the read grant; the fingerprint glyph, which no other row wears.
        en: 'Fingerprint machines',
        ar: 'شبكة أجهزة البصمة',
        route: '/it/fingerprint-machines',
        icon: 'fingerprint',
        permission: 'itFingerprint.view',
      },
      {
        // FR-23 — «مهمات الموظفين» (docs/12-planning/it-employee-tasks-design.md §3): «عايز ازود Page
        // جديدة فى الـ IT». After «شبكة أجهزة البصمة», on the view key: IT staff, and whoever gives or was
        // given a task, have the row; other employees no longer do (§15). The briefcase, which no
        // other IT row wears.
        en: 'Employee tasks',
        ar: 'مهمات الموظفين',
        route: '/it/employee-tasks',
        icon: 'briefcase',
        permission: 'itEmployeeTask.view',
      },
    ],
  },
  {
    en: 'Gold Vault',
    ar: 'خزائن الذهب',
    // Gold bars — «خزائن الدهب تبقي خزينة او سبيكة». (It wore `shield`, which Operations wore too.)
    icon: 'gold',
    sortOrder: 27,
    iconRevision: 1,
    // The gold-vault module, ported from the standalone system. Its own sidebar listed exactly
    // these screens in exactly this order, under exactly these names; the four it also listed —
    // users, roles, branches and the audit log — are gone, because ECMS owns those surfaces and
    // they already appear under Administration and Organization. (The supervisors row went with
    // integration 2: vault custodians come from the ECMS directory.)
    //
    // The row names are the old SIDEBAR's, not the page titles: the standalone menu read «الدخول»
    // over a page titled «عمليات الدخول», and the owner asked for the port to read as the old
    // system did. Five rows had been shipped under their page titles; `previousName` carries each
    // live installation back on its next boot, and leaves alone a name an administrator chose.
    //
    // Portal accounts above the reports is the old order too. That swap reaches a FRESH install
    // only: the boot sync never reorders a row that already exists (an administrator may have
    // ordered the group by hand), so a live installation keeps reports first until the two are
    // moved in the Applications screen.
    apps: [
      {
        en: 'Vault Dashboard',
        ar: 'لوحة التحكم',
        route: '/gold',
        icon: 'gauge',
        permission: 'goldReport.view',
      },
      {
        en: 'Vaults',
        ar: 'الخزائن',
        route: '/gold/vaults',
        icon: 'layers',
        permission: 'goldVault.view',
      },
      {
        en: 'Vault Settings',
        ar: 'إعدادات الخزائن',
        route: '/gold/vault-settings',
        icon: 'cog',
        // The layout screen creates vaults and regenerates drawers, so it advertises the grant it
        // actually needs rather than the one that merely opens the board.
        permission: 'goldVault.edit',
      },
      {
        en: 'Bars',
        ar: 'السبائك',
        route: '/gold/bars',
        icon: 'tag',
        permission: 'goldBar.view',
      },
      {
        en: 'Receiving',
        ar: 'الدخول',
        previousName: { en: 'Receiving', ar: 'عمليات الدخول' },
        route: '/gold/receiving',
        icon: 'inbox',
        permission: 'goldReceiving.view',
      },
      {
        en: 'Delivery',
        ar: 'الخروج',
        previousName: { en: 'Delivery', ar: 'عمليات الخروج' },
        route: '/gold/delivery',
        icon: 'truck',
        permission: 'goldDelivery.view',
      },
      {
        en: 'Transfers',
        ar: 'التحويلات',
        previousName: { en: 'Transfers', ar: 'عمليات التحويل' },
        route: '/gold/transfers',
        icon: 'link',
        permission: 'goldTransfer.view',
      },
      {
        en: 'Drawer Keys',
        ar: 'المفاتيح',
        route: '/gold/keys',
        icon: 'badge',
        permission: 'goldKey.view',
      },
      {
        en: 'Owners',
        ar: 'الشركات والصناديق',
        route: '/gold/companies',
        icon: 'company',
        permission: 'goldCompany.view',
      },
      {
        en: 'Delegates',
        ar: 'المندوبون',
        route: '/gold/representatives',
        icon: 'users',
        permission: 'goldRepresentative.view',
      },
      // The staff side of the customer portal. The portal ITSELF is deliberately absent from
      // navigation: it lives outside the shell at `/portal`, and nobody who can see this menu is
      // a customer. It sits ABOVE the reports, where the gold sidebar had it.
      {
        en: 'Portal Accounts',
        ar: 'بوابة العملاء',
        previousName: { en: 'Portal Accounts', ar: 'حسابات بوابة العملاء' },
        route: '/gold/portal-accounts',
        icon: 'users',
        permission: 'goldPortalAccount.view',
      },
      {
        en: 'Vault Reports',
        ar: 'التقارير',
        previousName: { en: 'Vault Reports', ar: 'تقارير الخزينة' },
        route: '/gold/reports',
        icon: 'chart',
        permission: 'goldReport.view',
      },
    ],
  },
  {
    // ATM Operations (module port). Every `permission` below is the SAME key the client route
    // guard checks in apps/web/src/modules/atm/routes.tsx — nothing new is declared here. The
    // rows mirror the legacy home menu (views/events/index.ejs) one for one, in its order, then
    // the Efficiency register's two pages (docs/12-planning/atm-efficiency-register.md §7.3).
    // Machine Data is the Operations page now (D2): its row carries the Operations key, while the
    // route guard accepts any of `atmRefLabel.create`, `atmRefLabel.edit`, `atmMachine.moveArea`,
    // `atmMachine.manage` — so a manage-only holder still opens it by URL until an administrator
    // grants a new key (lead override O-1). The import page has no row (reached from the register).
    en: 'ATM',
    ar: 'الصراف الآلي',
    // The machine itself, paying out a note — «الصراف الآلى تبقي Machine». (`grid` stays on the
    // machines-grid row, which is what a grid is.)
    icon: 'atm',
    sortOrder: 28,
    iconRevision: 1,
    apps: [
      {
        en: 'ATM Home',
        ar: 'الرئيسية',
        route: '/atm',
        icon: 'home',
        permission: 'atmReplenishment.view',
      },
      {
        en: 'Replenishments',
        ar: 'التغذيات',
        route: '/atm/replenishments',
        icon: 'clipboard',
        permission: 'atmReplenishment.view',
      },
      {
        en: 'Replenishments Done',
        ar: 'التغذيات المنتهية',
        route: '/atm/replenishments/done',
        icon: 'calendar',
        permission: 'atmReplenishment.view',
      },
      {
        en: 'Maintenance',
        ar: 'الصيانات',
        route: '/atm/maintenance',
        icon: 'wrench',
        permission: 'atmMaintenance.view',
      },
      {
        en: 'Maintenance Done',
        ar: 'الصيانات المنتهية',
        route: '/atm/maintenance/done',
        icon: 'calendar',
        permission: 'atmMaintenance.view',
      },
      {
        en: 'Maintenance Mail',
        ar: 'رسائل الصيانة',
        route: '/atm/mail-tickets',
        icon: 'inbox',
        permission: 'atmMailTicket.view',
      },
      {
        en: 'Mail Log',
        ar: 'سجل الرسائل',
        route: '/atm/mail-tickets/log',
        icon: 'clipboard',
        permission: 'atmMailTicket.viewLog',
      },
      {
        en: 'All Machines',
        ar: 'كل الماكينات',
        route: '/atm/machines',
        icon: 'grid',
        permission: 'atmMachine.view',
      },
      // The machine map and its zones (docs/12-planning/atm-map-zones.md §7.3). No `map` icon exists
      // (GM-17); `/atm/map/unlocated` has no row of its own — the nested route is matched exactly.
      {
        en: 'Machines Map',
        ar: 'خريطة الماكينات',
        route: '/atm/map',
        icon: 'pin',
        permission: 'atmMap.view',
      },
      {
        en: 'Daily Report',
        ar: 'تقرير اليوم',
        route: '/atm/reports/daily',
        icon: 'chart',
        permission: 'atmReplenishment.view',
      },
      {
        en: 'Machine Data',
        ar: 'إضافة البيانات',
        route: '/atm/data-edit',
        icon: 'tag',
        permission: 'atmRefLabel.create',
        previousPermission: 'atmMachine.manage',
      },
      {
        en: 'ATM Register',
        ar: 'سجل الماكينات',
        route: '/atm/register',
        icon: 'shield',
        permission: 'atmRegister.view',
      },
      {
        en: 'Data Report',
        ar: 'تقرير البيانات',
        route: '/atm/register/report',
        icon: 'chart',
        permission: 'atmRegisterReport.view',
      },
      // Settlements & Review → Preparation → Control & Supplies (docs/12-planning/
      // atm-settlements-phase1.md §7.3), each behind its page's view key. The import page nests
      // under the layouts and has no row of its own.
      {
        en: 'Replenishment Plan',
        ar: 'خطة التغذية',
        route: '/atm/settlements/plans',
        icon: 'receipt',
        permission: 'atmSettlementPlan.view',
      },
      {
        en: 'Cassette Denominations',
        ar: 'فئات الكاسيتات',
        route: '/atm/settlements/layouts',
        icon: 'layers',
        permission: 'atmCassetteLayout.view',
      },
      {
        en: 'Bags and Seals',
        ar: 'الشوالات والسيلزات',
        route: '/atm/preparation',
        icon: 'qr',
        permission: 'atmPreparation.view',
      },
      {
        en: 'Dispatch and Lines',
        ar: 'بيانات التغذية والخطوط',
        route: '/atm/control',
        icon: 'truck',
        permission: 'atmControl.view',
      },
      // The ATM crew board and «القادة والأخصائيون» (docs/12-planning/atm-crew-board.md §11.1), both
      // behind the board's view key — the roles screen is a route of the board's page.
      {
        en: 'ATM Crew Board',
        ar: 'لوحة تشغيلة الصراف الآلي',
        route: '/atm/crew-board',
        icon: 'users',
        permission: 'atmCrew.view',
      },
      // «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.10.2, SC-25) — a route of
      // the board's page, right after it, behind the board's view key; saving needs `atmCrew.plan`.
      {
        en: 'ATM Standing Crew',
        ar: 'الطاقم الثابت للصراف الآلي',
        route: '/atm/standing-crew',
        icon: 'link',
        permission: 'atmCrew.view',
      },
      {
        en: 'Leaders and Specialists',
        ar: 'القادة والأخصائيون',
        route: '/atm/crew-roles',
        icon: 'badge',
        permission: 'atmCrew.view',
      },
      // «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.1) — its own page and key.
      {
        en: 'Sectors and Lines',
        ar: 'القطاعات والخطوط',
        route: '/atm/crew-lists',
        icon: 'layers',
        permission: 'atmCrewLists.view',
      },
      // The maintenance mailbox and the branches that work together (the owner, 2026-10-28),
      // behind the page's one key — organization scope is the services' check, not the row's.
      {
        en: 'ATM Settings',
        ar: 'إعدادات الصراف الآلي',
        route: '/atm/settings',
        icon: 'cog',
        permission: 'atmSettings.manage',
      },
    ],
  },
  {
    // Administrative Affairs — the company's department «الشئون الإدارية»: its warehouses and, from
    // P1b, its procurement (docs/12-planning/administration-module-design-integration.md §13.1–
    // §13.3). Never named 'Administration': categories are found by their English name, and that
    // one is System Administration's, below. Placed after ATM, outside the spans the HR-sections and
    // Operations specs read; sortOrder 29 puts it between ATM (28) and System Administration (30).
    // One row per screen and no sections yet (OD-62 A). Every `permission` is the key the client
    // route guard checks in apps/web/src/modules/administration/routes.tsx — the home row's is the
    // one exception: the index carries no guard and decides what to show from the reader's grants.
    en: 'Administrative Affairs',
    ar: 'الشئون الإدارية',
    // A box — the stores the department keeps (OD-62.1 A); the Items row wears it too.
    icon: 'box',
    sortOrder: 29,
    apps: [
      {
        en: 'Administrative Affairs Home',
        ar: 'الرئيسية',
        route: '/administration',
        icon: 'home',
        permission: 'administrationItem.view',
      },
      {
        en: 'Warehouses',
        ar: 'المخازن',
        route: '/administration/warehouses',
        icon: 'warehouse',
        permission: 'administrationWarehouse.view',
      },
      {
        en: 'Items',
        ar: 'الأصناف',
        route: '/administration/items',
        icon: 'box',
        permission: 'administrationItem.view',
      },
      {
        en: 'Units and categories',
        ar: 'وحدات القياس والتصنيفات',
        route: '/administration/catalogs',
        icon: 'tag',
        permission: 'administrationCatalog.manage',
      },
      // The supplier register (P1b.W) — the parties the company buys from, opened organization-wide
      // to its readers; each supplier's record is opened from it and has no row.
      {
        en: 'Suppliers',
        ar: 'الموردون',
        route: '/administration/suppliers',
        icon: 'company',
        permission: 'administrationSupplier.view',
      },
      // The purchase-request register (P2.W1) — what the departments' focal points raise, read in
      // their own department; each request's record and its editor are opened from it, and an
      // approver who holds the approve key alone reaches a record from its notice.
      {
        en: 'Purchase requests',
        ar: 'طلبات الشراء',
        route: '/administration/purchase-requests',
        icon: 'clipboard',
        permission: 'administrationPurchaseRequest.view',
      },
      // The register of the requests for quotation (P3.W1) — what suppliers are asked to price. The
      // lines still to buy, which a draft is made from, have no row (OD-62 A): the two registers open
      // them. An RFQ's record and its editor are opened from here.
      {
        en: 'Requests for quotation',
        ar: 'طلبات عروض الأسعار',
        route: '/administration/rfqs',
        icon: 'chat',
        permission: 'administrationRfq.view',
      },
      // The register of the purchase orders (P4.W1) — what was ordered of each supplier, for how much
      // and by when. An order's record is opened from here, and from the request and the RFQ behind it.
      {
        en: 'Purchase orders',
        ar: 'أوامر الشراء',
        route: '/administration/purchase-orders',
        icon: 'cart',
        permission: 'administrationPurchaseOrder.view',
      },
      // What each warehouse holds of each item (P5.W1a). The movements that made it so are opened from
      // here and have no row (OD-62 A).
      {
        en: 'Stock',
        ar: 'المخزون',
        route: '/administration/stock',
        icon: 'layers',
        permission: 'administrationStock.view',
      },
      // The register of what came to each store on its purchase orders (P5.W3a). A receipt's record and
      // what is still to come are opened from here.
      {
        en: 'Goods receipts',
        ar: 'أذون الاستلام',
        route: '/administration/goods-receipts',
        icon: 'inbox',
        permission: 'administrationGoodsReceipt.view',
      },
      // The register of what went back to a supplier off a receipt, or was entered wrongly on one and put
      // right (P5.W4a). A return's record is opened from here.
      {
        en: 'Supplier returns',
        ar: 'مرتجعات المشتريات',
        route: '/administration/supplier-returns',
        icon: 'undo',
        permission: 'administrationSupplierReturn.view',
      },
      // The register of what puts a store's figures right (P5.W1b). A new adjustment, an adjustment's
      // record and what awaits a decision are opened from here.
      {
        en: 'Stock adjustments',
        ar: 'التسويات المخزنية',
        route: '/administration/stock-adjustments',
        icon: 'edit',
        permission: 'administrationStockAdjustment.view',
      },
      // The register of what the departments ask of a store (P6.W1a). A request's record and what awaits a
      // decision are opened from here.
      {
        en: 'Material requests',
        ar: 'طلبات الصرف',
        route: '/administration/material-requests',
        icon: 'file',
        permission: 'administrationMaterialRequest.view',
      },
      // The register of what the stores gave out on those requests (P6.W3a). An issue's record is opened from
      // here, and from its request's.
      {
        en: 'Stock issues',
        ar: 'أذون الصرف',
        route: '/administration/stock-issues',
        icon: 'upload',
        permission: 'administrationStockIssue.view',
      },
      // The register of what came back to the stores of those issues (P6.W4a). A return's record is opened
      // from here, and from its issue's.
      {
        en: 'Stock returns',
        ar: 'مرتجعات الصرف',
        route: '/administration/stock-returns',
        icon: 'corner',
        permission: 'administrationStockReturn.view',
      },
      // The procurement policy (P3.W3) — how many quotations an award of each value needs, and who
      // signs the purchasing papers. One key reads and changes it, for the whole company.
      {
        en: 'Procurement policy',
        ar: 'سياسة المشتريات',
        route: '/administration/procurement-policy',
        icon: 'settings',
        permission: 'administrationProcurementPolicy.manage',
      },
    ],
  },
  {
    en: 'Administration',
    ar: 'الإدارة',
    // A department is not its settings screen: the briefcase reads as "administration",
    // the cog would read as "settings".
    icon: 'briefcase',
    sortOrder: 30,
    apps: [
      {
        en: 'Applications',
        ar: 'التطبيقات',
        route: '/organization/applications',
        icon: 'folder',
        permission: 'application.view',
      },
      {
        en: 'Application Categories',
        ar: 'فئات التطبيقات',
        route: '/organization/application-categories',
        icon: 'tag',
        permission: 'applicationCategory.view',
      },
      // System Administration (SA-1). It joins the existing Administration group rather than
      // opening a second administration category beside it — a category is a purpose, not a URL
      // prefix, and two groups both called some form of "administration" would be a menu the
      // reader has to guess at. The route prefix differs from its siblings on purpose: the two
      // rows above are the pre-existing catalog screens, and whether they move under `/system`
      // is a decision this slice deliberately does not take.
      {
        en: 'System Users',
        ar: 'مستخدمو النظام',
        route: '/system/users',
        icon: 'users',
        permission: 'user.view',
      },
      // «المستخدمين النشطين» — who has the system open now and is working, and each person's
      // time on it. Beside the accounts it describes, behind its own key: knowing an account
      // exists is not knowing when its holder sat down and for how long.
      {
        en: 'Active Users',
        ar: 'المستخدمون النشطون',
        route: '/system/active-users',
        icon: 'monitor',
        permission: 'activeUser.view',
      },
      // SA-3. Two rows, not one: an administrator may be allowed to read what a permission key
      // MEANS without being allowed to see who holds it, and each row carries the permission its
      // screen already enforces so the menu never offers a page that then refuses.
      {
        en: 'Roles',
        ar: 'الأدوار',
        route: '/system/roles',
        icon: 'shield',
        permission: 'role.view',
      },
      {
        en: 'Permissions',
        ar: 'الصلاحيات',
        route: '/system/permissions',
        icon: 'key',
        permission: 'permission.view',
      },
      // Gap 2. Its own row rather than a tab on Roles: a role says what somebody MAY do, a chain
      // says who has to say yes before something happens, and the two are administered by
      // different people on different days.
      {
        en: 'Approval chains',
        ar: 'مسارات الموافقة',
        route: '/system/approvals',
        icon: 'check',
        permission: 'approval.configure',
      },
      // P8. `setting.view` is what `GET /settings/definitions` enforces and what the route guards
      // on, so the row advertises exactly the screen the caller can open. The values half of the
      // screen (`GET /settings/me`) is open to any session, which makes the definitions permission
      // the only honest key for this row.
      {
        en: 'System Settings',
        ar: 'إعدادات النظام',
        route: '/system/settings',
        icon: 'settings',
        permission: 'setting.view',
      },
      // «الرسائل التلقائية» — how the messages the system sends by itself travel: SMS (Etisalat
      // Egypt), WhatsApp or both («عايز أعمل Automation بدل واتساب يبقي SMS»). Right after the
      // settings, on the settings' own key: it is the same administrator's screen, and
      // `setting.view` is what its read enforces.
      {
        en: 'Automatic Messages',
        ar: 'الرسائل التلقائية',
        route: '/system/messaging',
        icon: 'chat',
        permission: 'setting.view',
      },
      // P10. `notificationTemplate.view` is what every read on the screen enforces — the list, the
      // one template, its versions and the preview all gate on it — so the row advertises exactly
      // what the caller can open. Editing and test-sending are separate keys, checked inside.
      {
        en: 'Notification templates',
        ar: 'قوالب الإشعارات',
        route: '/system/notification-templates',
        icon: 'bell',
        permission: 'notificationTemplate.view',
      },
      // P11. Two rows, not one: the streams are separate collections behind separate grants, and a
      // single row would advertise both to whoever held either.
      {
        en: 'Audit log',
        ar: 'سجل التدقيق',
        route: '/system/audit',
        icon: 'shield',
        permission: 'auditLog.view',
      },
      {
        en: 'Activity log',
        ar: 'سجل النشاط',
        route: '/system/activity',
        icon: 'clipboard',
        permission: 'activityLog.view',
      },
      // «البرمجيات والإصدارات» — every piece of software the system runs, its version, known
      // advisories and support window. Last in the group, behind its own key: the list is the
      // system's attack surface, and holding an audit key is not a reason to read it.
      {
        en: 'Software and versions',
        ar: 'البرمجيات والإصدارات',
        route: '/system/stack',
        icon: 'layers',
        permission: 'softwareStack.view',
      },
    ],
  },
  {
    // Compliance and Risks — the department «الالتزام والمخاطر» (docs/12-planning/
    // compliance-files-design.md §11). One page so far, «الملفات». It comes after
    // System Administration: a category's order is a whole number and none is free between
    // Administrative Affairs (29) and System Administration (30); an administrator reorders tiles
    // in the Application Categories screen.
    en: 'Compliance and Risks',
    ar: 'الالتزام والمخاطر',
    // A clipboard with its tick and a warning sign — the compliance and the risk of its name, the
    // owner's own picture. (It wore `shield`, which draws the same shield and tick as the `badge`
    // Security Administration wore beside it.)
    icon: 'compliance',
    sortOrder: 31,
    iconRevision: 1,
    apps: [
      // The row is stored on the reader's key and opened by either key (`SHARED_NAVIGATION_ROWS`):
      // the responsible person holds both through the seeded role, and a person a folder is shared
      // with is given the reader's by the module itself.
      {
        en: 'Files',
        ar: 'الملفات',
        route: '/compliance/files',
        icon: 'folder',
        permission: 'complianceFile.view',
      },
    ],
  },
  {
    // Security Administration — the department «إدارة الأمن» (docs/12-planning/
    // security-module-design.md). «بيانات الموظفين» is the head of a guard's security file, read
    // whole from HR; the rest are the department's own work — the licence it extracts, the four
    // letters the packet needs, the weapons it keeps, and the papers on the file. Only SHIPPED
    // pages appear here — which, with SEC-6, is now every screen the design names: the dashboard
    // leads the category, because it is the one somebody opens to find out whether anything needs
    // doing today. After Compliance and Risks (31) for the same reason it
    // came after Administrative Affairs: a category's order is a whole number, and an
    // administrator reorders tiles in the Application Categories screen.
    en: 'Security Administration',
    ar: 'إدارة الأمن',
    // A guard in a peaked cap inside a shield — whom the department is about, the owner's own
    // picture. (It wore `badge`, which is also the glyph of its licences row below.)
    icon: 'guard',
    sortOrder: 32,
    iconRevision: 1,
    apps: [
      {
        en: 'Dashboard & reports',
        ar: 'لوحة المتابعة والتقارير',
        route: '/security/dashboard',
        // `chart` — the only row here that is a READING of the others rather than a register of
        // its own. In `app-icon.tsx`, like every name in this block.
        icon: 'chart',
        permission: 'securityReport.view',
      },
      {
        en: 'Employee records',
        ar: 'بيانات الموظفين',
        route: '/security/employees',
        icon: 'users',
        permission: 'securityEmployee.view',
      },
      {
        en: 'Practice licences',
        ar: 'رخص مزاولة المهنة',
        route: '/security/professional-licences',
        icon: 'badge',
        permission: 'professionalLicence.view',
      },
      {
        en: 'Employee documents',
        ar: 'مستندات الموظفين',
        route: '/security/attachments',
        // `folder` and not `file`: the letters row below is a FILE the department produces, this
        // row is the folder of papers it collects. Both names are in `app-icon.tsx`.
        icon: 'folder',
        permission: 'employeeDocument.view',
      },
      {
        en: 'Relatives form',
        ar: 'نموذج الأقارب',
        route: '/security/licence-relatives',
        // `clipboard` and not `file`: it is a form somebody fills, beside the letters the
        // department produces. Both names are in `app-icon.tsx`.
        icon: 'clipboard',
        permission: 'licenceRelatives.view',
      },
      {
        en: 'Licence letters',
        ar: 'أوراق الترخيص',
        route: '/security/licence-letters',
        icon: 'file',
        permission: 'securityLicenceLetter.view',
      },
      {
        en: 'Weapon licences',
        ar: 'رخص السلاح',
        route: '/security/weapon-licenses',
        icon: 'shield',
        permission: 'weaponLicense.view',
      },
      {
        en: 'Weapon custody',
        ar: 'عهدة السلاح',
        route: '/security/weapons',
        // `warehouse` and not `shield`: the row above is the PAPER that licenses a man, this one
        // is the company's stock of weapons and where each one is. Two shields side by side would
        // read as one thing split in half.
        icon: 'warehouse',
        permission: 'weapon.view',
      },
      {
        en: 'Visitor log',
        ar: 'حركة الزوار',
        route: '/security/visitors',
        icon: 'users',
        permission: 'visitorVisit.view',
      },
      {
        en: 'Security incidents',
        ar: 'المواقف الأمنية',
        route: '/security/incidents',
        // `alert` — the one row in this category that somebody is meant to act on.
        icon: 'alert',
        permission: 'securityIncident.view',
      },
      {
        en: 'Equipment log',
        ar: 'حركة الأجهزة',
        route: '/security/equipment',
        // `box` — what goes through the gate in somebody's hands, as against the `badge` and the
        // `shield` above, which are the papers the department keeps.
        icon: 'box',
        permission: 'equipmentMovement.view',
      },
    ],
  },
  {
    // Marketing and Contracts — the department «إدارة التسويق والتعاقدات» (docs/12-planning/
    // marketing-module-design.md §10): whom the company contracts with, and the lists its contracts
    // and prices are written from. Last, after Security Administration (32), for the reason given
    // there. A client's own page and a contract's are opened from their registers and have no row.
    en: 'Marketing and Contracts',
    ar: 'إدارة التسويق والتعاقدات',
    // Two hands: the contract the department exists to make.
    icon: 'handshake',
    sortOrder: 33,
    apps: [
      {
        en: 'Clients',
        ar: 'العملاء',
        route: '/marketing/clients',
        icon: 'company',
        permission: 'marketingClient.view',
      },
      {
        en: 'Contracts',
        ar: 'العقود',
        route: '/marketing/contracts',
        icon: 'file',
        permission: 'marketingContract.view',
      },
      {
        en: 'Branch areas',
        ar: 'تعيين المناطق',
        route: '/marketing/branch-areas',
        icon: 'pin',
        permission: 'marketingCatalog.view',
      },
      {
        en: 'Reference lists',
        ar: 'البيانات المرجعية',
        route: '/marketing/setup',
        icon: 'tag',
        permission: 'marketingCatalog.view',
      },
    ],
  },
];

const ensureCategory = async (def: CategoryDef, by: string): Promise<string> => {
  const existing = await applicationCategoryRepository.findOne({ 'name.en': def.en });
  if (existing !== null) return String(existing._id);
  const created = await applicationCategoryService.create(
    { name: { ar: def.ar, en: def.en }, icon: def.icon, sortOrder: def.sortOrder },
    by,
  );
  // Born wearing the catalog icon, so born at its revision: otherwise an icon an administrator
  // picks before the next boot would be taken for a tile that never got the change.
  if (def.iconRevision !== undefined) {
    await applicationCategoryRepository.updateById(
      String(created._id),
      { iconRevision: def.iconRevision },
      { by, version: created.__v },
    );
  }
  return String(created._id);
};

/**
 * Category-icon backfill: categories created before icons were seeded carry `icon: null`, which
 * the sidebar can only render as the generic fallback tile. It fills ONLY null icons — an icon an
 * admin chose is not touched here. (`correctCategoryIcon`, next, is the one bounded exception.)
 */
const backfillCategoryIcon = async (def: CategoryDef, by: string): Promise<void> => {
  const existing = await applicationCategoryRepository.findOne({ 'name.en': def.en });
  if (existing === null || existing.icon !== null) return;
  await applicationCategoryService.update(
    String(existing._id),
    { icon: def.icon, version: existing.__v },
    by,
  );
};

/**
 * The stored tile a catalog module is: by its English name, which is how the seed keys it — or,
 * when an administrator renamed it, by where its pages live today: the group holding MORE than half
 * of the module's stored pages, so a page or two moved into a group of an administrator's own
 * never hands that group the module's icon. A tile found that way is used only if it is not another
 * catalog module's own. No clear holder, no correction.
 */
const findCatalogCategory = async (def: CategoryDef): Promise<ApplicationCategoryDoc | null> => {
  const byName = await applicationCategoryRepository.findOne({ 'name.en': def.en });
  if (byName !== null) return byName;
  const held = new Map<string, number>();
  let stored = 0;
  for (const app of def.apps) {
    const row = await applicationRepository.findOne({ route: app.route });
    if (row === null) continue;
    stored += 1;
    const id = String(row.categoryId);
    held.set(id, (held.get(id) ?? 0) + 1);
  }
  const [holderId] = [...held.entries()].find(([, count]) => count * 2 > stored) ?? [];
  if (holderId === undefined) return null;
  const holder = await applicationCategoryRepository.findById(holderId);
  if (holder === null) return null;
  const another = NAVIGATION_CATALOG.some((c) => c !== def && c.en === holder.name.en);
  return another ? null : holder;
};

/**
 * Give a module tile the catalog's icon — once per `iconRevision`, whatever it held.
 *
 * The icon goes through the service, so the change lands in the audit log (with no request actor:
 * it is the boot, not a person). The revision is then recorded on the tile — internal bookkeeping,
 * written straight to the repository, which stamps updatedBy and bumps the version like any write —
 * so the next boot leaves it, and whatever an administrator picks after it, alone.
 */
export const correctCategoryIcon = async (def: CategoryDef, by: string): Promise<void> => {
  if (def.iconRevision === undefined) return;
  const existing = await findCatalogCategory(def);
  if (existing === null || (existing.iconRevision ?? 0) >= def.iconRevision) return;
  const current =
    existing.icon === def.icon
      ? existing
      : await applicationCategoryService.update(
          String(existing._id),
          { icon: def.icon, version: existing.__v },
          by,
        );
  await applicationCategoryRepository.updateById(
    String(current._id),
    { iconRevision: def.iconRevision },
    { by, version: current.__v },
  );
};

/**
 * Make the rows a catalog entry retired INACTIVE on a live installation — once per revision.
 *
 * Through the service, so each lands in the audit log like any edit (the boot, not a person). A row
 * already inactive is left as it is; a route this installation never had is skipped. The revision is
 * then recorded on the module tile, so the next boot leaves alone a row an administrator switched
 * back on — the same bargain `correctCategoryIcon` strikes for icons.
 */
export const retireApplications = async (def: CategoryDef, by: string): Promise<void> => {
  const latest = Math.max(0, ...(def.retired ?? []).map((entry) => entry.revision));
  if (latest === 0) return;
  const category = await findCatalogCategory(def);
  if (category === null) return;
  const done = category.retiredRevision ?? 0;
  if (done >= latest) return;
  for (const entry of def.retired ?? []) {
    if (entry.revision <= done) continue;
    for (const route of entry.routes) {
      const row = await applicationRepository.findOne({ route });
      if (row === null || row.status !== 'active') continue;
      await applicationService.update(
        String(row._id),
        { status: 'inactive', version: row.__v },
        by,
      );
    }
  }
  const current = await applicationCategoryRepository.getById(String(category._id));
  await applicationCategoryRepository.updateById(
    String(current._id),
    { retiredRevision: latest },
    { by, version: current.__v },
  );
};

const ensureApplication = async (
  def: AppDef,
  categoryId: string,
  sortOrder: number,
  by: string,
): Promise<string> => {
  const existing = await applicationRepository.findOne({ route: def.route });
  if (existing !== null) return String(existing._id);
  const created = await applicationService.create(
    {
      name: { ar: def.ar, en: def.en },
      icon: def.icon,
      route: def.route,
      categoryId,
      sortOrder,
      permissionKey: def.permission,
    },
    by,
  );
  return String(created._id);
};

/**
 * Permission-key backfill for applications catalogued before the field existed.
 *
 * Navigation IS the set of applications whose `permissionKey` the caller holds, so a null key now
 * means the row is invisible to everybody. On an existing install every catalogued row would stay
 * null and the whole sidebar would vanish; this fills in ONLY the null ones, from this catalog,
 * matched by route — which is what carries such a deployment across the change.
 *
 * It follows the same additive contract as the icon backfill above: a row whose key an administrator
 * already set (any non-null value) is never overwritten, and a route this catalog does not know is
 * left entirely alone. A row outside this catalog and still null stays invisible until somebody
 * gives it a key, which is the fail-closed half of the same rule.
 */
/**
 * Correct a row's icon — and ONLY while it still wears the one this seed used to ship.
 *
 * Unlike the permission backfill below, the field being corrected is not empty: it holds a value
 * somebody may have chosen. Comparing against `previousIcon` is what keeps this a correction
 * rather than an overwrite, so an admin who picked a different glyph in the Applications catalog
 * keeps it, and an installation still carrying the old default gets the fix on the next boot.
 */
const backfillApplicationIcon = async (def: AppDef, by: string): Promise<void> => {
  if (def.previousIcon === undefined) return;
  const existing = await applicationRepository.findOne({ route: def.route });
  if (existing === null || existing.icon !== def.previousIcon) return;
  await applicationService.update(
    String(existing._id),
    { icon: def.icon, version: existing.__v },
    by,
  );
};

/**
 * Correct a row's permission — ONLY while it still holds the key this seed used to ship. The icon
 * correction's rule, for the key: an administrator who chose another key keeps it.
 */
const correctApplicationPermission = async (def: AppDef, by: string): Promise<void> => {
  if (def.previousPermission === undefined) return;
  const existing = await applicationRepository.findOne({ route: def.route });
  if (existing === null || existing.permissionKey !== def.previousPermission) return;
  await applicationService.update(
    String(existing._id),
    { permissionKey: def.permission, version: existing.__v },
    by,
  );
};

/**
 * Rename a row — ONLY in a language where it still carries the name this seed used to ship
 * (`previousName`). The icon correction's rule, for the label: an administrator's own name, in
 * either language, is left alone.
 */
const correctApplicationName = async (def: AppDef, by: string): Promise<void> => {
  if (def.previousName === undefined) return;
  const existing = await applicationRepository.findOne({ route: def.route });
  if (existing === null) return;
  const name = {
    ar: existing.name.ar === def.previousName.ar ? def.ar : existing.name.ar,
    en: existing.name.en === def.previousName.en ? def.en : existing.name.en,
  };
  if (name.ar === existing.name.ar && name.en === existing.name.en) return;
  await applicationService.update(String(existing._id), { name, version: existing.__v }, by);
};

const backfillApplicationPermission = async (def: AppDef, by: string): Promise<void> => {
  const existing = await applicationRepository.findOne({ route: def.route });
  if (existing === null || (existing.permissionKey ?? null) !== null) return;
  await applicationService.update(
    String(existing._id),
    { permissionKey: def.permission, version: existing.__v },
    by,
  );
};

/**
 * Seed the default navigation catalog.
 *
 * It no longer grants anything to anybody: navigation is the set of applications whose
 * `permissionKey` the caller holds, so the System Administrator — who holds the whole registry —
 * sees the catalog by being the System Administrator. The per-user grants this used to write are
 * read by nothing now, and writing rows on every seed that nothing reads is how a retired mechanism
 * gets mistaken for a live one.
 */
export const seedBootstrapNavigation = async (adminId: string): Promise<void> => {
  for (const category of NAVIGATION_CATALOG) {
    const categoryId = await ensureCategory(category, adminId);
    let sortOrder = 0;
    for (const app of category.apps) {
      await ensureApplication(app, categoryId, sortOrder, adminId);
      sortOrder += 10;
    }
  }
};

/**
 * Boot-time catalog sync (runs on EVERY api start): existing installs must receive catalog
 * entries added by newer releases — the dev seed above only runs on fresh installs, which is
 * how `/leave` never appeared on databases seeded before the Leave module existed.
 *
 * ADDITIVE — administrator customizations are left alone, with the bounded exceptions listed last:
 * - existing applications are matched by route and left completely alone (name, icon,
 *   ordering, category, status all stay whatever the admin made them);
 * - a new application joins the category its group's existing apps live in TODAY (respecting
 *   admin re-grouping/renames); the seed category is created only when the whole group is new;
 * - a category icon is filled in while it is null (pre-icon installs); a non-null icon is
 *   otherwise left as it is, save the `iconRevision` exception below; an application's permission
 *   key follows the null rule (filled only while null, which is what teaches pre-field installs
 *   their keys);
 * - the three corrections, `previousIcon`, `previousPermission` and `previousName`, rewrite a row's
 *   value only while it still equals what this seed used to ship — an administrator's own choice is
 *   never touched;
 * - the one exception, deliberate and once: a module tile below its catalog `iconRevision` takes
 *   the catalog icon whatever it holds (the owner asked for those icons), and records the
 *   revision, after which its icon is the administrator's again;
 * - a new application lands BETWEEN the neighbours it sits between in the catalog, at half the
 *   gap in their STORED ordering. A counter derived from position in this array would hand an
 *   inserted row a number an existing sibling already owns (nothing renumbers the old rows), and
 *   ties sort arbitrarily — so a row added mid-list would land somewhere unpredictable.
 *   Renumbering the siblings instead would be the other way to make room, and it would overwrite
 *   an ordering the administrator may have set by hand.
 */
export const syncNavigationCatalog = async (): Promise<void> => {
  const adminIds = await rbacService.userIdsWithSystemRole('super-admin');
  const actor = adminIds[0];
  if (actor === undefined) return; // pre-seed boot (no admin yet) — the dev seed covers it
  for (const category of NAVIGATION_CATALOG) {
    await backfillCategoryIcon(category, actor);
    await correctCategoryIcon(category, actor);
    await retireApplications(category, actor);
    for (const app of category.apps) {
      await backfillApplicationPermission(app, actor);
      await backfillApplicationIcon(app, actor);
      await correctApplicationPermission(app, actor);
      await correctApplicationName(app, actor);
    }
    // Resolve the whole group up front: where a new row belongs depends on the stored order of
    // the next EXISTING neighbour, which a forward-only walk cannot see yet.
    const rows = await Promise.all(
      category.apps.map(async (app) => ({
        app,
        existing: await applicationRepository.findOne({ route: app.route }),
      })),
    );

    let categoryId: string | null = null;
    // The order of the row we last placed or passed — the lower bound for the next new one.
    // Starting at -10 makes a wholly-new group come out 0, 10, 20 … exactly as it always has.
    let low = -10;
    for (const [index, row] of rows.entries()) {
      if (row.existing !== null) {
        categoryId ??= String(row.existing.categoryId);
        low = Number(row.existing.sortOrder);
        continue;
      }
      const next = rows.slice(index + 1).find((r) => r.existing !== null);
      const high =
        next === null || next === undefined ? low + 20 : Number(next.existing?.sortOrder);
      const sortOrder = (low + high) / 2;

      categoryId ??= await ensureCategory(category, actor);
      await applicationService.create(
        {
          name: { ar: row.app.ar, en: row.app.en },
          icon: row.app.icon,
          route: row.app.route,
          categoryId,
          sortOrder,
          permissionKey: row.app.permission,
        },
        actor,
      );
      // No grant is written: whoever holds the new application's permission already has it.
      low = sortOrder;
    }
  }
};
