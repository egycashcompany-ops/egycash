// IT module manifest (frozen design docs/12-planning/it-module-design.md v1.2, slices IT-1…IT-5).
// Delivered incrementally exactly as HR and Fleet were: IT-1 registered the catalogs, vendors and
// the asset register; IT-2 added the custody lifecycle, its append-only history and the HR-exit
// subscription; IT-3 adds the help desk — priorities carrying their SLA targets, tickets, the one
// stream that is both history and conversation, and the SLA + auto-close sweeps; IT-4 adds
// maintenance — preventive plans, work orders and the spare-parts ledger (ADR-024); IT-5 adds the
// software register — products, installations, licences and the expiry sweep (ADR-025). IT-6 adds
// dashboards — extending THIS manifest, never adding a second one. FR-19 adds the mobile lines —
// the company's SIM lines on their three networks, handed to an employee on the F-14 paper or to a
// car. FR-20 adds the consumables — each branch's store of inks, cables, adapters, mice and the
// like, issued to an employee on a memo of its own series. Both rode the asset grants at first;
// since 2026-11-17 each has its own key and its own page («فى الصلاحيات مش لاقى حاجة لـ
// /consumables ولا /mobile-lines»). FR-21 adds the vehicle device checks («فحص أجهزة السيارة») —
// a phone form and IT's dashboard over its reports, three grants and their own page, reading
// Fleet's car list through the one boundary file (it-vehicle-checks-design.md §5). FR-23 adds the
// employee tasks («مهمات الموظفين») — a manager gives work to the people under them and confirms it,
// each assignee on their own step (it-employee-tasks-design.md); IT staff, whoever gives tasks and
// whoever is on an open one hold the view key through a role the module keeps (§15 there).
import {
  declarePermissions,
  EmployeeActionAppliedPayloadV1,
  HrEmployeeEvents,
  ItSettingKeys,
  PlatformEvents,
  type PageDef,
  type PermissionDef,
} from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildItCatalogRouter } from './catalog-items';
import { buildItLocationsRouter } from './locations';
import { buildItVendorsRouter } from './vendors';
import {
  buildItAssetsRouter,
  buildItAssignmentsRouter,
  buildItCustodyReceiptsRouter,
  custodyReceiptFileAuthorizer,
  itAssetCustodyService,
} from './assets';
import {
  buildItMaintenanceOrdersRouter,
  buildItMaintenancePlansRouter,
  preventiveMaintenanceSweep,
} from './maintenance';
import { buildItSparePartsRouter } from './spare-parts';
import { buildItSoftwareInstallationsRouter, buildItSoftwareProductsRouter } from './software';
import { buildItLicensesRouter } from './licenses';
import {
  buildItMobileLineAssignmentsRouter,
  buildItMobileLineReceiptsRouter,
  buildItMobileLinesRouter,
  itMobileLineCustodyService,
  mobileLineReceiptFileAuthorizer,
} from './mobile-lines';
import {
  buildItConsumableMemosRouter,
  buildItConsumableMovementsRouter,
  buildItConsumablesRouter,
  consumableMemoFileAuthorizer,
} from './consumables';
import { buildItPeopleRouter, buildItTechniciansRouter } from './people';
import { buildItDashboardRouter } from './dashboard';
import { buildItVehicleChecksRouter, vehicleCheckFileAuthorizer } from './vehicle-checks';
import {
  buildFingerprintRegistrationRouter,
  buildItFingerprintFleetRouter,
  itFingerprintFleetService,
  itFpLeaversService,
} from './fingerprint-fleet';
import {
  buildItEmployeeTasksRouter,
  employeeTaskFileAuthorizer,
  seedItEmployeeTasks,
  syncEmployeeTaskGrants,
} from './employee-tasks';
import { expirySweep } from './shared/expiry-sweeps';
import { registerItCompanyFigures } from './company-figures';
import { registerItSettings } from './it.settings';
import {
  buildItTicketPrioritiesRouter,
  buildItTicketsRouter,
  itFileEntityAuthorizers,
  slaBreachSweep,
  ticketAutoCloseSweep,
} from './tickets';

// Declared at module load, before boot resolves any value (the Fleet precedent).
registerItSettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerItCompanyFigures();

