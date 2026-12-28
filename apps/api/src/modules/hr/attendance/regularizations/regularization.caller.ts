// The caller's part in a regularization, read from their effective permissions: one reading for the
// queue's page and for the HR home page that counts it.
import { hasPermission, type AuthContext } from '../../../../shared/types';
import { type RegularizationCallerFlags } from './regularization.service';

export const regularizationCallerFlags = (ctx: AuthContext): RegularizationCallerFlags => ({
  canRequest: hasPermission(ctx, 'attendance.requestRegularization'),
  canDecide: hasPermission(ctx, 'attendance.decideRegularization'),
});
