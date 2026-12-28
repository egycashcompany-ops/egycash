// The module's ready-made roles (design §8), seeded as MANAGED roles: each boot brings their keys back
// to this list, so a phase that adds a key adds it to them. Give each at organization scope: the
// department works from one office for the whole company, and a narrower grant opens nothing.
//
// `marketingContract.register` is in none of them: an administrator gives it to whoever enters the
// contracts signed before the system, and takes it back (§7.2).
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

const CONTRACTS_AND_PRICES = [
  'marketingContract.view',
  'marketingContract.create',
  'marketingContract.edit',
  'marketingContract.delete',
  'marketingContract.export',
  'marketingPrice.view',
  'marketingPrice.edit',
] as const;

export const MARKETING_ROLE_BUNDLES: readonly MarketingRoleBundle[] = [
  {
    key: 'marketing-manager',
    name: { en: 'Marketing and contracts manager', ar: 'مدير التسويق والتعاقدات' },
    permissionKeys: [
      ...CLIENTS_AND_LISTS,
      ...CONTRACTS_AND_PRICES,
      'marketingContract.approve',
      'marketingContract.sign',
    ],
  },
  {
    key: 'marketing-specialist',
    name: { en: 'Marketing and contracts specialist', ar: 'أخصائي التسويق والتعاقدات' },
    permissionKeys: [...CLIENTS_AND_LISTS, ...CONTRACTS_AND_PRICES],
  },
  {
    // The chain's second step (§13, D1), for the general manager beside their own role.
    key: 'marketing-final-approval',
    name: { en: 'Final approval of contracts', ar: 'الاعتماد النهائي للعقود' },
    permissionKeys: ['marketingContract.view', 'marketingContract.approveFinal'],
  },
];
