// Fleet module manifest (frozen design docs/12-planning/fleet-module-design.md, FL-2 slice).
// Delivered incrementally exactly as HR was: this slice registers vehicles, vehicle types and
// catalogs; FL-3..FL-6 add drivers, odometer/maintenance, roster, accidents/violations — each
// extending THIS manifest, never adding a second one.
import {
  FLEET_ORG_WIDE_SCREENS,
  declarePermissions,
  type PageDef,
  type PermissionDef,
} from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildFleetVehicleTypesRouter } from './vehicle-types';
import { buildFleetSettingsRouter } from './settings/fleet-settings.routes';
import { buildFleetCatalogRouter } from './catalogs';
import { buildFleetVehiclesRouter } from './vehicles';
import { buildFleetDashboardRouter } from './dashboard/dashboard.routes';
import { buildFleetGoLiveRouter } from './go-live/go-live.routes';
import { vehicleFileAuthorizer } from './vehicles/vehicle-files';
import { driverProfileFileAuthorizer } from './driver-profiles/driver-files';
import { buildFleetDriversRouter } from './driver-profiles/driver-profile.routes';
import { buildFleetEditRightsRouter } from './edit-rights/edit-rights.routes';
import { fleetDriverProfileService } from './driver-profiles/driver-profile.service';
import { buildFleetAvailabilityRouter } from './availability/unavailability.routes';
import { buildFleetDriverExtrasRouter } from './driver-extras/driver-extra.routes';
import { buildFleetOdometerRouter } from './odometer/odometer.routes';
import { buildFleetMaintenanceRouter } from './maintenance/maintenance.routes';
import { buildFleetRosterRouter } from './roster/roster.routes';
import { buildFleetFixedRosterRouter } from './fixed-roster/fixed-roster.routes';
import { buildFleetLicensingRouter } from './licensing/licensing.routes';
import { buildFleetNoticesRouter } from './notices/notice.routes';
import { buildFleetLicenseExpensesRouter } from './license-expenses/license-expense.routes';
import { buildFleetDealershipRouter } from './dealership/dealership.routes';
import { buildFleetFuelCardsRouter } from './fuel-cards/fuel-card.routes';
import { buildFleetReceiptsRouter } from './receipts/receipt.routes';
import { buildFleetCustodyRouter } from './custody/custody.routes';
import { buildFleetCustodyMemosRouter } from './custody/custody-memo.routes';
import { buildFleetCustodyPaperSettingsRouter } from './custody/custody-papers.routes';
import { buildFleetCustodyFundRouter } from './custody/custody-fund.routes';
import { buildFleetVehicleContractsRouter } from './vehicle-contracts/vehicle-contract.routes';
import { receiptFileAuthorizer } from './receipts/receipt-files';
import { fuelCardFileAuthorizer, fuelCardThumbFileAuthorizer } from './fuel-cards/fuel-card-files';
import { rotateFuelCardPinKeys } from './fuel-cards/fuel-card-pin';
import { noticeFileAuthorizer } from './notices/notice-files';
import { dealershipFileAuthorizer } from './dealership/dealership-files';
import { vehicleContractFileAuthorizer } from './vehicle-contracts/vehicle-contract-files';
import { buildFleetPeopleRouter } from './people/people.routes';
import { buildFleetAccidentsRouter } from './accidents/accident.routes';
import { buildFleetViolationsRouter } from './violations/violation.routes';
import { licenseExpirySweep, maintenanceAlarmSweep } from './sweeps/fleet-sweeps';
import { registerFleetCompanyFigures } from './company-figures';
import { registerFleetSettings } from './fleet.settings';
import { seedFleet } from './fleet.seed';

registerFleetSettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerFleetCompanyFigures();

/**
 * «الرئيسية» — the module's home (/fleet, «لوحة تحكم الحركة») opens by its own key, as any screen
 * does: «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر افتحها لناس معينه
 * وناس لا زى اى شاشة» (the owner, 2026-12-13). The key only OPENS the screen — the route, the
 * navigation row and both dashboard reads ask it — and every part inside keeps its own screen's key
 * («اللي يخص شاشاته بس»; `FLEET_DASHBOARD_KEY` in contracts). Given to no role at deploy but the
 * Super Admin, which tracks the whole catalog («محدش لحد ما أديها»).
 */
