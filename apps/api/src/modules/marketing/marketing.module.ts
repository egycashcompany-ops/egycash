// Marketing and Contracts module manifest — «إدارة التسويق والتعاقدات» (docs/12-planning/
// marketing-module-design.md). Phase M1: the client registry and its links to the three lists other
// modules keep (ADR-048), the module's short lists, and the pricing area of each bank branch.
//
// The department works from one office for the whole company: no record carries a branch, and every
// key counts at organization scope only (§8).
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildMarketingBranchAreasRouter } from './branch-areas';
import {
  buildMarketingClientSourcesRouter,
  buildMarketingClientsRouter,
  clientFileAuthorizer,
} from './clients';
import {
  buildMarketingAreasRouter,
  buildMarketingPaperKindsRouter,
  buildMarketingServicesRouter,
} from './lists';
import { seedMarketing } from './marketing.seed';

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

export const marketingPermissions: PermissionDef[] = [...clientPermissions, ...catalogPermissions];

export const marketingPages: PageDef[] = [
  {
    id: 'marketing.clients',
    moduleId: 'marketing',
    name: { en: 'Clients', ar: 'العملاء' },
    route: '/marketing/clients',
    sortOrder: 10,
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
  version: '0.1.0',
  requiresPlatform: '^2.2',
  permissions: marketingPermissions,
  pages: marketingPages,
  orgWideScreens: ['/marketing/clients', '/marketing/branch-areas', '/marketing/setup'],
  routes: [
    { prefix: '/marketing/clients', router: buildMarketingClientsRouter() },
    { prefix: '/marketing/client-sources', router: buildMarketingClientSourcesRouter() },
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
    'marketing_counters',
  ],
  eventSubscriptions: [],
  // A client's papers are read by whoever may see the client (ADR-023).
  fileEntityAuthorizers: [clientFileAuthorizer],
  seed: seedMarketing,
};