const assetPermissions = declarePermissions(
  'it',
  'itAsset',
  { en: 'IT assets', ar: 'أصول تقنية المعلومات' },
  // No `print` grant by design (§7): a label shows nothing `view` cannot. `export` arrives with
  // IT-6, where the operation it gates exists — a grant is declared WITH its operation, never
  // ahead of it. The devices, their custody and its papers — and nothing else: the mobile lines
  // and the consumables rode these grants until 2026-11-17 and have their own now (below), so a
  // role can be given either screen without the assets, or the assets without either.
  ['view', 'create', 'edit', 'delete'],
  [
    // IT-2 custody (§7). ONE grant for assign + return + transfer: they are a single operational
    // surface — whoever hands an asset out is who takes it back — and the roster precedent says
    // one surface, one grant.
    {
      action: 'assign',
      name: { en: 'Assign, return and transfer IT assets', ar: 'تسليم واسترجاع ونقل الأصول' },
    },
    // Disposal is its OWN grant: writing an asset off is a different decision from moving it
    // between hands, it is terminal, and it is the one custody act that cannot be undone.
    {
      action: 'dispose',
      name: { en: 'Dispose of IT assets', ar: 'استبعاد الأصول' },
    },
    // The holder's national ID on the custody acknowledgment («بطاقة رقم قومي», FR-18). Its OWN
    // grant (Security Architecture §3: a national ID is shown in full only behind a sensitive-data
    // grant): a receipt is read and reprinted on `view`, and reading the register must not be
    // reading everyone's national ID. Without it the paper leaves the line for the pen.
    {
      action: 'viewNationalId',
      name: {
        en: "View the holder's national ID on custody receipts",
        ar: 'عرض الرقم القومي للمستلم في إقرار الاستلام',
      },
    },
  ],
  'it.assets',
);

// FR-19 — the mobile lines, on grants of their own since 2026-11-17: «فى الصلاحيات مش لاقى حاجة لـ
// /consumables ولا /mobile-lines !! فى الـ IT ظبط صلاحيات الشاشات عشان أقدر أتحكم فيها». Until then
// they rode `itAsset.*`, so the role matrix had no row for the screen and nobody could be given it
// without the assets. Each action is exactly what the same route authorized under the asset key:
// `view` reads the register, a line, its history, its intervals and its papers read back and
// printed again; `create` registers a line; `edit` edits it (its branch included), suspends and
// reactivates it.
const mobileLinePermissions = declarePermissions(
  'it',
  'itMobileLine',
  { en: 'Mobile lines', ar: 'خطوط المحمول' },
  ['view', 'create', 'edit'],
  [
    // ONE grant for hand over + take back + the paper (printing it first, filing and withdrawing
    // its signed copy): one operational surface — whoever hands a line out is who takes it back —
    // the `itAsset.assign` argument, for the lines.
    {
      action: 'assign',
      name: { en: 'Hand over and take back mobile lines', ar: 'تسليم واسترجاع خطوط المحمول' },
    },
    // The holder's national ID on the line acknowledgment (F-14). Its OWN grant, as the device
    // receipt's is (Security Architecture §3): the paper is read and reprinted on `view`, and
    // reading the lines must not be reading everyone's national ID. Without it the paper leaves
    // the line for the pen. The device receipt keeps `itAsset.viewNationalId`.
    {
      action: 'viewNationalId',
      name: {
        en: "View the holder's national ID on line receipts",
        ar: 'عرض الرقم القومي للمستلم في إقرار استلام الخط',
      },
    },
  ],
  'it.mobile-lines',
);

// FR-20 — the consumables, on grants of their own since the same day and for the same reason.
// `view` reads each store, an item, the ledger (an item's, the movements page's, an asset's
// «installed» card, an employee's history) and the memos read back and printed again; `create`
// adds an item to a store; `edit` edits or retires it, receives stock and scraps it — the stock
// movements that are the store's own, not a person's.
const consumablePermissions = declarePermissions(
  'it',
  'itConsumable',
  { en: 'IT consumables', ar: 'المستهلكات' },
  ['view', 'create', 'edit'],
  [
    // ONE grant for issue (with its memo) + take back + filing or withdrawing the memo's signed
    // copy + transfer to another branch's store: everything that moves stock to or from somebody
    // else, the one custody surface — the `itAsset.assign` argument, for the stores.
    {
      action: 'assign',
      name: {
        en: 'Issue, take back and transfer consumables',
        ar: 'صرف واسترجاع وتحويل المستهلكات',
      },
    },
  ],
  'it.consumables',
);

const catalogPermissions = declarePermissions(
  'it',
  'itCatalog',
  { en: 'IT catalogs', ar: 'قوائم تقنية المعلومات' },
  [],
  [
    // One grant for both kinds (asset + ticket categories) — the fleetCatalog.manage precedent.
    { action: 'manage', name: { en: 'Manage IT catalogs', ar: 'إدارة قوائم تقنية المعلومات' } },
  ],
  'it.catalogs',
);

