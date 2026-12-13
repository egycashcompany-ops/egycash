// «مسؤولو المواقف» reaches HR's attendance managers by DEPLOYING (design §4.2, D-SO-6) — what is
// guarded here is the caller: the api starts it and the worker does not, the mapping is exactly the
// one decided and names only keys the module registers, the run row names roles and no person, and
// the after-commit step follows the commit. The copy itself is proved against a real mongo in
// `tests/integration/hr-go-live-status-officer-grants.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hrPermissions } from '../hr.module';
import {
  HR_STATUS_OFFICER_GRANTS_MARK,
  HR_STATUS_OFFICER_GRANT_PAIRS,
  statusOfficerGrantsOutcome,
} from './status-officer-grants';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the status-officers settings grant is copied by the deploy', () => {
  it('the api starts it', () => {
    expect(code('src/server.ts')).toContain('startHrStatusOfficerGrantsGoLive();');
  });

  // Not the worker: it boots the new build minutes before the new api serves (see the file's header).
  it('the worker does not', () => {
    expect(code('src/worker.ts')).not.toContain('startHrStatusOfficerGrantsGoLive');
  });

  it('runs once per version of the mapping', () => {
    expect(HR_STATUS_OFFICER_GRANTS_MARK).toBe('go-live:hr-status-officer-grants:v1');
  });

  it('copies the old-day approval grant onto the settings grant, and nothing else', () => {
    // D-SO-6: editing «مسؤولو المواقف» is a new permission, given at release to HR's attendance
    // managers — read as whoever already clears the old-day decision queue.
    expect(HR_STATUS_OFFICER_GRANT_PAIRS).toEqual([
      { from: 'attendance.decideApprove', add: ['attendance.manageStatusOfficers'] },
    ]);
  });

  it('copies from nothing else — deciding, reading and the hours are other powers', () => {
    for (const forbidden of [
      'attendance.decide',
      'attendance.view',
      'attendance.manageWorkingHours',
      'attendance.manageShifts',
    ]) {
      expect(
        HR_STATUS_OFFICER_GRANT_PAIRS.some((pair) => pair.from === forbidden),
        forbidden,
      ).toBe(false);
    }
  });

  it('names only keys the HR module registers — a grant never holds an unknown key', () => {
    const registered = new Set(hrPermissions.map((permission) => permission.key));
    for (const pair of HR_STATUS_OFFICER_GRANT_PAIRS) {
      expect(registered.has(pair.from), pair.from).toBe(true);
      for (const key of pair.add) expect(registered.has(key), key).toBe(true);
    }
  });

  it('copies inside the transaction, records the run there, and audits after the commit', () => {
    const source = code('src/modules/hr/go-live/status-officer-grants.ts');
    const transaction = source.indexOf('unitOfWork(');
    const copy = source.indexOf(
      'rbacService.grantAlongside(HR_STATUS_OFFICER_GRANT_PAIRS, session',
    );
    const record = source.indexOf(
      'recordHrGoLiveRun(HR_STATUS_OFFICER_GRANTS_MARK, outcome, session)',
    );
    const after = source.indexOf('rbacService.afterGrantsAlongside(run.result)');
    expect(transaction).toBeGreaterThan(-1);
    expect(copy).toBeGreaterThan(transaction);
    expect(record).toBeGreaterThan(copy);
    expect(after).toBeGreaterThan(record);
    expect(source).toContain('if (isTest) return;');
  });
});

describe('the run row', () => {
  it('counts what changed, names the roles and what each gained, and names no person', () => {
    const outcome = statusOfficerGrantsOutcome({
      roles: [
        {
          roleId: 'r1',
          name: { ar: 'مدير الحضور', en: 'Attendance manager' },
          before: ['attendance.decideApprove'],
          after: ['attendance.decideApprove', 'attendance.manageStatusOfficers'],
        },
      ],
      delegatedGrants: [
        {
          grantId: 'g1',
          userId: 'u-person',
          branchId: 'b1',
          departmentId: null,
          departmentCatalogId: null,
          before: ['attendance.decideApprove'],
          after: ['attendance.decideApprove', 'attendance.manageStatusOfficers'],
        },
      ],
    });
    expect(outcome).toEqual({
      rolesChanged: 1,
      delegatedGrantsChanged: 1,
      roles: [
        {
          id: 'r1',
          name: { ar: 'مدير الحضور', en: 'Attendance manager' },
          added: ['attendance.manageStatusOfficers'],
        },
      ],
      delegatedGrants: [{ id: 'g1', added: ['attendance.manageStatusOfficers'] }],
    });
    expect(JSON.stringify(outcome)).not.toContain('u-person');
  });
});
