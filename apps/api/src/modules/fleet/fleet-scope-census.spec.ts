// THE FLEET ROUTE CENSUS — «المفروض الداتا فى كل شاشات الحركة تظهر على حسب فرعه اتوماتيك» (the
// owner, 2026-12-20; design «Every Fleet screen by the reader's branch», A8).
//
// Every route the Fleet module mounts is in EXACTLY ONE list below, with the reason it is there:
//
//   · CONFINED — it answers by the branch of the record it is about (a car's, a driver's HR branch,
//     a card's current car's): its handler hands the caller on (`authContext(req)`) to a
//     `fleet-reach.ts` helper for one of its own route's keys;
//   · ORG_ONLY — a company-wide tool or a multi-car paper: a `fleetOrgWideOnly` guard after its
//     `authorize`, asking every key the route asks organization-wide (A2);
//   · NO_BRANCH — data that has no branch (catalogs, makes, settings, supply contracts).
//
// The routes are read off the REAL routers (`fleetModule.routes`, nested routers included), with
// `authorize` / `authorizeAny` replaced by stand-ins that carry their keys and `asyncHandler` by a
// wrapper that keeps the handler it wraps, so a route added tomorrow fails here until it is
// classified, and a guard or a reach call taken away fails here too. Beside them: no Fleet
// controller calls `scopeSelector(` (it answers `own` for a key not held), and every Fleet file
// authorizer asks the branch helpers.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Router } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type * as WebModule from '../../platform/web';

type Gate = { keys: readonly string[]; any: boolean };
type Fn = (...args: never[]) => unknown;
type Tagged = Fn & { gate?: Gate; inner?: Fn; fleetOrgWide?: Gate };

vi.mock('../../platform/rbac', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  authorize: (key: string): Tagged =>
    Object.assign(() => undefined, { gate: { keys: [key], any: false } }),
  authorizeAny: (...keys: string[]): Tagged =>
    Object.assign(() => undefined, { gate: { keys, any: true } }),
}));

vi.mock('../../platform/web', async (importOriginal) => {
  const real = await importOriginal<typeof WebModule>();
  return {
    ...real,
    asyncHandler: (fn: Parameters<typeof real.asyncHandler>[0]) =>
      Object.assign(real.asyncHandler(fn), { inner: fn }),
  };
});

const { fleetModule } = await import('./fleet.module');
const reach = await import('./fleet-reach');

const HERE = dirname(fileURLToPath(import.meta.url));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
const SOURCES = walk(HERE).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
const textOf = new Map(SOURCES.map((file) => [file, readFileSync(file, 'utf8')]));

type Census = Record<string, string>;