const vendorPermissions = declarePermissions(
  'it',
  'itVendor',
  { en: 'IT vendors', ar: 'موردو تقنية المعلومات' },
  ['view'],
  [{ action: 'manage', name: { en: 'Manage IT vendors', ar: 'إدارة موردي تقنية المعلومات' } }],
  'it.vendors',
);

const ticketPermissions = declarePermissions(
  'it',
  'itTicket',
  { en: 'IT tickets', ar: 'تذاكر الدعم الفني' },
  // `view` is SCOPED — `own` is what makes FR-8 ("a requester always sees their own tickets") a
  // scope rather than special-case code. `edit` means WORK the ticket: its fields, its status, its
  // internal notes.
  ['view', 'create', 'edit'],
  [
    {
      // Dispatch is its own authority: deciding who does the work differs from doing it.
      action: 'assign',
      name: { en: 'Assign IT tickets', ar: 'إسناد تذاكر الدعم' },
    },
    {
      // Close + reopen + cancel — one grant for both directions (§7's both-directions precedent).
      // A requester cancelling their OWN open ticket needs none of this (FR-14).
      action: 'close',
      name: { en: 'Close, reopen and cancel IT tickets', ar: 'إغلاق وإعادة فتح وإلغاء التذاكر' },
    },
  ],
  'it.help-desk',
);

const slaPolicyPermissions = declarePermissions(
  'it',
  'itSlaPolicy',
  { en: 'IT SLA policy', ar: 'سياسة زمن الاستجابة' },
  [],
  [
    {
      // Behaviour-carrying settings get their own grant (the `fleetMaintenanceRule.manage`
      // precedent): the priority IS the SLA policy, so editing it changes what the help desk
      // promises.
      action: 'manage',
      name: { en: 'Manage priorities and SLA targets', ar: 'إدارة الأولويات وأزمنة الاستجابة' },
    },
  ],
  'it.help-desk-settings',
);

const maintenancePermissions = declarePermissions(
  'it',
  'itMaintenance',
  { en: 'IT maintenance', ar: 'صيانة تقنية المعلومات' },
  // No `delete`: an order is a business record. It ends by completing or by cancelling, and both
  // are below. `edit` covers the planning fields AND starting the work — scheduling a repair and
  // beginning it are one operational surface (the `itAsset.assign` argument).
  ['view', 'create', 'edit'],
  [
    {
      // Complete + cancel — one grant for both ways an order ends (the `itTicket.close`
      // both-directions precedent). Completing is what consumes stock and releases the asset;
      // cancelling is the same decision reached the other way.
      action: 'complete',
      name: { en: 'Complete and cancel maintenance orders', ar: 'إنهاء وإلغاء أوامر الصيانة' },
    },
  ],
  'it.maintenance',
);

const maintenancePlanPermissions = declarePermissions(
  'it',
  'itMaintenancePlan',
  { en: 'IT maintenance plans', ar: 'خطط الصيانة الوقائية' },
  [],
  [
    {
      // Behaviour-carrying data gets its own grant (the `itSlaPolicy.manage` precedent): a plan
      // GENERATES work orders, so editing one changes what the module does on its own.
      action: 'manage',
      name: { en: 'Manage preventive maintenance plans', ar: 'إدارة خطط الصيانة الوقائية' },
    },
  ],
  'it.maintenance',
);

const sparePartPermissions = declarePermissions(
  'it',
  'itSparePart',
  { en: 'IT spare parts', ar: 'قطع غيار تقنية المعلومات' },
  ['view'],
  [
    {
      // Catalog AND receipts (§7). Consumption is deliberately NOT here: stock leaves the store
      // only through an order's completion, under `itMaintenance.complete` (FR-9).
      action: 'manage',
      name: { en: 'Manage spare parts and receipts', ar: 'إدارة قطع الغيار والتوريدات' },
    },
  ],
  'it.spare-parts',
);

const softwarePermissions = declarePermissions(
  'it',
  'itSoftware',
  { en: 'IT software', ar: 'برمجيات تقنية المعلومات' },
  ['view'],
  [
    {
      // ONE grant for products AND installations (§7). They are a single operational surface —
      // whoever curates the catalogue is who records what runs where — and it deliberately does
      // NOT widen asset access: the service loads the asset through this grant's own scope.
      action: 'manage',
      name: { en: 'Manage software products and installations', ar: 'إدارة البرمجيات والتنصيبات' },
    },
  ],
  'it.software',
);

const licensePermissions = declarePermissions(
  'it',
  'itLicense',
  { en: 'IT licences', ar: 'تراخيص البرمجيات' },
  // `view` returns the licence KEY in plain text — §13-Q5's adopted decision. The grant IS the
  // boundary, which is why no reveal endpoint exists to be gated separately.
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Manage software licences', ar: 'إدارة تراخيص البرمجيات' },
    },
  ],
  'it.licences',
);

