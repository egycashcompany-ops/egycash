// The authority over the master data, the procurement policy and the opening balances (design §6.7,
// OD-04 A; P3 plan §4.2; P5 plan §9.3, OD-69 A): only an organization-scope holder of the key passes;
// every narrower scope, and a key not held at all, is the shared check's 403 — asserted by its exact
// message, so a module-local copy of the rule would fail here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type DataScope } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { ADMINISTRATION_ORG_KEYS, assertAdministrationOrgAuthority } from './org-authority';

const HERE = dirname(fileURLToPath(import.meta.url));

const context = (permissions: Record<string, DataScope>): AuthContext => ({
  userId: '64a0000000000000000000aa',
  sessionId: 's',
  branchId: '64a000000000000000000001',
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});

const refusal = (run: () => void): ForbiddenError => {
  try {
    run();
  } catch (error) {
    return error as ForbiddenError;
  }
  throw new Error('expected a refusal');
};

describe('assertAdministrationOrgAuthority', () => {
  it('names the master-data write keys, the catalog’s, the items’ and the suppliers’, the procurement policy’s (P3.5) and the opening balances’ (P5.4)', () => {
    expect(ADMINISTRATION_ORG_KEYS).toEqual([
      'administrationCatalog.manage',
      'administrationItem.create',
      'administrationItem.edit',
      'administrationProcurementPolicy.manage',
      'administrationStock.openBalance',
      'administrationSupplier.create',
      'administrationSupplier.edit',
    ]);
  });

  it('passes an organization-scope holder', () => {
    expect(() =>
      assertAdministrationOrgAuthority(
        context({ 'administrationCatalog.manage': 'organization' }),
        'administrationCatalog.manage',
      ),
    ).not.toThrow();
  });

  it.each<DataScope>(['branch', 'department', 'section', 'own'])(
    'refuses %s scope with a 403',
    (scope) => {
      const error = refusal(() =>
        assertAdministrationOrgAuthority(
          context({ 'administrationCatalog.manage': scope }),
          'administrationCatalog.manage',
        ),
      );
      expect(error).toBeInstanceOf(ForbiddenError);
      expect(error.httpStatus).toBe(403);
    },
  );

  it('judges each key on its own scope: an item creator company-wide is not an item editor', () => {
    const ctx = context({
      'administrationItem.create': 'organization',
      'administrationItem.edit': 'branch',
    });
    expect(() => assertAdministrationOrgAuthority(ctx, 'administrationItem.create')).not.toThrow();
    expect(
      refusal(() => assertAdministrationOrgAuthority(ctx, 'administrationItem.edit')),
    ).toBeInstanceOf(ForbiddenError);
  });

  it('holds a supplier’s writes, its papers included, to the same rule (P1b.1)', () => {
    const company = context({ 'administrationSupplier.edit': 'organization' });
    const branch = context({ 'administrationSupplier.edit': 'branch' });
    expect(() =>
      assertAdministrationOrgAuthority(company, 'administrationSupplier.edit'),
    ).not.toThrow();
    expect(
      refusal(() => assertAdministrationOrgAuthority(branch, 'administrationSupplier.edit')),
    ).toBeInstanceOf(ForbiddenError);
  });

  it('holds the procurement policy to the same rule, in words that fit it too (P3.5)', () => {
    const KEY = 'administrationProcurementPolicy.manage';
    expect(() =>
      assertAdministrationOrgAuthority(context({ [KEY]: 'organization' }), KEY),
    ).not.toThrow();
    const error = refusal(() =>
      assertAdministrationOrgAuthority(context({ [KEY]: 'branch' }), KEY),
    );
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error.message).toBe(
      `${KEY} must be held at organization scope — one register and one policy serve the whole company`,
    );
  });

  it('holds an opening balance to the same rule, though its store is a branch’s, and says why in words of its own (P5.4)', () => {
    const KEY = 'administrationStock.openBalance';
    expect(() =>
      assertAdministrationOrgAuthority(context({ [KEY]: 'organization' }), KEY),
    ).not.toThrow();
    for (const held of [{ [KEY]: 'branch' as const }, {}]) {
      const error = refusal(() => assertAdministrationOrgAuthority(context(held), KEY));
      expect(error).toBeInstanceOf(ForbiddenError);
      expect(error.message).toBe(
        `${KEY} must be held at organization scope — a store's opening balance is set once for the company, by its central desk`,
      );
    }
    // Every other key keeps the one reason they share.
    for (const key of ADMINISTRATION_ORG_KEYS.filter((one) => one !== KEY)) {
      expect(refusal(() => assertAdministrationOrgAuthority(context({}), key)).message, key).toBe(
        `${key} must be held at organization scope — one register and one policy serve the whole company`,
      );
    }
  });

  it('refuses a key not held, through the shared check and its message', () => {
    const error = refusal(() =>
      assertAdministrationOrgAuthority(context({}), 'administrationCatalog.manage'),
    );
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error.message).toBe(
      'administrationCatalog.manage must be held at organization scope — one register and one policy serve the whole company',
    );
  });

  it('is a wrapper of the shared rule, not a copy of it', () => {
    const source = readFileSync(join(HERE, 'org-authority.ts'), 'utf8');
    expect(source).toContain("from '../../../shared/base/org-authority'");
    expect(source).not.toContain('scopeOf(');
  });
});
