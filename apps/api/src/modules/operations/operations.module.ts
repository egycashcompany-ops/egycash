// Operations / Cash Transfer module manifest (design docs/12-planning/operations-module-design.md).
//
// Delivered incrementally exactly as Fleet was. OP-1 registered the module and the domain
// vocabulary; OP-2 (this slice) adds the reference data the legacy "customer/location" model
// normalizes into (banks, bank branches, currencies — discovery §11) and the cash-shipment core
// (the legacy `transactions` row after the approved SPLIT — design §15). Later slices add the
// operations day, crew assignment, vault custody, sequencing, captain execution and reports —
// each extending THIS manifest, never adding a second one.
//
// Boundary (frozen, fleet-module-design.md §9.4): Fleet owns (vehicle, drivers, mission type) per
// day in `fleet_duty_assignments`; Operations attaches its cash-crew and work to that row by id
// and never re-models the roster. Business behaviour is ported from the legacy system by parity
// (operations-legacy-discovery.md) — legacy parity first, improvements second.
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildOperationsBanksRouter } from './banks/bank.routes';
import { buildOperationsBankBranchesRouter } from './bank-branches/bank-branch.routes';
import { buildOperationsCurrenciesRouter } from './currencies/currency.routes';
import { buildOperationsAreasRouter } from './areas/area.routes';
import { buildOperationsShiftTypesRouter } from './shift-types/shift-type.routes';
import { buildOperationsShipmentsRouter } from './shipments/shipment.routes';
import { buildOperationsDaysRouter } from './days/day.routes';
import { buildOperationsCrewRouter } from './crew/crew.routes';
import { buildOperationsStandingCrewRouter } from './standing-crew/standing-crew.routes';
import { registerOperationsClientSource } from './client-source';
import { registerOperationsCompanyFigures } from './company-figures';
import { registerOperationsCurrencySource } from './currency-source';
import { registerOperationsSettings } from './operations.settings';
import { buildOperationsSecuredRouter } from './secured/secured.routes';
import { buildOperationsAssignmentsRouter } from './assignments/assignment.routes';
import { buildOperationsMobileRouter } from './mobile/mobile.routes';
import { buildOperationsReportsRouter } from './reports/report.routes';
import { seedOperations } from './operations.seed';
import { shipmentFileAuthorizer } from './shipments/shipment-files';
// Registers the interim vault-custody provider on the Treasury port at module load
// (see ./treasury-boundary.ts). Importing for the side effect is the platform seam convention.
import './vault/vault-custody.service';

const shipmentPermissions = declarePermissions(
  'operations',
  'operationsShipment',
  { en: 'cash shipments', ar: 'شحنات نقل الأموال' },
  ['view', 'create', 'edit', 'delete'],
  [
    // ONE grant, both directions (the fleet accident close/reopen precedent): the legacy receive
    // toggle confirmed AND un-confirmed delivery from the same cell (contad_app.js:553-566).
    {
      action: 'complete',
      name: { en: 'Complete or reopen a shipment', ar: 'تأكيد تسليم الشحنة أو التراجع عنه' },
    },
  ],
  'operations.shipments',
);

const catalogPermissions = declarePermissions(
  'operations',
  'operationsCatalog',
  { en: 'operations reference data', ar: 'البيانات المرجعية للعمليات' },
  [],
  [
    // One grant for the whole reference surface (the fleet-catalog precedent): banks, branches
    // and currencies are one settings screen, not separately delegable decisions.
    {
      action: 'manage',
      name: { en: 'Manage banks, branches and currencies', ar: 'إدارة البنوك والفروع والعملات' },
    },
  ],
  'operations.catalogs',
);

const crewPermissions = declarePermissions(
  'operations',
  'operationsCrew',
  { en: 'crew board', ar: 'لوحة التشغيلة' },
  ['view'],
  [
    // One grant covers the whole planning surface — assigning, moving and clearing are the same
    // operation on the same board (the fleet-roster precedent).
    { action: 'plan', name: { en: 'Plan the daily crew', ar: 'تخطيط تشغيلة اليوم' } },
    // A separate grant from `plan` (design §16.2): moving a captain's stops around is a decision
    // about EXECUTION ORDER, not about who crews which vehicle.
    {
      action: 'reorder',
      name: { en: "Reorder a captain's shipments", ar: 'إعادة ترتيب شحنات القائد' },
    },
  ],
  'operations.crew-board',
);

const dayPermissions = declarePermissions(
  'operations',
  'operationsDay',
  { en: 'operating days', ar: 'أيام التشغيل' },
  [],
  [
    // Create/open/close are one management decision surface (design §16.2 opsDay.manage).
    {
      action: 'manage',
      name: { en: 'Open and close operating days', ar: 'فتح وإغلاق أيام التشغيل' },
    },
  ],
  'operations.crew-board',
);

