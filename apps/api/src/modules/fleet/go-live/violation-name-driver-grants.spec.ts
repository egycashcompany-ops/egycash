// «حدد السائق» handed once to the branch users who read the odometer (owner, 2026-12-14, B6). What
// is held here: which roles are chosen (pure), and the caller — the api starts it and the worker
// does not, it runs once, the admin is looked up before the claim, the grant is written in one
// transaction and audited after it, and the run row carries counts, never a name. The write itself
// is proved against a real mongo in
// `tests/integration/fleet-go-live-violation-name-driver-grants.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type RoleWithAssignments } from '../../../platform/rbac';
import { fleetPermissions } from '../fleet.module';
import {
  NAME_DRIVER_FROM_KEY,
  NAME_DRIVER_KEY,
  VIOLATION_NAME_DRIVER_GRANTS_MARK,
  selectNameDriverRoles,
} from './violation-name-driver-grants';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const NOW = new Date('2026-12-21T10:00:00.000Z');
const PAST = new Date('2026-01-01T00:00:00.000Z');
const LATER = new Date('2027-06-01T00:00:00.000Z');

type Assignment = RoleWithAssignments['assignments'][number];
const assignment = (over: Partial<Assignment> = {}): Assignment => ({
  scope: 'branch',
  allBranches: false,
  isDeleted: false,
  validFrom: null,
  validTo: null,
  ...over,
});
const role = (
  roleId: string,
  assignments: Assignment[],
  over: Partial<RoleWithAssignments> = {},
): RoleWithAssignments => ({
  roleId,
  key: null,
  permissionKeys: [NAME_DRIVER_FROM_KEY, 'fleetVehicle.view'],
  assignments,
  ...over,
});

describe('the roles the key is given to', () => {
  it('one branch role holding the odometer view: that one', () => {
    expect(selectNameDriverRoles([role('r1', [assignment()])], NOW)).toEqual(['r1']);
  });

  it('none: nothing', () => {
    expect(selectNameDriverRoles([], NOW)).toEqual([]);
  });

  it('two: both, sorted — the step then holds', () => {
    expect(
      selectNameDriverRoles([role('r2', [assignment()]), role('r1', [assignment()])], NOW),
    ).toEqual(['r1', 'r2']);
  });

  it('never an organization-wide role: organization scope, or every branch, in force', () => {
    expect(
      selectNameDriverRoles(
        [
          role('org', [assignment(), assignment({ scope: 'organization' })]),
          role('all', [assignment({ allBranches: true })]),
        ],
        NOW,
      ),
    ).toEqual([]);
  });

  it('only assignments in force count — revoked, expired and future ones do not', () => {
    const dead = [
      assignment({ isDeleted: true }),
      assignment({ validTo: PAST }),
      assignment({ validFrom: LATER }),
    ];
    expect(selectNameDriverRoles([role('r1', dead)], NOW)).toEqual([]);
    // An organization-wide assignment that has ended no longer makes the role organization-wide.
    expect(
      selectNameDriverRoles(
        [role('r1', [assignment(), assignment({ scope: 'organization', validTo: PAST })])],
        NOW,
      ),
    ).toEqual(['r1']);
  });

  it('a department or own assignment alone is not a branch role', () => {
    expect(
      selectNameDriverRoles(
        [
          role('d', [assignment({ scope: 'department' })]),
          role('o', [assignment({ scope: 'own' })]),
        ],
        NOW,
      ),
    ).toEqual([]);
  });

  it('a role without the odometer view is not found', () => {
    expect(
      selectNameDriverRoles(
        [role('r1', [assignment()], { permissionKeys: ['fleetVehicle.view'] })],
        NOW,
      ),
    ).toEqual([]);
  });

  it('never super-admin, platform-admin or an HR-only derivative', () => {
    expect(
      selectNameDriverRoles(
        [
          role('s', [assignment()], { key: 'super-admin' }),
          role('p', [assignment()], { key: 'platform-admin' }),
          role('h', [assignment()], { key: 'hr-only:branch-manager' }),
        ],
        NOW,
      ),
    ).toEqual([]);
  });

  it('a role that already holds the key is still the one found — a re-run finds the same role', () => {
    expect(
      selectNameDriverRoles(
        [
          role('r1', [assignment()], {
            permissionKeys: [NAME_DRIVER_FROM_KEY, NAME_DRIVER_KEY],
          }),
        ],
        NOW,
      ),
    ).toEqual(['r1']);
  });
});

describe('the step', () => {
  const source = code('src/modules/fleet/go-live/violation-name-driver-grants.ts');

  it('the api starts it; the worker does not', () => {
    expect(code('src/server.ts')).toContain('startViolationNameDriverGrantsGoLive();');
    expect(code('src/worker.ts')).not.toContain('startViolationNameDriverGrantsGoLive');
  });

  it('runs once per version', () => {
    expect(VIOLATION_NAME_DRIVER_GRANTS_MARK).toBe('go-live:violation-name-driver-grants:v1');
  });

  it('copies from the odometer view to the naming key, both keys Fleet registers', () => {
    expect([NAME_DRIVER_FROM_KEY, NAME_DRIVER_KEY]).toEqual([
      'fleetOdometer.view',
      'fleetViolation.nameDriver',
    ]);
    const registered = new Set(fleetPermissions.map((permission) => permission.key));
    expect(registered.has(NAME_DRIVER_FROM_KEY)).toBe(true);
    expect(registered.has(NAME_DRIVER_KEY)).toBe(true);
  });

  it('finds the admin before the claim, so an unseeded database can try again', () => {
    const admin = source.indexOf('userService.findByEmail(env.SEED_ADMIN_EMAIL)');
    const claim = source.indexOf('claimGoLiveRun(');
    expect(admin).toBeGreaterThan(-1);
    expect(claim).toBeGreaterThan(admin);
    expect(source).toContain(
      "recordGoLiveRefusal(VIOLATION_NAME_DRIVER_GRANTS_MARK, { reason: 'no-admin' })",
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
    expect(source).toContain('onlyRoleIds: matched');
    expect(source).toContain('delegatedGrants: false');
    expect(source).toContain('actor: { userId: String(admin._id), ip: null, userAgent: null }');
  });

  it('holds with more than one match, and records a match of none', () => {
    expect(source).toContain('matched.length > 1');
    expect(source).toContain('held: true');
    expect(source).toContain('matched.length === 0');
  });

  it('the run row carries counts only — never a name, an email or a role id', () => {
    const outcomes = [
      ...source.matchAll(/finishGoLiveRun\(VIOLATION_NAME_DRIVER_GRANTS_MARK, \{([^}]*)\}/g),
    ]
      .map((match) => match[1] ?? '')
      .join('\n');
    expect(outcomes).not.toBe('');
    for (const word of ['name', 'email', 'roleId', 'matched,', 'admin']) {
      expect(outcomes, word).not.toContain(word);
    }
  });
});
