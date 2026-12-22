// «شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس» (the owner, 2026-12-14 and 2026-12-20) — where a
// Fleet key reaches, asked in ONE place by every Fleet controller, file authorizer and dashboard read.
//
// Design: docs/12-planning/fleet-module-design.md, «Every Fleet screen by the reader's branch».
//
// THE ANSWER IS A SET OF BRANCHES. `'all'` for an organization-wide grant; otherwise the branch ids
// the grant reaches — its home branch, the branches a multi-branch grant names, and the branch each
// department copy sits in (A6: for Fleet a department grant is its WHOLE branch, never wider); `[]`
// for `own`, `section` or a key not held, which reach no branch at all. The command bar's branch
// (`X-Active-Branch` → `ctx.activeBranchId`) is folded in exactly as `scopeSelector` folds it for
// «السيارات»: an organization grant narrows to it, a multi-branch reach narrows to it when it is one
// of its own, and a choice outside the reach is ignored.
//
// WHY NOT `scopeSelector`. It answers `own` for a key the caller does not hold, and `own` over a
// Fleet collection means «rows I created» — an arbitrary subset that must never decide a read, and
// never a write. Fleet's records belong to a branch (the car's, the driver's, the card's car's), so
// every Fleet controller asks this file instead and the route census spec holds them to it.
//
// THE RECORD KINDS (A1). CAR records are placed by the car's branch TODAY (deleted cars keep their
// branch); a driver fine by `homeVehicleId ?? vehicleId`. DRV records by the driver's HR branch,
// read through the directory seam in one batch call. CARD records by the current car's branch. A
// record with no branch is for organization-wide readers only (A2). An id outside the reach is a
// 404 with the body a missing id answers (A3).
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { Types } from 'mongoose';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from '../../shared/errors';
import { reachOfKey, type AuthContext, type ScopeSelector } from '../../shared/types';
import { auditService } from '../../platform/audit';
import { authContextOrNull } from '../../platform/auth';
import { getDirectoryEmployees } from '../../platform/directory';
import { fleetVehicleRepository } from './vehicles/vehicle.repository';
import { FleetFuelCardModel } from './fuel-cards/fuel-card.model';

/** `'all'` — every branch, and the rows that carry none; otherwise exactly these branches. */
export type FleetBranches = 'all' | readonly string[];

const unique = (ids: Iterable<string>): string[] => [...new Set(ids)];

/**
 * A6 — the branches the key's DEPARTMENT copies sit in. For Fleet a department grant reads and
 * writes its whole branch: a car, a driver or a card belongs to a branch, never to a department, and
 * narrowing to «the cars filed in this department» would show an arbitrary subset. It is never
 * wider than the branch the copy is in.
 *
 * Counted whatever the key's merged scope says — `department`, or `branch` when the same key is
 * ALSO held branch-wide by another grant (a branch role at home beside a department-copy
 * delegation elsewhere): the merge keeps the wider scope, and the copy's branch must not fall out
 * with it. A department grant at home only (no copy listed) is the home department's branch.
 */
export const departmentGrantBranches = (ctx: AuthContext, key: string): string[] => {
  const held = ctx.permissions[key];
  if (held !== 'department' && held !== 'branch') return [];
  const reach = reachOfKey(ctx, key);
  if (reach.departments.length > 0) return unique(reach.departments.map((d) => d.branchId));
  const atHome = held === 'department' && reach.branchIds.length === 0 && ctx.departmentId !== null;
  return atHome && ctx.branchId !== null ? [ctx.branchId] : [];
};

const homeOf = (ctx: AuthContext): string[] => (ctx.branchId === null ? [] : [ctx.branchId]);