// FR-21 — the vehicle device checks. `create` is the phone form («فحص أجهزة السيارة»): it lists the
// active cars, files a report and adds photos to one's own report within 24 hours. `view` and
// `delete` arrived WITH the dashboard that uses them (2026-11-10, «الـ Dashboard مش هتكون عند
// الحركة .. هتبقي عند الـ IT»): `view` reads every report under the reader's scope — the figures,
// the list, one report and its photos — and `delete` soft-deletes a wrong one. Three separate
// powers: a reporter files and never reads back, and reading is not removing. The label is plural
// because the resource covers every car's checks; the form, which checks one car, is not.
const vehicleCheckPermissions = declarePermissions(
  'it',
  'itVehicleCheck',
  { en: 'Vehicle device checks', ar: 'فحص أجهزة السيارات' },
  ['create', 'view', 'delete'],
  [],
  'it.vehicle-checks',
);

// Fingerprint machines (2026-11-29, «dashboard on ECMS that includes every fingerprint device on every
// branch server … put this dashboard on IT module»). Five powers, because they are five decisions:
// reading the dashboard; syncing a machine; changing who is on it or an admin of it; moving a person's
// fingerprints to another branch (biometric data leaves one branch for another — its own grant); and
// `agent`, held ONLY by the branch servers' link accounts, which report the machines and take the
// commands. A person never needs `agent`, and a link account needs nothing else here.
const fingerprintPermissions = declarePermissions(
  'it',
  'itFingerprint',
  { en: 'Fingerprint machines', ar: 'شبكة أجهزة البصمة' },
  ['view'],
  [
    { action: 'operate', name: { en: 'Sync fingerprint machines', ar: 'مزامنة أجهزة البصمة' } },
    {
      action: 'manage',
      name: {
        en: 'Manage admins and people on fingerprint machines',
        ar: 'إدارة المسؤولين والأشخاص على أجهزة البصمة',
      },
    },
    {
      action: 'transfer',
      name: { en: 'Copy fingerprints to another branch', ar: 'نقل البصمات إلى فرع آخر' },
    },
    {
      action: 'agent',
      name: {
        en: 'Branch server link (report machines, take commands)',
        ar: 'ربط خادم الفرع (إرسال الأجهزة واستلام الأوامر)',
      },
      // The branch servers' link accounts only: the Super Admin role is never given it.
      serviceAccountOnly: true,
    },
  ],
  'it.fingerprint-machines',
);

// FR-23 — the employee tasks («مهمات الموظفين»). `view` opens the tasks one created or is assigned,
// at any scope — the people with a use for the page hold it at `own` (design §15) — and above `own`
// also every task with an assignee in that scope; it reports one's own step and comments as a
// participant. `assign` gives tasks to the employees it covers and manages them — the creator's,
// and a stand-in's at the creator's level or wider (design §5). Two decisions, two keys: reading
// the work is not handing it out. No role is seeded with `assign`.
const employeeTaskPermissions = declarePermissions(
  'it',
  'itEmployeeTask',
  { en: 'Employee tasks', ar: 'مهمات الموظفين' },
  ['view'],
  [
    {
      action: 'assign',
      name: { en: 'Assign tasks to employees', ar: 'إسناد المهام إلى الموظفين' },
    },
  ],
  'it.employee-tasks',
);

export const itPermissions: PermissionDef[] = [
  ...assetPermissions,
  ...mobileLinePermissions,
  ...consumablePermissions,
  ...catalogPermissions,
  ...vendorPermissions,
  ...ticketPermissions,
  ...slaPolicyPermissions,
  ...maintenancePermissions,
  ...maintenancePlanPermissions,
  ...sparePartPermissions,
  ...softwarePermissions,
  ...licensePermissions,
  ...vehicleCheckPermissions,
  ...fingerprintPermissions,
  ...employeeTaskPermissions,
];

/**
 * The administration surfaces this module owns — the middle layer of the role matrix.
 * Organizational only: nothing authorizes on a page, and declaring one grants nobody anything.
 * Declared here rather than derived from the navigation catalogue, which is runtime data an
 * administrator can edit.
 */
