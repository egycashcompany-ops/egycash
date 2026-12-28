// What the ready-made roles do not hold. Deciding another module's request takes that module's own
// grant, so a role that opens senior management's page approves nothing by itself.
import { describe, expect, it } from 'vitest';
import { EXECUTIVE_ROLE_BUNDLES } from './executive-roles';

describe('the ready-made roles of the module', () => {
  it('hold the module’s own keys and no other module’s: none decides a request by itself', () => {
    expect(EXECUTIVE_ROLE_BUNDLES).toHaveLength(3);
    for (const { key, permissionKeys } of EXECUTIVE_ROLE_BUNDLES) {
      expect(permissionKeys.length, key).toBeGreaterThan(0);
      expect(
        permissionKeys.filter((permission) => !permission.startsWith('executive')),
        key,
      ).toEqual([]);
    }
  });
});