const dashboardPermissions = declarePermissions(
  'fleet',
  'fleetDashboard',
  { en: 'fleet home', ar: 'الرئيسية' },
  ['view'],
  [],
  'fleet.dashboard',
);

const vehiclePermissions = declarePermissions(
  'fleet',
  'fleetVehicle',
  { en: 'vehicles', ar: 'السيارات' },
  ['view', 'create', 'edit', 'delete'],
  [
    // A separate grant from `edit` (design §7): taking a vehicle out of service or disposing of
    // it is an operational decision, not a data correction.
    {
      action: 'changeStatus',
      name: { en: 'Change vehicle status', ar: 'تغيير حالة السيارة' },
    },
  ],
  'fleet.vehicles',
);

const catalogPermissions = declarePermissions(
  'fleet',
  'fleetCatalog',
  { en: 'fleet catalogs', ar: 'قوائم الحركة' },
  [],
  [{ action: 'manage', name: { en: 'Manage fleet catalogs', ar: 'إدارة قوائم الحركة' } }],
  'fleet.catalogs',
);

const maintenanceRulePermissions = declarePermissions(
  'fleet',
  'fleetMaintenanceRule',
  { en: 'maintenance rules', ar: 'قواعد الصيانة' },
  [],
  [
    {
      action: 'manage',
      // It also saves «إعدادات الحركة»'s values (fleet-settings.service.ts), so the role editor
      // says so — the owner ticks it to open that screen's save, not only its table.
      name: {
        en: 'Manage maintenance rules, vehicle types and Fleet settings',
        ar: 'إدارة قواعد الصيانة وأنواع السيارات وإعدادات الحركة',
      },
    },
  ],
  'fleet.settings',
);

const driverPermissions = declarePermissions(
  'fleet',
  'fleetDriver',
  { en: 'drivers', ar: 'السائقين' },
  ['view'],
  [
    {
      action: 'manage',
      name: { en: 'Manage driver profiles', ar: 'إدارة ملفات السائقين' },
    },
    // A branch user outside the full-edit branch edits no driver, but keeps the licence's two facts
    // current (owner, 2026-12-14 and 2026-12-22): its date, and its picture (upload or replace,
    // never delete). Each also opens a file for a driver who has none, with that one fact on it.
    {
      action: 'editLicenseExpiry',
      name: { en: "Edit a driver's licence expiry date", ar: 'تعديل تاريخ انتهاء رخصة السائق' },
    },
    {
      action: 'uploadLicenseImage',
      name: {
        en: "Upload or replace a driver's licence picture",
        ar: 'رفع صورة رخصة السائق أو تغييرها',
      },
    },
  ],
  'fleet.drivers',
);

const availabilityPermissions = declarePermissions(
  'fleet',
  'fleetAvailability',
  { en: 'driver availability', ar: 'تمامات السائقين' },
  ['view'],
  [
    { action: 'record', name: { en: 'Record unavailability', ar: 'تسجيل عدم إتاحة' } },
    {
      action: 'edit',
      name: { en: 'Edit or cancel unavailability', ar: 'تعديل أو إلغاء عدم إتاحة' },
    },
  ],
  'fleet.attendance',
);

/**
 * Drivers' extra shifts (إضافي السائقين) — the days a driver worked one, and on what. Its own
 * grants rather than «التمامات»'s, so the two screens can be given to different people. The period
 * export rides `view`, like every Fleet Excel button. A role for this screen also needs
 * `fleetDriver.view`: the driver picker and the drivers' names are `/fleet/people`, under that
 * grant — without it the rows show an id and no new record can be picked.
 */