/** The branches the grant itself reaches, before the command bar narrows it. */
const grantBranches = (ctx: AuthContext, key: string): FleetBranches => {
  const held = ctx.permissions[key];
  if (held === undefined || held === 'own' || held === 'section') return [];
  if (held === 'organization') return 'all';
  const reach = reachOfKey(ctx, key);
  const beyondHome = reach.branchIds.length > 0 || reach.departments.length > 0;
  if (beyondHome) {
    // A branch grant that names no branch is the HOLDER's home branch: the snapshot lists the
    // branches a grant names and the copies a delegation names, never that home — so a branch
    // role at home beside a copy elsewhere would otherwise lose the home branch. (Only a home
    // grant leaves a `branch` scope with no branch listed: a named or delegated one lists it.)
    const home = held === 'branch' && reach.branchIds.length === 0 ? homeOf(ctx) : [];
    return unique([...reach.branchIds, ...home, ...departmentGrantBranches(ctx, key)]);
  }
  // Nothing listed beyond home: a branch grant is the home branch; a department grant the home
  // department's branch — and no branch at all when the holder sits in no department.
  if (held === 'department') return departmentGrantBranches(ctx, key);
  return homeOf(ctx);
};

/** The command bar's branch, folded in as `scopeSelector` folds it: it only ever narrows. */
const foldActive = (ctx: AuthContext, branches: FleetBranches): FleetBranches => {
  const active = ctx.activeBranchId ?? null;
  if (active === null) return branches;
  if (branches === 'all') return [active];
  return branches.includes(active) ? [active] : branches;
};

/** Where `key` lets the caller READ: `'all'` or the branch ids (A1, A4, A6). */
export const fleetReadBranches = (ctx: AuthContext, key: string): FleetBranches =>
  foldActive(ctx, grantBranches(ctx, key));

/**
 * Where `key` lets the caller WRITE — the same branches as the read: a write is checked against the
 * target's branch, and the command bar narrows a write exactly as it narrows the board it is made
 * from (an organization-wide editor narrowed to «طنطا» edits «طنطا»'s cars, as on «السيارات»).
 */
export const fleetWriteBranches = (ctx: AuthContext, key: string): FleetBranches =>
  foldActive(ctx, grantBranches(ctx, key));

/**
 * The UNION over the keys the caller HOLDS — for a read several keys open (`authorizeAny`). A key
 * the caller does not hold adds nothing; it never contributes another key's reach.
 */
export const fleetReadBranchesAny = (ctx: AuthContext, keys: readonly string[]): FleetBranches => {
  const held = keys.filter((key) => ctx.permissions[key] !== undefined);
  const grants = held.map((key) => grantBranches(ctx, key));
  if (grants.some((g) => g === 'all')) return foldActive(ctx, 'all');
  return foldActive(ctx, unique(grants.flatMap((g) => (g === 'all' ? [] : g))));
};

/** The same union for a write several keys open (`authorizeAny`) — a fuel line's correction. */
export const fleetWriteBranchesAny = (ctx: AuthContext, keys: readonly string[]): FleetBranches =>
  fleetReadBranchesAny(ctx, keys);

/**
 * Does the GRANT of `key` itself reach `branchId` — before the command bar narrows it? `'all'` does.
 * The same rules as every reach here (a bare branch grant is the home branch, a department copy its
 * whole branch, `own` / `section` no branch). It confines nothing: it answers whether a writer's
 * grant covers the full-edit branch (`fleet-full-edit.ts`), whatever the top bar shows.
 */
export const fleetGrantReaches = (ctx: AuthContext, key: string, branchId: string): boolean => {
  const branches = grantBranches(ctx, key);
  return branches === 'all' || branches.includes(branchId);
};

/** Both reaches at once: the branches in `a` AND in `b` (`'all'` is no limit). */
export const fleetBranchesBoth = (a: FleetBranches, b: FleetBranches): FleetBranches => {
  if (a === 'all') return b;
  if (b === 'all') return a;
  return a.filter((id) => b.includes(id));
};

/**
 * The two grants the shared odometer answers open on — the odometer's and the workshop's: the alarm
 * projection, the latest readings and the chain's bracket are each mounted behind both.
 */
export const ODOMETER_OR_WORKSHOP_KEYS: readonly string[] = [
  'fleetOdometer.view',
  'fleetMaintenance.view',
];

