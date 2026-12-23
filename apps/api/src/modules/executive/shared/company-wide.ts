// Every screen of this module speaks for the whole company, so its keys count only at
// `organization` scope: a branch manager given `executiveOverview.view` for one branch must not
// read the other branches' figures through it.
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { auditService } from '../../../platform/audit';
import { authContextOrNull, authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { ForbiddenError, UnauthenticatedError } from '../../../shared/errors';

const heldForTheCompany =
  (key: string): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const ctx = authContextOrNull(req);
    if (ctx === null) {
      next(new UnauthenticatedError());
      return;
    }
    if (ctx.permissions[key] === 'organization') {
      next();
      return;
    }
    // The denial row `authorize` writes, naming the key whose company-wide grant was missing.
    void auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
      action: 'permissionDenied',
      changes: [{ field: 'permission', old: null, new: `${key}@organization` }],
    });
    next(new ForbiddenError());
  };

/** The three gates of every route here: signed in, holds the key, holds it for the company. */
export const companyWide = (key: string): RequestHandler[] => [
  authenticate,
  authorize(key),
  heldForTheCompany(key),
];
