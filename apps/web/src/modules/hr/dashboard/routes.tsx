// `/hr-dashboard` (lazy-loaded): HR's home page. Its own key opens the page; each panel on it rides
// the key of the list it counts.
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../../platform/router/RequirePermission';
import { NotFoundPage } from '../../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../../platform/layout/AppShell';
import { HrDashboardPage } from './pages/HrDashboardPage';

export default function HrDashboardRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route
          index
          element={
            <RequirePermission permission="hrDashboard.view">
              <HrDashboardPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
