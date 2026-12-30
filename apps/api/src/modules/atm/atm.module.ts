// ATM Operations module manifest (design docs/12-planning/atm-operations-port.md).
//
// The Operations slice of the legacy standalone ATM system, ported by parity: the seven pages the
// owner scoped (/atm_replenishment ±done, /atm_maintenance ±done, /mail_maintenance ±log,
// /all_atm) plus /data_edit_atm, added to scope by the owner after approval. The Efficiency &
// Investigations slice is here too (docs/12-planning/atm-efficiency-register.md): the machine
// register and its Data Report, from the owner's workbook. Settlements & Review, Preparation and
// Control & Supplies are here too (phase 1, below); the other legacy ATM sections (back office,
// vaults) are NOT — this manifest grows with those slices exactly as Fleet's and Operations' did,
// never a second one.
//
// Legacy privilege strings → grants (port doc §7.3): atm-user = the operating bundle,
// atm-user-review = view+complete on the done surfaces, atm-admin = everything incl. the mail
// log, Efficiency-admin = the register keys (`atmRegister.*`, `atmRegisterReport.view`) — the
// register now controls which machines exist (D2). Roles carry the mapping; keys stay per
// resource. Every legacy POST was unauthenticated (contad_app.js:632 …) — closed here by RBAC,
// the port's one non-negotiable behaviour change (port doc T-auth).
// The machine map and its owner-drawn zones sit here too (docs/12-planning/atm-map-zones.md).
// Settlements & Review → Preparation → Control & Supplies, phase 1 (Al Baraka first), too
// (docs/12-planning/atm-settlements-phase1.md).
// And /atm/settings (the owner, 2026-10-28): the Banque Misr maintenance mailbox the central reader
// polls, and the branches that work as one in ATM (port doc §6).
// And the ATM crew board with «القادة والأخصائيون» (2026-12-01, docs/12-planning/atm-crew-board.md).
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { registerAuthContextRefiner } from '../../platform/auth';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildAtmMachinesRouter } from './machines/machine.routes';
import { buildAtmRefLabelsRouter } from './catalogs/ref-label.routes';
import { buildAtmBanksRouter } from './catalogs/bank.routes';
import { buildAtmReplenishmentsRouter } from './replenishments/replenishment.routes';
import { buildAtmMaintenancesRouter } from './maintenances/maintenance.routes';
import { buildAtmMailTicketsRouter } from './mail-tickets/mail-ticket.routes';
import { buildAtmReportsRouter } from './reports/report.routes';
import { buildAtmRegisterRouter } from './register/register.routes';
import { buildAtmRegisterImportRouter } from './register/import/register-import.routes';
import { buildAtmMapRouter } from './map/map.routes';
import { buildAtmSettlementsRouter } from './settlements/settlements.routes';
import { buildAtmPreparationRouter } from './settlements/preparation/preparation.routes';
import { buildAtmControlRouter } from './settlements/control/control.routes';
import { rotateRegisterCombinationKeys } from './register/register-secrets';
import { registerAtmSettings } from './atm.settings';
import { registerAtmClientSource } from './client-source';
import { registerAtmCompanyFigures } from './company-figures';
import { seedAtm } from './atm.seed';
import { pollAtmMailbox } from './mail-tickets/mail-poll.service';
import { registerGraphMailSource } from './mail-tickets/graph-mail.source';
import { buildAtmMailboxRouter } from './mail-tickets/mailbox.routes';
import { rotateMailboxSecretKey } from './mail-tickets/mailbox-secret-rotation';
import { buildAtmBranchLinksRouter } from './branch-links/branch-links.routes';
import { buildAtmLegacyHistoryRouter } from './migration/legacy-history.routes';
import { buildAtmLeadersRouter } from './leaders/leaders.routes';
import { buildAtmDisplayRouter } from './display/display.routes';
import { refineAtmAuthContext } from './branch-links/link-context';
import { buildAtmCrewRouter } from './crew/crew.routes';
import { atmCrewReleaseService } from './crew/crew-release.service';
import { buildMyAtmCrewRouter } from './crew/my-crew.routes';
import { buildAtmCrewListsRouter } from './crew-lists/crew-lists.routes';
import { ATM_CREW_ROUTES } from './crew/crew-route-prefixes';
import { buildAtmCrewRolesRouter } from './crew-roles/crew-roles.routes';
import { buildAtmStandingCrewRouter } from './standing-crew/standing-crew.routes';
import { buildAtmCrewJobTitlesRouter } from './crew-roles/crew-job-titles.routes';

