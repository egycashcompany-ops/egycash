// The caller's leave capabilities, read from their effective permissions: one reading for the HTTP
// layer and for the Files authorizer, so the request page and the file bytes never answer
// differently.
import {
  hasPermission,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { type LeaveCallerFlags } from './leave-request.service';

export const leaveCallerFlags = (ctx: AuthContext): LeaveCallerFlags => ({
  hasApprove: hasPermission(ctx, 'leave.approve'),
  approveScope: hasPermission(ctx, 'leave.approve') ? scopeSelector(ctx, 'leave.approve') : null,
  canCancelApproved: hasPermission(ctx, 'leave.cancelApproved'),
});

/** `leave.view` within its scope, or null for a caller without it. */
export const leaveViewScope = (ctx: AuthContext): ScopeSelector | null =>
  hasPermission(ctx, 'leave.view') ? scopeSelector(ctx, 'leave.view') : null;
