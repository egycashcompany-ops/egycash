// Marketing and Contracts route subtree «إدارة التسويق والتعاقدات», lazy-loaded as one chunk from
// App.tsx (marketing-module-design §10). No placeholder is ever reachable: a screen is routed in the
// slice that ships it and joins the navigation catalog at the same moment.
//   /marketing/clients        marketingClient.view    the register, and «ربط العملاء» on its second tab
//   /marketing/clients/:id    marketingClient.view    (from the register)
//   /marketing/contracts      marketingContract.view  the register of contracts
//   /marketing/contracts/:id  marketingContract.view  (from the register)
//   /marketing/contracts/annexes/:id  marketingContract.view  (from its contract)
//   /marketing/contracts/:id/prices/:tableId  marketingContract.view  (from its contract or its annex;
//                             the prices themselves are answered under `marketingPrice.view`)
//   /marketing/branch-areas   marketingCatalog.view   «تعيين المناطق»
//   /marketing/setup          marketingCatalog.view   services, pricing areas, paper kinds
// Adding, editing, linking, filing a paper and every act on a contract are dialogs, never routes. The module
// has no home page yet: its own address is its 404.
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { AnnexDetailPage } from './pages/AnnexDetailPage';
import { BranchAreasPage } from './pages/BranchAreasPage';
import { ClientDetailPage } from './pages/ClientDetailPage';
import { ClientsPage } from './pages/ClientsPage';
import { ContractDetailPage } from './pages/ContractDetailPage';
import { ContractsPage } from './pages/ContractsPage';
import { PriceTablePage } from './pages/PriceTablePage';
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
          path="contracts"
          element={
            <RequirePermission permission="marketingContract.view">
              <ContractsPage />
            </RequirePermission>
          }
        />
        <Route
          path="contracts/:id"
          element={
            <RequirePermission permission="marketingContract.view">
              <ContractDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="contracts/annexes/:id"
          element={
            <RequirePermission permission="marketingContract.view">
              <AnnexDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="contracts/:id/prices/:tableId"
          element={
            <RequirePermission permission="marketingContract.view">
              <PriceTablePage />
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