const replenishmentPermissions = declarePermissions(
  'atm',
  'atmReplenishment',
  { en: 'ATM replenishments', ar: 'تغذيات الصراف الآلي' },
  ['view', 'create', 'edit', 'delete'],
  [
    // ONE grant, both directions (the operations-shipment precedent): the legacy closed from the
    // live page and REOPENED from the done page's double-click (contad_app.js:782, :1032) — one
    // authority over the same fact.
    {
      action: 'complete',
      name: { en: 'Close or reopen a replenishment', ar: 'إغلاق التغذية أو إعادة فتحها' },
    },
  ],
  'atm.replenishments',
);

const maintenancePermissions = declarePermissions(
  'atm',
  'atmMaintenance',
  { en: 'ATM maintenance', ar: 'صيانات الصراف الآلي' },
  ['view', 'create', 'edit', 'delete'],
  [
    {
      action: 'complete',
      name: { en: 'Close or reopen a maintenance', ar: 'إغلاق الصيانة أو إعادة فتحها' },
    },
  ],
  'atm.maintenance',
);

const mailTicketPermissions = declarePermissions(
  'atm',
  'atmMailTicket',
  { en: 'ATM maintenance mail', ar: 'رسائل صيانة الصراف الآلي' },
  ['view'],
  [
    // Accept and reject are one screen and one authority — the two-direction-cell precedent. The
    // log's restore (2026-10-28) is the undo of that decision and rides the same key, as close and
    // reopen share one: restoring an accepted mail also soft-deletes the OPEN maintenance its accept
    // opened, so the label names it.
    {
      action: 'decide',
      name: {
        en: 'Accept, reject or restore a maintenance mail',
        ar: 'قبول رسالة الصيانة أو رفضها أو استرجاعها',
      },
    },
    // The legacy log page had a strictly smaller privilege set than the pending page
    // (contad_app.js:2901 admin-only vs :2634) — a separate grant is that fact, kept.
    {
      action: 'viewLog',
      name: { en: 'View the mail decisions log', ar: 'عرض سجل قرارات الرسائل' },
    },
  ],
  'atm.mail-tickets',
);

const machinePermissions = declarePermissions(
  'atm',
  'atmMachine',
  { en: 'ATM machines', ar: 'ماكينات الصراف الآلي' },
  ['view'],
  [
    // The administrator's half of /data_edit_atm — add, bulk add, delete-by-codes, archive,
    // reassign, label delete. Since the register controls which machines exist (D2), Operations
    // keep only the keys below and `atmRefLabel.*`.
    {
      action: 'manage',
      name: {
        en: 'Manage the machine master and its lists',
        ar: 'إدارة بيانات الماكينات وقوائمها',
      },
    },
    // Legacy «نقل ماكينة لمنطقة» (contad_app.js:2529-2541), kept for Operations (D2): the area
    // only, through its own route (DEC-3); the machine's open register entries move with it.
    {
      action: 'moveArea',
      name: { en: 'Move a machine to another area', ar: 'نقل ماكينة لمنطقة' },
    },
  ],
  'atm.machines',
);

// The bank and area label lists on their own resource (DEC-2): a role may add or rename a label
// without any authority over machines. Deleting a label stays `atmMachine.manage`.
const refLabelPermissions = declarePermissions(
  'atm',
  'atmRefLabel',
  { en: 'ATM bank and area lists', ar: 'قوائم البنوك والمناطق للصراف الآلي' },
  ['create', 'edit'],
  [],
  'atm.machines',
);

