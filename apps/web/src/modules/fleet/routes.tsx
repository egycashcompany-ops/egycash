// Fleet module route subtree, lazy-loaded as one chunk from App.tsx — the same route-based
// code splitting every module uses.
//
// OWNER RULE (FW-1 review): no placeholder surface is ever reachable by an end user. A screen
// is routed here in the SAME slice that ships it, and joins the navigation catalog at the same
// moment; until then its URL falls through to the standard 404. With FW-10 the frozen IA is
// COMPLETE — every route below is live, each behind its §7 permission:
//   /fleet                    fleetDashboard.view          الرئيسية — its own key since 2026-12-13
//                                                          («اقدر افتحها لناس معينه وناس لا زى اى
//                                                          شاشة»); each part inside keeps its own
//                                                          key, and a holder with none of them
//                                                          meets the page's empty state
//   /fleet/vehicles (+/:id)   fleetVehicle.view            FW-3 / FW-4
//   /fleet/drivers (+/:id)    fleetDriver.view             FW-5
//   /fleet/attendance         fleetAvailability.view       FW-5
//   /fleet/driver-extras      fleetDriverExtra.view        إضافي السائقين
//   /fleet/odometer           fleetOdometer.view           FW-6
//   /fleet/maintenance        fleetMaintenance.view        FW-6
//   /fleet/maintenance-alarms fleetOdometer.view           FW-6
//   /fleet/roster             fleetRoster.view             FW-7
//   /fleet/fixed-roster       fleetRoster.view             FW-7
//   /fleet/accidents          fleetAccident.view           FW-8
//   /fleet/violations         fleetViolation.view          FW-9 — or .nameDriver, a branch user
//                                                          who names «مجهول» drivers
//                                                          (FLEET_VIOLATION_READ_KEYS)
//   /fleet/licensing          fleetLicensing.view          التراخيص
//   /fleet/vehicle-contracts  fleetVehicleContract.view    عقود توريد السيارات
//   /fleet/vehicle-contracts/new fleetVehicleContract.create عقد جديد
//   /fleet/vehicle-contracts/:id fleetVehicleContract.view  العقد
//   /fleet/vehicle-contracts/:id/edit fleetVehicleContract.edit تعديل العقد
//   /fleet/notices (+/:tpl)   fleetNotice.view             الإخطارات
//   /fleet/notices/setup/:tpl fleetNotice.view             إعداد النماذج
//   /fleet/license-expenses   fleetLicenseExpense.view     مصروفات التراخيص
//   /fleet/license-expenses/new fleetLicenseExpense.create (/:id .edit)
//   /fleet/license-expenses/setup fleetLicenseExpense.edit إعداد النماذج
//   /fleet/dealership         fleetDealership.view         التوكيل
//   /fleet/fuel-cards         fleetFuelCard.view           بطاقات الوقود
//   /fleet/fuel-cards/charging fleetFuelCharge.view        شحن الكروت
//   /fleet/fuel-cards/reconcile fleetFuelCharge.view       مطابقة أرصدة الكروت
//   /fleet/fuel-cards/reconcile/numbers fleetFuelCard.view تصحيح أرقام الكروت (6d — the one-time
//                                                          repair; «تنفيذ» needs .edit + approve)
//   /fleet/receipts           fleetReceipt.view            خصم الإيصالات
//   /fleet/custody            fleetCustody.view            العهدة — opens «سجل العهدة»; old board links
//                                                          go on to «مصروفات العهدة» (CustodyEntry)
//   /fleet/custody/memos      fleetCustody.view            المذكرات
//   /fleet/custody/memos/new (+/:kind) fleetCustody.view + fleetReceipt.create  مذكرة جديدة
//   /fleet/custody/memos/:id  fleetCustody.view + fleetReceipt.edit              تعديل المذكرة
//   /fleet/custody/memos/setup (+/:paper) fleetCustody.view + fleetReceipt.edit إعداد المذكرات
//   /fleet/custody/log        fleetCustody.view            سجل العهدة
//   /fleet/custody/log/deleted fleetCustody.view           العمليات المحذوفة
//   /fleet/custody/dashboard  fleetCustody.view            لوحة تحكم العهدة
//   /fleet/custody-expenses   fleetCustody.view            مصروفات العهدة (CustodyPage)
//   /fleet/catalogs           fleetCatalog.manage          FW-10
//   /fleet/settings           fleetMaintenanceRule.manage  FW-10
//
// The company-wide tools — every «العهدة» screen, «مصروفات التراخيص» (its set-up aside, which reads
// settings only), «مطابقة أرصدة الكروت» and its number repair — open to ORGANIZATION-wide holders of
// their keys only (`RequireOrgWide`; fleet A2): the server answers anyone else 403.
import { Outlet, Route, Routes } from 'react-router-dom';
import { FLEET_VIOLATION_READ_KEYS } from '@ecms/contracts';
import { FilterResetStyleContext } from '../../shared/ui/FilterBar';
import { LatinFigures } from '../../shared/lib/figure-scope';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { RequireOrgWide } from './components/RequireOrgWide';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { FleetDashboardPage } from './pages/FleetDashboardPage';
import { VehiclesListPage } from './pages/VehiclesListPage';
import { VehicleDetailPage } from './pages/VehicleDetailPage';
import { DriversListPage } from './pages/DriversListPage';
import { DriverProfilePage } from './pages/DriverProfilePage';
import { AttendancePage } from './pages/AttendancePage';
import { DriverExtrasPage } from './pages/DriverExtrasPage';
import { OdometerPage } from './pages/OdometerPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { MaintenanceAlarmsPage } from './pages/MaintenanceAlarmsPage';
import { RosterPage } from './pages/RosterPage';
import { FixedRosterPage } from './pages/FixedRosterPage';
import { AccidentsPage } from './pages/AccidentsPage';
import { ViolationsPage } from './pages/ViolationsPage';
import { LicensingPage } from './pages/LicensingPage';
import { NoticesPage } from './pages/NoticesPage';
import { LicenseExpensesPage } from './pages/LicenseExpensesPage';
import { LicenseExpenseEditorPage } from './pages/LicenseExpenseEditorPage';
import { LicenseExpenseSetupPage } from './pages/LicenseExpenseSetupPage';
import { NoticeEditorPage } from './pages/NoticeEditorPage';
import { NoticeSetupPage } from './pages/NoticeSetupPage';
import { DealershipPage } from './pages/DealershipPage';
import { FuelCardsPage } from './pages/FuelCardsPage';
import { FuelChargingPage } from './pages/FuelChargingPage';
import { FuelReconcilePage } from './pages/FuelReconcilePage';
import { FuelNumberRepairPage } from './pages/FuelNumberRepairPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { CustodyPage } from './pages/CustodyPage';
import { CustodyMemosPage } from './pages/CustodyMemosPage';
import { CustodyMemoEditorPage } from './pages/CustodyMemoEditorPage';
import { CustodyPapersSetupPage } from './pages/CustodyPapersSetupPage';
import { CustodyLedgerPage } from './pages/CustodyLedgerPage';
import { CustodyDeletedPage } from './pages/CustodyDeletedPage';
import { CustodyFundDashboardPage } from './pages/CustodyFundDashboardPage';
import { CustodyEntry } from './components/CustodyEntry';
import { VehicleContractsPage } from './pages/VehicleContractsPage';
import { VehicleContractPage } from './pages/VehicleContractPage';
import { VehicleContractEditorPage } from './pages/VehicleContractEditorPage';
import { CatalogsPage } from './pages/CatalogsPage';
import { FleetSettingsPage } from './pages/FleetSettingsPage';

