import { describe, expect, it } from 'vitest';
import { MARKETING_APPROVAL_STEPS, validatePageRegistry } from '@ecms/contracts';
import { validateManifest } from '../../platform/kernel/module-registry';
import { marketingModule, marketingPages, marketingPermissions } from './marketing.module';
import { marketingModels } from './marketing-indexes';
import { MARKETING_ROLE_BUNDLES } from './marketing-roles';

describe('the Marketing and Contracts manifest', () => {
  it('passes the kernel’s checks', () => {
    expect(() => {
      validateManifest(marketingModule);
    }).not.toThrow();
  });

  it('declares each key on its page', () => {
    expect(marketingPermissions.map((p) => [p.key, p.pageId])).toEqual([
      ['marketingClient.view', 'marketing.clients'],
      ['marketingClient.create', 'marketing.clients'],
      ['marketingClient.edit', 'marketing.clients'],
      ['marketingContract.view', 'marketing.contracts'],
      ['marketingContract.create', 'marketing.contracts'],
      ['marketingContract.edit', 'marketing.contracts'],
      ['marketingContract.delete', 'marketing.contracts'],
      ['marketingContract.export', 'marketing.contracts'],
      ['marketingContract.approve', 'marketing.contracts'],
      ['marketingContract.approveFinal', 'marketing.contracts'],
      ['marketingContract.sign', 'marketing.contracts'],
      ['marketingContract.register', 'marketing.contracts'],
      ['marketingPrice.view', 'marketing.contracts'],
      ['marketingPrice.edit', 'marketing.contracts'],
      ['marketingCatalog.view', 'marketing.setup'],
      ['marketingCatalog.manage', 'marketing.setup'],
    ]);
    expect(validatePageRegistry(marketingPages, marketingPermissions)).toEqual([]);
  });

  it('owns a collection for every model, and a model for every collection', () => {
    expect(marketingModels.map((model) => model.collection.collectionName).sort()).toEqual(
      [...marketingModule.collections].sort(),
    );
  });

  it('guards its files and seeds roles of its own keys only', () => {
    expect(marketingModule.fileEntityAuthorizers?.map((a) => a.entityType)).toEqual([
      'client',
      'contract',
      'annex',
    ]);
    const keys = new Set(marketingPermissions.map((p) => p.key));
    for (const bundle of MARKETING_ROLE_BUNDLES) {
      for (const key of bundle.permissionKeys) expect(keys.has(key), key).toBe(true);
    }
  });

  it('gives each role what the design says it lacks to nobody else', () => {
    const roleOf = (key: string) =>
      MARKETING_ROLE_BUNDLES.find((bundle) => bundle.key === key)?.permissionKeys ?? [];
    const every = marketingPermissions.map((p) => p.key);
    const lacks = (key: string) => every.filter((one) => !roleOf(key).includes(one));
    expect(lacks('marketing-manager')).toEqual([
      'marketingContract.approveFinal',
      'marketingContract.register',
    ]);
    expect(lacks('marketing-specialist')).toEqual([
      'marketingContract.approve',
      'marketingContract.approveFinal',
      'marketingContract.sign',
      'marketingContract.register',
    ]);
    // The general manager's own role says the rest: this one is the second step and no more (§13, D1).
    expect(roleOf('marketing-final-approval')).toEqual([
      'marketingContract.view',
      'marketingContract.approveFinal',
    ]);
  });

  it('starts both chains with steps a manager and a general manager can stand on', () => {
    for (const { permissionKey } of MARKETING_APPROVAL_STEPS) {
      expect(
        MARKETING_ROLE_BUNDLES.filter(({ permissionKeys }) =>
          permissionKeys.includes(permissionKey),
        ),
        permissionKey,
      ).toHaveLength(1);
    }
  });
});
