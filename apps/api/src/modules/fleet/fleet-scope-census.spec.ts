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
// Over CONFINED, one overlay: FULL_EDIT — the full writes on «السيارات» and «السائقين», which
// answer only a full writer (organization-wide, or a grant reaching the full-edit branch): a
// `fleetFullEditOnly` guard on the route's own key, after its `authorize` (owner, 2026-12-22).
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
import { FLEET_FULL_EDIT_KEYS, FLEET_ORG_WIDE_SCREENS } from '@ecms/contracts';
import type * as WebModule from '../../platform/web';

type Gate = { keys: readonly string[]; any: boolean };
type Fn = (...args: never[]) => unknown;
type FullEdit = { keys: readonly string[] };
type Tagged = Fn & { gate?: Gate; inner?: Fn; fleetOrgWide?: Gate; fleetFullEdit?: FullEdit };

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
const { NAVIGATION_CATALOG } = await import('../../seed-navigation');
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
  'GET /fleet/people':
    "DRV · names every driver (A5); phone, address and hire date only inside the HR branch's reach",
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
  'GET /fleet/violations':
    "LIST · organization-wide view: every row; any other reader: the «مجهول» drivers' fines on his cars and the ones he named (R2, R3)",
  'GET /fleet/violations/:id/driver-choices':
    "CAR · 404 unless the fine's car (home first) is in the nameDriver key's reach; the drivers of that car's branch",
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
  'PATCH /fleet/drivers/employee/:employeeId/license-expiry':
    "DRV · a write: 404 unless the driver's HR branch is in manage's reach, or in the narrow key's reach cut to the view reach",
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
  'PATCH /fleet/violations/:id/driver':
    "CAR · a write: 404 unless the fine's car (home first) is in the nameDriver key's reach",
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
  'POST /fleet/drivers/employee/:employeeId/license-image':
    "DRV · a write: 404 unless the driver's HR branch is in manage's reach, or in the narrow key's reach cut to the view reach",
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
  'POST /fleet/vehicles/:id/license-image/fix':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
  'POST /fleet/vehicles/:id/status':
    "CAR · a write: 404 unless its car's branch today is in the write key's reach",
};

// «ميقدرش يعمل اى اكشن غير انه يغير اسمه السواق» (owner, 2026-12-14 and 2026-12-21, R4).
const VIOLATIONS_ORG =
  'ORG · the violations ledger, its totals and every write on it are company-wide; a branch user only names unknown drivers (owner, 2026-12-21, R4)';

