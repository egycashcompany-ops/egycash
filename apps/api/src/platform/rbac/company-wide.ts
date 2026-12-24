// The gate of a route that speaks for the whole company, whose key counts only at `organization`
// scope: a branch manager given a key for one branch must not read or change through it what
// belongs to every branch. `authorize` alone passes a key held at any scope, and leaves the rest to
// a data filter — which a module whose records carry no branch does not have.
//
// The Senior Management module's first (`modules/executive`), the platform's since Marketing's
// every route asks for the same. Below the route, `assertOrganizationScope`
// (`shared/base/org-authority.ts`) says it again where a caller may arrive by another way.
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../../shared/errors';
import { scopeOf } from '../../shared/types';
import { auditService } from '../audit';
import { authContextOrNull, authenticate } from '../auth';
import { authorizeAny } from './rbac.middleware';

const heldForTheCompany =
  (keys: readonly string[]): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const ctx = authContextOrNull(req);
    if (ctx === null) {
      next(new UnauthenticatedError());
      return;
    }
    if (keys.some((key) => scopeOf(ctx, key) === 'organization')) {
      next();
      return;
    }
    // The denial row `authorize` writes, naming the keys whose company-wide grant was missing.
    void auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
      action: 'permissionDenied',
      changes: [
        {
          field: 'permission',
          old: null,
          new: keys.map((key) => `${key}@organization`).join('|'),
        },
      ],
    });
    next(new ForbiddenError());
  };

/** The three gates of such a route: signed in, holds one of the keys, holds it for the company. */
export const companyWide = (...keys: [string, ...string[]]): RequestHandler[] => [
  authenticate,
  authorizeAny(...keys),
  heldForTheCompany(keys),
];