const vaultPermissions = declarePermissions(
  'operations',
  'operationsVault',
  { en: 'vault custody', ar: 'عهدة الخزينة' },
  ['view'],
  [
    // The treasury's own two acts. Separate from the Operations grants by design: the legacy
    // screens had different owners, and the Treasury port exists to keep them different.
    { action: 'receive', name: { en: 'Receive into the vault', ar: 'استلام في الخزينة' } },
    {
      action: 'dispatch',
      name: { en: 'Release and dispatch from the vault', ar: 'صرف من الخزينة' },
    },
    // Round 10 — after the vault's ✓ nobody edits a محصنة, «بس صلاحية خاصة تقدر تلغى استلام الخزينة».
    // A grant of its OWN, apart from `receive`: undoing the treasury's signature is a rarer and
    // heavier decision than giving it, so no role holds it unless an administrator grants it (the
    // `super-admin` role holds every key by design — rbac.service.ts keeps it on the full catalog).
    {
      action: 'cancelReceipt',
      name: { en: 'Cancel a vault receipt', ar: 'إلغاء استلام الخزينة' },
    },
  ],
  'operations.vault',
);

const executionPermissions = declarePermissions(
  'operations',
  'operationsExecution',
  { en: 'captain execution', ar: 'تنفيذ القائد' },
  [],
  [
    // The captain's OWN work and only their own — the service resolves "own" from the token's
    // employee, so this grant can never widen into somebody else's day (design §16.2).
    {
      action: 'own',
      name: { en: "Read and run one's own assigned route", ar: 'قراءة وتنفيذ مسار القائد نفسه' },
    },
  ],
  'operations.my-day',
);

registerOperationsSettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerOperationsCompanyFigures();
// The module's banks, for Marketing's client registry to link to (ADR-048).
registerOperationsClientSource();
// Its currencies, which Marketing's prices are written in (marketing-module-design.md §5.2).
registerOperationsCurrencySource();

export const operationsPermissions: PermissionDef[] = [
  ...shipmentPermissions,
  ...catalogPermissions,
  ...crewPermissions,
  ...dayPermissions,
  ...vaultPermissions,
  ...executionPermissions,
];

export const operationsPages: PageDef[] = [
  {
    id: 'operations.shipments',
    moduleId: 'operations',
    name: { en: 'Cash shipments', ar: 'شحنات نقل الأموال' },
    route: '/operations/shipments',
    sortOrder: 10,
  },
  {
    id: 'operations.crew-board',
    moduleId: 'operations',
    name: { en: 'Daily crew board', ar: 'لوحة التشغيلة اليومية' },
    route: '/operations/crew-board',
    sortOrder: 20,
  },
  {
    id: 'operations.vault',
    moduleId: 'operations',
    name: { en: 'Vault custody', ar: 'عهدة الخزينة' },
    route: '/operations/vault',
    sortOrder: 30,
  },
  {
    id: 'operations.my-day',
    moduleId: 'operations',
    name: { en: "Captain's day", ar: 'يوم القائد' },
    route: '/operations/my-day',
    sortOrder: 40,
  },
  {
    id: 'operations.catalogs',
    moduleId: 'operations',
    name: { en: 'Operations reference data', ar: 'البيانات المرجعية للعمليات' },
    route: '/operations/catalogs',
    sortOrder: 90,
  },
];