// «زرار ريست … يكون لونه احمر ويكون قبل رقم الفلاتر … يظهر لو عامل فلتر» — every Fleet filter bar's
// reset is red, and shows once a filter is set.
const FLEET_RESET = { tone: 'red', always: false } as const;

// «اى ارقام خليها بالانجلش حتى لو عربى» — every figure a Fleet page writes is Latin, whatever the
// reader chose on «التفضيلات» («الأرقام»). Fleet's own figures are Latin by its own helpers; this
// scope makes the SHARED components a Fleet page renders Latin too — the pickers' counts, the
// table's sort order, `bulk.selected` — while the platform chrome around it (`AppShell`: the bell,
// the navigation counts) keeps the reader's digits, as on every other screen.
const FleetFigures = (): JSX.Element => (
  <LatinFigures>
    <Outlet />
  </LatinFigures>
);

export default function FleetRoutes(): JSX.Element {
  return (
    <FilterResetStyleContext.Provider value={FLEET_RESET}>
      <Routes>
        <Route element={<AppShell />}>
          <Route element={<FleetFigures />}>
            <Route
              index
              element={
                <RequirePermission permission="fleetDashboard.view">
                  <FleetDashboardPage />
                </RequirePermission>
              }
            />
            <Route
              path="vehicles"
              element={
                <RequirePermission permission="fleetVehicle.view">
                  <VehiclesListPage />
                </RequirePermission>
              }
            />
            <Route
              path="vehicles/:id"
              element={
                <RequirePermission permission="fleetVehicle.view">
                  <VehicleDetailPage />
                </RequirePermission>
              }
            />
            <Route
              path="drivers"
              element={
                <RequirePermission permission="fleetDriver.view">
                  <DriversListPage />
                </RequirePermission>
              }
            />
            <Route
              path="drivers/:id"
              element={
                <RequirePermission permission="fleetDriver.view">
                  <DriverProfilePage />
                </RequirePermission>
              }
            />
            <Route
              path="attendance"
              element={
                <RequirePermission permission="fleetAvailability.view">
                  <AttendancePage />
                </RequirePermission>
              }
            />
            <Route
              path="driver-extras"
              element={
                <RequirePermission permission="fleetDriverExtra.view">
                  <DriverExtrasPage />
                </RequirePermission>
              }
            />
            <Route
              path="odometer"
              element={
                <RequirePermission permission="fleetOdometer.view">
                  <OdometerPage />
                </RequirePermission>
              }
            />
            <Route
              path="maintenance"
              element={
                <RequirePermission permission="fleetMaintenance.view">
                  <MaintenancePage />
                </RequirePermission>
              }
            />
            <Route
              path="maintenance-alarms"
              element={
                <RequirePermission permission="fleetOdometer.view">
                  <MaintenanceAlarmsPage />
                </RequirePermission>
              }
            />
            <Route
              path="roster"
              element={
                <RequirePermission permission="fleetRoster.view">
                  <RosterPage />
                </RequirePermission>
              }
            />
            <Route
              path="fixed-roster"
              element={
                <RequirePermission permission="fleetRoster.view">
                  <FixedRosterPage />
                </RequirePermission>
              }
            />
            <Route
              path="accidents"
              element={
                <RequirePermission permission="fleetAccident.view">
                  <AccidentsPage />
                </RequirePermission>
              }
            />
            <Route
              path="violations"
              element={
                <RequirePermission anyOf={FLEET_VIOLATION_READ_KEYS}>
                  <ViolationsPage />
                </RequirePermission>
              }
            />
            <Route
              path="licensing"
              element={
                <RequirePermission permission="fleetLicensing.view">
                  <LicensingPage />
                </RequirePermission>
              }
            />
            {/* «عقود توريد السيارات»: the list, a new contract, one contract, and its edit — each
              behind its own grant of the screen. Static segments outrank `:id`. */}
            <Route
              path="vehicle-contracts"
              element={
                <RequirePermission permission="fleetVehicleContract.view">
                  <VehicleContractsPage />
                </RequirePermission>
              }
            />
            <Route
              path="vehicle-contracts/new"
              element={
                <RequirePermission permission="fleetVehicleContract.create">
                  <VehicleContractEditorPage />
                </RequirePermission>
              }
            />
            <Route
              path="vehicle-contracts/:id"
              element={
                <RequirePermission permission="fleetVehicleContract.view">
                  <VehicleContractPage />
                </RequirePermission>
              }
            />
            <Route
              path="vehicle-contracts/:id/edit"
              element={
                <RequirePermission permission="fleetVehicleContract.edit">
                  <VehicleContractEditorPage />
                </RequirePermission>
              }
            />
            <Route
              path="notices"
              element={
                <RequirePermission permission="fleetNotice.view">
                  <NoticesPage />
                </RequirePermission>
              }
            />
            <Route
              path="license-expenses"
              element={
                <RequireOrgWide permission="fleetLicenseExpense.view">
                  <LicenseExpensesPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="license-expenses/setup"
              element={
                <RequirePermission permission="fleetLicenseExpense.edit">
                  <LicenseExpenseSetupPage />
                </RequirePermission>
              }
            />
            <Route
              path="license-expenses/new"
              element={
                <RequireOrgWide permission="fleetLicenseExpense.create">
                  <LicenseExpenseEditorPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="license-expenses/:id"
              element={
                <RequireOrgWide permission="fleetLicenseExpense.edit">
                  <LicenseExpenseEditorPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="dealership"
              element={
                <RequirePermission permission="fleetDealership.view">
                  <DealershipPage />
                </RequirePermission>
              }
            />
            <Route
              path="fuel-cards"
              element={
                <RequirePermission permission="fleetFuelCard.view">
                  <FuelCardsPage />
                </RequirePermission>
              }
            />
            <Route
              path="fuel-cards/charging"
              element={
                <RequirePermission permission="fleetFuelCharge.view">
                  <FuelChargingPage />
                </RequirePermission>
              }
            />
            <Route
              path="fuel-cards/reconcile"
              element={
                <RequireOrgWide permission="fleetFuelCharge.view">
                  <FuelReconcilePage />
                </RequireOrgWide>
              }
            />
            <Route
              path="fuel-cards/reconcile/numbers"
              element={
                <RequireOrgWide permission="fleetFuelCard.view">
                  <FuelNumberRepairPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="receipts"
              element={
                <RequirePermission permission="fleetReceipt.view">
                  <ReceiptsPage />
                </RequirePermission>
              }
            />
            {/* «العهدة» opens on «سجل العهدة»; an old board link (its filters, or `?fund=`) goes on to
              the screen that now holds it — see `custodyEntryTarget`. */}
            <Route
              path="custody"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyEntry />
                </RequireOrgWide>
              }
            />
            {/* «العهدة · المذكرات · سجل العهدة»: three tabs, each its own address, so each remembers its
              own filters. Writing a memo needs what «إيصالات العهدة» needs to write a receipt — the
              custody grant first, then the receipts' create (a new memo) or edit (a saved one, and
              the names his papers are signed with). Static segments outrank `:id`. */}
            <Route
              path="custody/memos"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyMemosPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/memos/new"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <RequireOrgWide permission="fleetReceipt.create">
                    <CustodyMemoEditorPage />
                  </RequireOrgWide>
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/memos/new/:kind"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <RequireOrgWide permission="fleetReceipt.create">
                    <CustodyMemoEditorPage />
                  </RequireOrgWide>
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/memos/setup/:paper?"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <RequireOrgWide permission="fleetReceipt.edit">
                    <CustodyPapersSetupPage />
                  </RequireOrgWide>
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/memos/:id"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <RequireOrgWide permission="fleetReceipt.edit">
                    <CustodyMemoEditorPage />
                  </RequireOrgWide>
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/log"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyLedgerPage />
                </RequireOrgWide>
              }
            />
            {/* «العمليات المحذوفة»: what was deleted from the log, read on the fund's own grant. */}
            <Route
              path="custody/log/deleted"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyDeletedPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="custody/dashboard"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyFundDashboardPage />
                </RequireOrgWide>
              }
            />
            {/* «مصروفات العهدة»: what the fund paid, read on the fund's own grant. */}
            <Route
              path="custody-expenses"
              element={
                <RequireOrgWide permission="fleetCustody.view">
                  <CustodyPage />
                </RequireOrgWide>
              }
            />
            <Route
              path="notices/setup/:template"
              element={
                <RequirePermission permission="fleetNotice.view">
                  <NoticeSetupPage />
                </RequirePermission>
              }
            />
            <Route
              path="notices/:template"
              element={
                <RequirePermission permission="fleetNotice.view">
                  <NoticeEditorPage />
                </RequirePermission>
              }
            />
            <Route
              path="catalogs"
              element={
                <RequirePermission permission="fleetCatalog.manage">
                  <CatalogsPage />
                </RequirePermission>
              }
            />
            <Route
              path="settings"
              element={
                <RequirePermission permission="fleetMaintenanceRule.manage">
                  <FleetSettingsPage />
                </RequirePermission>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </FilterResetStyleContext.Provider>
  );
}