/** Is `branchId` inside `branches`? A row with no branch is inside `'all'` only (A2). */
export const branchInReach = (branches: FleetBranches, branchId: string | null): boolean =>
  branches === 'all' || (branchId !== null && branches.includes(branchId));

/** The rows whose own `branchId` is in reach — a projection that carries each car's branch. */
export const rowsInReach = <T extends { branchId: string | null }>(
  rows: readonly T[],
  branches: FleetBranches,
): T[] =>
  branches === 'all' ? [...rows] : rows.filter((row) => branchInReach(branches, row.branchId));

/** Synchronous: may `key` write a record of `branchId`? */
export const fleetWritesBranch = (
  ctx: AuthContext,
  key: string,
  branchId: string | null,
): boolean => branchInReach(fleetWriteBranches(ctx, key), branchId);

/**
 * The repository selector for `key` — for the registry's own repository (branch-scoped by
 * `branchId`) and the boards built on it. `'all'` is an organization selector; a list is a branch
 * selector over exactly those branches; `[]` matches nothing (no home branch to fall back to).
 */
export const fleetScope = (
  ctx: AuthContext,
  key: string,
  mode: 'read' | 'write',
): ScopeSelector => {
  const branches = mode === 'read' ? fleetReadBranches(ctx, key) : fleetWriteBranches(ctx, key);
  const base = { userId: ctx.userId, departmentId: null, sectionId: null };
  if (branches === 'all') return { scope: 'organization', ...base, branchId: ctx.branchId };
  return {
    scope: 'branch',
    ...base,
    branchId: null,
    ...(branches.length > 0 ? { branchIds: [...branches] } : {}),
  };
};

/**
 * A board's own «الفرع» filter, narrowed to the reach (A3): not asked → the reach itself; asked →
 * the asked branches inside the reach, `[]` when none is (an empty page, never another branch's
 * rows). `'all'` leaves the filter as it was asked.
 */
export const confineBranchFilter = (
  asked: readonly string[] | undefined,
  branches: FleetBranches,
): readonly string[] | undefined => {
  if (branches === 'all') return asked;
  if (asked === undefined) return [...branches];
  return asked.filter((id) => branches.includes(id));
};

/** A query whose `branchIds` is narrowed to the reach — every CAR / CARD board's list and totals. */
export const confineQuery = <Q extends { branchIds?: readonly string[] | undefined }>(
  query: Q,
  branches: FleetBranches,
): Q => {
  const branchIds = confineBranchFilter(query.branchIds, branches);
  return branchIds === undefined ? query : { ...query, branchIds: [...branchIds] };
};

/** The cars (deleted ones included) of the reach; `undefined` for `'all'` (no clause). */
export const carIdsInReach = async (branches: FleetBranches): Promise<string[] | undefined> =>
  branches === 'all' ? undefined : fleetVehicleRepository.idsInBranches(branches);

/** Each car's branch today (deleted cars included); a car with none, or unknown, maps to null. */
export const carBranches = (vehicleIds: readonly string[]): Promise<Map<string, string | null>> =>
  fleetVehicleRepository.branchIdsByIds(
    unique(vehicleIds).filter((id) => Types.ObjectId.isValid(id)),
  );

/** Is this car (or a row on no car: `null`) inside the reach? */
export const carInReach = async (
  branches: FleetBranches,
  vehicleId: string | null,
): Promise<boolean> => {
  if (branches === 'all') return true;
  if (vehicleId === null) return false;
  return branchInReach(branches, (await carBranches([vehicleId])).get(vehicleId) ?? null);
};

/** May `key` read this car's records? */
export const canReadCar = (ctx: AuthContext, key: string, vehicleId: string | null) =>
  carInReach(fleetReadBranches(ctx, key), vehicleId);

/** May `key` write this car's records? */
export const canWriteCar = (ctx: AuthContext, key: string, vehicleId: string | null) =>
  carInReach(fleetWriteBranches(ctx, key), vehicleId);

/**
 * A3 — 404, with the body a missing id answers, unless `key` reaches the car (`null`: a record on no
 * car, organization-wide only). `mode` names which reach: a read's or a write's.
 */
