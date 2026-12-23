// Senior management route subtree «الإدارة العليا», lazy-loaded as one chunk from App.tsx — the
// route-based code splitting every module uses. Six screens behind three keys, the ones
// `seed-navigation.ts` opens their sidebar rows with:
//   /executive, /branches, /departments, /brief   executiveOverview.view
//   /decisions                                    executiveDecision.view
//   /follow-ups                                   executiveDiary.view
import { type ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { ExecutiveBranchesPage } from './pages/ExecutiveBranchesPage';
import { ExecutiveBriefPage } from './pages/ExecutiveBriefPage';
import { ExecutiveDecisionsPage } from './pages/ExecutiveDecisionsPage';
import { ExecutiveDepartmentsPage } from './pages/ExecutiveDepartmentsPage';
import { ExecutiveFollowUpsPage } from './pages/ExecutiveFollowUpsPage';
import { ExecutiveOverviewPage } from './pages/ExecutiveOverviewPage';

const overview = (page: ReactNode): JSX.Element => (
  <RequirePermission permission="executiveOverview.view">{page}</RequirePermission>
);

export default function ExecutiveRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={overview(<ExecutiveOverviewPage />)} />
        <Route path="branches" element={overview(<ExecutiveBranchesPage />)} />
        <Route path="departments" element={overview(<ExecutiveDepartmentsPage />)} />
        <Route path="brief" element={overview(<ExecutiveBriefPage />)} />
        <Route
          path="decisions"
          element={
            <RequirePermission permission="executiveDecision.view">
              <ExecutiveDecisionsPage />
            </RequirePermission>
          }
        />
        <Route
          path="follow-ups"
          element={
            <RequirePermission permission="executiveDiary.view">
              <ExecutiveFollowUpsPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
