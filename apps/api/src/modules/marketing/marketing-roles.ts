// The module's ready-made roles (design §8), seeded as MANAGED roles: each boot brings their keys back
// to this list, so a phase that adds a key adds it to them. Give each at organization scope: the
// department works from one office for the whole company, and a narrower grant opens nothing.
//
// M1's keys are the same in both; the manager's approving and signing arrive with contracts (M2).
import { type LocalizedString } from '@ecms/contracts';

export interface MarketingRoleBundle {
  /** Found by this key at every boot — renaming it would seed a second role. */
  key: string;
  name: LocalizedString;
  permissionKeys: readonly string[];
}

const CLIENTS_AND_LISTS = [
  'marketingClient.view',
  'marketingClient.create',
  'marketingClient.edit',
  'marketingCatalog.view',
  'marketingCatalog.manage',
] as const;

export const MARKETING_ROLE_BUNDLES: readonly MarketingRoleBundle[] = [
  {
    key: 'marketing-manager',
    name: { en: 'Marketing and contracts manager', ar: 'مدير التسويق والتعاقدات' },
    permissionKeys: CLIENTS_AND_LISTS,
  },
  {
    key: 'marketing-specialist',
    name: { en: 'Marketing and contracts specialist', ar: 'أخصائي التسويق والتعاقدات' },
    permissionKeys: CLIENTS_AND_LISTS,
  },
];