export const assertCarReach = async (
  ctx: AuthContext,
  key: string,
  mode: 'read' | 'write',
  vehicleId: string | null,
): Promise<void> => {
  const branches = mode === 'read' ? fleetReadBranches(ctx, key) : fleetWriteBranches(ctx, key);
  if (!(await carInReach(branches, vehicleId))) throw new NotFoundError();
};

/** Every car of a write must be in reach — a transfer's two cars, a batch's cars. */
export const assertCarsWritable = async (
  ctx: AuthContext,
  key: string,
  vehicleIds: readonly (string | null)[],
): Promise<void> => {
  const branches = fleetWriteBranches(ctx, key);
  if (branches === 'all') return;
  if (vehicleIds.some((id) => id === null)) throw new NotFoundError();
  const ids = vehicleIds.filter((id): id is string => id !== null);
  const of = await carBranches(ids);
  if (!ids.every((id) => branchInReach(branches, of.get(id) ?? null))) throw new NotFoundError();
};

// ── Drivers (DRV): the HR branch ─────────────────────────────────────────────

/** Each employee's HR branch, in ONE directory call; an unknown employee maps to null. */
export const driverBranches = async (
  employeeIds: readonly string[],
): Promise<Map<string, string | null>> => {
  const ids = unique(employeeIds).filter((id) => Types.ObjectId.isValid(id));
  if (ids.length === 0) return new Map();
  const found = await getDirectoryEmployees(ids);
  return new Map(ids.map((id) => [id, found.get(id)?.branchId ?? null]));
};

/** The employees among `employeeIds` whose HR branch is in reach (`'all'` keeps every one). */
export const driversInReach = async (
  branches: FleetBranches,
  employeeIds: readonly string[],
): Promise<string[]> => {
  if (branches === 'all') return unique(employeeIds);
  const of = await driverBranches(employeeIds);
  return unique(employeeIds).filter((id) => branchInReach(branches, of.get(id) ?? null));
};

/**
 * A DRV list's clause: the employees a collection holds (`candidates`, one `distinct`) whose HR
 * branch is in reach — `undefined` for `'all'` (no clause at all).
 */
export const employeesInReach = async (
  branches: FleetBranches,
  candidates: () => Promise<readonly string[]>,
): Promise<string[] | undefined> =>
  branches === 'all' ? undefined : driversInReach(branches, await candidates());

/** Is this driver's HR branch inside the reach? An unknown driver (`null`) is `'all'`'s only. */
export const driverInReach = async (
  branches: FleetBranches,
  employeeId: string | null,
): Promise<boolean> => {
  if (branches === 'all') return true;
  if (employeeId === null) return false;
  return branchInReach(branches, (await driverBranches([employeeId])).get(employeeId) ?? null);
};

/** A3 — 404 unless this driver's HR branch is inside `branches`. */
export const assertDriverInReach = async (
  branches: FleetBranches,
  employeeId: string | null,
): Promise<void> => {
  if (!(await driverInReach(branches, employeeId))) throw new NotFoundError();
};

/** May `key` read this driver's records? */
export const canReadDriver = (ctx: AuthContext, key: string, employeeId: string | null) =>
  driverInReach(fleetReadBranches(ctx, key), employeeId);

/** May `key` write this driver's records? */
export const canWriteDriver = (ctx: AuthContext, key: string, employeeId: string | null) =>
  driverInReach(fleetWriteBranches(ctx, key), employeeId);

/** A3 — 404 unless `key` reads this driver. */
export const assertDriverReadable = async (
  ctx: AuthContext,
  key: string,
  employeeId: string | null,
): Promise<void> => {
  if (!(await canReadDriver(ctx, key, employeeId))) throw new NotFoundError();
};

/** A3 — 404 unless `key` writes this driver. */
export const assertDriverWritable = async (
  ctx: AuthContext,
  key: string,
  employeeId: string | null,
): Promise<void> => {
  if (!(await canWriteDriver(ctx, key, employeeId))) throw new NotFoundError();
};

