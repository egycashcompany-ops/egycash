// The driver licence keys handed once to the branch users who read the odometer (owner, 2026-12-22:
// «التحديث يديهم»). What is held here: the role is chosen by Part B's own rule (not a copy), the api
// starts it and the worker does not, it runs once, the admin is looked up before the claim, both
// keys are written in one transaction and audited after it, and the run row carries counts and one
// yes-or-no, never a name. The write itself is proved against a real mongo in
// `tests/integration/fleet-go-live-driver-licence-narrow-grants.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fleetPermissions } from '../fleet.module';
import {
  DRIVER_LICENCE_NARROW_GRANTS_MARK,
  LICENCE_NARROW_FROM_KEY,
  LICENCE_NARROW_KEYS,
} from './driver-licence-narrow-grants';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the step', () => {
  const source = code('src/modules/fleet/go-live/driver-licence-narrow-grants.ts');

  it('the api starts it; the worker does not', () => {
    expect(code('src/server.ts')).toContain('startDriverLicenceNarrowGrantsGoLive();');
    expect(code('src/worker.ts')).not.toContain('startDriverLicenceNarrowGrantsGoLive');
  });

  it('runs once per version', () => {
    expect(DRIVER_LICENCE_NARROW_GRANTS_MARK).toBe('go-live:driver-licence-narrow-grants:v1');
  });

  it('copies from the odometer view to both licence keys, all three keys Fleet registers', () => {
    expect(LICENCE_NARROW_FROM_KEY).toBe('fleetOdometer.view');
    expect([...LICENCE_NARROW_KEYS]).toEqual([
      'fleetDriver.editLicenseExpiry',
      'fleetDriver.uploadLicenseImage',
    ]);
    const registered = new Set(fleetPermissions.map((permission) => permission.key));
    for (const key of [LICENCE_NARROW_FROM_KEY, ...LICENCE_NARROW_KEYS]) {
      expect(registered.has(key), key).toBe(true);
    }
  });

  it("chooses the role by Part B's own rule — the same call, not a copy of it", () => {
    expect(source).toContain(
      "import { NAME_DRIVER_FROM_KEY, selectNameDriverRoles } from './violation-name-driver-grants';",
    );
    expect(source).toContain('selectNameDriverRoles(candidates, new Date())');
    expect(source).not.toMatch(/\.filter\(\(role\) => role\.permissionKeys\.includes/);
  });

  it('finds the admin before the claim, so an unseeded database can try again', () => {
    const admin = source.indexOf('userService.findByEmail(env.SEED_ADMIN_EMAIL)');
    const claim = source.indexOf('claimGoLiveRun(');
    expect(admin).toBeGreaterThan(-1);
    expect(claim).toBeGreaterThan(admin);
    expect(source).toContain(
      "recordGoLiveRefusal(DRIVER_LICENCE_NARROW_GRANTS_MARK, { reason: 'no-admin' })",
    );
  });

  it('grants the one role only, in one transaction, never a delegation; then finishes; then audits', () => {
    const transaction = source.indexOf('unitOfWork(');
    const grant = source.indexOf('rbacService.grantAlongside(');
    const finish = source.lastIndexOf('finishGoLiveRun(');
    const audit = source.indexOf('rbacService.afterGrantsAlongside(result, {');
    expect(transaction).toBeGreaterThan(-1);
    expect(grant).toBeGreaterThan(transaction);
    expect(finish).toBeGreaterThan(grant);
    expect(audit).toBeGreaterThan(finish);
    expect(source).toContain('add: [...LICENCE_NARROW_KEYS]');
    expect(source).toContain('onlyRoleIds: matched');
    expect(source).toContain('delegatedGrants: false');
    expect(source).toContain('actor: { userId: String(admin._id), ip: null, userAgent: null }');
  });

  it('holds with more than one match, and records a match of none', () => {
    expect(source).toContain('matched.length > 1');
    expect(source).toContain('held: true');
    expect(source).toContain('matched.length === 0');
  });

  it('the run row carries counts and booleans only — never a name, an email or a role id', () => {
    const outcomes = [
      ...source.matchAll(/finishGoLiveRun\(DRIVER_LICENCE_NARROW_GRANTS_MARK, \{([^}]*)\}/g),
    ]
      .map((match) => match[1] ?? '')
      .join('\n');
    expect(outcomes).not.toBe('');
    expect(outcomes).toContain('roleHoldsDriverView');
    for (const word of ['name', 'email', 'roleId', 'matched,', 'admin']) {
      expect(outcomes, word).not.toContain(word);
    }
  });
});
