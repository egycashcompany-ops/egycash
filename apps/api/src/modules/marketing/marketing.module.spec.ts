import { describe, expect, it } from 'vitest';
import { validatePageRegistry } from '@ecms/contracts';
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

  it('declares M1’s keys on its two pages', () => {
    expect(marketingPermissions.map((p) => [p.key, p.pageId])).toEqual([
      ['marketingClient.view', 'marketing.clients'],
      ['marketingClient.create', 'marketing.clients'],
      ['marketingClient.edit', 'marketing.clients'],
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

  it('guards a client’s files and seeds roles of its own keys only', () => {
    expect(marketingModule.fileEntityAuthorizers?.map((a) => a.entityType)).toEqual(['client']);
    const keys = new Set(marketingPermissions.map((p) => p.key));
    for (const bundle of MARKETING_ROLE_BUNDLES) {
      for (const key of bundle.permissionKeys) expect(keys.has(key), key).toBe(true);
    }
  });
});