const CONFINED: Census = {
  'DELETE /fleet/accidents/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/accidents/:id/transfers/:transferId':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/availability/:id':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'DELETE /fleet/dealership/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/dealership/:id/image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/driver-extras/:id':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'DELETE /fleet/drivers/:id/license-image':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'DELETE /fleet/fuel-cards/:id':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'DELETE /fleet/fuel-cards/:id/image':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'DELETE /fleet/fuel-cards/movements/:id':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'DELETE /fleet/maintenance/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/notices/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/notices/:id/images/:kind':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/odometer/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/receipts/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/receipts/:id/image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/vehicles/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/vehicles/:id/license-image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'DELETE /fleet/violations/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'GET /fleet/accidents': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/accidents/car-balances':
    "CAR · a projection / picker filtered by its car's branch today",
  'GET /fleet/accidents/summary': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/accidents/transfers':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/availability': "DRV · a list / summary narrowed by the driver's HR branch",
  'GET /fleet/dashboard/now':
    'D · the dashboard: every card over the branches every held key reaches (D)',
  'GET /fleet/dashboard/period':
    'D · the dashboard: every card over the branches every held key reaches (D)',
  'GET /fleet/dealership': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/dealership/:id': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/dealership/:id/image':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/dealership/summary': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/driver-extras': "DRV · a list / summary narrowed by the driver's HR branch",
  'GET /fleet/driver-extras/summary': "DRV · a list / summary narrowed by the driver's HR branch",
  'GET /fleet/drivers': "DRV · a list / summary narrowed by the driver's HR branch",
  'GET /fleet/drivers/:id': "DRV · one record: 404 unless the driver's HR branch is in reach",
  'GET /fleet/drivers/:id/license-image':
    "DRV · one record: 404 unless the driver's HR branch is in reach",
  'GET /fleet/fixed-roster': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/fuel-cards': "CARD · a list / summary narrowed by its card's current car's branch",
  'GET /fleet/fuel-cards/:id':
    "CARD · one record: 404 unless its card's current car's branch is in reach",
  'GET /fleet/fuel-cards/:id/image':
    "CARD · one record: 404 unless its card's current car's branch is in reach",
  'GET /fleet/fuel-cards/:id/image/thumb':
    "CARD · one record: 404 unless its card's current car's branch is in reach",
  'GET /fleet/fuel-cards/:id/password':
    "CARD · one record: 404 unless its card's current car's branch is in reach",
  'GET /fleet/fuel-cards/movements':
    "CARD · a list / summary narrowed by its card's current car's branch",
  'GET /fleet/fuel-cards/summary':
    "CARD · a list / summary narrowed by its card's current car's branch",
  'GET /fleet/licensing': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/maintenance': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/maintenance/alarms': "CAR · a projection / picker filtered by its car's branch today",
  'GET /fleet/maintenance/odometer-bracket':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/notices': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/notices/:id': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/notices/:id/images/:kind':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/notices/summary': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/odometer': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/odometer/alarms': "CAR · a projection / picker filtered by its car's branch today",
  'GET /fleet/odometer/bracket': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/odometer/expected': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/odometer/latest-readings':
    "CAR · a projection / picker filtered by its car's branch today",
  'GET /fleet/odometer/summary': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/people': "DRV · a projection / picker filtered by the driver's HR branch",
  'GET /fleet/receipts': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/receipts/:id': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/receipts/:id/image':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/receipts/summary': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/roster': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/vehicles': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/vehicles/:id': "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/vehicles/:id/license-image':
    "CAR · one record: 404 unless its car's branch today is in reach",
  'GET /fleet/violations': "CAR · a list / summary narrowed by its car's branch today",
  'GET /fleet/violations/rollup': "CAR · a list / summary narrowed by its car's branch today",
  'PATCH /fleet/accidents/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/availability/:id':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'PATCH /fleet/dealership/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/driver-extras/:id':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'PATCH /fleet/drivers/:id':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'PATCH /fleet/fuel-cards/:id':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'PATCH /fleet/fuel-cards/:id/request':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'PATCH /fleet/fuel-cards/movements/:id':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'PATCH /fleet/maintenance/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/notices/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/odometer/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/receipts/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/vehicles/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/violations/:id':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/violations/:id/collected':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/violations/collected':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PATCH /fleet/violations/move':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/accidents':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/accidents/:id/status':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/availability':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'POST /fleet/dealership/:id/image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/driver-extras':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'POST /fleet/drivers':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'POST /fleet/drivers/:id/license-image':
    "DRV · a write: 404 unless the driver's HR branch is in the write key's reach",
  'POST /fleet/fixed-roster':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/fuel-cards':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/fuel-cards/:id/approve':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/fuel-cards/:id/image':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/fuel-cards/:id/image/thumb':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/fuel-cards/transfer':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/fuel-cards/transfers':
    "CARD · a write: 404 unless its card's current car's branch is in the write key's reach",
  'POST /fleet/licensing/mark':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/maintenance':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/maintenance/:id/check-out':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/maintenance/:id/reopen':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/notices':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/notices/:id/done':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/notices/:id/images/:kind':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/odometer':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/receipts':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/receipts/:id/image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/roster':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/vehicles':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/vehicles/:id/license-image':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/vehicles/:id/status':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/violations/driver':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/violations/driver/batch':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/violations/vehicle':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'PUT /fleet/violations/grievance':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
};

