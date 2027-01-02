// Administrative Affairs route subtree «الشئون الإدارية», lazy-loaded as one chunk from App.tsx —
// the same route-based code splitting every module uses (design §13.4).
//
// OWNER RULE: no placeholder surface is ever reachable. A screen is routed here in the SAME slice
// that ships it and joins the navigation catalog at the same moment; until then its URL falls
// through to the module's 404. P1a.W and P1b.W ship the Phase 1 screens, P2.W1 and P2.W2 the
// purchase requests', P3.W1 the requests for quotation, P3.W2 their quotations, P3.W3 the
// procurement policy, P4.W1 the purchase orders, P4.W2 their editor, P4.W3 those awaiting a decision,
// P5.W1a the stock and its movements, P5.W1b the stock adjustments, with those awaiting a decision,
// P5.W1c their editor, P5.W2 the opening balances, P5.W3a the goods receipts and what is still to come,
// P5.W3b their editor, P5.W4a the supplier returns, P5.W4b their editor, P5.W6b the cards of an item and of a
// warehouse, and the integrity report, P6.W1a the material requests, P6.W2 their editor, P6.W3a the stock
// issues, P6.W3b their editor, P6.W4a the stock returns, P6.W4b their editor — each route behind the key its
// endpoint takes:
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
//   /administration/purchase-requests/awaiting-sourcing  administrationPurchaseRequest.view
//                                                (from the register, the RFQs')       P3.W1
//   /administration/purchase-requests/new        administrationPurchaseRequest.view,   P2.W1
//                                                nesting .create (from the register)
//   /administration/purchase-requests/:id        administrationPurchaseRequest.view    P2.W1
//                                                or .approve (from the register, a notice)
//   /administration/purchase-requests/:id/edit   administrationPurchaseRequest.view,   P2.W1
//                                                nesting .edit (from the record)
//   /administration/rfqs            administrationRfq.view                                P3.W1
//   /administration/rfqs/:id        administrationRfq.view    (from the register)         P3.W1
//   /administration/rfqs/:id/edit   administrationRfq.view, nesting .edit                 P3.W1
//                                                (from the record, or the queue's create)
//   /administration/rfqs/:id/quotations/new      administrationRfq.view,               P3.W2
//                                                nesting .edit (from the record)
//   /administration/rfqs/:id/quotations/:quotationId/edit  administrationRfq.view,     P3.W2
//                                                nesting .edit (from the record)
//   /administration/purchase-orders              administrationPurchaseOrder.view      P4.W1
//   /administration/purchase-orders/awaiting-decision  administrationPurchaseOrder.approve
//                                                (from the register, the home's count) P4.W3
//   /administration/purchase-orders/new          administrationPurchaseOrder.view,     P4.W2
//                                                nesting .create (from an RFQ's record)
//   /administration/purchase-orders/:id          administrationPurchaseOrder.view      P4.W1
//                                                or .approve (from the register, a request's
//                                                record or an RFQ's)
//   /administration/purchase-orders/:id/edit     administrationPurchaseOrder.view,     P4.W2
//                                                nesting .edit (from the record)
//   /administration/stock                        administrationStock.view              P5.W1a
//   /administration/stock/movements              administrationStock.view              P5.W1a
//                                                (from the stock, an item's record)
//   /administration/stock/item-card              administrationStock.view              P5.W6b
//                                                (from a balance, an item's record, the movements,
//                                                a warehouse's card)
//   /administration/stock/warehouse-card         administrationStock.view              P5.W6b
//                                                (from the stock, a warehouse)
//   /administration/stock/opening-balances       administrationStock.view              P5.W2
//                                                (from the stock)
//   /administration/stock/opening-balances/new   administrationStock.view, nesting     P5.W2
//                                                .openBalance (from the register)
//   /administration/stock/opening-balances/:id   administrationStock.view              P5.W2
//                                                (from the register, a movement)
//   /administration/stock/opening-balances/:id/edit  administrationStock.view, nesting P5.W2
//                                                .openBalance (from the record)
//   /administration/reports/stock-integrity      administrationStock.view              P5.W6b
//                                                (from the stock; the page asks for the whole company's)
//   /administration/goods-receipts               administrationGoodsReceipt.view       P5.W3a
//   /administration/goods-receipts/receivable    administrationGoodsReceipt.create     P5.W3a
//                                                (from the register, the home's count)
//   /administration/goods-receipts/new           administrationGoodsReceipt.view,      P5.W3b
//                                                nesting .create (from the lines due)
//   /administration/goods-receipts/:id           administrationGoodsReceipt.view       P5.W3a
//                                                (from the register, a draft due, a movement)
//   /administration/goods-receipts/:id/edit      administrationGoodsReceipt.view,      P5.W3b
//                                                nesting .create (from the record)
//   /administration/supplier-returns             administrationSupplierReturn.view     P5.W4a
//   /administration/supplier-returns/new         administrationSupplierReturn.view,    P5.W4b
//                                                nesting .create (from a posted receipt)
//   /administration/supplier-returns/:id         administrationSupplierReturn.view     P5.W4a
//                                                (from the register, a receipt, a movement)
//   /administration/supplier-returns/:id/edit    administrationSupplierReturn.view,    P5.W4b
//                                                nesting .create (from the record)
//   /administration/stock-adjustments            administrationStockAdjustment.view    P5.W1b
//   /administration/stock-adjustments/awaiting-decision  administrationStockAdjustment.approve
//                                                (from the register, the home's count) P5.W1b
//   /administration/stock-adjustments/new        administrationStockAdjustment.view,   P5.W1c
//                                                nesting .create (from the register)
//   /administration/stock-adjustments/:id        administrationStockAdjustment.view    P5.W1b
//                                                or .approve (from the register, a movement)
//   /administration/stock-adjustments/:id/edit   administrationStockAdjustment.view,   P5.W1c
//                                                nesting .create (from the record)
//   /administration/material-requests            administrationMaterialRequest.view    P6.W1a
//   /administration/material-requests/awaiting-decision  administrationMaterialRequest.approve
//                                                (from the register, the home's count) P6.W1a
//   /administration/material-requests/new        administrationMaterialRequest.view,   P6.W2
//                                                nesting .create (from the register)
//   /administration/material-requests/:id        administrationMaterialRequest.view    P6.W1a
//                                                or .approve (from the register)
//   /administration/material-requests/:id/edit   administrationMaterialRequest.view,   P6.W2
//                                                nesting .edit (from the record)
//   /administration/stock-issues                 administrationStockIssue.view         P6.W3a
//   /administration/stock-issues/new             administrationStockIssue.view,        P6.W3b
//                                                nesting .create (from a request's record)
//   /administration/stock-issues/:id             administrationStockIssue.view         P6.W3a
//                                                (from the register, a request's record, a movement)
//   /administration/stock-issues/:id/edit        administrationStockIssue.view,        P6.W3b
//                                                nesting .create (from the record)
//   /administration/stock-returns                administrationStockReturn.view        P6.W4a
//   /administration/stock-returns/new            administrationStockReturn.view,       P6.W4b
//                                                nesting .create (from an issue's record)
//   /administration/stock-returns/:id            administrationStockReturn.view        P6.W4a
//                                                (from the register, an issue's record, a movement)
//   /administration/stock-returns/:id/edit       administrationStockReturn.view,       P6.W4b
//                                                nesting .create (from the record)
//   /administration/procurement-policy  administrationProcurementPolicy.manage             P3.W3
// Creating and editing a warehouse, an item, a unit, a category or a supplier, and filing or
// removing a supplier's paper, are dialogs on the screen, never routes (§13.4 rule 2). A purchase
// request, a request for quotation, a supplier's quotation, a purchase order, a stock adjustment, an opening
// balance, a goods receipt, a supplier return, a material request, a stock issue and a stock return are the
// eleven documents whose editor is a page, since each holds up to a hundred lines (P2 plan §9.2, P3 plan §9.4,
// P4 plan §9.4, P5 plan §9.4, P6 plan §9.4); their acts — submit, decide, return and cancel, issue and close
// the bidding, replace a quotation's file and withdraw it, post — are dialogs on the record. A request for
// quotation has no `new`: it is made from the queue's lines. A quotation has one, and is read on its RFQ's
// record alone. An order's `new` names the award it is written from in its address, a receipt's the order and
// the store it is of, a supplier return's its receipt, a stock issue's its request, and a stock return's its
// issue. An adjustment, an opening, a receipt, a stock issue and a return of either kind are each edited under
// the key that writes them, for they have no other. Every key is this module's own: no route gates on another
// module's key.
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { AdministrationHomePage } from './pages/AdministrationHomePage';
import { AwaitingDecisionPage } from './pages/AwaitingDecisionPage';
import { AwaitingSourcingPage } from './pages/AwaitingSourcingPage';
import { CatalogsPage } from './pages/CatalogsPage';
import { GoodsReceiptDetailPage } from './pages/GoodsReceiptDetailPage';
import { GoodsReceiptEditorPage } from './pages/GoodsReceiptEditorPage';
import { GoodsReceiptsPage } from './pages/GoodsReceiptsPage';
import { ItemCardPage } from './pages/ItemCardPage';
import { ItemDetailPage } from './pages/ItemDetailPage';
import { ItemsPage } from './pages/ItemsPage';
import { MaterialRequestDetailPage } from './pages/MaterialRequestDetailPage';
import { MaterialRequestEditorPage } from './pages/MaterialRequestEditorPage';
import { MaterialRequestsPage } from './pages/MaterialRequestsPage';
import { OpeningBalanceDetailPage } from './pages/OpeningBalanceDetailPage';
import { OpeningBalanceEditorPage } from './pages/OpeningBalanceEditorPage';
import { OpeningBalancesPage } from './pages/OpeningBalancesPage';
import { ProcurementPolicyPage } from './pages/ProcurementPolicyPage';
import { PurchaseOrderDetailPage } from './pages/PurchaseOrderDetailPage';
import { PurchaseOrderEditorPage } from './pages/PurchaseOrderEditorPage';
import { PurchaseOrdersPage } from './pages/PurchaseOrdersPage';
import { PurchaseRequestDetailPage } from './pages/PurchaseRequestDetailPage';
import { PurchaseRequestEditorPage } from './pages/PurchaseRequestEditorPage';
import { PurchaseRequestsPage } from './pages/PurchaseRequestsPage';
import { QuotationEditorPage } from './pages/QuotationEditorPage';
import { ReceivableLinesPage } from './pages/ReceivableLinesPage';
import { RfqDetailPage } from './pages/RfqDetailPage';
import { RfqEditorPage } from './pages/RfqEditorPage';
import { RfqsPage } from './pages/RfqsPage';
import { StockAdjustmentDetailPage } from './pages/StockAdjustmentDetailPage';
import { StockAdjustmentEditorPage } from './pages/StockAdjustmentEditorPage';
import { StockAdjustmentsPage } from './pages/StockAdjustmentsPage';
import { StockIntegrityPage } from './pages/StockIntegrityPage';
import { StockMovementsPage } from './pages/StockMovementsPage';
import { StockIssueDetailPage } from './pages/StockIssueDetailPage';
import { StockIssueEditorPage } from './pages/StockIssueEditorPage';
import { StockIssuesPage } from './pages/StockIssuesPage';
import { StockReturnDetailPage } from './pages/StockReturnDetailPage';
import { StockReturnEditorPage } from './pages/StockReturnEditorPage';
import { StockReturnsPage } from './pages/StockReturnsPage';
import { StockPage } from './pages/StockPage';
import { SupplierDetailPage } from './pages/SupplierDetailPage';
import { SupplierReturnDetailPage } from './pages/SupplierReturnDetailPage';
import { SupplierReturnEditorPage } from './pages/SupplierReturnEditorPage';
import { SupplierReturnsPage } from './pages/SupplierReturnsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { WarehouseCardPage } from './pages/WarehouseCardPage';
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
        {/* The literals `awaiting-decision`, `awaiting-sourcing` and `new` before `:id`, which would
            swallow them. An approver who holds the approve key alone opens the first from the home's
            count. */}
        <Route
          path="purchase-requests/awaiting-decision"
          element={
            <RequirePermission permission="administrationPurchaseRequest.approve">
              <AwaitingDecisionPage of="request" />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-requests/awaiting-sourcing"
          element={
            <RequirePermission permission="administrationPurchaseRequest.view">
              <AwaitingSourcingPage />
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
        <Route
          path="rfqs"
          element={
            <RequirePermission permission="administrationRfq.view">
              <RfqsPage />
            </RequirePermission>
          }
        />
        <Route
          path="rfqs/:id"
          element={
            <RequirePermission permission="administrationRfq.view">
              <RfqDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="rfqs/:id/edit"
          element={
            <RequirePermission permission="administrationRfq.view">
              <RequirePermission permission="administrationRfq.edit">
                <RfqEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="rfqs/:id/quotations/new"
          element={
            <RequirePermission permission="administrationRfq.view">
              <RequirePermission permission="administrationRfq.edit">
                <QuotationEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="rfqs/:id/quotations/:quotationId/edit"
          element={
            <RequirePermission permission="administrationRfq.view">
              <RequirePermission permission="administrationRfq.edit">
                <QuotationEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="purchase-orders"
          element={
            <RequirePermission permission="administrationPurchaseOrder.view">
              <PurchaseOrdersPage />
            </RequirePermission>
          }
        />
        {/* The literals `awaiting-decision` and `new` before `:id`, which would swallow them. */}
        <Route
          path="purchase-orders/awaiting-decision"
          element={
            <RequirePermission permission="administrationPurchaseOrder.approve">
              <AwaitingDecisionPage of="order" />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-orders/new"
          element={
            <RequirePermission permission="administrationPurchaseOrder.view">
              <RequirePermission permission="administrationPurchaseOrder.create">
                <PurchaseOrderEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        {/* Whoever approves orders opens what they decide, as a purchase request's approver does. */}
        <Route
          path="purchase-orders/:id"
          element={
            <RequirePermission
              anyOf={['administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve']}
            >
              <PurchaseOrderDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="purchase-orders/:id/edit"
          element={
            <RequirePermission permission="administrationPurchaseOrder.view">
              <RequirePermission permission="administrationPurchaseOrder.edit">
                <PurchaseOrderEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock"
          element={
            <RequirePermission permission="administrationStock.view">
              <StockPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock/movements"
          element={
            <RequirePermission permission="administrationStock.view">
              <StockMovementsPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock/item-card"
          element={
            <RequirePermission permission="administrationStock.view">
              <ItemCardPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock/warehouse-card"
          element={
            <RequirePermission permission="administrationStock.view">
              <WarehouseCardPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock/opening-balances"
          element={
            <RequirePermission permission="administrationStock.view">
              <OpeningBalancesPage />
            </RequirePermission>
          }
        />
        {/* The literal `new` before `:id`, which would swallow it. */}
        <Route
          path="stock/opening-balances/new"
          element={
            <RequirePermission permission="administrationStock.view">
              <RequirePermission permission="administrationStock.openBalance">
                <OpeningBalanceEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock/opening-balances/:id"
          element={
            <RequirePermission permission="administrationStock.view">
              <OpeningBalanceDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock/opening-balances/:id/edit"
          element={
            <RequirePermission permission="administrationStock.view">
              <RequirePermission permission="administrationStock.openBalance">
                <OpeningBalanceEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        {/* The guard knows the key and not its scope, so the page asks for the whole company's itself. */}
        <Route
          path="reports/stock-integrity"
          element={
            <RequirePermission permission="administrationStock.view">
              <StockIntegrityPage />
            </RequirePermission>
          }
        />
        <Route
          path="goods-receipts"
          element={
            <RequirePermission permission="administrationGoodsReceipt.view">
              <GoodsReceiptsPage />
            </RequirePermission>
          }
        />
        {/* The literals `receivable` and `new` before `:id`, which would swallow them. The first lists
            orders, so it opens under the key that receives them, whoever reads the receipts. */}
        <Route
          path="goods-receipts/receivable"
          element={
            <RequirePermission permission="administrationGoodsReceipt.create">
              <ReceivableLinesPage />
            </RequirePermission>
          }
        />
        <Route
          path="goods-receipts/new"
          element={
            <RequirePermission permission="administrationGoodsReceipt.view">
              <RequirePermission permission="administrationGoodsReceipt.create">
                <GoodsReceiptEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="goods-receipts/:id"
          element={
            <RequirePermission permission="administrationGoodsReceipt.view">
              <GoodsReceiptDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="goods-receipts/:id/edit"
          element={
            <RequirePermission permission="administrationGoodsReceipt.view">
              <RequirePermission permission="administrationGoodsReceipt.create">
                <GoodsReceiptEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="supplier-returns"
          element={
            <RequirePermission permission="administrationSupplierReturn.view">
              <SupplierReturnsPage />
            </RequirePermission>
          }
        />
        <Route
          path="supplier-returns/new"
          element={
            <RequirePermission permission="administrationSupplierReturn.view">
              <RequirePermission permission="administrationSupplierReturn.create">
                <SupplierReturnEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="supplier-returns/:id"
          element={
            <RequirePermission permission="administrationSupplierReturn.view">
              <SupplierReturnDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="supplier-returns/:id/edit"
          element={
            <RequirePermission permission="administrationSupplierReturn.view">
              <RequirePermission permission="administrationSupplierReturn.create">
                <SupplierReturnEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock-adjustments"
          element={
            <RequirePermission permission="administrationStockAdjustment.view">
              <StockAdjustmentsPage />
            </RequirePermission>
          }
        />
        {/* The literals `awaiting-decision` and `new` before `:id`, which would swallow them. */}
        <Route
          path="stock-adjustments/awaiting-decision"
          element={
            <RequirePermission permission="administrationStockAdjustment.approve">
              <AwaitingDecisionPage of="adjustment" />
            </RequirePermission>
          }
        />
        <Route
          path="stock-adjustments/new"
          element={
            <RequirePermission permission="administrationStockAdjustment.view">
              <RequirePermission permission="administrationStockAdjustment.create">
                <StockAdjustmentEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        {/* Whoever approves adjustments opens what they decide, as an order's approver does. */}
        <Route
          path="stock-adjustments/:id"
          element={
            <RequirePermission
              anyOf={[
                'administrationStockAdjustment.view',
                'administrationStockAdjustment.approve',
              ]}
            >
              <StockAdjustmentDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock-adjustments/:id/edit"
          element={
            <RequirePermission permission="administrationStockAdjustment.view">
              <RequirePermission permission="administrationStockAdjustment.create">
                <StockAdjustmentEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="material-requests"
          element={
            <RequirePermission permission="administrationMaterialRequest.view">
              <MaterialRequestsPage />
            </RequirePermission>
          }
        />
        {/* The literals `awaiting-decision` and `new` before `:id`, which would swallow them. */}
        <Route
          path="material-requests/awaiting-decision"
          element={
            <RequirePermission permission="administrationMaterialRequest.approve">
              <AwaitingDecisionPage of="material" />
            </RequirePermission>
          }
        />
        <Route
          path="material-requests/new"
          element={
            <RequirePermission permission="administrationMaterialRequest.view">
              <RequirePermission permission="administrationMaterialRequest.create">
                <MaterialRequestEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        {/* Whoever approves requests opens what they decide, as a purchase request's approver does. */}
        <Route
          path="material-requests/:id"
          element={
            <RequirePermission
              anyOf={[
                'administrationMaterialRequest.view',
                'administrationMaterialRequest.approve',
              ]}
            >
              <MaterialRequestDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="material-requests/:id/edit"
          element={
            <RequirePermission permission="administrationMaterialRequest.view">
              <RequirePermission permission="administrationMaterialRequest.edit">
                <MaterialRequestEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock-issues"
          element={
            <RequirePermission permission="administrationStockIssue.view">
              <StockIssuesPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock-issues/new"
          element={
            <RequirePermission permission="administrationStockIssue.view">
              <RequirePermission permission="administrationStockIssue.create">
                <StockIssueEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock-issues/:id"
          element={
            <RequirePermission permission="administrationStockIssue.view">
              <StockIssueDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock-issues/:id/edit"
          element={
            <RequirePermission permission="administrationStockIssue.view">
              <RequirePermission permission="administrationStockIssue.create">
                <StockIssueEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock-returns"
          element={
            <RequirePermission permission="administrationStockReturn.view">
              <StockReturnsPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock-returns/new"
          element={
            <RequirePermission permission="administrationStockReturn.view">
              <RequirePermission permission="administrationStockReturn.create">
                <StockReturnEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="stock-returns/:id"
          element={
            <RequirePermission permission="administrationStockReturn.view">
              <StockReturnDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="stock-returns/:id/edit"
          element={
            <RequirePermission permission="administrationStockReturn.view">
              <RequirePermission permission="administrationStockReturn.create">
                <StockReturnEditorPage />
              </RequirePermission>
            </RequirePermission>
          }
        />
        <Route
          path="procurement-policy"
          element={
            <RequirePermission permission="administrationProcurementPolicy.manage">
              <ProcurementPolicyPage />
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