export const itPages: PageDef[] = [
  {
    id: 'it.assets',
    moduleId: 'it',
    name: { en: 'Assets', ar: 'الأصول' },
    route: '/it/assets',
    sortOrder: 10,
  },
  {
    // FR-19 and FR-20, right after the assets and in the rail's order — the lines, then the
    // consumables under them. Pages of their own since 2026-11-17, when the screens got their own
    // keys; before that their rows hid inside «الأصول».
    id: 'it.mobile-lines',
    moduleId: 'it',
    name: { en: 'Mobile lines', ar: 'خطوط المحمول' },
    route: '/it/mobile-lines',
    sortOrder: 13,
  },
  {
    id: 'it.consumables',
    moduleId: 'it',
    name: { en: 'Consumables', ar: 'المستهلكات' },
    route: '/it/consumables',
    sortOrder: 16,
  },
  {
    id: 'it.help-desk',
    moduleId: 'it',
    name: { en: 'Help desk', ar: 'الدعم الفني' },
    route: '/it/tickets',
    sortOrder: 20,
  },
  {
    id: 'it.help-desk-settings',
    moduleId: 'it',
    name: { en: 'Help desk settings', ar: 'إعدادات الدعم الفني' },
    route: '/it/helpdesk-settings',
    sortOrder: 30,
  },
  {
    id: 'it.maintenance',
    moduleId: 'it',
    name: { en: 'Maintenance', ar: 'الصيانة' },
    route: '/it/maintenance',
    sortOrder: 40,
  },
  {
    id: 'it.spare-parts',
    moduleId: 'it',
    name: { en: 'Spare parts', ar: 'قطع الغيار' },
    route: '/it/spare-parts',
    sortOrder: 50,
  },
  {
    id: 'it.software',
    moduleId: 'it',
    name: { en: 'Software', ar: 'البرمجيات' },
    route: '/it/software',
    sortOrder: 60,
  },
  {
    id: 'it.licences',
    moduleId: 'it',
    name: { en: 'Licences', ar: 'التراخيص' },
    route: '/it/licenses',
    sortOrder: 70,
  },
  {
    id: 'it.vendors',
    moduleId: 'it',
    name: { en: 'Vendors', ar: 'الموردون' },
    route: '/it/vendors',
    sortOrder: 80,
  },
  {
    id: 'it.catalogs',
    moduleId: 'it',
    name: { en: 'IT catalogs', ar: 'قوائم تقنية المعلومات' },
    route: '/it/catalogs',
    sortOrder: 90,
  },
  {
    // FR-21, last in the IT rail. Its route is the dashboard now (2026-11-10), the surface the three
    // keys administer — the reports, read and deleted there; the phone form it files them from is
    // `/it/vehicle-checks/new`, one of its actions.
    id: 'it.vehicle-checks',
    moduleId: 'it',
    name: { en: 'Vehicle device checks', ar: 'فحص أجهزة السيارات' },
    route: '/it/vehicle-checks',
    sortOrder: 100,
  },
  {
    // Every branch's fingerprint machines, as their branch servers report them.
    id: 'it.fingerprint-machines',
    moduleId: 'it',
    name: { en: 'Fingerprint machines', ar: 'شبكة أجهزة البصمة' },
    route: '/it/fingerprint-machines',
    sortOrder: 110,
  },
  {
    // FR-23, after the fingerprint machines.
    id: 'it.employee-tasks',
    moduleId: 'it',
    name: { en: 'Employee tasks', ar: 'مهمات الموظفين' },
    route: '/it/employee-tasks',
    sortOrder: 120,
  },
];