const ORG_ONLY: Census = {
  'DELETE /fleet/custody/fund/operations/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'DELETE /fleet/custody/memos/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'DELETE /fleet/license-expenses/:id':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'GET /fleet/custody/dashboard':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/deleted':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/deleted/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/ledger':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/ledger/summary':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/operations/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/replenish/candidates':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/settle/candidates':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/fund/summary':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/memos':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/memos/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/memos/candidates':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/memos/outside':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/memos/summary':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/movements':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/custody/summary':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'GET /fleet/fuel-cards/number-repair': 'ORG · the card-number repair runs over every card (A2)',
  'GET /fleet/go-live': "ORG · the go-live log is the whole company's (A2)",
  'GET /fleet/license-expenses':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'GET /fleet/license-expenses/:id':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'GET /fleet/license-expenses/summary':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'PATCH /fleet/custody/memos/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'PATCH /fleet/license-expenses/:id':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'POST /fleet/custody/fund/charge':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/custody/fund/operations/:id/cancel':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/custody/fund/operations/:id/transfer':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/custody/fund/replenish':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/custody/fund/settle':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/custody/memos':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'POST /fleet/fuel-cards/number-repair/execute':
    'ORG · the card-number repair runs over every card (A2)',
  'POST /fleet/fuel-cards/reconcile': "ORG · the company's fuel sheet covers every card (A2)",
  'POST /fleet/fuel-cards/reconcile/:id/cards':
    "ORG · the company's fuel sheet covers every card (A2)",
  'POST /fleet/fuel-cards/reconcile/:id/decisions':
    "ORG · the company's fuel sheet covers every card (A2)",
  'POST /fleet/fuel-cards/reconcile/:id/links':
    "ORG · the company's fuel sheet covers every card (A2)",
  'POST /fleet/license-expenses':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
};

const NO_BRANCH: Census = {
  'DELETE /fleet/catalog-items/:id': 'NO_BRANCH · a catalog: the company-wide vocabulary',
  'DELETE /fleet/vehicle-contracts/:id':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'DELETE /fleet/vehicle-contracts/:id/deliveries/:deliveryId':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'DELETE /fleet/vehicle-contracts/:id/files/:fileId':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/catalog-items': 'NO_BRANCH · a catalog: the company-wide vocabulary',
  'GET /fleet/custody/paper-settings': "NO_BRANCH · the custody papers' print set-up",
  'GET /fleet/license-expenses/settings': "NO_BRANCH · the licence memo's set-up",
  'GET /fleet/notices/settings/:template': "NO_BRANCH · a notice form's defaults",
  'GET /fleet/vehicle-contracts': 'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/vehicle-contracts/:id': 'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/vehicle-contracts/:id/files/:fileId':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/vehicle-contracts/summary':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/vehicle-contracts/suppliers':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'GET /fleet/vehicle-types': 'NO_BRANCH · makes and their service rules: no branch',
  'GET /fleet/vehicle-types/:id': 'NO_BRANCH · makes and their service rules: no branch',
  'GET /fleet/vehicles/default-branch':
    "NO_BRANCH · the reader's own default branch for a new car: no record",
  'PATCH /fleet/catalog-items/:id': 'NO_BRANCH · a catalog: the company-wide vocabulary',
  'PATCH /fleet/vehicle-contracts/:id': 'NO_BRANCH · a supply contract delivers cars to any branch',
  'PATCH /fleet/vehicle-contracts/:id/deliveries/:deliveryId':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'PATCH /fleet/vehicle-types/:id': 'NO_BRANCH · makes and their service rules: no branch',
  'POST /fleet/catalog-items': 'NO_BRANCH · a catalog: the company-wide vocabulary',
  'POST /fleet/vehicle-contracts': 'NO_BRANCH · a supply contract delivers cars to any branch',
  'POST /fleet/vehicle-contracts/:id/deliveries':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'POST /fleet/vehicle-contracts/:id/files':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'POST /fleet/vehicle-types': 'NO_BRANCH · makes and their service rules: no branch',
  'PUT /fleet/catalog-items/order': 'NO_BRANCH · a catalog: the company-wide vocabulary',
  'PUT /fleet/custody/paper-settings': "NO_BRANCH · the custody papers' print set-up",
  'PUT /fleet/license-expenses/settings': "NO_BRANCH · the licence memo's set-up",
  'PUT /fleet/notices/settings/:template': "NO_BRANCH · a notice form's defaults",
  'PUT /fleet/vehicle-contracts/:id/files/order':
    'NO_BRANCH · a supply contract delivers cars to any branch',
  'PUT /fleet/vehicle-types/order': 'NO_BRANCH · makes and their service rules: no branch',
};