// The company-wide bank catalog (DEC-35): the owner's call is that a bank added at runtime is a
// FULL register bank, so adding one is a fact about the company — the service requires both keys at
// ORGANIZATION scope. It sits on the register's page: the catalog belongs to Efficiency and the
// administrators, Operations keep their per-branch spellings (`atmRefLabel.*`). Reading needs no key
// of its own — any ATM key reads it (bank.routes.ts).
const bankPermissions = declarePermissions(
  'atm',
  'atmBank',
  { en: 'ATM banks', ar: 'بنوك الصراف الآلي' },
  ['create', 'edit'],
  [],
  'atm.register',
);

// The Efficiency register (D1–D8). Reading is per branch (DEC-29); the three specials are the
// owner's own actions beside the standard ones: hand a machine back, see its keys and reveal the
// combination (an audited read — D3), and import the workbook (D8).
const registerPermissions = declarePermissions(
  'atm',
  'atmRegister',
  { en: 'ATM register', ar: 'سجل الماكينات' },
  ['view', 'create', 'edit', 'delete', 'export'],
  [
    {
      action: 'handover',
      name: { en: 'Hand a machine back to the bank', ar: 'تسليم ماكينة للبنك' },
    },
    {
      action: 'viewSecrets',
      name: {
        en: 'View machine keys and reveal the safe-door combination',
        ar: 'عرض مفاتيح الماكينة وكشف الرقم السري لباب الخزينة',
      },
    },
    {
      action: 'import',
      name: { en: 'Import the register workbook', ar: 'استيراد ملف سجل الماكينات' },
    },
  ],
  'atm.register',
);

// The Data Report on a key of its own (D7): a report reader need not see one register row.
const registerReportPermissions = declarePermissions(
  'atm',
  'atmRegisterReport',
  { en: 'ATM Data Report', ar: 'تقرير بيانات الماكينات' },
  ['view'],
  [],
  'atm.register-report',
);

// The machine map (docs/12-planning/atm-map-zones.md): reading is per branch, finer scopes narrow
// to it and `own` reads nothing (DM-10).
const mapPermissions = declarePermissions(
  'atm',
  'atmMap',
  { en: 'ATM machine map', ar: 'خريطة الماكينات' },
  ['view'],
  [],
  'atm.map',
);

// Zones are drawn for ONE branch, the top bar's (D-M6); every write asks that the key reach it.
const zonePermissions = declarePermissions(
  'atm',
  'atmZone',
  { en: 'ATM map zones', ar: 'قطاعات خريطة الماكينات' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Draw, edit, delete and reorder map zones',
        ar: 'رسم القطاعات وتعديلها وحذفها وترتيبها',
      },
    },
  ],
  'atm.map',
);

// Placing a machine on the map sits on the map page, beside the zones (DM-42).
const locatePermissions = declarePermissions(
  'atm',
  'atmMachine',
  { en: 'ATM machines', ar: 'ماكينات الصراف الآلي' },
  [],
  [
    {
      action: 'locate',
      name: {
        en: 'Place, move or approve a machine location on the map',
        ar: 'تحديد موقع الماكينة على الخريطة وتعديله واعتماده',
      },
    },
  ],
  'atm.map',
);

// Settlements & Review's cassette layouts and standard loads (docs/12-planning/atm-settlements-phase1.md §7.1).
const layoutPermissions = declarePermissions(
  'atm',
  'atmCassetteLayout',
  { en: 'ATM cassette denominations', ar: 'فئات كاسيتات الماكينات' },
  ['view'],
  [
    {
      action: 'manage',
      name: {
        en: 'Edit cassette denominations and standard loads',
        ar: 'تعديل فئات الكاسيتات والحمولات القياسية',
      },
    },
    {
      action: 'import',
      name: { en: 'Import a bank master workbook', ar: 'استيراد ملف Full list للبنك' },
    },
  ],
  'atm.cassette-layouts',
);

