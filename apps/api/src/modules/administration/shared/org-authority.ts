// Who may write the module's master data (design §6.7; OD-04 A, central): units, categories,
// items and suppliers — a supplier's papers included, since linking one is an edit of the
// record. One item master and one supplier register serve every branch, so a branch-scoped
// holder of these keys editing a row would be editing it for everybody — the key must be held at
// ORGANIZATION scope. That also keeps delegates out: a delegated grant is never
// organization-wide. Reads are untouched: any holder reads the register.
//
// The procurement policy (P3 plan §6.3) is one for the company in the same way, so its key is held
// to the same rule, on its read too: that key has no other holder to read it.
//
// A wrapper of the shared `assertOrganizationScope` (PC-12), as ATM's settings and bank rules are,
// naming only this module's keys, so a caller cannot ask it about another module's.
import { assertOrganizationScope } from '../../../shared/base/org-authority';
import { type AuthContext } from '../../../shared/types';

/** The module's keys over what the whole company shares. Grows with each master's slice. */
export const ADMINISTRATION_ORG_KEYS = [
  'administrationCatalog.manage',
  'administrationItem.create',
  'administrationItem.edit',
  'administrationProcurementPolicy.manage',
  'administrationSupplier.create',
  'administrationSupplier.edit',
] as const;
export type AdministrationOrgKey = (typeof ADMINISTRATION_ORG_KEYS)[number];

/** 403 unless the caller holds `key` company-wide. */
export const assertAdministrationOrgAuthority = (
  ctx: AuthContext,
  key: AdministrationOrgKey,
): void => {
  assertOrganizationScope(ctx, key, 'one register and one policy serve the whole company');
};