// ── The router, as it is mounted ────────────────────────────────────────────────────────────────

interface Layer {
  name?: string;
  regexp?: RegExp;
  handle: Tagged & { stack?: Layer[] };
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: Tagged }[] };
}

interface MountedRoute {
  route: string;
  gates: Gate[];
  orgWide: Gate[];
  /** Where the org-wide guard sits among the route's handlers, and where the last gate does. */
  orgWideAt: number;
  lastGateAt: number;
  handler: Fn | undefined;
}

/** A nested router's mount path, off the layer's own regexp (`/^\/number-repair\/?(?=\/|$)/i`). */
const mountOf = (layer: Layer): string =>
  (layer.regexp?.source ?? '')
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/');

const normalise = (path: string): string => (path.length > 1 ? path.replace(/\/$/, '') : path);

const routesOf = (prefix: string, router: Router | { stack: Layer[] }): MountedRoute[] =>
  (router.stack as unknown as Layer[]).flatMap((layer): MountedRoute[] => {
    if (layer.route === undefined) {
      return layer.name === 'router' && layer.handle.stack !== undefined
        ? routesOf(`${prefix}${mountOf(layer)}`, { stack: layer.handle.stack })
        : [];
    }
    const { route } = layer;
    const method = Object.keys(route.methods)[0]?.toUpperCase() ?? '?';
    const handles = route.stack.map((s) => s.handle);
    const gateAt = handles.flatMap((h, i) => (h.gate === undefined ? [] : [i]));
    const orgAt = handles.findIndex((h) => h.fleetOrgWide !== undefined);
    return [
      {
        route: `${method} ${normalise(`${prefix}${route.path}`)}`,
        gates: handles.flatMap((h) => (h.gate === undefined ? [] : [h.gate])),
        orgWide: handles.flatMap((h) => (h.fleetOrgWide === undefined ? [] : [h.fleetOrgWide])),
        orgWideAt: orgAt,
        lastGateAt: gateAt.length === 0 ? -1 : (gateAt[gateAt.length - 1] ?? -1),
        handler: handles.map((h) => h.inner).find((inner) => inner !== undefined),
      },
    ];
  });

const MOUNTED = fleetModule.routes.flatMap(({ prefix, router }) => routesOf(prefix, router));
const BY_ROUTE = new Map(MOUNTED.map((r) => [r.route, r]));

// ── What a confined handler must show ───────────────────────────────────────────────────────────

/** Every helper `fleet-reach.ts` exports that narrows or checks by branch. */
const REACH_HELPERS = Object.keys(reach).filter(
  (name) =>
    !['fleetOrgWideOnly', 'fleetOrgWideOnlyAny', 'ODOMETER_OR_WORKSHOP_KEYS'].includes(name) &&
    typeof (reach as Record<string, unknown>)[name] === 'function',
);
// The transformed source calls an import as `(0, __vite_ssr_import_n__.name)(…)`, the file text as
// `name(…)` — both are a call.
const calls = (name: string, source: string): boolean =>
  new RegExp(`\\b${name}\\)?\\(`).test(source);