// Settlements & Review's daily replenishment plan and its papers (docs/12-planning/atm-settlements-phase1.md §7.1).
const planPermissions = declarePermissions(
  'atm',
  'atmSettlementPlan',
  { en: 'ATM replenishment plans', ar: 'خطط تغذية الماكينات' },
  ['view', 'print', 'export'],
  [
    {
      action: 'manage',
      name: {
        en: 'Build, issue, reopen and cancel plan lines',
        ar: 'إعداد سطور الخطة واعتمادها وإعادتها وإلغاؤها',
      },
    },
  ],
  'atm.settlement-plans',
);

// Preparation's bags and seals (docs/12-planning/atm-settlements-phase1.md §7.1).
const preparationPermissions = declarePermissions(
  'atm',
  'atmPreparation',
  { en: 'ATM bag and seal preparation', ar: 'تجهيز الشوالات والسيلزات' },
  ['view'],
  [
    {
      action: 'capture',
      name: {
        en: 'Record bag QR codes and cassette seals',
        ar: 'تسجيل QR الشوالات وسيلزات الكاسيتات',
      },
    },
  ],
  'atm.preparation',
);

// Control & Supplies' dispatch data and crew lines (docs/12-planning/atm-settlements-phase1.md §7.1).
const controlPermissions = declarePermissions(
  'atm',
  'atmControl',
  { en: 'ATM control and supplies', ar: 'الرقابة والمستلزمات' },
  ['view', 'print'],
  [
    {
      action: 'manage',
      name: {
        en: 'Create crew lines and distribute the bags',
        ar: 'إنشاء الخطوط وتوزيع الشوالات عليها',
      },
    },
  ],
  'atm.control',
);

// /atm/settings (the owner, 2026-10-28): ONE key for the mailbox and the branch links, required at
// ORGANIZATION scope by both services (shared/settings-authority.ts, the `atmBank.*` rule) — one
// mailbox serves every branch, and which branch works as which is one fact about the company.
const settingsPermissions = declarePermissions(
  'atm',
  'atmSettings',
  { en: 'ATM settings', ar: 'إعدادات الصراف الآلي' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Manage the maintenance mailbox and the branches that work together',
        ar: 'إدارة بريد الصيانة والفروع التي تعمل معاً',
      },
    },
  ],
  'atm.settings',
);

// The ATM crew board (2026-12-01) — «operations/crew-board … زيها بس للATM»: one branch, one day
// (docs/12-planning/atm-crew-board.md §11.1). One `plan` grant covers planning the board and setting
// who leads and who is a specialist («القادة والأخصائيون», a route of the same page), as the CIT
// board's covers «كشف الأطقم».
const crewPermissions = declarePermissions(
  'atm',
  'atmCrew',
  { en: 'ATM crew board', ar: 'لوحة تشغيلة الصراف الآلي' },
  ['view'],
  [
    {
      action: 'plan',
      name: {
        en: 'Plan the ATM crews and set leaders and specialists',
        ar: 'تخطيط أطقم الصراف الآلي وتحديد القادة والأخصائيين',
      },
    },
  ],
  'atm.crew-board',
);

// «القطاعات والخطوط» (2026-12-22, docs/12-planning/atm-crew-lists.md CL-8) — ATM's own sectors, the
// lines inside them and the types its crews work under. Its own grant, apart from planning the board:
// `manage` over a branch changes that branch's sectors and lines; the types, and a sector no branch
// owns yet, need it over the whole company.
const crewListsPermissions = declarePermissions(
  'atm',
  'atmCrewLists',
  { en: 'ATM sectors, lines and types', ar: 'قطاعات وخطوط وأنواع تشغيلة الصراف الآلي' },
  ['view'],
  [
    {
      action: 'manage',
      name: {
        en: 'Add, edit and stop ATM sectors, lines and types',
        ar: 'إضافة وتعديل وإيقاف القطاعات والخطوط والأنواع',
      },
    },
  ],
  'atm.crew-lists',
);

registerAtmSettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerAtmCompanyFigures();
// The module's banks, for Marketing's client registry to link to (ADR-048).
registerAtmClientSource();
// Opt-in and silent when no mailbox is configured (the OCR-sidecar precedent): without the four
// `ATM_MAIL_GRAPH_*` settings and without a document saved on /atm/settings, the poll task below
// does nothing at all.
registerGraphMailSource();
// «فرع أكتوبر شغال هو والمهندسين مع بعض» — for ATM only: on this module's routes a caller placed in
// a linked branch is read as placed in the branch it acts as (branch-links/link-context.ts); on
// every other route nothing changes. The crew screens are left out: «أكتوبر لوحده» (2026-12-22,
// docs/12-planning/atm-crew-lists.md CL-1).
registerAuthContextRefiner('/atm', refineAtmAuthContext, {
  except: Object.values(ATM_CREW_ROUTES),
});

export const atmPermissions: PermissionDef[] = [
  ...replenishmentPermissions,
  ...maintenancePermissions,
  ...mailTicketPermissions,
  ...machinePermissions,
  ...refLabelPermissions,
  ...bankPermissions,
  ...registerPermissions,
  ...registerReportPermissions,
  ...mapPermissions,
  ...zonePermissions,
  ...locatePermissions,
  ...layoutPermissions,
  ...planPermissions,
  ...preparationPermissions,
  ...controlPermissions,
  ...settingsPermissions,
  ...crewPermissions,
  ...crewListsPermissions,
];

export const atmPages: PageDef[] = [
  {
    id: 'atm.replenishments',
    moduleId: 'atm',
    name: { en: 'Replenishments', ar: 'التغذيات' },
    route: '/atm/replenishments',
    sortOrder: 10,
  },
  {
    id: 'atm.maintenance',
    moduleId: 'atm',
    name: { en: 'Maintenance', ar: 'الصيانات' },
    route: '/atm/maintenance',
    sortOrder: 20,
  },
  {
    id: 'atm.mail-tickets',
    moduleId: 'atm',
    name: { en: 'Maintenance mail', ar: 'رسائل الصيانة' },
    route: '/atm/mail-tickets',
    sortOrder: 30,
  },
  {
    id: 'atm.machines',
    moduleId: 'atm',
    name: { en: 'Machines', ar: 'الماكينات' },
    route: '/atm/machines',
    sortOrder: 40,
  },
  {
    id: 'atm.map',
    moduleId: 'atm',
    name: { en: 'Machines map', ar: 'خريطة الماكينات' },
    route: '/atm/map',
    sortOrder: 45,
  },
  {
    id: 'atm.register',
    moduleId: 'atm',
    name: { en: 'ATM register', ar: 'سجل الماكينات' },
    route: '/atm/register',
    sortOrder: 50,
  },
  {
    id: 'atm.register-report',
    moduleId: 'atm',
    name: { en: 'Data Report', ar: 'تقرير البيانات' },
    route: '/atm/register/report',
    sortOrder: 60,
  },
  {
    id: 'atm.settlement-plans',
    moduleId: 'atm',
    name: { en: 'Replenishment plan', ar: 'خطة التغذية' },
    route: '/atm/settlements/plans',
    sortOrder: 70,
  },
  {
    id: 'atm.cassette-layouts',
    moduleId: 'atm',
    name: { en: 'Cassette denominations', ar: 'فئات الكاسيتات' },
    route: '/atm/settlements/layouts',
    sortOrder: 75,
  },
  {
    id: 'atm.preparation',
    moduleId: 'atm',
    name: { en: 'Bags and seals', ar: 'الشوالات والسيلزات' },
    route: '/atm/preparation',
    sortOrder: 80,
  },
  {
    id: 'atm.control',
    moduleId: 'atm',
    name: { en: 'Dispatch data and lines', ar: 'بيانات التغذية والخطوط' },
    route: '/atm/control',
    sortOrder: 85,
  },
  {
    id: 'atm.crew-board',
    moduleId: 'atm',
    name: { en: 'ATM crew board', ar: 'لوحة تشغيلة الصراف الآلي' },
    route: '/atm/crew-board',
    sortOrder: 87,
  },
  {
    id: 'atm.crew-lists',
    moduleId: 'atm',
    name: { en: 'Sectors and lines', ar: 'القطاعات والخطوط' },
    route: '/atm/crew-lists',
    sortOrder: 88,
  },
  {
    id: 'atm.settings',
    moduleId: 'atm',
    name: { en: 'ATM settings', ar: 'إعدادات الصراف الآلي' },
    route: '/atm/settings',
    sortOrder: 90,
  },
];

