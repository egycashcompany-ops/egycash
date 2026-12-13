// Security Administration route subtree «إدارة الأمن», lazy-loaded as one chunk from App.tsx —
// the route-based code splitting every module uses.
//
// Ten screens:
//   /security/dashboard              securityReport.view          (SEC-6)
//   /security/employees              securityEmployee.view        (SEC-1b)
//   /security/professional-licences  professionalLicence.view     (SEC-2)
//   /security/attachments            employeeDocument.view        (SEC-4)
//   /security/licence-relatives      licenceRelatives.view        (SEC-2b)
//   /security/licence-letters        securityLicenceLetter.view   (SEC-2a)
//   /security/weapon-licenses        weaponLicense.view           (SEC-3w)
//   /security/weapons                weapon.view                  (SEC-7)
//   /security/visitors               visitorVisit.view            (SEC-5)
//   /security/equipment              equipmentMovement.view       (SEC-5)
//   /security/incidents              securityIncident.view        (SEC-5b)
//
// `/security` LANDS ON THE DASHBOARD now that SEC-6 has shipped one. It used to land on the
// employees register — the head of the security file, which every other screen is about — and the
// dashboard earns the landing for a different reason: it is the screen that answers «هل فيه حاجة
// محتاجة متابعة النهاردة؟», and every figure on it opens the register the figure came from. A
// reader who may not read reports still reaches their own screens from the sidebar, exactly as a
// reader without `securityEmployee.view` did before.
import { Navigate, Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { SecurityAttachmentsPage } from './pages/SecurityAttachmentsPage';
import { SecurityDashboardPage } from './pages/SecurityDashboardPage';
import { SecurityEmployeesPage } from './pages/SecurityEmployeesPage';
import { SecurityEquipmentPage } from './pages/SecurityEquipmentPage';
import { SecurityIncidentsPage } from './pages/SecurityIncidentsPage';
import { SecurityLicenceLettersPage } from './pages/SecurityLicenceLettersPage';
import { SecurityProfessionalLicencesPage } from './pages/SecurityProfessionalLicencesPage';
import { SecurityRelativesPage } from './pages/SecurityRelativesPage';
import { SecurityVisitorsPage } from './pages/SecurityVisitorsPage';
import { SecurityWeaponsPage } from './pages/SecurityWeaponsPage';
import { SecurityWeaponLicensesPage } from './pages/SecurityWeaponLicensesPage';

export default function SecurityRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route
          path="dashboard"
          element={
            <RequirePermission permission="securityReport.view">
              <SecurityDashboardPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees"
          element={
            <RequirePermission permission="securityEmployee.view">
              <SecurityEmployeesPage />
            </RequirePermission>
          }
        />
        <Route
          path="professional-licences"
          element={
            <RequirePermission permission="professionalLicence.view">
              <SecurityProfessionalLicencesPage />
            </RequirePermission>
          }
        />
        <Route
          path="attachments"
          element={
            <RequirePermission permission="employeeDocument.view">
              <SecurityAttachmentsPage />
            </RequirePermission>
          }
        />
        <Route
          path="licence-relatives"
          element={
            <RequirePermission permission="licenceRelatives.view">
              <SecurityRelativesPage />
            </RequirePermission>
          }
        />
        <Route
          path="licence-letters"
          element={
            <RequirePermission permission="securityLicenceLetter.view">
              <SecurityLicenceLettersPage />
            </RequirePermission>
          }
        />
        <Route
          path="weapon-licenses"
          element={
            <RequirePermission permission="weaponLicense.view">
              <SecurityWeaponLicensesPage />
            </RequirePermission>
          }
        />
        <Route
          path="weapons"
          element={
            <RequirePermission permission="weapon.view">
              <SecurityWeaponsPage />
            </RequirePermission>
          }
        />
        <Route
          path="visitors"
          element={
            <RequirePermission permission="visitorVisit.view">
              <SecurityVisitorsPage />
            </RequirePermission>
          }
        />
        <Route
          path="equipment"
          element={
            <RequirePermission permission="equipmentMovement.view">
              <SecurityEquipmentPage />
            </RequirePermission>
          }
        />
        <Route
          path="incidents"
          element={
            <RequirePermission permission="securityIncident.view">
              <SecurityIncidentsPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