const callsReach = (source: string): boolean => REACH_HELPERS.some((name) => calls(name, source));
const HANDS_ON = /\bauthContext\)?\(req\)/;

/** The file that exports `name` (a handler), and its text. */
const fileExporting = (name: string): [string, string] | undefined =>
  [...textOf.entries()].find(([, text]) => new RegExp(`export const ${name}\\b`).test(text));

/**
 * A local wrapper the handler calls (`assertMovementReach`), defined in the handler's own file and
 * itself asking a reach helper — the census follows it one level, no further.
 */
const wrappersOf = (handlerSource: string, fileText: string): string[] =>
  [...handlerSource.matchAll(/\b([a-z]\w*)\(/g)].flatMap(([, name]) => {
    const start = fileText.search(new RegExp(`\\nconst ${name} = `));
    return start < 0 ? [] : [fileText.slice(start, fileText.indexOf('\n};', start))];
  });
const wrapperReaches = (handlerSource: string, fileText: string): boolean =>
  wrappersOf(handlerSource, fileText).some(callsReach);

/** The dashboard's two reads hand the caller to the services, which build `dashboardContext`. */
const DASHBOARD_ROUTES = ['GET /fleet/dashboard/now', 'GET /fleet/dashboard/period'];

const keysNamed = (source: string, gates: readonly Gate[]): boolean =>
  /ODOMETER_OR_WORKSHOP_KEYS/.test(source) ||
  gates.some((gate) =>
    gate.keys.some((key) => source.includes(`'${key}'`) || source.includes(`"${key}"`)),
  );

// ── The census ──────────────────────────────────────────────────────────────────────────────────

describe('the Fleet route census — every route in exactly one list, each with a reason', () => {
  const lists = { CONFINED, ORG_ONLY, NO_BRANCH };

  it('reads the real routers (186 routes, nested ones included)', () => {
    expect(MOUNTED.length).toBe(186);
    expect(BY_ROUTE.size, 'no route is mounted twice').toBe(MOUNTED.length);
    expect(BY_ROUTE.has('GET /fleet/fuel-cards/number-repair'), 'a nested router is walked').toBe(
      true,
    );
  });

  it('classifies every mounted route — a new route fails here until it is listed', () => {
    const listed = new Set(Object.values(lists).flatMap((list) => Object.keys(list)));
    expect(MOUNTED.map((r) => r.route).filter((route) => !listed.has(route))).toEqual([]);
  });

  it('lists no route the routers do not mount, and none twice', () => {
    const all = Object.values(lists).flatMap((list) => Object.keys(list));
    expect(all.filter((route) => !BY_ROUTE.has(route))).toEqual([]);
    expect(all.length).toBe(new Set(all).size);
  });

  it('gives every route a reason', () => {
    for (const list of Object.values(lists)) {
      for (const [route, why] of Object.entries(list))
        expect(why.length, route).toBeGreaterThan(20);
    }
  });

  it('counts 117 confined, 38 organization-wide only, 31 with no branch', () => {
    expect([CONFINED, ORG_ONLY, NO_BRANCH].map((list) => Object.keys(list).length)).toEqual([
      117, 38, 31,
    ]);
  });
});

describe('ORG_ONLY — a company-wide tool answers organization-wide holders only (A2)', () => {
  it.each(Object.keys(ORG_ONLY))(
    '%s carries the org-wide guard over every key it asks',
    (route) => {
      const mounted = BY_ROUTE.get(route);
      expect(mounted, route).toBeDefined();
      if (mounted === undefined) return;
      expect(mounted.orgWide, 'exactly one guard').toHaveLength(1);
      const [guard] = mounted.orgWide;
      const keys = [...new Set(mounted.gates.flatMap((gate) => gate.keys))];
      const any = mounted.gates.some((gate) => gate.any);
      expect(guard, 'it asks the keys the route asks, the way it asks them').toEqual({ keys, any });
      expect(mounted.orgWideAt, 'after `authorize`, never instead of it').toBeGreaterThan(
        mounted.lastGateAt,
      );
    },
  );

  it('no other route carries it', () => {
    const others = MOUNTED.filter((r) => !(r.route in ORG_ONLY) && r.orgWide.length > 0);
    expect(others.map((r) => r.route)).toEqual([]);
  });
});

describe('CONFINED — the handler hands the caller to a branch helper for its own key', () => {
  const confined = Object.keys(CONFINED).filter((route) => !DASHBOARD_ROUTES.includes(route));

  it.each(confined)('%s', (route) => {
    const mounted = BY_ROUTE.get(route);
    const handler = mounted?.handler;
    expect(handler, `${route} has an asyncHandler`).toBeDefined();
    if (mounted === undefined || handler === undefined) return;
    const source = handler.toString();
    expect(source, 'it hands the caller on').toMatch(HANDS_ON);
    const [, fileText] = fileExporting(handler.name) ?? ['', ''];
    expect(fileText, `${handler.name} is exported by a Fleet file`).not.toBe('');
    expect(
      callsReach(source) || wrapperReaches(source, fileText),
      'it asks a fleet-reach helper (directly or through a local wrapper)',
    ).toBe(true);
    expect(
      [source, ...wrappersOf(source, fileText)].some((text) => keysNamed(text, mounted.gates)),
      'for one of its own route’s keys',
    ).toBe(true);
  });

  it.each(DASHBOARD_ROUTES)('%s hands the caller to the dashboard context', (route) => {
    const handler = BY_ROUTE.get(route)?.handler;
    expect(handler?.toString()).toMatch(HANDS_ON);
    const context = textOf.get(join(HERE, 'dashboard/dashboard-context.ts')) ?? '';
    const cover = context.slice(context.indexOf('export const dashboardBranches'));
    expect(cover.slice(0, cover.indexOf('\n};')), 'the cover is the branch rule').toMatch(
      /\bfleetReadBranches\(/,
    );
    expect(context, 'the screen sections ask the boards’ selector').toMatch(/\bfleetScope\(ctx/);
  });

  it('NO_BRANCH routes ask no reach (they have none to ask)', () => {
    for (const route of Object.keys(NO_BRANCH)) {
      expect(BY_ROUTE.get(route)?.orgWide, route).toEqual([]);
    }
  });
});

describe('the branch rule has one source', () => {
  it('no Fleet controller, router or dashboard file calls `scopeSelector(`', () => {
    const offenders = SOURCES.filter(
      (file) =>
        /(\.controller|\.routes|dashboard\/[\w-]+)\.ts$/.test(file) &&
        /\bscopeSelector\(/.test(textOf.get(file) ?? ''),
    );
    expect(offenders.map((f) => f.slice(HERE.length + 1))).toEqual([]);
  });

  it('every Fleet file authorizer asks the branch helpers — supply contracts have no branch', () => {
    const BRANCH =
      /\b(canReadCar|canWriteCar|canReadDriver|canWriteDriver|canReadCard|canWriteCard|fleetScope)\)?\(/;
    const authorizers = fleetModule.fileEntityAuthorizers ?? [];
    expect(authorizers.length).toBe(8);
    // The authorizer itself, or the one local helper of its own file it hands the question to.
    const asks = (a: (typeof authorizers)[number]): boolean => {
      const source = a.authorize.toString();
      const file = [...textOf.values()].find((text) =>
        text.includes(`entityType: '${a.entityType}'`),
      );
      return [source, ...wrappersOf(source, file ?? '')].some((text) => BRANCH.test(text));
    };
    const unbranched = authorizers.filter((a) => !asks(a)).map((a) => a.entityType);
    expect(unbranched).toEqual(['vehicleContract']);
  });
});
