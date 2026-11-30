// Security Administration route subtree «إدارة الأمن», lazy-loaded as one chunk from App.tsx —
// the route-based code splitting every module uses.
//
// One screen so far (SEC-1b):
//   /security/employees   securityEmployee.view
//
// `/security` itself lands on it: the module has nothing else to show yet. SEC-2 onwards add the
// licences, the attachments and the gate logs beside it.
import { Navigate, Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { SecurityEmployeesPage } from './pages/SecurityEmployeesPage';

export default function SecurityRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="employees" replace />} />
        <Route
          path="employees"
          element={
            <RequirePermission permission="securityEmployee.view">
              <SecurityEmployeesPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
