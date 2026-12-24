// The module's ready-made roles (docs/12-planning/executive-module-design.md §3), seeded as MANAGED
// roles: each boot brings their keys back to this list. Managed, not system — a system role makes
// its holders privileged, and a privileged account signs in with a second factor.
//
// They are given at `organization` scope: every screen of the module speaks for the whole company
// and answers nobody narrower (`shared/company-wide.ts`).
//
// Neither role carries an approval key of another module. Deciding a purchase request takes the
// purchase request's own approval grant, here as on its own screen.
import { type LocalizedString } from '@ecms/contracts';

export interface ExecutiveRoleBundle {
  /** Found by this key at every boot — renaming it would seed a second role. */
  key: string;
  name: LocalizedString;
  permissionKeys: readonly string[];
}

const DIARY = [
  'executiveDiary.view',
  'executiveDiary.create',
  'executiveDiary.edit',
  'executiveDiary.delete',
] as const;

export const EXECUTIVE_MANAGER_ROLE: ExecutiveRoleBundle = {
  key: 'executive-general-manager',
  name: { en: 'General manager', ar: 'المدير العام' },
  permissionKeys: [
    'executiveOverview.view',
    'executiveOverview.viewMoney',
    'executiveDecision.view',
    'executiveDecision.note',
    ...DIARY,
  ],
};

/** Without the money figures: whoever is to see them is given `EXECUTIVE_MONEY_ROLE` as well. */
export const EXECUTIVE_SECRETARY_ROLE: ExecutiveRoleBundle = {
  key: 'executive-secretary',
  name: { en: 'Executive secretariat', ar: 'السكرتارية' },
  permissionKeys: [
    'executiveOverview.view',
    'executiveDecision.view',
    'executiveDecision.note',
    ...DIARY,
  ],
};

/**
 * One key on its own, because a managed role's keys return to the code's list at every boot: an
 * administrator who added the money key to the secretariat's role would find it gone after the next
 * deploy. Giving a person this role beside the other one lasts.
 */
export const EXECUTIVE_MONEY_ROLE: ExecutiveRoleBundle = {
  key: 'executive-money-reader',
  name: { en: 'Company money figures', ar: 'الاطلاع على مبالغ الشركة' },
  permissionKeys: ['executiveOverview.view', 'executiveOverview.viewMoney'],
};

export const EXECUTIVE_ROLE_BUNDLES: readonly ExecutiveRoleBundle[] = [
  EXECUTIVE_MANAGER_ROLE,
  EXECUTIVE_SECRETARY_ROLE,
  EXECUTIVE_MONEY_ROLE,
];
