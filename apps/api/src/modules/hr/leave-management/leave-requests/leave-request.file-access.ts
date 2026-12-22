// Leave's answer to the Files service's question for a leave request's documents — the medical
// certificate, a supporting paper (ADR-023).
//
//   * READ  — may this caller open the request? The same visibility matrix `GET
//     /hr/leave-requests/:id` applies (R9): the requester, the employee's manager, `leave.view`
//     within its scope, or an approver whose scope covers the employee. Without this answer a
//     leave file was readable by any `file.download` holder and by no approver without it.
//   * WRITE — may this caller attach to it? Only while it is pending, by the requester, the
//     manager or a covering approver — the rule `POST /:id/attachments` already enforced. The
//     break-glass erases reach a decided request's files too: «مسح نهائي» of an employee
//     (`employee.purge`) removes every file they own before it deletes their requests, and
//     `file.purge` is the platform's own erase. Without this, a purged employee's certificates
//     would stay in storage with no request left to answer for them.
//
// No permission is minted here: the authorizer asks only what the leave module already answers.
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../../../shared/errors';
import { type FileEntityAuthorizer } from '../../../../platform/files';
import { hasPermission } from '../../../../shared/types';
import { leaveCallerFlags, leaveViewScope } from './leave-request.caller';
import { leaveRequestService } from './leave-request.service';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** Keys held below Super Admin only when handed out on purpose (break-glass). */
const ERASE_KEYS = ['employee.purge', 'file.purge'] as const;

export const leaveRequestFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'leaveRequest',
  authorize: async ({ ctx, entityId, intent }) => {
    if (!OBJECT_ID.test(entityId)) return false;
    if (intent !== 'read' && ERASE_KEYS.some((key) => hasPermission(ctx, key))) return true;
    const flags = leaveCallerFlags(ctx);
    try {
      if (intent === 'read') {
        await leaveRequestService.getById(entityId, ctx, flags, leaveViewScope(ctx));
      } else {
        await leaveRequestService.attachTarget(ctx, entityId, flags);
      }
      return true;
    } catch (error) {
      if (
        error instanceof NotFoundError ||
        error instanceof ForbiddenError ||
        error instanceof BusinessRuleError
      ) {
        return false;
      }
      throw error;
    }
  },
};