const ORG_ONLY: Census = {
  'DELETE /fleet/custody/fund/operations/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'DELETE /fleet/custody/memos/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'DELETE /fleet/license-expenses/:id':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'DELETE /fleet/violations/:id': VIOLATIONS_ORG,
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
  'GET /fleet/violations/rollup': VIOLATIONS_ORG,
  'PATCH /fleet/custody/memos/:id':
    "ORG · the custody fund, its memos and movements span every branch's cars (A2)",
  'PATCH /fleet/license-expenses/:id':
    'ORG · a licence-expense memo covers several cars of several branches (A2)',
  'PATCH /fleet/violations/:id': VIOLATIONS_ORG,
  'PATCH /fleet/violations/:id/collected': VIOLATIONS_ORG,
  'PATCH /fleet/violations/collected': VIOLATIONS_ORG,
  'PATCH /fleet/violations/move': VIOLATIONS_ORG,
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
  'POST /fleet/violations/driver': VIOLATIONS_ORG,
  'POST /fleet/violations/driver/batch': VIOLATIONS_ORG,
  'POST /fleet/violations/vehicle': VIOLATIONS_ORG,
  'PUT /fleet/violations/grievance': VIOLATIONS_ORG,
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
  'GET /fleet/edit-rights':
    "NO_BRANCH · the caller's own full-edit rights, from his grants and one company setting: no record",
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
  'PATCH /fleet/settings/values':
    "NO_BRANCH · «إعدادات الحركة»'s company-wide values: the screen's own key, at any scope; the full-edit branch's name organization-wide only",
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

// «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ
// انتهاء الرخصه» (owner, 2026-12-22). Every route here is ALSO in CONFINED: the guard adds to the
// branch rule and replaces none of it.
const FULL_EDIT_CAR =
  'FULL · «السيارات»: a branch user outside the full-edit branch changes nothing on a car (owner, 2026-12-22)';
const FULL_EDIT_DRIVER =
  'FULL · «السائقين»: a branch user outside the full-edit branch changes a driver only through the two licence routes (owner, 2026-12-22)';

const FULL_EDIT: Census = {
  'DELETE /fleet/drivers/:id/license-image': FULL_EDIT_DRIVER,
  'DELETE /fleet/vehicles/:id': FULL_EDIT_CAR,
  'DELETE /fleet/vehicles/:id/license-image': FULL_EDIT_CAR,
  'PATCH /fleet/drivers/:id': FULL_EDIT_DRIVER,
  'PATCH /fleet/vehicles/:id': FULL_EDIT_CAR,
  'POST /fleet/drivers': FULL_EDIT_DRIVER,
  'POST /fleet/drivers/:id/license-image': FULL_EDIT_DRIVER,
  'POST /fleet/vehicles': FULL_EDIT_CAR,
  'POST /fleet/vehicles/:id/license-image': FULL_EDIT_CAR,
  'POST /fleet/vehicles/:id/license-image/fix': FULL_EDIT_CAR,
  'POST /fleet/vehicles/:id/status': FULL_EDIT_CAR,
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
  fullEdit: FullEdit[];
  /** Where the full-edit guard sits among the route's handlers. */
  fullEditAt: number;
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
    const fullAt = handles.findIndex((h) => h.fleetFullEdit !== undefined);
    return [
      {
        route: `${method} ${normalise(`${prefix}${route.path}`)}`,
        gates: handles.flatMap((h) => (h.gate === undefined ? [] : [h.gate])),
        orgWide: handles.flatMap((h) => (h.fleetOrgWide === undefined ? [] : [h.fleetOrgWide])),
        orgWideAt: orgAt,
        lastGateAt: gateAt.length === 0 ? -1 : (gateAt[gateAt.length - 1] ?? -1),
        fullEdit: handles.flatMap((h) => (h.fleetFullEdit === undefined ? [] : [h.fleetFullEdit])),
        fullEditAt: fullAt,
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
    // `fleetGrantReaches` answers whether a grant covers the full-edit branch, and
    // `fleetBranchesBoth` intersects two reaches already asked: neither asks a grant to confine.
    ![
      'fleetOrgWideOnly',
      'fleetOrgWideOnlyAny',
      'fleetGrantReaches',
      'fleetBranchesBoth',
      'ODOMETER_OR_WORKSHOP_KEYS',
    ].includes(name) && typeof (reach as Record<string, unknown>)[name] === 'function',
);
// The transformed source calls an import as `(0,name)(…)`, the file text as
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

// ── The checks, as named predicates (each answers what is wrong; nothing means it passes) ───────
// They are kept apart from the `it`s so the census can prove it bites: the last block feeds each
// one a counter-example it must refuse.

/** The mounted routes no list classifies. */
const unclassified = (routes: readonly string[], lists: readonly Census[]): string[] => {
  const listed = new Set(lists.flatMap((list) => Object.keys(list)));
  return routes.filter((route) => !listed.has(route));
};

/** What is wrong with an ORG_ONLY route's guard. */
const orgGuardFaults = (
  mounted: Pick<MountedRoute, 'gates' | 'orgWide' | 'orgWideAt' | 'lastGateAt'>,
): string[] => {
  if (mounted.gates.length === 0) return ['the route has no `authorize`'];
  if (mounted.orgWide.length !== 1) return [`${mounted.orgWide.length} org-wide guards, not one`];
  const faults: string[] = [];
  const [guard] = mounted.orgWide;
  const keys = [...new Set(mounted.gates.flatMap((gate) => gate.keys))].sort();
  const any = mounted.gates.some((gate) => gate.any);
  if (guard?.any !== any || [...new Set(guard.keys)].sort().join() !== keys.join())
    faults.push('the guard does not ask the keys the route asks, the way it asks them');
  if (mounted.orgWideAt <= mounted.lastGateAt)
    faults.push('the guard sits before `authorize` (or instead of it)');
  return faults;
};

/** Routes outside ORG_ONLY that carry the org-wide guard all the same. */
const strayGuards = (routes: readonly MountedRoute[], orgOnly: Census): string[] =>
  routes.filter((r) => !(r.route in orgOnly) && r.orgWide.length > 0).map((r) => r.route);

/** What is wrong with a FULL_EDIT route's guard: one, on the route's one key, after `authorize`. */
const fullEditFaults = (
  mounted: Pick<MountedRoute, 'gates' | 'fullEdit' | 'fullEditAt' | 'lastGateAt'>,
): string[] => {
  if (mounted.gates.length === 0) return ['the route has no `authorize`'];
  if (mounted.fullEdit.length !== 1)
    return [`${mounted.fullEdit.length} full-edit guards, not one`];
  const faults: string[] = [];
  const keys = mounted.gates.flatMap((gate) => gate.keys);
  const [guard] = mounted.fullEdit;
  if (keys.length !== 1 || guard?.keys.join() !== keys.join())
    faults.push('the guard does not ask the one key the route asks');
  if (mounted.fullEditAt <= mounted.lastGateAt)
    faults.push('the guard sits before `authorize` (or instead of it)');
  return faults;
};

/** Routes outside FULL_EDIT that carry the full-edit guard all the same. */
const strayFullEdit = (routes: readonly MountedRoute[], fullEdit: Census): string[] =>
  routes.filter((r) => !(r.route in fullEdit) && r.fullEdit.length > 0).map((r) => r.route);

/**
 * The routes that MUST be in FULL_EDIT, read off the routers: every route gated by one key of
 * `FLEET_FULL_EDIT_KEYS` alone (`authorize`, not `authorizeAny`). A new car or driver write fails
 * until it is listed. The go-live log (`authorizeAny`, ORG_ONLY) and the two narrow licence routes
 * (`authorizeAny` with their own keys) are not such routes.
 */
const fullEditRoutes = (routes: readonly MountedRoute[]): string[] =>
  routes
    .filter(
      (r) =>
        r.gates.length === 1 &&
        r.gates[0]?.any === false &&
        (FLEET_FULL_EDIT_KEYS as readonly string[]).includes(r.gates[0].keys[0] ?? ''),
    )
    .map((r) => r.route)
    .sort();

/** What is wrong with a CONFINED handler, read off its source and its file's text. */
const confinementFaults = (source: string, fileText: string, gates: readonly Gate[]): string[] => {
  const faults: string[] = [];
  if (!HANDS_ON.test(source)) faults.push('it does not hand the caller on (`authContext(req)`)');
  if (!callsReach(source) && !wrapperReaches(source, fileText))
    faults.push('it asks no fleet-reach helper, directly or through a local wrapper');
  if (![source, ...wrappersOf(source, fileText)].some((text) => keysNamed(text, gates)))
    faults.push('it names none of its own route’s keys');
  return faults;
};

/** A Fleet controller, router or dashboard file that reaches past the branch rule. */
const BRANCH_RULE_HOLDER = /(\.controller|\.routes|dashboard\/[\w-]+)\.ts$/;
const callsScopeSelector = (file: string, text: string): boolean =>
  BRANCH_RULE_HOLDER.test(file) && /\bscopeSelector\)?\(/.test(text);

/** A file authorizer asks the full-edit rule for a write — the car's and the driver's (D6). */
const authorizerAsksFullEdit = (source: string): boolean =>
  /\bfleetEditsFullyNow\)?\(/.test(source);

/** A file authorizer asks a branch helper — itself, or the one local helper it hands over to. */
const BRANCH_ASK =
  /\b(canReadCar|canWriteCar|canReadDriver|canWriteDriver|canReadCard|canWriteCard|fleetScope)\)?\(/;
const authorizerAsksBranch = (source: string, fileText: string): boolean =>
  [source, ...wrappersOf(source, fileText)].some((text) => BRANCH_ASK.test(text));

// ── The census ──────────────────────────────────────────────────────────────────────────────────

const LISTS: readonly Census[] = [CONFINED, ORG_ONLY, NO_BRANCH];
const ROUTES = MOUNTED.map((r) => r.route);

describe('the Fleet route census — every route in exactly one list, each with a reason', () => {
  it('reads the real routers (193 routes, nested ones included)', () => {
    expect(MOUNTED.length).toBe(193);
    expect(BY_ROUTE.size, 'no route is mounted twice').toBe(MOUNTED.length);
    expect(BY_ROUTE.has('GET /fleet/fuel-cards/number-repair'), 'a nested router is walked').toBe(
      true,
    );
  });

  it('classifies every mounted route — a new route fails here until it is listed', () => {
    expect(unclassified(ROUTES, LISTS)).toEqual([]);
  });

  it('lists no route the routers do not mount, and none twice', () => {
    const all = LISTS.flatMap((list) => Object.keys(list));
    expect(all.filter((route) => !BY_ROUTE.has(route))).toEqual([]);
    expect(all.length).toBe(new Set(all).size);
  });

  it('gives every route a reason', () => {
    for (const list of LISTS) {
      for (const [route, why] of Object.entries(list))
        expect(why.length, route).toBeGreaterThan(20);
    }
  });

  it('counts 112 confined, 48 organization-wide only, 33 with no branch', () => {
    expect(LISTS.map((list) => Object.keys(list).length)).toEqual([112, 48, 33]);
  });
});

describe('FULL_EDIT — a full write on «السيارات» or «السائقين» answers a full writer only', () => {
  it('lists exactly the routes gated by one full-edit key — a new car or driver write fails here', () => {
    expect(Object.keys(FULL_EDIT).sort()).toEqual(fullEditRoutes(MOUNTED));
    expect(Object.keys(FULL_EDIT)).toHaveLength(11);
  });

  it('is an overlay: every route is also CONFINED', () => {
    expect(Object.keys(FULL_EDIT).filter((route) => !(route in CONFINED))).toEqual([]);
  });

  it('gives every route a reason', () => {
    for (const [route, why] of Object.entries(FULL_EDIT))
      expect(why.length, route).toBeGreaterThan(20);
  });

  it.each(Object.keys(FULL_EDIT))(
    '%s carries the full-edit guard on its own key, after `authorize`',
    (route) => {
      const mounted = BY_ROUTE.get(route);
      expect(mounted, route).toBeDefined();
      if (mounted !== undefined) expect(fullEditFaults(mounted)).toEqual([]);
    },
  );

  it('no other route carries it — the two licence routes are open to a restricted writer', () => {
    expect(strayFullEdit(MOUNTED, FULL_EDIT)).toEqual([]);
    for (const route of [
      'PATCH /fleet/drivers/employee/:employeeId/license-expiry',
      'POST /fleet/drivers/employee/:employeeId/license-image',
    ]) {
      expect(BY_ROUTE.get(route)?.gates, route).toEqual([
        {
          keys: [
            route.includes('expiry')
              ? 'fleetDriver.editLicenseExpiry'
              : 'fleetDriver.uploadLicenseImage',
            'fleetDriver.manage',
          ],
          any: true,
        },
      ]);
    }
  });

  it('the car and driver file authorizers ask it for a write, so the platform file routes do too', () => {
    const authorizers = fleetModule.fileEntityAuthorizers ?? [];
    const asks = authorizers
      .filter((a) => authorizerAsksFullEdit(a.authorize.toString()))
      .map((a) => a.entityType)
      .sort();
    expect(asks).toEqual(['driverProfile', 'vehicle']);
  });
});

describe('ORG_ONLY — a company-wide tool answers organization-wide holders only (A2)', () => {
  it.each(Object.keys(ORG_ONLY))(
    '%s carries the org-wide guard over every key it asks, after `authorize`',
    (route) => {
      const mounted = BY_ROUTE.get(route);
      expect(mounted, route).toBeDefined();
      if (mounted !== undefined) expect(orgGuardFaults(mounted)).toEqual([]);
    },
  );

  it('no other route carries it', () => {
    expect(strayGuards(MOUNTED, ORG_ONLY)).toEqual([]);
  });
});

describe('the menu — a company-wide screen is listed to organization-wide holders only (A2)', () => {
  // `FLEET_ORG_WIDE_SCREENS`, declared as the manifest's `orgWideScreens`: the navigation lists such
  // a row only to a holder of its key at organization scope. Each is a real Fleet menu row keyed on
  // a key an ORG_ONLY route guards company-wide — the marker hides nothing a branch holder could
  // read there: every read behind it is already a 403 to him.
  const menuKey = new Map(
    NAVIGATION_CATALOG.flatMap((category) => category.apps).map((row) => [
      row.route,
      row.permission,
    ]),
  );
  const guardedOrgWide = new Set(
    Object.keys(ORG_ONLY).flatMap((route) =>
      (BY_ROUTE.get(route)?.orgWide ?? []).flatMap((gate) => gate.keys),
    ),
  );
  const companyWideRow = (route: string): boolean => guardedOrgWide.has(menuKey.get(route) ?? '-');

  it("the manifest declares the contracts' list", () => {
    expect(fleetModule.orgWideScreens).toEqual(FLEET_ORG_WIDE_SCREENS);
  });

  it.each([...FLEET_ORG_WIDE_SCREENS])('%s is a menu row on a company-wide-only key', (route) => {
    expect(menuKey.has(route), `${route} is a menu row`).toBe(true);
    expect(companyWideRow(route), `${menuKey.get(route)} is guarded org-wide`).toBe(true);
  });

  it('refuses a row that is not a menu row, or whose key no ORG_ONLY route guards', () => {
    expect(companyWideRow('/fleet/custody/log')).toBe(false);
    expect(companyWideRow('/fleet/vehicles')).toBe(false);
    expect(companyWideRow('/fleet/receipts')).toBe(false);
  });
});

describe('CONFINED — the handler hands the caller to a branch helper for its own key', () => {
  const confined = Object.keys(CONFINED).filter((route) => !DASHBOARD_ROUTES.includes(route));

  it.each(confined)('%s', (route) => {
    const mounted = BY_ROUTE.get(route);
    const handler = mounted?.handler;
    expect(handler, `${route} has an asyncHandler`).toBeDefined();
    if (mounted === undefined || handler === undefined) return;
    const [, fileText] = fileExporting(handler.name) ?? ['', ''];
    expect(fileText, `${handler.name} is exported by a Fleet file`).not.toBe('');
    expect(confinementFaults(handler.toString(), fileText, mounted.gates)).toEqual([]);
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
    const offenders = SOURCES.filter((file) => callsScopeSelector(file, textOf.get(file) ?? ''));
    expect(offenders.map((f) => f.slice(HERE.length + 1))).toEqual([]);
  });

  it('every Fleet file authorizer asks the branch helpers — supply contracts have no branch', () => {
    const authorizers = fleetModule.fileEntityAuthorizers ?? [];
    expect(authorizers.length).toBe(8);
    const fileOf = (entityType: string): string =>
      [...textOf.values()].find((text) => text.includes(`entityType: '${entityType}'`)) ?? '';
    const unbranched = authorizers
      .filter((a) => !authorizerAsksBranch(a.authorize.toString(), fileOf(a.entityType)))
      .map((a) => a.entityType);
    expect(unbranched).toEqual(['vehicleContract']);
  });
});

// ── The census has teeth — each check refuses a counter-example ─────────────────────────────────
// A check that passes everything proves nothing. Each predicate above is fed the real route it
// passes and a broken copy it must refuse: a route left out of the lists, a handler that skips the
// branch helper, a guard moved or narrowed, a controller asking `scopeSelector(`, an authorizer
// with no branch helper.

describe('the census has teeth — each check refuses a counter-example', () => {
  const NOTICES = 'GET /fleet/notices';
  const noticeGates: Gate[] = [{ keys: ['fleetNotice.view'], any: false }];
  // The transformed handler's shape: an import is called as `(0,name)(…)`.
  const synthetic = (body: string): string => `async (req, res) => {\n${body}\n}`;
  const ctxLine = 'const ctx = (0,authContext)(req);';

  it('a route dropped from its list is unclassified', () => {
    const { [NOTICES]: dropped, ...rest } = CONFINED;
    expect(dropped).toBeDefined();
    expect(unclassified(ROUTES, [rest, ORG_ONLY, NO_BRANCH])).toEqual([NOTICES]);
  });

  it('the real notices list passes; stripped of its reach calls it fails', () => {
    const mounted = BY_ROUTE.get(NOTICES);
    const source = mounted?.handler?.toString() ?? '';
    const [, fileText] = fileExporting('listNotices') ?? ['', ''];
    expect(confinementFaults(source, fileText, mounted?.gates ?? [])).toEqual([]);
    // What a hasty edit leaves: `fleetNoticeService.list(query, ctx)`, the caller still handed on.
    const stripped = source.replace(
      /\(0,\s*(?:[\w$]+\.)?confineQuery\)\(query, \(0,\s*(?:[\w$]+\.)?fleetReadBranches\)\(ctx, ["']fleetNotice\.view["']\)\)/,
      'query',
    );
    expect(stripped, 'the edit applied').not.toBe(source);
    expect(confinementFaults(stripped, fileText, mounted?.gates ?? [])).toEqual([
      'it asks no fleet-reach helper, directly or through a local wrapper',
      'it names none of its own route’s keys',
    ]);
  });

  it('a handler that does not hand the caller on is refused', () => {
    const source = synthetic(`const reach = (0,fleetReadBranches)(req.auth, 'fleetNotice.view');`);
    expect(confinementFaults(source, '', noticeGates)).toEqual([
      'it does not hand the caller on (`authContext(req)`)',
    ]);
  });

  it('a handler that names its key but asks no helper is refused', () => {
    const source = synthetic(
      `${ctxLine}\nconst allowed = ctx.permissions['fleetNotice.view'] !== undefined;`,
    );
    expect(confinementFaults(source, '', noticeGates)).toEqual([
      'it asks no fleet-reach helper, directly or through a local wrapper',
    ]);
  });

  it('a handler that only intersects two reaches, or asks only a grant’s cover, is refused', () => {
    for (const line of [
      `const reach = (0,fleetBranchesBoth)('all', ['b1']); // 'fleetNotice.view'`,
      `const full = (0,fleetGrantReaches)(ctx, 'fleetNotice.view', 'b1');`,
    ]) {
      expect(confinementFaults(synthetic(`${ctxLine}\n${line}`), '', noticeGates), line).toEqual([
        'it asks no fleet-reach helper, directly or through a local wrapper',
      ]);
    }
  });

  it('a handler that asks the helper for another screen’s key is refused', () => {
    const source = synthetic(
      `${ctxLine}\nconst reach = (0,fleetReadBranches)(ctx, 'fleetDriver.view');`,
    );
    expect(confinementFaults(source, '', noticeGates)).toEqual([
      'it names none of its own route’s keys',
    ]);
  });

  it('a local wrapper counts only when it asks a helper itself', () => {
    const source = synthetic(`${ctxLine}\nawait checkNotice(ctx, 'fleetNotice.view');`);
    const asks = '\nconst checkNotice = (ctx, key) => {\n  return fleetReadBranches(ctx, key);\n};';
    const idle = '\nconst checkNotice = (ctx, key) => {\n  return ctx.permissions[key];\n};';
    expect(confinementFaults(source, asks, noticeGates)).toEqual([]);
    expect(confinementFaults(source, idle, noticeGates)).toEqual([
      'it asks no fleet-reach helper, directly or through a local wrapper',
    ]);
  });

  it('an org-wide guard taken away, doubled, narrowed, loosened or put first is refused', () => {
    const route = Object.keys(ORG_ONLY)[0] ?? '';
    const real = BY_ROUTE.get(route);
    expect(real, route).toBeDefined();
    if (real === undefined) return;
    expect(orgGuardFaults(real)).toEqual([]);
    const [guard] = real.orgWide;
    if (guard === undefined) return;
    expect(orgGuardFaults({ ...real, orgWide: [] })).toEqual(['0 org-wide guards, not one']);
    expect(orgGuardFaults({ ...real, orgWide: [guard, guard] })).toEqual([
      '2 org-wide guards, not one',
    ]);
    expect(orgGuardFaults({ ...real, orgWide: [{ ...guard, keys: ['fleetOther.view'] }] })).toEqual(
      ['the guard does not ask the keys the route asks, the way it asks them'],
    );
    expect(orgGuardFaults({ ...real, orgWide: [{ ...guard, any: !guard.any }] })).toEqual([
      'the guard does not ask the keys the route asks, the way it asks them',
    ]);
    expect(orgGuardFaults({ ...real, orgWideAt: real.lastGateAt - 1 })).toEqual([
      'the guard sits before `authorize` (or instead of it)',
    ]);
    expect(orgGuardFaults({ ...real, gates: [] })).toEqual(['the route has no `authorize`']);
  });

  it('a full-edit guard taken away, doubled, put first or on another key is refused', () => {
    const route = 'PATCH /fleet/vehicles/:id';
    const real = BY_ROUTE.get(route);
    expect(real, route).toBeDefined();
    if (real === undefined) return;
    expect(fullEditFaults(real)).toEqual([]);
    const [guard] = real.fullEdit;
    if (guard === undefined) return;
    expect(fullEditFaults({ ...real, fullEdit: [] })).toEqual(['0 full-edit guards, not one']);
    expect(fullEditFaults({ ...real, fullEdit: [guard, guard] })).toEqual([
      '2 full-edit guards, not one',
    ]);
    expect(fullEditFaults({ ...real, fullEdit: [{ keys: ['fleetVehicle.delete'] }] })).toEqual([
      'the guard does not ask the one key the route asks',
    ]);
    expect(fullEditFaults({ ...real, fullEditAt: real.lastGateAt - 1 })).toEqual([
      'the guard sits before `authorize` (or instead of it)',
    ]);
    expect(fullEditFaults({ ...real, gates: [] })).toEqual(['the route has no `authorize`']);
  });

  it('a full-edit guard on a route outside FULL_EDIT is a stray; a car write left out is missed', () => {
    const notices = BY_ROUTE.get(NOTICES);
    if (notices === undefined) throw new Error(NOTICES);
    const guarded = { ...notices, fullEdit: [{ keys: ['fleetNotice.view'] }] };
    expect(
      strayFullEdit([...MOUNTED.filter((r) => r.route !== NOTICES), guarded], FULL_EDIT),
    ).toEqual([NOTICES]);
    // A new car write on `fleetVehicle.edit` is required in the list as soon as it is mounted.
    const added = {
      ...notices,
      route: 'POST /fleet/vehicles/:id/plate',
      gates: [{ keys: ['fleetVehicle.edit'], any: false }],
    };
    expect(fullEditRoutes([...MOUNTED, added])).toContain('POST /fleet/vehicles/:id/plate');
    expect(
      authorizerAsksFullEdit('async (ctx) => (0,hasPermission)(ctx, "fleetVehicle.edit")'),
    ).toBe(false);
  });

  it('a guard on a route outside ORG_ONLY is a stray', () => {
    const notices = BY_ROUTE.get(NOTICES);
    if (notices === undefined) throw new Error(NOTICES);
    const guarded = { ...notices, orgWide: notices.gates };
    expect(strayGuards([...MOUNTED.filter((r) => r.route !== NOTICES), guarded], ORG_ONLY)).toEqual(
      [NOTICES],
    );
  });

  it('a controller, router or dashboard file calling `scopeSelector(` is an offender', () => {
    const text = "const sel = scopeSelector(ctx, 'fleetNotice.view');";
    expect(callsScopeSelector(join(HERE, 'notices/notice.controller.ts'), text)).toBe(true);
    expect(callsScopeSelector(join(HERE, 'notices/notice.routes.ts'), text)).toBe(true);
    expect(callsScopeSelector(join(HERE, 'dashboard/dashboard-context.ts'), text)).toBe(true);
    expect(callsScopeSelector(join(HERE, 'notices/notice.controller.ts'), 'fleetScope(ctx)')).toBe(
      false,
    );
  });

  it('a file authorizer with no branch helper is refused', () => {
    const bare = 'async (ctx, id) => {\n  return (await Model.findById(id)) !== null;\n}';
    const asks = 'async (ctx, id) => {\n  return (0,canReadCar)(ctx, id);\n}';
    expect(authorizerAsksBranch(bare, '')).toBe(false);
    expect(authorizerAsksBranch(asks, '')).toBe(true);
  });
});
