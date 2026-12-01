// One scope rule, shared by this module's registers (SEC-3, SEC-2a).
//
// Lifted out of `weapon-license.service.ts` when the licence letters needed the same test, because
// a second copy of a rule about who may write for whom is a rule that drifts in one of the copies.
import { keyReachesBranch, type AuthContext } from '../../../shared/types';

/**
 * May this caller act for somebody HR places in this branch?
 *
 * `keyReachesBranch` is the platform's own rule — the grant must reach the branch AS A WHOLE, the
 * test IT's places apply to a write. Delegated rather than recomputed from a scope selector: that
 * selector carries the caller's HOME branch whatever their scope, so comparing against it would
 * quietly let an `own`-scoped grant write for everybody in their own branch.
 *
 * A branchless employee — HR has placed them nowhere — is reachable only by an organization-wide
 * grant. The alternative would be letting any branch's clerk write them, which is the open
 * direction, and this module's posture is the closed one.
 */
export const mayActForBranch = (
  ctx: AuthContext,
  grant: string,
  branchId: string | null,
): boolean => {
  if (branchId === null) return ctx.permissions[grant] === 'organization';
  return keyReachesBranch(ctx, grant, branchId);
};
