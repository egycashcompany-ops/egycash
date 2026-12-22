// «السيارات» and «السائقين» for a branch user: no edits, only the licence date and picture (the
// owner, 2026-12-22): «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس
// لسواق او يعدل تاريخ انتهاء الرخصه» — «الكلام دا على اى حد مفتوحله فرع او اتنين بس مش مهندسين او
// الشركة كلها».
//
// Design: docs/12-planning/fleet-module-design.md, ««السيارات» and «السائقين» for a branch user».
//
// A FULL WRITER of a key holds it organization-wide, or his grant reaches the full-edit branch (the
// setting `fleet.edit.fullEditBranchName`, «المهندسين» by default, resolved BY NAME on every
// request, active branches only). The grant is read before the command bar narrows it: a user
// whose branches include the full-edit branch edits in full on ALL his branches («كل فروعه»). Any
// other holder is RESTRICTED, and each full write on the two screens answers him 403. He stays
// confined to his reach as before (Part A); this only takes writes away.
//
// Not in `fleet-reach.ts` on purpose: every function exported there is a reach helper to the route
// census, and this one confines nothing.
import { type NextFunction, type Request, type Response, type RequestHandler } from 'express';
import {
  FLEET_FULL_EDIT_KEYS,
  FleetSettingKeys,
  type FleetEditRightsDto,
  type FleetFullEditKey,
} from '@ecms/contracts';
import { ForbiddenError, UnauthenticatedError } from '../../shared/errors';
import { type AuthContext } from '../../shared/types';
import { auditService } from '../../platform/audit';
import { authContextOrNull } from '../../platform/auth';
import { branchRepository } from '../../platform/organization';
import { settingsService } from '../../platform/settings';
import { fleetGrantReaches } from './fleet-reach';

const ORG = { userId: null, branchId: null };

/**
 * The full-edit branch's id, by name (Arabic or English), active only — or `null`, and then nobody
 * but an organization-wide holder edits in full. The setting is read through the settings cache.
 * Nothing is logged: a name that matches no branch is configuration, not an error.
 */
export const fleetHomeBranchId = async (): Promise<string | null> => {
  const name = await settingsService.resolve<string>(FleetSettingKeys.FullEditBranchName, ORG);
  const branch = await branchRepository.findByName({ ar: name, en: name });
  return branch === null || branch.status !== 'active' ? null : String(branch._id);
};

/**
 * Is the caller a full writer of `key`, given the full-edit branch `home`? Not held: no.
 * Organization-wide: yes. Otherwise: his grant (not the top bar's narrowing) reaches `home`.
 */
export const fleetEditsFully = (
  ctx: AuthContext,
  key: FleetFullEditKey,
  home: string | null,
): boolean => {
  const held = ctx.permissions[key];
  if (held === undefined) return false;
  if (held === 'organization') return true;
  return home !== null && fleetGrantReaches(ctx, key, home);
};

/** One look-up of the full-edit branch per request, however many keys and files ask. */
const homeOf = new WeakMap<AuthContext, Promise<string | null>>();
const homeFor = (ctx: AuthContext): Promise<string | null> => {
  const known = homeOf.get(ctx);
  if (known !== undefined) return known;
  const asked = fleetHomeBranchId();
  homeOf.set(ctx, asked);
  return asked;
};

/** The same answer, resolving the full-edit branch only when the grant needs it. */
export const fleetEditsFullyNow = async (
  ctx: AuthContext,
  key: FleetFullEditKey,
): Promise<boolean> => {
  const held = ctx.permissions[key];
  if (held === undefined) return false;
  if (held === 'organization') return true;
  return fleetEditsFully(ctx, key, await homeFor(ctx));
};

/** Every full-edit key's answer, for `GET /fleet/edit-rights` (the browser never resolves it). */
export const fleetFullEditRights = async (ctx: AuthContext): Promise<FleetEditRightsDto> => {
  const answers = await Promise.all(
    FLEET_FULL_EDIT_KEYS.map(async (key) => [key, await fleetEditsFullyNow(ctx, key)] as const),
  );
  return { full: Object.fromEntries(answers) as Record<FleetFullEditKey, boolean> };
};

/** A route guard that names its key — read by the route census spec. */
export type FleetFullEditGuard = RequestHandler & { fleetFullEdit: { keys: [FleetFullEditKey] } };

/**
 * After `authorize(key)`, before multer and the handler: 403 unless the caller is a full writer of
 * `key`. The denial row is the one `authorize` writes, naming `<key>@fullEdit`.
 */
export const fleetFullEditOnly = (key: FleetFullEditKey): FleetFullEditGuard => {
  const guard = (req: Request, _res: Response, next: NextFunction): void => {
    const ctx = authContextOrNull(req);
    if (ctx === null) {
      next(new UnauthenticatedError());
      return;
    }
    fleetEditsFullyNow(ctx, key).then(
      (full) => {
        if (full) {
          next();
          return;
        }
        void auditService.record({
          entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
          action: 'permissionDenied',
          changes: [{ field: 'permission', old: null, new: `${key}@fullEdit` }],
        });
        next(new ForbiddenError());
      },
      (error: unknown) => {
        next(error);
      },
    );
  };
  return Object.assign(guard, { fleetFullEdit: { keys: [key] as [FleetFullEditKey] } });
};
