// Material requests on management's desk (`platform/approvals/decision-desk.ts`; docs/12-planning/
// executive-module-design.md §5; P6 plan §11.3), after the purchase requests' (`purchase-request-desk.ts`).
// NOTHING IS HIDDEN OF A ROW, for nothing in it is priced: whoever opens the page reads who asked, for which
// department, how many lines and of which store.
import { DecideAdministrationMaterialRequestSchema, MR_APPROVAL_PENDING } from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  waitsOnManagement,
} from '../../../../platform/approvals';
import { MATERIAL_REQUEST_APPROVAL_TYPE } from '../../shared/approvals';
import { statusesWhere } from '../../shared/lifecycle';
import { materialRequestEntityRef } from './material-request-audit';
import { administrationMaterialRequestRepository } from './material-request.repository';
import { administrationMaterialRequestService } from './material-request.service';

export const registerMaterialRequestDesk = (): void =>
  registerDecisionDesk({
    requestType: MATERIAL_REQUEST_APPROVAL_TYPE,
    waiting: async (ctx) => {
      // The whole company's, whatever the reader's own reach: the page's permission opened the list.
      const { items } = await administrationMaterialRequestRepository.list({
        filter: { status: { $in: statusesWhere(MR_APPROVAL_PENDING) } },
        page: 1,
        pageSize: DECISION_DESK_SCAN,
        sortBy: 'submittedAt',
        sortDir: 'asc',
        sortableFields: ['submittedAt'],
      });
      const rows = await inBatches(items, async (doc) => {
        const trail = await administrationMaterialRequestService.trailFor(doc, ctx);
        if (trail === null || !waitsOnManagement(trail)) return [];
        const decide = administrationMaterialRequestService
          .actionsFor(doc, ctx, { trail, viewReads: false, draftIssue: false })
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
              kind: 'materialRequest' as const,
              lineCount: doc.lines.length,
              warehouseName: doc.warehouse.name,
            },
            waitingSince: (doc.submittedAt ?? doc.createdAt).toISOString(),
            path: `/administration/material-requests/${id}`,
            // Stepping in by the override is an act of the record's own page, which says so.
            mayDecide: trail.viewerMayDecide && decide?.enabled === true,
            version: doc.__v,
          },
        ];
      });
      return rows.flat();
    },
    decide: async (id, input, ctx) => {
      await administrationMaterialRequestService.decide(
        id,
        DecideAdministrationMaterialRequestSchema.parse(input),
        ctx,
      );
    },
    waitsOn: (id) => administrationMaterialRequestService.awaitedApprovers(id),
    recordOf: materialRequestEntityRef,
  });
