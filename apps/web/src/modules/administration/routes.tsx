// Administrative Affairs route subtree «الشئون الإدارية», lazy-loaded as one chunk from App.tsx —
// the same route-based code splitting every module uses (design §13.4).
//
// OWNER RULE: no placeholder surface is ever reachable. A screen is routed here in the SAME slice
// that ships it and joins the navigation catalog at the same moment; until then its URL falls
// through to the module's 404. P1a.W and P1b.W ship the Phase 1 screens, and P2.W1 and P2.W2 the
// purchase requests', each route behind the key its endpoint takes:
//   /administration                 none (the page decides what to show from the grants)  P1a.W
//   /administration/warehouses      administrationWarehouse.view                          P1a.W
//   /administration/items           administrationItem.view                               P1a.W
//   /administration/items/:id       administrationItem.view   (opened from the register)  P1a.W
//   /administration/catalogs        administrationCatalog.manage                          P1a.W
//   /administration/suppliers       administrationSupplier.view                           P1b.W
//   /administration/suppliers/:id   administrationSupplier.view (from the register)       P1b.W
//   /administration/purchase-requests            administrationPurchaseRequest.view    P2.W1
//   /administration/purchase-requests/awaiting-decision  administrationPurchaseRequest.approve
//                                                (from the register, the home's count) P2.W2
//   /administration/purchase-requests/new        administrationPurchaseRequest.view,   P2.W1
//                                                nesting .create (from the register)
//   /administration/purchase-requests/:id        administrationPurchaseRequest.view    P2.W1
//                                                or .approve (from the register, a notice)
//   /administration/purchase-requests/:id/edit   administrationPurchaseRequest.view,   P2.W1
//                                                nesting .edit (from the record)
// Creating and editing a warehouse, an item, a unit, a category or a supplier, and filing or
// removing a supplier's paper, are dialogs on the screen, never routes (§13.4 rule 2). A purchase
// request is the one document whose editor is a page, since it holds up to a hundred lines, each
// with an item search (P2 plan §9.2); its acts — submit, decide, return, cancel — are dialogs on
// its record. Every key is this module's own: no route gates on another module's key.
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { AdministrationHomePage } from './pages/AdministrationHomePage';
import { AwaitingDecisionPage } from './pages/AwaitingDecisionPage';
import { CatalogsPage } from './pages/CatalogsPage';
import { ItemDetailPage } from './pages/ItemDetailPage';
import { ItemsPage } from './pages/ItemsPage';
import { PurchaseRequestDetailPage } from './pages/PurchaseRequestDetailPage';
import { PurchaseRequestEditorPage } from './pages/PurchaseRequestEditorPage';
import { PurchaseRequestsPage } from './pages/PurchaseRequestsPage';
import { SupplierDetailPage } from './pages/SupplierDetailPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { WarehousesPage } from './pages/WarehousesPage';

export default function AdministrationRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<AdministrationHomePage />} />
        <Route
          path="warehouses"
          element={
            <RequirePermission permission="administrationWarehouse.view">
              <WarehousesPage />
            </RequirePermission>
          }
        />
        <Route
          path="items"
          element={
            <RequirePermission permission="administrationItem.view">
              <ItemsPage />
            </RequirePermission>
          }
        />
        <Route
          path="items/:id"
          element={
            <RequirePermission permission="administrationItem.view">
              <ItemDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="catalogs"
          element={
            <RequirePermission permission="administrationCatalog.manage">
              <CatalogsPage />
            </RequirePermission>
          }
        />
        <Route
          path="suppliers"
          element={
            <RequirePermission permission="administrationSupplier.view">
              <SuppliersPage />
            </RequirePermission>
          }
        />
        <Route
          path="suppliers/:id"
          element={
            <RequirePermission permission="administrationSupplier.view">
              <SupplierDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-requests"
          element={
            <RequirePermission permission="administrationPurchaseRequest.view">
              <PurchaseRequestsPage />
            </RequirePermission>
          }
        />
        {/* The literals `awaiting-decision` and `new` before `:id`, which would swallow them. An
            approver who holds the approve key alone opens the list from the home's count. */}
        <Route
          path="purchase-requests/awaiting-decision"
          element={
            <RequirePermission permission="administrationPurchaseRequest.approve">
              <AwaitingDecisionPage />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-requests/new"
          element={
            <RequirePermission permission="administrationPurchaseRequest.view">
              <RequirePermission permission="administrationPurchaseRequest.create">
                <PurchaseRequestEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        {/* An approver who holds the approve key alone opens what they decide (design §13.4 note ³). */}
        <Route
          path="purchase-requests/:id"
          element={
            <RequirePermission
              anyOf={[
                'administrationPurchaseRequest.view',
                'administrationPurchaseRequest.approve',
              ]}
            >
              <PurchaseRequestDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-requests/:id/edit"
          element={
            <RequirePermission permission="administrationPurchaseRequest.view">
              <RequirePermission permission="administrationPurchaseRequest.edit">
                <PurchaseRequestEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