export const atmModule: ModuleManifest = {
  id: 'atm',
  name: { en: 'ATM Operations', ar: 'عمليات الصراف الآلي' },
  version: '0.1.0',
  requiresPlatform: '^2.2',
  permissions: atmPermissions,
  pages: atmPages,
  routes: [
    { prefix: '/atm/machines', router: buildAtmMachinesRouter() },
    { prefix: '/atm/map', router: buildAtmMapRouter() },
    { prefix: '/atm/ref-labels', router: buildAtmRefLabelsRouter() },
    // Read by ANY ATM key — the list is derived from the manifest's own keys, so it cannot drift.
    {
      prefix: '/atm/banks',
      router: buildAtmBanksRouter(atmPermissions.map((permission) => permission.key)),
    },
    { prefix: '/atm/replenishments', router: buildAtmReplenishmentsRouter() },
    { prefix: '/atm/maintenances', router: buildAtmMaintenancesRouter() },
    { prefix: '/atm/mail-tickets', router: buildAtmMailTicketsRouter() },
    // The daily report rides the existing view grants — no permission, no page (port doc D7).
    { prefix: '/atm/reports', router: buildAtmReportsRouter() },
    // The import BEFORE the register: its prefix sits inside the register's.
    { prefix: '/atm/register/import', router: buildAtmRegisterImportRouter() },
    { prefix: '/atm/register', router: buildAtmRegisterRouter() },
    { prefix: '/atm/settlements', router: buildAtmSettlementsRouter() },
    { prefix: '/atm/preparation', router: buildAtmPreparationRouter() },
    { prefix: '/atm/control', router: buildAtmControlRouter() },
    // /atm/settings' cards.
    { prefix: '/atm/mailbox', router: buildAtmMailboxRouter() },
    { prefix: '/atm/branch-links', router: buildAtmBranchLinksRouter() },
    // The old system's replenishments and maintenances, copied into their branches (2026-11-25).
    { prefix: '/atm/legacy-import', router: buildAtmLegacyHistoryRouter() },
    // The leader pickers' names, and the /atm/settings card that says whose they are.
    { prefix: '/atm/leaders', router: buildAtmLeadersRouter() },
    // The ATM crew's HR job titles — the /atm/settings card (docs/12-planning/atm-crew-board.md §21).
    { prefix: '/atm/crew-job-titles', router: buildAtmCrewJobTitlesRouter() },
    // How every ATM page reads — read by all of them, written by the /atm/settings card.
    { prefix: '/atm/display', router: buildAtmDisplayRouter() },
    // «لوحة تشغيلة الصراف الآلي» and «القادة والأخصائيون» (docs/12-planning/atm-crew-board.md §8.9, §9.1).
    { prefix: ATM_CREW_ROUTES.board, router: buildAtmCrewRouter() },
    { prefix: ATM_CREW_ROUTES.roles, router: buildAtmCrewRolesRouter() },
    // «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.7.1): no key, no page.
    { prefix: ATM_CREW_ROUTES.standing, router: buildAtmStandingCrewRouter() },
    // «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §5.2).
    { prefix: ATM_CREW_ROUTES.lists, router: buildAtmCrewListsRouter() },
    // «تشغيلتي» — a crew member's own days (docs/12-planning/atm-crew-board.md §25): no key, no page.
    { prefix: ATM_CREW_ROUTES.mine, router: buildMyAtmCrewRouter() },
  ],
  collections: [
    'atm_machines',
    'atm_ref_labels',
    'atm_banks',
    'atm_replenishments',
    'atm_maintenances',
    'atm_mail_tickets',
    'atm_register_entries',
    'atm_register_import_runs',
    'atm_machine_locations',
    'atm_map_zone_sets',
    'atm_map_zones',
    'atm_cassette_layouts',
    'atm_cassette_layout_versions',
    'atm_standard_loads',
    'atm_replenishment_plans',
    'atm_plan_lines',
    'atm_note_counters',
    'atm_line_preparations',
    'atm_dispatch_routes',
    'atm_route_assignments',
    'atm_layout_import_runs',
    'atm_mailbox_config',
    // «نقل البيانات» (branch-links/branch-move-run.model.ts): one row per move of a linked source's
    // data to its target — the run lock and the run's record.
    'atm_branch_move_runs',
    // «استيراد السجل القديم» (migration/legacy-history-run.model.ts): one row per run of a legacy
    // deployment's history into its branch — the run lock, its cursor and its record.
    'atm_legacy_import_runs',
    // The ATM crew board (docs/12-planning/atm-crew-board.md §8.2): its rows, the per-(branch, day)
    // version head its save moves, and «القادة والأخصائيون»' one role per person.
    'atm_crew_assignments',
    'atm_crew_days',
    'atm_crew_roles',
    // «اسم الشهرة» (§27): what a person of the crews is called — one per person, as the role is.
    'atm_crew_nicknames',
    // «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.5): each van's standing rows,
    // and the per-branch version head its save moves.
    'atm_standing_crews',
    'atm_standing_crew_heads',
    // «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §4): ATM's own sectors, the lines inside
    // them, and the types its crews work under.
    'atm_crew_sectors',
    'atm_crew_lines',
    'atm_crew_types',
  ],
  eventSubscriptions: [],
  scheduledTasks: [
    {
      // The legacy reader polled every 60s (Automation/src/index.js:237); one minute is also the
      // finest a 5-field cron expresses, so the cadence is carried exactly. Inert without a
      // configured mailbox, and idempotent with one: a message already ingested is recognised by
      // its `providerMessageId` and costs one indexed read.
      key: 'atm.mailPoll',
      description: "Read the maintenance mailbox and file each mail under its machine's branch",
      cron: '* * * * *',
      ownerService: 'atm',
      // The next minute is the retry (2026-11-13): retried four more times over the next two
      // minutes, a failed reading met the next ones in the mailbox, and up to five readers queued
      // behind each other until every request timed out.
      retry: false,
      handler: async () => {
        // A mailbox that failed as a whole (token refused, unreachable) is the run's `error` — on
        // the screen's last-run line — and still a FAILED scheduled run, as it was before. Null:
        // another reading holds the lease (a long one, or «قراءة الآن»), or a failing mailbox is
        // being given time — either way this minute is not due.
        const run = await pollAtmMailbox({ scheduled: true });
        if (run !== null && run.error !== null) throw new Error(run.error);
      },
    },
    {
      // Every minute, against the clock and each branch's setting as they stand: a fixed cron cannot
      // follow a time a desk changes (docs/12-planning/atm-crew-board.md §25). Idempotent — a day out
      // is stamped, and a notice is one a person and day — so the next minute is the retry.
      key: 'atm.crewRelease',
      description:
        "Send each branch's saved ATM crew plan to its leaders and specialists once the branch's time comes",
      cron: '* * * * *',
      ownerService: 'atm',
      retry: false,
      handler: async () => {
        await atmCrewReleaseService.releaseDue();
      },
    },
    {
      // DEC-33, the `automation.rotateCredentialKeys` shape: the documented key rotation drops the
      // old key after the re-wrap, so without this sweep every reveal would fail afterwards.
      key: 'atm.rotateRegisterCombinationKeys',
      description:
        'Re-wrap register safe-door combinations, and the maintenance mailbox secret, still sealed under a retired key. Touches the data key only — no plaintext exists at any point.',
      // Nightly, after the automation sweep at 02:30.
      cron: '45 2 * * *',
      ownerService: 'atm',
      handler: async () => {
        await rotateRegisterCombinationKeys();
        // The mailbox secret rides the same nightly pass (the key is the task's, not renamed, so
        // its schedule row survives): a secret left on a key the rotation drops would stop the
        // reader until somebody typed it again.
        await rotateMailboxSecretKey();
      },
    },
  ],
  seed: seedAtm,
};
