// Purchase orders on management's desk (`platform/approvals/decision-desk.ts`; docs/12-planning/
// executive-module-design.md §5; P4 plan §11.4), after the purchase requests'
// (`purchase-request-desk.ts`). ONE DESK for the orders' ten approval types, one per band: the page
// finds a desk and keeps its notes by this name, and asks the engine nothing.
//
// A ROW SAYS NO PRICE TO WHOEVER MAY NOT OPEN THE ORDER (OD-73 A). The page's own permission opens the
// list, so a row always says who buys and how many lines; the supplier and the total only where the
// reader's own `.view` or `.approve` reaches the order.
import {
  DecideAdministrationPurchaseOrderSchema,
  PO_APPROVAL_PENDING,
  fromMinorUnits,
} from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  waitsOnManagement,
} from '../../../../platform/approvals';
import { directoryProfileService } from '../../../../platform/directory';
import { statusesWhere } from '../../shared/lifecycle';
import { purchaseOrderEntityRef } from './purchase-order-audit';
import { opensOrdersOf } from './purchase-order-readers';
import { administrationPurchaseOrderRepository } from './purchase-order.repository';
import { administrationPurchaseOrderService } from './purchase-order.service';

const PURCHASE_ORDER_DESK = 'administration.purchaseOrder';

export const registerPurchaseOrderDesk = (): void =>
  registerDecisionDesk({
    requestType: PURCHASE_ORDER_DESK,
    waiting: async (ctx) => {
      const { items } = await administrationPurchaseOrderRepository.list({
        filter: { status: { $in: statusesWhere(PO_APPROVAL_PENDING) } },
        page: 1,
        pageSize: DECISION_DESK_SCAN,
        sortBy: 'submittedAt',
        sortDir: 'asc',
        sortableFields: ['submittedAt'],
      });
      const buyers = await directoryProfileService.resolve(
        items.map(({ createdBy }) => String(createdBy)),
      );
      const opens = opensOrdersOf(ctx);
      const rows = await inBatches(items, async (doc) => {
        const trail = await administrationPurchaseOrderService.trailFor(doc, ctx);
        if (trail === null || !waitsOnManagement(trail)) return [];
        const actions = await administrationPurchaseOrderService.actionsFor(doc, ctx, trail);
        const decide = actions.find((action) => action.key === 'decide');
        const id = String(doc._id);
        const buyer = buyers.get(String(doc.createdBy))?.displayName;
        const priced = opens(doc.branchId);
        return [
          {
            id,
            number: doc.number,
            requesterName: buyer?.ar || buyer?.en || '',
            departmentName: null,
            branchId: String(doc.branchId),
            detail: {
              kind: 'purchaseOrder' as const,
              lineCount: doc.lines.length,
              supplierName: priced ? doc.supplier.name : null,
              finalTotal: priced ? fromMinorUnits(doc.finalTotalMinor) : null,
              currency: doc.currency,
            },
            waitingSince: (doc.submittedAt ?? doc.createdAt).toISOString(),
            path: `/administration/purchase-orders/${id}`,
            // Stepping in by the override is an act of the record's own page, which says so.
            mayDecide: trail.viewerMayDecide && decide?.enabled === true,
            version: doc.__v,
          },
        ];
      });
      return rows.flat();
    },
    decide: async (id, input, ctx) => {
      await administrationPurchaseOrderService.decide(
        id,
        DecideAdministrationPurchaseOrderSchema.parse(input),
        ctx,
      );
    },
    waitsOn: (id) => administrationPurchaseOrderService.awaitedApprovers(id),
    recordOf: purchaseOrderEntityRef,
  });