// ── Fuel cards (CARD): the current car's branch ─────────────────────────────

/** Each card's branch — its current car's (a deleted car by its last branch); none → null. */
export const cardBranches = async (
  cardIds: readonly string[],
): Promise<Map<string, string | null>> => {
  const ids = unique(cardIds).filter((id) => Types.ObjectId.isValid(id));
  if (ids.length === 0) return new Map();
  const cards = await FleetFuelCardModel.find({
    _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
  })
    .select({ vehicleId: 1 })
    .lean<{ _id: Types.ObjectId; vehicleId?: Types.ObjectId | null }[]>()
    .exec();
  const carOf = new Map(
    cards.map((card) => [String(card._id), card.vehicleId == null ? null : String(card.vehicleId)]),
  );
  const branchOf = await carBranches([...carOf.values()].filter((id): id is string => id !== null));
  return new Map(
    ids.map((id) => {
      const car = carOf.get(id) ?? null;
      return [id, car === null ? null : (branchOf.get(car) ?? null)];
    }),
  );
};

/** Is every one of these cards inside `branches`? A card on no car is `'all'`'s only. */
export const cardsInReach = async (
  branches: FleetBranches,
  cardIds: readonly string[],
): Promise<boolean> => {
  if (branches === 'all') return true;
  if (cardIds.length === 0) return true;
  const of = await cardBranches(cardIds);
  return cardIds.every((id) => branchInReach(branches, of.get(id) ?? null));
};

/** May `key` read this card? */
export const canReadCard = (ctx: AuthContext, key: string, cardId: string) =>
  cardsInReach(fleetReadBranches(ctx, key), [cardId]);

/** May `key` write this card? */
export const canWriteCard = (ctx: AuthContext, key: string, cardId: string) =>
  cardsInReach(fleetWriteBranches(ctx, key), [cardId]);

/** A3 — 404 unless `key` reaches every one of these cards (`mode`: a read's or a write's reach). */
export const assertCardReach = async (
  ctx: AuthContext,
  key: string,
  mode: 'read' | 'write',
  cardIds: readonly string[],
): Promise<void> => {
  const branches = mode === 'read' ? fleetReadBranches(ctx, key) : fleetWriteBranches(ctx, key);
  if (!(await cardsInReach(branches, cardIds))) throw new NotFoundError();
};

// ── Company-wide tools (A2): organization-wide holders only ─────────────────

/** A route guard that names the keys it asks for — read by the route census spec. */
export type FleetOrgWideGuard = RequestHandler & { fleetOrgWide: { keys: string[]; any: boolean } };

const orgWideGuard = (keys: string[], any: boolean): FleetOrgWideGuard => {
  const guard = (req: Request, _res: Response, next: NextFunction): void => {
    const ctx = authContextOrNull(req);
    if (ctx === null) {
      next(new UnauthenticatedError());
      return;
    }
    const wide = (key: string): boolean => ctx.permissions[key] === 'organization';
    if (any ? keys.some(wide) : keys.every(wide)) {
      next();
      return;
    }
    // The same denial row `authorize` writes, naming the key whose company-wide grant was missing.
    void auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
      action: 'permissionDenied',
      changes: [
        { field: 'permission', old: null, new: `${keys.join(any ? '|' : '+')}@organization` },
      ],
    });
    next(new ForbiddenError());
  };
  return Object.assign(guard, { fleetOrgWide: { keys, any } });
};

/**
 * A company-wide tool or a multi-car paper (the custody fund and its memos, licence-expense memos,
 * the fuel-sheet reconcile, the card-number repair, the go-live log): 403 unless EVERY listed key is
 * held organization-wide. After `authorize`, never instead of it.
 */
export const fleetOrgWideOnly = (...keys: [string, ...string[]]): FleetOrgWideGuard =>
  orgWideGuard(keys, false);

/** The same, for a route several keys open (`authorizeAny`): one of them organization-wide. */
export const fleetOrgWideOnlyAny = (...keys: [string, ...string[]]): FleetOrgWideGuard =>
  orgWideGuard(keys, true);