export const operationsModule: ModuleManifest = {
  id: 'operations',
  name: { en: 'Operations', ar: 'العمليات' },
  // B5 added the two reports under a new `/operations/reports` prefix. They ride the EXISTING
  // `operationsShipment.view` grant — a report is a read of shipments the caller can already see —
  // and store nothing, so no permission or page was added.
  //
  // B6 completes the surface: the vault roll-up joins the reports prefix under the EXISTING
  // `operationsVault.view` grant (Round 14 made it «تقرير البنوك», below), and the legacy
  // `/data_edit` city list arrives as `operations_areas` under the EXISTING catalog grants. One new
  // prefix, one new collection, and still no new permission or page — the catalogs page already
  // owns the reference surface.
  //
  // The standing crew (الطاقم الثابت) follows the same shape a third time: one new prefix, one new
  // collection, no new permission and no new page. It rides `operationsCrew.view` / `.plan`,
  // because deciding who crews which vehicle is one authority whether it is said once or daily.
  //
  // The receipt photo on a shipment is the first Operations file: three routes under the existing
  // shipments prefix, on the EXISTING `operationsShipment.view` / `.edit` grants, plus the file
  // authorizer below. Still no new permission, page or collection.
  //
  // Round 10 adds ONE permission, `operationsVault.cancelReceipt`, on the existing vault page — the
  // owner's «صلاحية خاصة» that undoes a vault receipt — and new routes under the existing
  // `/operations/secured` prefix (the pickup ✓ and its undo on the EXISTING
  // `operationsShipment.complete`, «صرف الخزينة»'s board on the EXISTING `operationsVault.view`).
  // No page and no collection; ONE field on the shipment (the pickup record — absent on older rows,
  // read as their pickup leg says, so no migration: secured-stage.ts) and three on the custody (all
  // optional), and one custody index.
  //
  // Round 12 adds NO permission, page, prefix or collection. «توزيع المحصنات» is
  // `GET`/`POST /operations/secured/distribution` on the EXISTING grants — read under
  // `operationsShipment.view` or `operationsVault.view` (the vault's «تسليم المحصنات» reads it too),
  // saved under `operationsShipment.edit`, assign-delivery's — and the vault's handover is the
  // existing dispatch. «تقرير الخزينة» is `GET /operations/reports/vault/held` on
  // `operationsVault.view`, and «سجل الخزينة» is the shipments history with `type=secured`. One
  // assignment index (`ix_shipment_all_legs`, the action log's read of a retired leg) and one event
  // (`operations.shipmentAssignment.removed`).
  //
  // Round 14 adds NO permission, page, prefix or collection, and takes one route away. «تقرير
  // البنوك» is the vault roll-up now — «خلي المحتوى بتاع تجميع خزينه ده يبقى اسمه تقرير بنوك» — served
  // at `GET /operations/reports/banks` to holders of EITHER `operationsShipment.view` or
  // `operationsVault.view` (the two screens' readers); `GET /operations/reports/vault` and the old
  // completed-per-bank answer are gone. «إدارات العمليات» gets a screen of its own, on the platform's
  // `setting.edit` — the grant that writes the setting it edits.
  //
  // Round 20 — «لوحة التشغيلة» for real — adds NO permission or page, ONE prefix and ONE collection:
  // «أنواع التشغيل» (`/operations/shift-types`, `operations_shift_types`), the board's «النوع» as
  // reference data («انا عاوز النوع يكون بيضاف من البيانات المرجعيه»), on the EXISTING catalog grant
  // for its writes and read by the crew board's own `operationsCrew.view`. The legacy nine are seeded
  // on boot, once. The crew row gains a type, a colour, and rows WITHOUT A VAN (`ux_day_vehicle`
  // becomes partial on a present van — rebuilt on boot by the index-drift repair).
  //
  // «القطاعات» (2026-12-01) left on 2026-12-22 for the ATM module's own lists (docs/12-planning/
  // atm-crew-lists.md CL-9): no route, page or model here any more. The documents stay in
  // `operations_sectors`, which ATM reads once at boot to copy them.
  version: '0.16.0',
  requiresPlatform: '^2.2',
  permissions: operationsPermissions,
  pages: operationsPages,
  routes: [
    { prefix: '/operations/shipments', router: buildOperationsShipmentsRouter() },
    { prefix: '/operations/banks', router: buildOperationsBanksRouter() },
    { prefix: '/operations/bank-branches', router: buildOperationsBankBranchesRouter() },
    { prefix: '/operations/currencies', router: buildOperationsCurrenciesRouter() },
    { prefix: '/operations/areas', router: buildOperationsAreasRouter() },
    { prefix: '/operations/shift-types', router: buildOperationsShiftTypesRouter() },
    { prefix: '/operations/days', router: buildOperationsDaysRouter() },
    { prefix: '/operations/crew-board', router: buildOperationsCrewRouter() },
    { prefix: '/operations/standing-crew', router: buildOperationsStandingCrewRouter() },
    { prefix: '/operations/secured', router: buildOperationsSecuredRouter() },
    { prefix: '/operations/assignments', router: buildOperationsAssignmentsRouter() },
    { prefix: '/operations/mobile', router: buildOperationsMobileRouter() },
    { prefix: '/operations/reports', router: buildOperationsReportsRouter() },
  ],
  collections: [
    'operations_shipments',
    'operations_banks',
    'operations_bank_branches',
    'operations_currencies',
    'operations_areas',
    'operations_shift_types',
    'operations_days',
    'operations_crew_assignments',
    'operations_crew_requirements',
    'operations_standing_crews',
    'operations_vault_custody',
    'operations_shipment_assignments',
    // The owner's data the deploy loads once (Round 29b, go-live/go-live-run.model.ts).
    'operations_go_live_runs',
  ],
  // ADR-023 — the receipt photo on a shipment answers to the SHIPMENT's grants (view to see it,
  // edit to change it), so reaching it through the platform's own file endpoints is guarded
  // exactly as the shipment routes are. Without this the Files service refuses every read of it.
  fileEntityAuthorizers: [shipmentFileAuthorizer],
  eventSubscriptions: [],
  // Widens the seeded `super-admin` role with this module's grants on a database that ran the
  // platform seed before Operations existed. See operations.seed.ts — without it, no account on
  // such an install holds an `operations*` key and every endpoint here answers 403.
  seed: seedOperations,
};
