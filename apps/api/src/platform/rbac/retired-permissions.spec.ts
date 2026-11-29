// The invariant that makes `retired-permissions.ts` safe, and the one way it could turn dangerous.
//
// `assertKeysHeld` passes over every key named in that list — it may be handed out by somebody who
// does not hold it, because holding it confers nothing. That is sound for exactly as long as the
// key is genuinely dead. The day somebody re-declares one of these names as a live permission, the
// list would go on waiving the escalation check for a key that now DOES grant access, and the
// waiver would be invisible: no test about granting would fail, because the refusal those tests
// expect is the one being skipped.
//
// So the list is checked against the real catalog here. A name cannot be both retired and declared.
import { describe, expect, it } from 'vitest';
import { automationPermissions, platformPermissions, type PermissionDef } from '@ecms/contracts';
import { moduleManifests } from '../../modules';
import { RETIRED_PERMISSION_KEYS, isRetiredPermissionKey, retiredKeysIn } from './retired-permissions';

/**
 * Every permission this codebase declares anywhere — platform, every registered module, AND the
 * automation catalog, which `moduleManifests` carries only while `AUTOMATION_ENABLED` is on.
 *
 * Deliberately WIDER than the live registry, and that width is the test: a key missing only
 * because its module is switched off must never be mistaken for a retired one.
 */
const declared = new Set<string>(
  [
    ...platformPermissions,
    ...moduleManifests.flatMap((m: { permissions: PermissionDef[] }) => m.permissions),
    ...automationPermissions,
  ].map((def) => def.key),
);

describe('a retired key is a key nothing declares', () => {
  it.each([...RETIRED_PERMISSION_KEYS.keys()])('%s is declared by no module', (key) => {
    expect(declared.has(key)).toBe(false);
  });

  it('is not merely absent from the live registry — flag-gated modules are counted in', () => {
    // The guard above would pass trivially if `declared` were the live registry: with automation
    // off its keys are absent too. They are here, so this really does mean "nothing declares it".
    expect(declared.size).toBeGreaterThan(0);
    expect(declared.has('automation.admin')).toBe(true);
    expect(declared.has('workflow.run')).toBe(true);
  });
});

describe('each retirement points at what replaced it', () => {
  const replacements = [...RETIRED_PERMISSION_KEYS.entries()].filter(
    (entry): entry is [string, string] => entry[1] !== null,
  );

  it.each(replacements)('%s was replaced by %s, which is declared', (_key, replacement) => {
    expect(declared.has(replacement)).toBe(true);
  });

  it('records the retirement the owner hit: «الموارد البشرية Test» could not be granted', () => {
    expect(RETIRED_PERMISSION_KEYS.get('applicant.returnToStage')).toBe('applicantReturn.execute');
  });
});

describe('the helpers answer about retirement only', () => {
  it('says yes to a retired key and no to everything else', () => {
    expect(isRetiredPermissionKey('applicant.returnToStage')).toBe(true);
    expect(isRetiredPermissionKey('user.view')).toBe(false);
    // A key no registry knows is NOT retired. This is the distinction the whole module exists for.
    expect(isRetiredPermissionKey('never.existed')).toBe(false);
    expect(isRetiredPermissionKey('automation.admin')).toBe(false);
  });

  it('picks the retired ones out of a role’s key set, and leaves the order alone', () => {
    expect(retiredKeysIn(['user.view', 'applicant.returnToStage', 'never.existed'])).toEqual([
      'applicant.returnToStage',
    ]);
    expect(retiredKeysIn(['user.view'])).toEqual([]);
    expect(retiredKeysIn([])).toEqual([]);
  });
});
