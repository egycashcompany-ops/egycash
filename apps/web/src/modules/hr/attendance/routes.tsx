// Attendance route subtree (lazy-loaded). Every administrative surface is gated by the same key
// its server route checks. Two are not, as in Leave:
//
//   • My Attendance needs an authenticated employee login, not a permission — the endpoints behind it
//     are own-scope by construction (the ESS role carries attendance.view/requestRegularization at `own`);
//   • the regularization queue is also a direct manager's, who decides by relationship and holds no key:
//     it lists what waits for its reader, which for most people is nothing. Its other tabs keep their keys.
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../../platform/router/RequirePermission';
import { NotFoundPage } from '../../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../../platform/layout/AppShell';
import { ShiftsPage } from './pages/ShiftsPage';
import { AssignmentsPage } from './pages/AssignmentsPage';
import { DailySheetPage } from './pages/DailySheetPage';
import { DeviceHealthPage } from './pages/DeviceHealthPage';
import { EmployeeMonthPage } from './pages/EmployeeMonthPage';
import { MyAttendancePage } from './pages/MyAttendancePage';
import { RegularizationQueuePage } from './pages/RegularizationQueuePage';
import { StatusDecisionsPage } from './pages/StatusDecisionsPage';
import { AttendanceAreasPage } from './mobile/pages/AttendanceAreasPage';
import { MobileDevicesPage } from './mobile/pages/MobileDevicesPage';
import { RefusedAttemptsPage } from './mobile/pages/RefusedAttemptsPage';
import { EmployeeAccountsPage } from './accounts/pages/EmployeeAccountsPage';
import { FingerprintRegistrationPage } from './fingerprint/pages/FingerprintRegistrationPage';

export default function AttendanceRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<MyAttendancePage />} />
        <Route path="me" element={<MyAttendancePage />} />
        <Route
          element={
            <RequirePermission permission="attendance.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route path="daily" element={<DailySheetPage />} />
          <Route path="employees/:id" element={<EmployeeMonthPage />} />
        </Route>
        <Route path="regularizations" element={<RegularizationQueuePage />} />
        {/*
          «تحديد موقف الموظفين» — the status officer's worklist (attendance-status-officers-design.md
          §4.9). Its key is the managed role's, which the groups give and take back; what the page
          lists is decided by those groups on the server, never by the key's scope.
        */}
        <Route
          path="status-decisions"
          element={
            <RequirePermission permission="attendance.decideAsStatusOfficer">
              <StatusDecisionsPage />
            </RequirePermission>
          }
        />
        {/*
          AT-D4. Behind `attendanceDevice.view` — the key that now names this page in the registry,
          after sitting deliberately page-less since AT-D1. The manage-only actions inside it are
          hidden rather than disabled, which is this product's rule for a control a reader may not
          use: a disabled button still says «this is for you» and then refuses.
        */}
        <Route
          path="devices"
          element={
            <RequirePermission permission="attendanceDevice.view">
              <DeviceHealthPage />
            </RequirePermission>
          }
        />
        <Route
          path="shifts"
          element={
            <RequirePermission permission="attendance.manageShifts">
              <ShiftsPage />
            </RequirePermission>
          }
        />
        {/* «ساعات العمل» is a tab of «الإعدادات» now; the old address goes there. */}
        <Route path="working-hours" element={<Navigate to="/hr-settings/working-hours" replace />} />
        <Route
          path="assignments"
          element={
            <RequirePermission permission="attendance.assign">
              <AssignmentsPage />
            </RequirePermission>
          }
        />
        <Route
          path="areas"
          element={
            <RequirePermission permission="attendanceArea.view">
              <AttendanceAreasPage />
            </RequirePermission>
          }
        />
        <Route
          path="mobile-devices"
          element={
            <RequirePermission permission="attendanceMobileDevice.view">
              <MobileDevicesPage />
            </RequirePermission>
          }
        />
        <Route
          path="accounts"
          element={
            <RequirePermission permission="attendanceAccount.view">
              <EmployeeAccountsPage />
            </RequirePermission>
          }
        />
        <Route
          path="punch-attempts"
          element={
            <RequirePermission permission="attendanceAttempt.view">
              <RefusedAttemptsPage />
            </RequirePermission>
          }
        />
        {/* «تسجيل البصمات» — people and fingers onto the reader's branch's machines; nothing else. */}
        <Route
          path="fingerprint-registration"
          element={
            <RequirePermission permission="attendanceFingerprint.register">
              <FingerprintRegistrationPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
