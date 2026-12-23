// Leave requests on management's desk (`platform/approvals/decision-desk.ts`; docs/12-planning/
// executive-module-design.md §5): the ones on an approval chain that has reached the company's own
// rung. A request with its line manager or with HR is on that desk, not this one.
import { ymdOf } from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  waitsOnManagement,
} from '../../../../platform/approvals';
import { departmentRepository } from '../../../../platform/organization/departments/department.repository';
import { leaveTypeRepository } from '../leave-types';
import { leaveCallerFlags } from './leave-request.caller';
import { leaveRequestRepository } from './leave-request.repository';
import { LEAVE_REQUEST_TYPE, leaveRequestService } from './leave-request.service';

export const registerLeaveRequestDesk = (): void =>
  registerDecisionDesk({
    requestType: LEAVE_REQUEST_TYPE,
    waiting: async (ctx) => {
      const { items } = await leaveRequestRepository.list({
        filter: { status: 'pendingApproval' },
        page: 1,
        pageSize: DECISION_DESK_SCAN,
        sortBy: 'createdAt',
        sortDir: 'asc',
        sortableFields: ['createdAt'],
      });
      const waiting = (
        await inBatches(items, async (request) => {
          const trail = await leaveRequestService.trailFor(request, ctx);
          return trail !== null && waitsOnManagement(trail) ? [{ request, trail }] : [];
        })
      ).flat();
      if (waiting.length === 0) return [];

      const departmentIds = waiting.flatMap(({ request }) =>
        request.departmentId === null ? [] : [String(request.departmentId)],
      );
      const [types, departments] = await Promise.all([
        leaveTypeRepository.listAll(),
        departmentRepository.findByIdsSystem([...new Set(departmentIds)]),
      ]);
      const typeNames = new Map(types.map((type) => [String(type._id), type.name]));
      const departmentNames = new Map(departments.map((d) => [String(d._id), d.name]));
      return waiting.map(({ request, trail }) => {
        const id = String(request._id);
        return {
          id,
          number: null,
          requesterName: request.employeeName,
          departmentName: departmentNames.get(String(request.departmentId)) ?? null,
          branchId: request.branchId === null ? null : String(request.branchId),
          detail: {
            kind: 'leaveRequest' as const,
            leaveType: typeNames.get(String(request.typeId)) ?? null,
            startDate: ymdOf(request.startDate),
            endDate: ymdOf(request.endDate),
            days: request.days,
          },
          waitingSince: request.createdAt.toISOString(),
          path: `/leave/requests/${id}`,
          // Nobody decides their own leave (leave design C7), whatever rung they stand on.
          mayDecide:
            trail.viewerMayDecide &&
            (request.employeeUserId === null || String(request.employeeUserId) !== ctx.userId),
          version: request.__v ?? 0,
        };
      });
    },
    decide: async (id, { decision, comment, version }, ctx) => {
      await leaveRequestService.decide(
        ctx,
        id,
        decision,
        { version, ...(comment === null ? {} : { comment }) },
        leaveCallerFlags(ctx),
      );
    },
    waitsOn: (id) => leaveRequestService.awaitedApprovers(id),
  });
