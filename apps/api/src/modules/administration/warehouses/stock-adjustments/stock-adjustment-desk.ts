// Stock adjustments on management's desk (`platform/approvals/decision-desk.ts`; docs/12-planning/
// executive-module-design.md §5; P5 plan §11.4), after the purchase orders' (`purchase-order-desk.ts`).
// NOTHING IS HIDDEN OF A ROW, for nothing in it is priced: whoever opens the page reads who wrote the
// adjustment, how many lines it has and the store it puts right.
import { ADJ_APPROVAL_PENDING, DecideAdministrationStockAdjustmentSchema } from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  waitsOnManagement,
} from '../../../../platform/approvals';
import { directoryProfileService } from '../../../../platform/directory';
import { STOCK_ADJUSTMENT_APPROVAL_TYPE } from '../../shared/approvals';
import { statusesWhere } from '../../shared/lifecycle';
import { stockAdjustmentEntityRef } from './stock-adjustment-audit';
import { administrationStockAdjustmentRepository } from './stock-adjustment.repository';
import { administrationStockAdjustmentService } from './stock-adjustment.service';

export const registerStockAdjustmentDesk = (): void =>
  registerDecisionDesk({
    requestType: STOCK_ADJUSTMENT_APPROVAL_TYPE,
    waiting: async (ctx) => {
      // The whole company's, whatever the reader's own reach: the page's permission opened the list.
      const { items } = await administrationStockAdjustmentRepository.list({
        filter: { status: { $in: statusesWhere(ADJ_APPROVAL_PENDING) } },
        page: 1,
        pageSize: DECISION_DESK_SCAN,
        sortBy: 'submittedAt',
        sortDir: 'asc',
        sortableFields: ['submittedAt'],
      });
      const writers = await directoryProfileService.resolve(
        items.map(({ createdBy }) => String(createdBy)),
      );
      const rows = await inBatches(items, async (doc) => {
        const trail = await administrationStockAdjustmentService.trailFor(doc, ctx);
        if (trail === null || !waitsOnManagement(trail)) return [];
        const decide = administrationStockAdjustmentService
          .actionsFor(doc, ctx, trail)
          .find((action) => action.key === 'decide');
        const id = String(doc._id);
        const writer = writers.get(String(doc.createdBy))?.displayName;
        return [
          {
            id,
            number: doc.number,
            requesterName: writer?.ar || writer?.en || '',
            departmentName: null,
            branchId: String(doc.branchId),
            detail: {
              kind: 'stockAdjustment' as const,
              lineCount: doc.lines.length,
              warehouseName: doc.warehouse.name,
            },
            waitingSince: (doc.submittedAt ?? doc.createdAt).toISOString(),
            path: `/administration/stock-adjustments/${id}`,
            // Stepping in by the override is an act of the record's own page, which says so.
            mayDecide: trail.viewerMayDecide && decide?.enabled === true,
            version: doc.__v,
          },
        ];
      });
      return rows.flat();
    },
    decide: async (id, input, ctx) => {
      await administrationStockAdjustmentService.decide(
        id,
        DecideAdministrationStockAdjustmentSchema.parse(input),
        ctx,
      );
    },
    waitsOn: (id) => administrationStockAdjustmentService.awaitedApprovers(id),
    recordOf: stockAdjustmentEntityRef,
  });
