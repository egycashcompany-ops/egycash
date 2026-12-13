// IT module route subtree, lazy-loaded as one chunk from App.tsx — the same route-based code
// splitting every module uses.
//
// OWNER RULE (carried from the Fleet FW-1 review): no placeholder surface is ever reachable. A
// screen is routed here in the SAME slice that ships it and joins the navigation catalog at the
// same moment; until then its URL falls through to the standard 404. ITW-1 ships the IT-1
// surface, each route behind its §7 permission:
//   /it                    any IT grant (the page itself decides what to show)  ITW-1
//   /it/assets             itAsset.view                                          ITW-1
//   /it/assets/scan        itAsset.view                                          ITW-1
//   /it/assets/import      itAsset.create (the bulk upload, «رفع جماعي»)          2026-11-16
//   /it/assets/:id         itAsset.view                                          ITW-1
//   /it/catalogs           itCatalog.manage                                      ITW-1
//   /it/vendors            itVendor.view                                         ITW-1
//   /it/custody            itAsset.view                                          IT-2
//   /it/tickets            itTicket.view                                         IT-3
//   /it/tickets/:id        itTicket.view                                         IT-3
//   /it/helpdesk-settings  itSlaPolicy.manage                                    IT-3
//   /it/maintenance        itMaintenance.view                                    IT-4
//   /it/maintenance/:id    itMaintenance.view                                    IT-4
//   /it/maintenance-plans  itMaintenance.view                                    IT-4
//   /it/spare-parts        itSparePart.view                                      IT-4
//   /it/software           itSoftware.view                                       IT-5
//   /it/licenses           itLicense.view                                        IT-5
//   /it/licenses/:id       itLicense.view                                        IT-5
//   /it/employees          itAsset.view   (HR's people, current and departed)    owner request
//   /it/employees/:id      itAsset.view   (one person's custody and tickets)     owner request
//   /it/mobile-lines       itMobileLine.view   (the SIM lines and who holds them) FR-19
//   /it/consumables        itConsumable.view   (each branch's store)              FR-20
//   /it/consumables/movements  itConsumable.view   (the store's ledger, no nav row) FR-20
//   /it/vehicle-checks     itVehicleCheck.view   (the reports' dashboard)            FR-21
//   /it/vehicle-checks/new itVehicleCheck.create (the phone form, OUTSIDE AppShell) FR-21
//   /it/employee-tasks     itEmployeeTask.view   (the board; every employee login)  FR-23
//   /it/employee-tasks/:id itEmployeeTask.view   (one task: the post and its thread) FR-23
// The custody, ticket, maintenance and installation ACTIONS are not routes — they are dialogs on
// the record, which is where the decision is actually taken. Dashboards get their routes with IT-6.
//
// The lines and the consumables shipped on the assets' grants (`itAsset.*`). Since 2026-11-17 each
// screen has its own — «فى الصلاحيات مش لاقى حاجة لـ /consumables ولا /mobile-lines !! فى الـ IT
// ظبط صلاحيات الشاشات عشان أقدر أتحكم فيها» — so the roles screen gives each one on its own, apart
// from the assets and from each other; the asset keys no longer open either.
//
// `/it/vehicle-checks/new` («فحص أجهزة السيارة», docs/12-planning/it-vehicle-checks-design.md) is
// the ONE route here that does not sit inside `AppShell`: it is a phone form, and a topbar, a
// navigation rail and a command palette are console furniture a 360px screen cannot afford. Same
// app, same session, same route guard — a different frame (`shared/ui/PhoneShell.tsx`), as the
// Operations captain's day is. The reports it files are read back at `/it/vehicle-checks`, inside
// the console like every other IT page: «الـ Dashboard مش هتكون عند الحركة .. هتبقي عند الـ IT».
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { ItHomePage } from './pages/ItHomePage';
import { AssetsListPage } from './pages/AssetsListPage';
import { AssetDetailPage } from './pages/AssetDetailPage';
import { AssetScanPage } from './pages/AssetScanPage';
import { AssetsImportPage } from './pages/AssetsImportPage';
import { ItCatalogsPage } from './pages/ItCatalogsPage';
import { VendorsPage } from './pages/VendorsPage';
import { CustodyPage } from './pages/CustodyPage';
import { TicketsListPage } from './pages/TicketsListPage';
import { TicketDetailPage } from './pages/TicketDetailPage';
import { HelpDeskSettingsPage } from './pages/HelpDeskSettingsPage';
import { MaintenanceOrdersPage } from './pages/MaintenanceOrdersPage';
import { MaintenanceOrderDetailPage } from './pages/MaintenanceOrderDetailPage';
import { MaintenancePlansPage } from './pages/MaintenancePlansPage';
import { SparePartsPage } from './pages/SparePartsPage';
import { SoftwarePage } from './pages/SoftwarePage';
import { LicensesPage } from './pages/LicensesPage';
import { LicenseDetailPage } from './pages/LicenseDetailPage';
import { ItEmployeesPage } from './pages/ItEmployeesPage';
import { ItEmployeeHistoryPage } from './pages/ItEmployeeHistoryPage';
import { MobileLinesPage } from './pages/MobileLinesPage';
import { ConsumablesPage } from './pages/ConsumablesPage';
import { ConsumableMovementsPage } from './pages/ConsumableMovementsPage';
import { VehicleChecksPage } from './pages/VehicleChecksPage';
import { VehicleCheckPage } from './mobile/VehicleCheckPage';
import { FingerprintMachinesPage } from './pages/FingerprintMachinesPage';
import { FingerprintMachinePage } from './pages/FingerprintMachinePage';
import { FingerprintLeaversPage } from './pages/FingerprintLeaversPage';
import { EmployeeTasksPage } from './pages/EmployeeTasksPage';
import { EmployeeTaskPage } from './pages/EmployeeTaskPage';

