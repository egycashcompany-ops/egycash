// Marketing and Contracts route subtree «إدارة التسويق والتعاقدات», lazy-loaded as one chunk from
// App.tsx (marketing-module-design §10). No placeholder is ever reachable: a screen is routed in the
// slice that ships it and joins the navigation catalog at the same moment. M1:
//   /marketing/clients        marketingClient.view    the register, and «ربط العملاء» on its second tab
//   /marketing/clients/:id    marketingClient.view    (from the register)
//   /marketing/branch-areas   marketingCatalog.view   «تعيين المناطق»
//   /marketing/setup          marketingCatalog.view   services, pricing areas, paper kinds
// Adding, editing, linking and filing a paper are dialogs on their screens, never routes. The module
// has no home page yet: its own address is its 404.
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { BranchAreasPage } from './pages/BranchAreasPage';
import { ClientDetailPage } from './pages/ClientDetailPage';
import { ClientsPage } from './pages/ClientsPage';
import { SetupPage } from './pages/SetupPage';

export default function MarketingRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route
          path="clients"
          element={
            <RequirePermission permission="marketingClient.view">
              <ClientsPage />
            </RequirePermission>
          }
        />
        <Route
          path="clients/:id"
          element={
            <RequirePermission permission="marketingClient.view">
              <ClientDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="branch-areas"
          element={
            <RequirePermission permission="marketingCatalog.view">
              <BranchAreasPage />
            </RequirePermission>
          }
        />
        <Route
          path="setup"
          element={
            <RequirePermission permission="marketingCatalog.view">
              <SetupPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
