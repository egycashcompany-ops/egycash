// Purchase requests on management's desk (`platform/approvals/decision-desk.ts`; docs/12-planning/
// executive-module-design.md §5). The list says what waits and for how long; whether the reader may
// decide is `actionsFor`, the record's own answer, and deciding is `decide`, the record's own act.
import {
  APPROVAL_PENDING,
  DecideAdministrationPurchaseRequestSchema,
  ymdOf,
} from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  waitsOnManagement,
} from '../../../../platform/approvals';
import { PURCHASE_REQUEST_APPROVAL_TYPE } from '../../shared/approvals';
import { statusesWhere } from '../../shared/lifecycle';
import { purchaseRequestEntityRef } from './purchase-request-audit';
import { administrationPurchaseRequestRepository } from './purchase-request.repository';
import { administrationPurchaseRequestService } from './purchase-request.service';

export const registerPurchaseRequestDesk = (): void =>
  registerDecisionDesk({
    requestType: PURCHASE_REQUEST_APPROVAL_TYPE,
    waiting: async (ctx) => {
      // The whole company's, whatever the reader's own reach: the screen's permission is what
      // opened the list, and a row says no more than who asked and for how many items.
      const { items } = await administrationPurchaseRequestRepository.list({
        filter: { status: { $in: statusesWhere(APPROVAL_PENDING) } },
        page: 1,
        pageSize: DECISION_DESK_SCAN,
        sortBy: 'submittedAt',
        sortDir: 'asc',
        sortableFields: ['submittedAt'],
      });
      const rows = await inBatches(items, async (doc) => {
        const trail = await administrationPurchaseRequestService.trailFor(doc, ctx);
        if (trail === null || !waitsOnManagement(trail)) return [];
        const decide = administrationPurchaseRequestService
          .actionsFor(doc, ctx, trail, false)
          .find((action) => action.key === 'decide');
        const id = String(doc._id);
        return [
          {
            id,
            number: doc.number,
            requesterName: doc.requesterName,
            departmentName: doc.requester.departmentName ?? null,
            branchId: String(doc.branchId),
            detail: {
              kind: 'purchaseRequest' as const,
              lineCount: doc.lines.length,
              neededBy: doc.neededBy === null ? null : ymdOf(doc.neededBy),
            },
            waitingSince: (doc.submittedAt ?? doc.createdAt).toISOString(),
            path: `/administration/purchase-requests/${id}`,
            // Stepping in by the override is an act of the record's own page, which says so.
            mayDecide: trail.viewerMayDecide && decide?.enabled === true,
            version: doc.__v,
          },
        ];
      });
      return rows.flat();
    },
    decide: async (id, input, ctx) => {
      await administrationPurchaseRequestService.decide(
        id,
        DecideAdministrationPurchaseRequestSchema.parse(input),
        ctx,
      );
    },
    waitsOn: (id) => administrationPurchaseRequestService.awaitedApprovers(id),
    recordOf: purchaseRequestEntityRef,
  });