const driverExtraPermissions = declarePermissions(
  'fleet',
  'fleetDriverExtra',
  { en: 'drivers extra shifts', ar: 'إضافي السائقين' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'fleet.driver-extras',
);

const odometerPermissions = declarePermissions(
  'fleet',
  'fleetOdometer',
  { en: 'odometer log', ar: 'عدادات السيارات' },
  // `delete` — «عاوز اقدر امسح قراءه»: a soft delete that re-links the chain around the row.
  ['view', 'delete'],
  [
    { action: 'record', name: { en: 'Record odometer reading', ar: 'تسجيل قراءة عداد' } },
    // The ONLY way past the monotonic guard (FR-2) — a distinct, audited grant by design.
    {
      action: 'correct',
      name: { en: 'Correct odometer readings', ar: 'تصحيح قراءات العداد' },
    },
  ],
  'fleet.odometer',
);

const maintenancePermissions = declarePermissions(
  'fleet',
  'fleetMaintenance',
  { en: 'maintenance visits', ar: 'صيانة السيارات' },
  ['view', 'edit', 'delete'],
  [
    {
      action: 'checkIn',
      name: { en: 'Check a vehicle into a workshop', ar: 'إدخال سيارة للورشة' },
    },
    {
      action: 'checkOut',
      name: { en: 'Check a vehicle out (and undo)', ar: 'إخراج سيارة من الورشة (والتراجع)' },
    },
  ],
  'fleet.maintenance',
);

const rosterPermissions = declarePermissions(
  'fleet',
  'fleetRoster',
  { en: 'duty roster', ar: 'تعيين السيارات' },
  ['view'],
  [
    // One grant covers the whole planning surface: assigning, moving and clearing are the same
    // operation on the same board (§4.5), not separately delegable decisions.
    { action: 'plan', name: { en: 'Plan the daily roster', ar: 'تخطيط تعيين اليوم' } },
  ],
  'fleet.roster',
);

const accidentPermissions = declarePermissions(
  'fleet',
  'fleetAccident',
  { en: 'accidents', ar: 'حوادث السيارات' },
  ['view', 'create', 'edit', 'delete'],
  [
    // FR-10 — one grant, both directions: whoever may close a file may reopen it.
    {
      action: 'close',
      name: { en: 'Close or reopen an accident', ar: 'إغلاق أو إعادة فتح حادث' },
    },
  ],
  'fleet.accidents',
);

const violationPermissions = declarePermissions(
  'fleet',
  'fleetViolation',
  { en: 'violations', ar: 'مخالفات السيارات' },
  ['view', 'edit', 'delete'],
  [
    { action: 'record', name: { en: 'Record violations', ar: 'تسجيل المخالفات' } },
    // Collecting the money is not correcting the row: a cashier ticks it, a clerk edits it, and
    // the two are different people — so it is its own grant, as closing an accident is.
    {
      action: 'collect',
      name: { en: 'Mark a violation collected', ar: 'تحصيل مخالفة' },
    },
    // The grievance rewrites a year's money story — its own decision, its own grant (§7).
    {
      action: 'grievance',
      name: { en: 'Set the yearly grievance figure', ar: 'تسجيل تظلم سنوي' },
    },
    // A branch user who may not read the ledger still knows who drove his branch's car: he names
    // the driver of an «مجهول» fine, once, from his branch's drivers (owner, 2026-12-14, B1).
    {
      action: 'nameDriver',
      name: {
        en: 'Name the driver of an unknown violation',
        ar: 'تحديد سائق المخالفة المجهولة',
      },
    },
  ],
  'fleet.violations',
);

/**
 * The licensing board (التراخيص) — «تسليم/استلام» for the insurance papers and the tax papers.
 *
 * Its own grants rather than the vehicle registry's: the registry's `edit` is the power to
 * rewrite a car's identity — its plate, its chassis, its branch — and handing that to whoever
 * walks the papers to the licensing office would be a far larger grant than the job needs.
 *
 * `mark` is separated from `view` for the reason `collect` is separated on the violations board:
 * reading which papers are outstanding is a supervisor's question, and ticking one is the act of
 * the person who carried them.
 */
const licensingPermissions = declarePermissions(
  'fleet',
  'fleetLicensing',
  { en: 'licensing', ar: 'تراخيص السيارات' },
  ['view'],
  [
    {
      action: 'mark',
      name: { en: 'Tick a licensing paper', ar: 'تعليم تسليم أو استلام' },
    },
  ],
  'fleet.licensing',
);

/**
 * The insurance notices (الإخطارات) — filling an insurer's printed form for an accident. Its own
 * grants: writing a notice is paperwork for the insurer, not a change to the accident file.
 */
/**
 * The dealership screen (التوكيل) — every workshop exit's bill. Rows are OPENED by the maintenance
 * check-out, so there is no `create`: what a clerk does here is write the invoice on a row the
 * workshop opened, or take a wrong one away.
 */
const dealershipPermissions = declarePermissions(
  'fleet',
  'fleetDealership',
  { en: 'dealership invoices', ar: 'فواتير التوكيل' },
  ['view', 'edit', 'delete'],
  [],
  'fleet.dealership',
);

/**
 * Fuel cards (الفيز): the registry of cards is one screen, and moving their money — requesting a
 * charge, approving it, transferring between two cards — is another with its own grants, because
 * the person who keeps the card list is not always the one who releases money onto it.
 */
const fuelCardPermissions = declarePermissions(
  'fleet',
  'fleetFuelCard',
  { en: 'fuel cards', ar: 'بطاقات الوقود' },
  ['view', 'create', 'edit', 'delete'],
  [
    {
      action: 'reveal',
      name: { en: 'Reveal fuel card password', ar: 'إظهار كلمة سر بطاقة الوقود' },
    },
  ],
  'fleet.fuel-cards',
);
const fuelChargePermissions = declarePermissions(
  'fleet',
  'fleetFuelCharge',
  { en: 'fuel card charging', ar: 'شحن بطاقات الوقود' },
  ['view'],
  [
    { action: 'request', name: { en: 'Request a fuel card charge', ar: 'طلب رصيد لبطاقة وقود' } },
    { action: 'approve', name: { en: 'Approve a fuel card charge', ar: 'اعتماد شحن بطاقة وقود' } },
    {
      action: 'transfer',
      name: { en: 'Transfer balance between fuel cards', ar: 'تحويل رصيد بين بطاقتي وقود' },
    },
  ],
  'fleet.fuel-charging',
);

/**
 * Receipts (خصم الإيصالات): fuel, tyres, washing and maintenance the driver paid for — off the
 * car's fuel card (fuel only) or out of the custody fund.
 *
 * The custody screen (العهدة) reads the fund under its one grant, `fleetCustody.view`, and WRITES
 * the fund's own paperwork — «المذكرات» over these receipts, «شحن / استعاضة / تسوية العهدة», and
 * «إعداد المذكرات» — under that grant AND this one's matching write grant (`fleetReceipt.create`,
 * `.edit`, `.delete`): custody money is what «إيصالات العهدة» already writes, so whoever writes the
 * receipts writes their memos and letters, and no new key has to be handed out.
 */
const receiptPermissions = declarePermissions(
  'fleet',
  'fleetReceipt',
  { en: 'custody receipts', ar: 'إيصالات العهدة' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'fleet.receipts',
);
const custodyPermissions = declarePermissions(
  'fleet',
  'fleetCustody',
  { en: 'custody ledger', ar: 'العهدة' },
  ['view'],
  [],
  'fleet.custody',
);

const noticePermissions = declarePermissions(
  'fleet',
  'fleetNotice',
  { en: 'insurance notices', ar: 'الإخطارات' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'fleet.notices',
);

/**
 * Licensing expenses (مصروفات التراخيص) — the department's memo of what renewing or extending
 * licences cost. Its own grants: the memo is money, and the licensing screen's are about papers.
 */
const licenseExpensePermissions = declarePermissions(
  'fleet',
  'fleetLicenseExpense',
  { en: 'licensing expenses', ar: 'مصروفات التراخيص' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'fleet.license-expenses',
);

/**
 * Vehicle supply contracts (عقود توريد السيارات) — what the company agreed to buy, and the cars
 * that have arrived against it. The screen's own grants, as licensing and its expenses have.
 * `receive` is separate from `edit` for the reason licensing separates `mark`: recording that cars
 * arrived is the act of whoever received them, not a correction of the contract's terms.
 */
const vehicleContractPermissions = declarePermissions(
  'fleet',
  'fleetVehicleContract',
  { en: 'vehicle supply contracts', ar: 'عقود توريد السيارات' },
  ['view', 'create', 'edit', 'delete'],
  [{ action: 'receive', name: { en: 'Record vehicle deliveries', ar: 'تسجيل استلام السيارات' } }],
  'fleet.vehicle-contracts',
);

export const fleetPermissions: PermissionDef[] = [
  ...dashboardPermissions,
  ...vehiclePermissions,
  ...catalogPermissions,
  ...maintenanceRulePermissions,
  ...driverPermissions,
  ...availabilityPermissions,
  ...driverExtraPermissions,
  ...odometerPermissions,
  ...maintenancePermissions,
  ...rosterPermissions,
  ...accidentPermissions,
  ...violationPermissions,
  ...licensingPermissions,
  ...noticePermissions,
  ...licenseExpensePermissions,
  ...vehicleContractPermissions,
  ...dealershipPermissions,
  ...fuelCardPermissions,
  ...fuelChargePermissions,
  ...receiptPermissions,
  ...custodyPermissions,
];

/**
 * The administration surfaces this module owns — the middle layer of the role matrix.
 * Organizational only: nothing authorizes on a page, and declaring one grants nobody anything.
 * Declared here rather than derived from the navigation catalogue, which is runtime data an
 * administrator can edit.
 */
export const fleetPages: PageDef[] = [
  {
    id: 'fleet.dashboard',
    moduleId: 'fleet',
    name: { en: 'Home', ar: 'الرئيسية' },
    route: '/fleet',
    sortOrder: 5,
  },
  {
    id: 'fleet.vehicles',
    moduleId: 'fleet',
    name: { en: 'Vehicles', ar: 'المركبات' },
    route: '/fleet/vehicles',
    sortOrder: 10,
  },
  {
    id: 'fleet.drivers',
    moduleId: 'fleet',
    name: { en: 'Drivers', ar: 'السائقون' },
    route: '/fleet/drivers',
    sortOrder: 20,
  },
  {
    id: 'fleet.attendance',
    moduleId: 'fleet',
    name: { en: 'Attendance', ar: 'الحضور' },
    route: '/fleet/attendance',
    sortOrder: 30,
  },
  {
    id: 'fleet.driver-extras',
    moduleId: 'fleet',
    name: { en: 'Drivers extra shifts', ar: 'إضافي السائقين' },
    route: '/fleet/driver-extras',
    sortOrder: 35,
  },
  {
    id: 'fleet.roster',
    moduleId: 'fleet',
    name: { en: 'Daily roster', ar: 'الجدول اليومي' },
    route: '/fleet/roster',
    sortOrder: 40,
  },
  {
    id: 'fleet.odometer',
    moduleId: 'fleet',
    name: { en: 'Odometer', ar: 'عداد المسافات' },
    route: '/fleet/odometer',
    sortOrder: 50,
  },
  {
    id: 'fleet.maintenance',
    moduleId: 'fleet',
    name: { en: 'Maintenance', ar: 'الصيانة' },
    route: '/fleet/maintenance',
    sortOrder: 60,
  },
  {
    id: 'fleet.accidents',
    moduleId: 'fleet',
    name: { en: 'Accidents', ar: 'الحوادث' },
    route: '/fleet/accidents',
    sortOrder: 70,
  },
  {
    id: 'fleet.violations',
    moduleId: 'fleet',
    name: { en: 'Violations', ar: 'المخالفات' },
    route: '/fleet/violations',
    sortOrder: 80,
  },
  {
    id: 'fleet.licensing',
    moduleId: 'fleet',
    name: { en: 'Licensing', ar: 'التراخيص' },
    route: '/fleet/licensing',
    sortOrder: 85,
  },
  {
    id: 'fleet.vehicle-contracts',
    moduleId: 'fleet',
    name: { en: 'Vehicle supply contracts', ar: 'عقود توريد السيارات' },
    route: '/fleet/vehicle-contracts',
    sortOrder: 85.5,
  },
  {
    id: 'fleet.license-expenses',
    moduleId: 'fleet',
    name: { en: 'Licensing expenses', ar: 'مصروفات التراخيص' },
    route: '/fleet/license-expenses',
    sortOrder: 86,
  },
  {
    id: 'fleet.notices',
    moduleId: 'fleet',
    name: { en: 'Insurance notices', ar: 'الإخطارات' },
    route: '/fleet/notices',
    sortOrder: 87,
  },
  {
    id: 'fleet.dealership',
    moduleId: 'fleet',
    name: { en: 'Dealership', ar: 'التوكيل' },
    route: '/fleet/dealership',
    sortOrder: 88,
  },
  {
    id: 'fleet.fuel-cards',
    moduleId: 'fleet',
    name: { en: 'Fuel cards', ar: 'بطاقات الوقود' },
    route: '/fleet/fuel-cards',
    sortOrder: 89,
  },
  {
    id: 'fleet.fuel-charging',
    moduleId: 'fleet',
    name: { en: 'Fuel card charging', ar: 'شحن الكروت' },
    route: '/fleet/fuel-cards/charging',
    sortOrder: 89.5,
  },
  {
    id: 'fleet.receipts',
    moduleId: 'fleet',
    name: { en: 'Custody receipts', ar: 'خصم الإيصالات' },
    route: '/fleet/receipts',
    sortOrder: 89.7,
  },
  {
    id: 'fleet.custody',
    moduleId: 'fleet',
    name: { en: 'Custody ledger', ar: 'العهدة' },
    route: '/fleet/custody',
    sortOrder: 89.8,
  },
  {
    id: 'fleet.catalogs',
    moduleId: 'fleet',
    name: { en: 'Fleet catalogs', ar: 'قوائم الحركة' },
    route: '/fleet/catalogs',
    sortOrder: 90,
  },
  {
    id: 'fleet.settings',
    moduleId: 'fleet',
    name: { en: 'Fleet settings', ar: 'إعدادات الحركة' },
    route: '/fleet/settings',
    sortOrder: 100,
  },
];

export const fleetModule: ModuleManifest = {
  id: 'fleet',
  name: { en: 'Fleet', ar: 'الحركة' },
  version: '0.1.0',
  requiresPlatform: '^2.1',
  permissions: fleetPermissions,
  pages: fleetPages,
  routes: [
    { prefix: '/fleet/dashboard', router: buildFleetDashboardRouter() },
    { prefix: '/fleet/go-live', router: buildFleetGoLiveRouter() },
    { prefix: '/fleet/vehicles', router: buildFleetVehiclesRouter() },
    { prefix: '/fleet/vehicle-types', router: buildFleetVehicleTypesRouter() },
    { prefix: '/fleet/settings', router: buildFleetSettingsRouter() },
    { prefix: '/fleet/catalog-items', router: buildFleetCatalogRouter() },
    { prefix: '/fleet/drivers', router: buildFleetDriversRouter() },
    // Which full writes on «السيارات» and «السائقين» the caller may make (owner, 2026-12-22).
    { prefix: '/fleet/edit-rights', router: buildFleetEditRightsRouter() },
    { prefix: '/fleet/availability', router: buildFleetAvailabilityRouter() },
    { prefix: '/fleet/driver-extras', router: buildFleetDriverExtrasRouter() },
    { prefix: '/fleet/odometer', router: buildFleetOdometerRouter() },
    { prefix: '/fleet/maintenance', router: buildFleetMaintenanceRouter() },
    { prefix: '/fleet/roster', router: buildFleetRosterRouter() },
    { prefix: '/fleet/fixed-roster', router: buildFleetFixedRosterRouter() },
    { prefix: '/fleet/accidents', router: buildFleetAccidentsRouter() },
    { prefix: '/fleet/violations', router: buildFleetViolationsRouter() },
    { prefix: '/fleet/licensing', router: buildFleetLicensingRouter() },
    { prefix: '/fleet/notices', router: buildFleetNoticesRouter() },
    { prefix: '/fleet/license-expenses', router: buildFleetLicenseExpensesRouter() },
    { prefix: '/fleet/vehicle-contracts', router: buildFleetVehicleContractsRouter() },
    { prefix: '/fleet/dealership', router: buildFleetDealershipRouter() },
    { prefix: '/fleet/fuel-cards', router: buildFleetFuelCardsRouter() },
    { prefix: '/fleet/receipts', router: buildFleetReceiptsRouter() },
    { prefix: '/fleet/custody', router: buildFleetCustodyRouter() },
    // Their own routers, under the custody prefix: the one above has only `/summary`, `/dashboard`
    // and `/movements`, so a `/memos/…` request finds nothing there and falls through to these.
    { prefix: '/fleet/custody/memos', router: buildFleetCustodyMemosRouter() },
    { prefix: '/fleet/custody/paper-settings', router: buildFleetCustodyPaperSettingsRouter() },
    { prefix: '/fleet/custody/fund', router: buildFleetCustodyFundRouter() },
    { prefix: '/fleet/people', router: buildFleetPeopleRouter() },
  ],
  collections: [
    'fleet_vehicles',
    'fleet_vehicle_types',
    'fleet_catalog_items',
    'fleet_driver_profiles',
    'fleet_driver_unavailability',
    'fleet_driver_extras',
    'fleet_odometer_logs',
    'fleet_maintenance_visits',
    'fleet_sweep_marks',
    'fleet_duty_assignments',
    'fleet_fixed_crews',
    'fleet_accidents',
    'fleet_violations',
    'fleet_violation_grievances',
    'fleet_vehicle_licensing',
    'fleet_notices',
    'fleet_notice_settings',
    'fleet_license_expenses',
    'fleet_license_expense_settings',
    'fleet_dealership_invoices',
    'fleet_fuel_cards',
    'fleet_fuel_card_movements',
    'fleet_fuel_card_reconciliations',
    'fleet_fuel_sheet_codes',
    'fleet_receipts',
    'fleet_custody_memos',
    'fleet_custody_operations',
    'fleet_custody_paper_settings',
    'fleet_custody_counters',
    'fleet_vehicle_contracts',
  ],
  // ADR-023 — a vehicle's files answer to the VEHICLE's grants and data scope, and a driver's
  // files to the DRIVER PROFILE's, so reaching either through the platform's own file endpoints is
  // guarded exactly as the fleet routes are.
  fileEntityAuthorizers: [
    vehicleFileAuthorizer,
    driverProfileFileAuthorizer,
    dealershipFileAuthorizer,
    receiptFileAuthorizer,
    fuelCardFileAuthorizer,
    // 6d — the card photo's thumbnail: the cards' view grant (the photo itself: the reveal grant).
    fuelCardThumbFileAuthorizer,
    noticeFileAuthorizer,
    vehicleContractFileAuthorizer,
  ],
  // The company-wide tools' menu rows (A2): listed only to an organization-wide holder of the
  // row's key, as their routes answer — «العهدة», «مصروفات العهدة», «مصروفات التراخيص» and
  // «مطابقة أرصدة الكروت».
  orgWideScreens: FLEET_ORG_WIDE_SCREENS,
  eventSubscriptions: [
    {
      // Design §9.1 — leaving the company leaves the driver pool. Event-driven, no HR import.
      event: 'hr.employee.exited',
      handlerId: 'fleet.deactivateExitedDriver',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await fleetDriverProfileService.deactivateForExitedEmployee(payload.employeeId);
        }
      },
    },
  ],
  scheduledTasks: [
    {
      // FR-14 — license expiry becomes an announcement instead of a surprise. Idempotent via
      // fleet_sweep_marks (owner FL-4 point 4): safe to run twice, to overlap, or to replay.
      key: 'fleet.licenseExpirySweep',
      description: 'Announce vehicle/driver licenses expiring within the warn windows (FR-14)',
      cron: '15 4 * * *',
      ownerService: 'fleet',
      handler: async () => {
        await licenseExpirySweep();
      },
    },
    {
      // §4.4's additive half — the alarm stays DERIVED (FR-3); this only announces a threshold
      // crossing, once per (vehicle, level, baseline). A new service visit re-arms it.
      key: 'fleet.maintenanceAlarmSweep',
      description: 'Announce maintenance-alarm threshold crossings (yellow/red), once per baseline',
      cron: '30 4 * * *',
      ownerService: 'fleet',
      handler: async () => {
        await maintenanceAlarmSweep();
      },
    },
    {
      // The fuel cards' share of the nightly re-wrap (DB-6, DEC-33): the documented key rotation
      // drops the retired key once nothing is left on it, and a PIN still sealed under it would
      // then not open. One run covers every card, deleted ones and kept PINs included.
      key: 'fleet.rotateFuelCardPinKeys',
      description:
        'Re-wrap the fuel-card PINs still sealed under a retired key. Touches the data key only — no plaintext exists at any point.',
      // Nightly, after the automation sweep (02:30), before the ATM (02:45), SMS key (02:50) and
      // TOTP (02:55) ones.
      cron: '40 2 * * *',
      ownerService: 'fleet',
      handler: async () => {
        await rotateFuelCardPinKeys();
      },
    },
  ],
  seed: seedFleet,
};
