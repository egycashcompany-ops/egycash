// Marketing and Contracts module manifest — «إدارة التسويق والتعاقدات» (docs/12-planning/
// marketing-module-design.md). The client registry and its links to the three lists other modules keep
// (ADR-048), the module's short lists, and the pricing area of each bank branch (M1); contracts, their
// annexes and their price tables, approved, signed and renewed (M2).
//
// The department works from one office for the whole company: no record carries a branch, and every
// key counts at organization scope only (§8).
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildMarketingAnnexesRouter } from './annexes/annex.routes';
import { buildMarketingBranchAreasRouter } from './branch-areas';
import {
  buildMarketingClientSourcesRouter,
  buildMarketingClientsRouter,
  clientFileAuthorizer,
} from './clients';
import { sweepContractsEnding } from './contracts/contract-sweep';
import { buildMarketingContractsRouter } from './contracts/contract.routes';
import {
  buildMarketingAreasRouter,
  buildMarketingPaperKindsRouter,
  buildMarketingServicesRouter,
} from './lists';
import { seedMarketing } from './marketing.seed';
import { registerMarketingSettings } from './marketing.settings';
import {
  buildMarketingCurrenciesRouter,
  buildMarketingPriceTablesRouter,
} from './price-tables/price-table.routes';
import { registerAgreementDesks } from './shared/agreement-desk';
import { annexAgreement, contractAgreement } from './shared/agreement-kinds';
import { agreementFileAuthorizer } from './shared/agreement-papers';

registerMarketingSettings();
registerAgreementDesks();

const clientPermissions = declarePermissions(
  'marketing',
  'marketingClient',
  { en: 'clients', ar: 'العملاء' },
  ['view', 'create', 'edit'],
  [],
  'marketing.clients',
);

// The services, the pricing areas and the kinds of paper, and the area each bank branch is in: the
// same people keep them, and a branch's area is chosen from the list beside it.
const catalogPermissions = declarePermissions(
  'marketing',
  'marketingCatalog',
  {
    en: 'services, pricing areas and paper kinds',
    ar: 'الخدمات ومناطق التسعير وأنواع المستندات',
  },
  ['view'],
  [
    {
      action: 'manage',
      name: {
        en: "Manage services, pricing areas, paper kinds and bank branches' areas",
        ar: 'إدارة الخدمات ومناطق التسعير وأنواع المستندات ومناطق فروع البنوك',
      },
    },
  ],
  'marketing.setup',
);

const contractPermissions = declarePermissions(
  'marketing',
  'marketingContract',
  { en: 'contracts and annexes', ar: 'العقود والملاحق' },
  ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  [
    {
      action: 'approveFinal',
      name: {
        en: 'Give contracts and annexes their final approval',
        ar: 'الاعتماد النهائي للعقود والملاحق',
      },
    },
    {
      action: 'sign',
      name: {
        en: 'Record the signing of contracts and annexes, and end a contract early',
        ar: 'تسجيل توقيع العقود والملاحق وإنهاء العقد قبل موعده',
      },
    },
    {
      action: 'register',
      name: {
        en: 'Register contracts and annexes signed before the system, without approval',
        ar: 'تسجيل العقود والملاحق الموقعة قبل النظام بدون اعتماد',
      },
    },
  ],
  'marketing.contracts',
);

const pricePermissions = declarePermissions(
  'marketing',
  'marketingPrice',
  { en: 'contract prices', ar: 'أسعار العقود' },
  ['view', 'edit'],
  [],
  'marketing.contracts',
);

export const marketingPermissions: PermissionDef[] = [
  ...clientPermissions,
  ...contractPermissions,
  ...pricePermissions,
  ...catalogPermissions,
];

export const marketingPages: PageDef[] = [
  {
    id: 'marketing.clients',
    moduleId: 'marketing',
    name: { en: 'Clients', ar: 'العملاء' },
    route: '/marketing/clients',
    sortOrder: 10,
  },
  {
    id: 'marketing.contracts',
    moduleId: 'marketing',
    name: { en: 'Contracts', ar: 'العقود' },
    route: '/marketing/contracts',
    sortOrder: 15,
  },
  {
    id: 'marketing.setup',
    moduleId: 'marketing',
    name: { en: 'Reference data', ar: 'البيانات المرجعية' },
    route: '/marketing/setup',
    sortOrder: 30,
  },
];

export const marketingModule: ModuleManifest = {
  id: 'marketing',
  name: { en: 'Marketing and Contracts', ar: 'إدارة التسويق والتعاقدات' },
  version: '0.2.0',
  requiresPlatform: '^2.2',
  permissions: marketingPermissions,
  pages: marketingPages,
  orgWideScreens: [
    '/marketing/clients',
    '/marketing/contracts',
    '/marketing/branch-areas',
    '/marketing/setup',
  ],
  routes: [
    { prefix: '/marketing/clients', router: buildMarketingClientsRouter() },
    { prefix: '/marketing/client-sources', router: buildMarketingClientSourcesRouter() },
    { prefix: '/marketing/contracts', router: buildMarketingContractsRouter() },
    { prefix: '/marketing/annexes', router: buildMarketingAnnexesRouter() },
    { prefix: '/marketing/price-tables', router: buildMarketingPriceTablesRouter() },
    { prefix: '/marketing/currencies', router: buildMarketingCurrenciesRouter() },
    { prefix: '/marketing/services', router: buildMarketingServicesRouter() },
    { prefix: '/marketing/areas', router: buildMarketingAreasRouter() },
    { prefix: '/marketing/paper-kinds', router: buildMarketingPaperKindsRouter() },
    { prefix: '/marketing/branch-areas', router: buildMarketingBranchAreasRouter() },
  ],
  collections: [
    'marketing_clients',
    'marketing_services',
    'marketing_areas',
    'marketing_paper_kinds',
    'marketing_branch_areas',
    'marketing_contracts',
    'marketing_annexes',
    'marketing_price_tables',
    'marketing_counters',
  ],
  eventSubscriptions: [],
  // A client's papers are read by whoever may see the client, and those of a contract and of an annex by
  // whoever may see its prices (ADR-023; design §8).
  fileEntityAuthorizers: [
    clientFileAuthorizer,
    agreementFileAuthorizer(contractAgreement.kind, contractAgreement.repository),
    agreementFileAuthorizer(annexAgreement.kind, annexAgreement.repository),
  ],
  scheduledTasks: [
    {
      key: 'marketing.contractsEnding',
      description: 'Tell those who sign contracts of a term about to end (design §7.1)',
      cron: '0 6 * * *',
      ownerService: 'marketing',
      handler: () => sweepContractsEnding(),
    },
  ],
  seed: seedMarketing,
};