export default function ItRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<ItHomePage />} />
        <Route
          path="assets"
          element={
            <RequirePermission permission="itAsset.view">
              <AssetsListPage />
            </RequirePermission>
          }
        />
        {/* Before ':id' so the literal segment is not swallowed by the id matcher. */}
        <Route
          path="assets/scan"
          element={
            <RequirePermission permission="itAsset.view">
              <AssetScanPage />
            </RequirePermission>
          }
        />
        {/* «رفع جماعي» registers assets, so it rides the grant the form's «تسجيل أصل» rides — and,
            like `scan`, it is declared before ':id', which would take «import» for an id. */}
        <Route
          path="assets/import"
          element={
            <RequirePermission permission="itAsset.create">
              <AssetsImportPage />
            </RequirePermission>
          }
        />
        <Route
          path="assets/:id"
          element={
            <RequirePermission permission="itAsset.view">
              <AssetDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="custody"
          element={
            <RequirePermission permission="itAsset.view">
              <CustodyPage />
            </RequirePermission>
          }
        />
        {/* The people IT names — under the custody grant, which already shows a holder's name on
            every row of the register. No HR permission is involved. */}
        <Route
          path="employees"
          element={
            <RequirePermission permission="itAsset.view">
              <ItEmployeesPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees/:employeeId"
          element={
            <RequirePermission permission="itAsset.view">
              <ItEmployeeHistoryPage />
            </RequirePermission>
          }
        />
        {/* «خطوط المحمول» — on the lines' own read grant: a line is handed over and returned the
            way a device is, and signed for on the same form, but who may keep the lines is the
            owner's choice apart from who keeps the devices. */}
        <Route
          path="mobile-lines"
          element={
            <RequirePermission permission="itMobileLine.view">
              <MobileLinesPage />
            </RequirePermission>
          }
        />
        {/* «المستهلكات» (FR-20) — on the store's own read grant. The ledger is a second route
            under it, on the same grant, reached from the register, with no row of its own in the
            rail. */}
        <Route
          path="consumables"
          element={
            <RequirePermission permission="itConsumable.view">
              <ConsumablesPage />
            </RequirePermission>
          }
        />
        <Route
          path="consumables/movements"
          element={
            <RequirePermission permission="itConsumable.view">
              <ConsumableMovementsPage />
            </RequirePermission>
          }
        />
        {/* «فحص أجهزة السيارات» (FR-21) — the dashboard of the phone form's reports, on its own
            view grant: the reporter, who holds only `create`, files reports and reads none. */}
        <Route
          path="vehicle-checks"
          element={
            <RequirePermission permission="itVehicleCheck.view">
              <VehicleChecksPage />
            </RequirePermission>
          }
        />
        {/* «شبكة أجهزة البصمة» — every branch's fingerprint machines, as their branch servers report them. */}
        <Route
          path="fingerprint-machines"
          element={
            <RequirePermission permission="itFingerprint.view">
              <FingerprintMachinesPage />
            </RequirePermission>
          }
        />
        {/* «فحص من انتهت خدمتهم» — who is still on the machines and no longer works here. BEFORE
            the ':machineKey' route: a literal segment is ranked above a dynamic one, and declaring
            it first says so plainly to anybody reading the file. */}
        <Route
          path="fingerprint-machines/leavers"
          element={
            <RequirePermission permission="itFingerprint.view">
              <FingerprintLeaversPage />
            </RequirePermission>
          }
        />
        {/* One machine, its own page: its people, enrolment, records, settings — full control. */}
        <Route
          path="fingerprint-machines/:machineKey"
          element={
            <RequirePermission permission="itFingerprint.view">
              <FingerprintMachinePage />
            </RequirePermission>
          }
        />
        {/* «مهمات الموظفين» (FR-23) — the board and one task, on the view key every employee login
            holds through self-service; an assigner's acts are judged by the server, task by task. */}
        <Route
          path="employee-tasks"
          element={
            <RequirePermission permission="itEmployeeTask.view">
              <EmployeeTasksPage />
            </RequirePermission>
          }
        />
        <Route
          path="employee-tasks/:id"
          element={
            <RequirePermission permission="itEmployeeTask.view">
              <EmployeeTaskPage />
            </RequirePermission>
          }
        />
        <Route
          path="tickets"
          element={
            <RequirePermission permission="itTicket.view">
              <TicketsListPage />
            </RequirePermission>
          }
        />
        <Route
          path="tickets/:id"
          element={
            <RequirePermission permission="itTicket.view">
              <TicketDetailPage />
            </RequirePermission>
          }
        />
        {/* The SLA policy is an admin surface, gated on its own grant rather than on ticket work. */}
        <Route
          path="helpdesk-settings"
          element={
            <RequirePermission permission="itSlaPolicy.manage">
              <HelpDeskSettingsPage />
            </RequirePermission>
          }
        />
        {/* `maintenance-plans` is a sibling of `maintenance`, not a child: a plan is not a
            property of one order, and nesting it would make its URL depend on one. */}
        <Route
          path="maintenance"
          element={
            <RequirePermission permission="itMaintenance.view">
              <MaintenanceOrdersPage />
            </RequirePermission>
          }
        />
        <Route
          path="maintenance/:id"
          element={
            <RequirePermission permission="itMaintenance.view">
              <MaintenanceOrderDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="maintenance-plans"
          element={
            <RequirePermission permission="itMaintenance.view">
              <MaintenancePlansPage />
            </RequirePermission>
          }
        />
        <Route
          path="spare-parts"
          element={
            <RequirePermission permission="itSparePart.view">
              <SparePartsPage />
            </RequirePermission>
          }
        />
        <Route
          path="software"
          element={
            <RequirePermission permission="itSoftware.view">
              <SoftwarePage />
            </RequirePermission>
          }
        />
        <Route
          path="licenses"
          element={
            <RequirePermission permission="itLicense.view">
              <LicensesPage />
            </RequirePermission>
          }
        />
        <Route
          path="licenses/:id"
          element={
            <RequirePermission permission="itLicense.view">
              <LicenseDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="catalogs"
          element={
            <RequirePermission permission="itCatalog.manage">
              <ItCatalogsPage />
            </RequirePermission>
          }
        />
        <Route
          path="vendors"
          element={
            <RequirePermission permission="itVendor.view">
              <VendorsPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/*
        Outside the AppShell route element on purpose — see the header comment. The permission
        guard is the same as every page above it; only the chrome differs.
      */}
      <Route
        path="vehicle-checks/new"
        element={
          <RequirePermission permission="itVehicleCheck.create">
            <VehicleCheckPage />
          </RequirePermission>
        }
      />
    </Routes>
  );
}