export const itModule: ModuleManifest = {
  id: 'it',
  name: { en: 'IT', ar: 'تقنية المعلومات' },
  version: '0.1.0',
  requiresPlatform: '^2.1',
  permissions: itPermissions,
  pages: itPages,
  routes: [
    { prefix: '/it/assets', router: buildItAssetsRouter() },
    { prefix: '/it/assignments', router: buildItAssignmentsRouter() },
    // FR-18 — the paper an employee signs for what they are handed (إيصال استلام).
    { prefix: '/it/custody-receipts', router: buildItCustodyReceiptsRouter() },
    // FR-19 — «عايز أعملهم صفحة لإدارتهم وتسليمهم»: the lines, who has had them, and the paper an
    // employee signs for one.
    { prefix: '/it/mobile-lines', router: buildItMobileLinesRouter() },
    { prefix: '/it/mobile-line-assignments', router: buildItMobileLineAssignmentsRouter() },
    { prefix: '/it/mobile-line-receipts', router: buildItMobileLineReceiptsRouter() },
    // FR-20 — «شاشة تانية تحت خطوط المحمول تكون للمستهلكات»: each branch's store, every movement
    // in and out of it, and the memo an employee signs for what they are issued.
    { prefix: '/it/consumables', router: buildItConsumablesRouter() },
    { prefix: '/it/consumable-movements', router: buildItConsumableMovementsRouter() },
    { prefix: '/it/consumable-memos', router: buildItConsumableMemosRouter() },
    { prefix: '/it/catalog-items', router: buildItCatalogRouter() },
    // «المواقع» — each branch's places, where a department keeps what it holds («غرفة السيرفرات»):
    // the catalogs page's fourth tab, and the place a department hand-over or issue names.
    { prefix: '/it/locations', router: buildItLocationsRouter() },
    { prefix: '/it/vendors', router: buildItVendorsRouter() },
    { prefix: '/it/tickets', router: buildItTicketsRouter() },
    { prefix: '/it/ticket-priorities', router: buildItTicketPrioritiesRouter() },
    { prefix: '/it/maintenance-orders', router: buildItMaintenanceOrdersRouter() },
    { prefix: '/it/maintenance-plans', router: buildItMaintenancePlansRouter() },
    { prefix: '/it/spare-parts', router: buildItSparePartsRouter() },
    { prefix: '/it/software-products', router: buildItSoftwareProductsRouter() },
    { prefix: '/it/software-installations', router: buildItSoftwareInstallationsRouter() },
    { prefix: '/it/licenses', router: buildItLicensesRouter() },
    // The employees IT names and the technicians it assigns — HR's facts read through the
    // platform directory under IT's own grants (people.service.ts). Read-only, no collection.
    { prefix: '/it/people', router: buildItPeopleRouter() },
    { prefix: '/it/technicians', router: buildItTechniciansRouter() },
    // §11 — the `/it` home: «Dashboard … يظهر إجمالى الأصول وإيه فى المخزن وإيه متسلم بس أقدر
    // أفلتر بـالفئة». Derived reads over the collections above, on the assets' read grant.
    { prefix: '/it/dashboard', router: buildItDashboardRouter() },
    // FR-21 — «فحص أجهزة السيارة»: the phone form's car list, filing a report and its photos; and
    // IT's dashboard over the reports — the figures, the list, one report, its photos, a delete.
    { prefix: '/it/vehicle-checks', router: buildItVehicleChecksRouter() },
    // Fingerprint machines — the branch servers' reports and the dashboard over them.
    { prefix: '/it/fingerprint-fleet', router: buildItFingerprintFleetRouter() },
    // HR's registration page over the same machines. Mounted here because this module owns them and
    // already depends on HR; the page, its key and its role are declared by HR.
    { prefix: '/it/fingerprint-registration', router: buildFingerprintRegistrationRouter() },
    // FR-23 — «مهمات الموظفين»: the board, a task as a post and its thread, steps, the manager's
    // acts, comments and screenshots.
    { prefix: '/it/employee-tasks', router: buildItEmployeeTasksRouter() },
  ],
  collections: [
    'it_assets',
    'it_asset_assignments',
    'it_asset_events',
    'it_custody_receipts',
    'it_mobile_lines',
    'it_mobile_line_assignments',
    'it_mobile_line_events',
    'it_mobile_line_receipts',
    'it_consumables',
    'it_consumable_movements',
    'it_consumable_memos',
    'it_vehicle_checks',
    'it_employee_tasks',
    'it_employee_task_events',
    'it_fp_servers',
    'it_fp_machines',
    'it_fp_commands',
    'it_fp_transfers',
    'it_fp_records',
    'it_catalog_items',
    'it_locations',
    'it_vendors',
    'it_sequences',
    'it_tickets',
    'it_ticket_events',
    'it_ticket_priorities',
    'it_maintenance_plans',
    'it_maintenance_orders',
    'it_spare_parts',
    'it_spare_part_movements',
    'it_software_products',
    'it_software_installations',
    'it_licenses',
    // Operational bookkeeping, not business data (ADR-025) — declared because the manifest is the
    // module's honest inventory of what it writes, whatever the rows mean.
    'it_sweep_marks',
    // The owner's one-off changes to the live data, each done once (go-live/go-live-run.model.ts).
    'it_go_live_runs',
  ],
  scheduledTasks: [
    {
      // §4.5 — stamp the clocks that have run out, exactly once each. Idempotent by construction:
      // the stamp IS the mark, so overlapping runs and replays are safe without a marks collection.
      key: 'it.slaSweep',
      description: 'Stamp SLA response/resolution breaches exactly once per phase (§4.5, FR-6)',
      cron: '*/5 * * * *',
      ownerService: 'it',
      handler: async () => {
        await slaBreachSweep();
      },
    },
    {
      // Who has the employee tasks' page (`employee-tasks/employee-task-grants.ts`), for the changes no
      // event tells: the assign key delegated, a grant whose window opens, closes or is renewed, a task
      // that closed. The same comparison the events ask for; with nothing to change it writes nothing.
      key: 'it.employeeTaskGrantsSweep',
      description:
        'Give the employee tasks’ page to IT staff, whoever gives tasks and whoever is on an open one; take it back from the rest',
      cron: '*/10 * * * *',
      ownerService: 'it',
      handler: async () => {
        await syncEmployeeTaskGrants();
      },
    },
    {
      // §4.4 — close tickets that have sat `resolved` past the window. 0 days disables it.
      key: 'it.autoCloseSweep',
      description: 'Close resolved tickets older than it.ticket.autoCloseDays (§4.4)',
      cron: '30 4 * * *',
      ownerService: 'it',
      handler: async () => {
        await ticketAutoCloseSweep();
      },
    },
    {
      // §4.6 — generate one open preventive order per plan due within the horizon. Idempotent by
      // construction: a plan gets no second order while the one it generated is unfinished, so the
      // guard IS the mark and no sweep-marks collection is needed.
      key: 'it.preventiveSweep',
      description: 'Generate preventive maintenance orders for plans due within the horizon (§4.6)',
      cron: '25 4 * * *',
      ownerService: 'it',
      handler: async () => {
        await preventiveMaintenanceSweep();
      },
    },
    {
      // §4.8 — warranties and licences in one daily pass. A pure announcer: it changes no business
      // state and writes only its own marks, so running it twice announces nothing twice
      // (ADR-025). 04:20 sits before the two 04:2x/04:3x sweeps, as the design lays them out.
      key: 'it.expirySweep',
      description:
        'Announce warranties and licences that have expired or fall inside their warn window (§4.8)',
      cron: '20 4 * * *',
      ownerService: 'it',
      handler: async () => {
        await expirySweep();
      },
    },
    {
      // Fingerprint machines: a command no branch server picked up is dropped, and a sealed person
      // (fingerprints on their way between branches) is wiped once past its 24 hours — also when no
      // branch server reports at all, which is exactly when the report-time check never runs.
      key: 'it.fingerprintExpirySweep',
      description:
        'Expire unclaimed fingerprint-machine commands and wipe transfer payloads past their TTL',
      cron: '*/10 * * * *',
      ownerService: 'it',
      handler: async () => {
        await itFingerprintFleetService.expire();
      },
    },
    {
      // The leavers check's nightly run — «a daily run (02:00) catches anything missed».
      //
      // It does NOTHING while the switch is off, which is how it ships, and nothing in any branch
      // that has not been ticked. With both on it still deletes nobody in three of its four
      // outcomes: a dry run reports and writes nothing at all, a run over the safety limit parks
      // everybody for approval, and a row that no longer qualifies is cancelled with the reason on
      // it. Only the fourth queues a removal, and that one still saves the fingerprints first.
      key: 'it.fingerprintLeaversSweep',
      description:
        'Remove leavers from the fingerprint machines automatically, when that switch is on (off by default)',
      cron: '0 2 * * *',
      ownerService: 'it',
      handler: async () => {
        const report = await itFpLeaversService.sweep();
        logger.info({ ...report }, 'fingerprint leavers sweep');
      },
    },
  ],
  // ADR-023 — IT answers the Files service's "may this caller see the owning entity?" for its
  // file-carrying types. Declaring them is what makes ticket and comment attachments — and a
  // receipt's signed copy (FR-18) — safe on EVERY path, including a direct file id and a download
  // ticket. A line's acknowledgment carries one too (FR-19), under its own entity type, and so
  // does a consumables memo (FR-20), and a vehicle check's photos (FR-21) — two of its cameras look
  // inside the car's safe.
  fileEntityAuthorizers: [
    ...itFileEntityAuthorizers,
    custodyReceiptFileAuthorizer,
    mobileLineReceiptFileAuthorizer,
    consumableMemoFileAuthorizer,
    vehicleCheckFileAuthorizer,
    // FR-23 — a task's screenshots: read by its readers, added by its participants while it is
    // open, deleted by a manager or as the poster's own removal through IT's route.
    employeeTaskFileAuthorizer,
  ],
  // FR-23 — the employee tasks' notification templates, and `itEmployeeTask.view` held by the people
  // with a use for the page and not by Employee Self-Service (design §15), on every start. HR boots
  // first: it creates that role and answers who works in IT.
  seed: async () => {
    await seedItEmployeeTasks();
  },
  eventSubscriptions: [
    {
      // Design §9.1 / FR-13 — leaving the company does NOT return the assets. The leaver's open
      // assignments are recorded so the exit checklist has a safety net; a human still records the
      // physical return, because an automatic one would write a custody fact that never happened.
      // Event-driven, no HR import (the Fleet precedent).
      event: 'hr.employee.exited',
      handlerId: 'it.flagAssetsHeldByExitedEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await itAssetCustodyService.flagAssetsHeldByExitedEmployee(payload.employeeId);
        }
      },
    },
    {
      // The same safety net for the lines a leaver holds (FR-19): recorded for the exit
      // checklist, never returned on HR's word — a return is something somebody witnesses.
      event: 'hr.employee.exited',
      handlerId: 'it.flagMobileLinesHeldByExitedEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await itMobileLineCustodyService.flagMobileLinesHeldByExitedEmployee(payload.employeeId);
        }
      },
    },
    {
      // The leavers check's automatic mode: schedule the person off the fingerprint machines they
      // are on, due when the grace period after the exit date ends. It SCHEDULES only — this event
      // fires before the employee document is saved (the contract says so, and says why), so
      // nothing it writes may be acted on from the facts it has. The 02:00 sweep re-reads
      // everything and is the only place a removal actually goes ahead.
      //
      // Does nothing at all while the switch is off, and nothing in a branch nobody has ticked.
      event: 'hr.employee.exited',
      handlerId: 'it.scheduleFingerprintRemovalForExitedEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as {
          employeeId?: string;
          code?: string;
          exitType?: string;
          effectiveDate?: string;
        };
        if (
          typeof payload.employeeId === 'string' &&
          typeof payload.code === 'string' &&
          typeof payload.effectiveDate === 'string'
        ) {
          await itFpLeaversService.onEmployeeExited({
            employeeId: payload.employeeId,
            code: payload.code,
            exitType: payload.exitType ?? '',
            effectiveDate: payload.effectiveDate,
          });
        }
      },
    },
    {
      // Rehired: whatever was pending for that person comes off the queue now, before the grace
      // period ends and before any sweep could act. The case that actually happened — 100313 was
      // rehired at 13:07 on the day the owner reviewed his list, while he was still on it.
      event: 'hr.employee.rehired',
      handlerId: 'it.cancelFingerprintRemovalForRehiredEmployee',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string; code?: string };
        if (typeof payload.employeeId === 'string' && typeof payload.code === 'string') {
          await itFpLeaversService.onEmployeeRehired({ employeeId: payload.employeeId, code: payload.code });
        }
      },
    },
    {
      // A corrected leaving date: the grace period of whoever is still waiting it out ends with the new
      // one. After the save, so the employee's file already says it.
      event: HrEmployeeEvents.EmployeeActionApplied,
      handlerId: 'it.moveFingerprintRemovalOnExitCorrected',
      handler: async (envelope) => {
        const { employeeId, type } = EmployeeActionAppliedPayloadV1.parse(envelope.payload);
        if (type === 'exitCorrection') await itFpLeaversService.onExitCorrected(employeeId);
      },
    },
    // WHO HAS THE EMPLOYEE TASKS' PAGE (FR-23, `employee-tasks/employee-task-grants.ts`): IT's people,
    // whoever gives tasks and whoever is on an open one. Each of these can change that for people the
    // event does not name, so each asks for the whole set to be compared again; the runs are coalesced
    // and never throw, and `it.employeeTaskGrantsSweep` puts right within minutes what no event says or
    // a process missed.
    //
    // `actionApplied`, not `hr.employee.exited` or `.transferred`: those are emitted before the employee
    // is saved, and a handler would read the old department.
    ...(
      [
        [HrEmployeeEvents.EmployeeActionApplied, 'OnPersonnelAction'],
        [HrEmployeeEvents.EmployeeRosterApplied, 'OnRoster'],
        [HrEmployeeEvents.EmployeeLoginLinked, 'OnLoginLinked'],
        [PlatformEvents.RoleChanged, 'OnRole'],
        [PlatformEvents.RoleAssignmentChanged, 'OnRoleAssignment'],
      ] as const
    ).map(([event, when]) => ({
      event,
      handlerId: `it.employeeTaskGrant${when}`,
      handler: async (): Promise<void> => {
        await syncEmployeeTaskGrants();
      },
    })),
    {
      // «فنيو الدعم الفني» — a department ticked or unticked there is one whose people are, or are no
      // longer, IT staff.
      event: PlatformEvents.SettingsChanged,
      handlerId: 'it.employeeTaskGrantOnItDepartments',
      handler: async (envelope) => {
        if ((envelope.payload as { key?: string }).key === ItSettingKeys.TechnicianDepartmentIds) {
          await syncEmployeeTaskGrants();
        }
      },
    },
  ],
};
