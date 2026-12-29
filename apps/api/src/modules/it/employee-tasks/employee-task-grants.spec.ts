// Who holds the key to «مهمات الموظفين» (design §15), over a small store of grants in memory: IT staff,
// whoever gives tasks and whoever is on an open one — and only those of them who hold Employee
// Self-Service. The real roles, settings and HR records are the integration spec's.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let employees: string[] = [];
let staff: string[] = [];
let assigners: string[] = [];
let onOpenTasks: string[] = [];
/** The logins holding the module's own grant. */
let held: Set<string> = new Set();
/** Logins whose grant cannot be written. */
let broken: Set<string> = new Set();
let runs = 0;
let duringRemoval: () => void = () => undefined;

vi.mock('../../../platform/rbac', () => ({
  rbacService: {
    ensureManagedRole: async (key: string, _name: unknown, keys: string[]) => ({
      _id: `${key}:${keys.join()}`,
    }),
    userIdsWithSystemRoleInForce: async (key: string) => {
      runs += 1;
      return key === 'employee-self-service' ? [...employees] : [];
    },
    userIdsHoldingAtAnyScope: async (key: string) =>
      key === 'itEmployeeTask.assign' ? [...assigners] : [],
    userIdsWithRoleAtScope: async (_role: string, scope: string) =>
      scope === 'own' ? [...held] : [],
    ensureAssignment: async (userId: string, role: string, scope: string) => {
      expect([role, scope]).toEqual(['it-employee-task-member:itEmployeeTask.view', 'own']);
      if (broken.has(userId)) throw new Error('no such user');
      held.add(userId);
    },
    removeAssignment: async (userId: string, _role: string, scope: string) => {
      expect(scope).toBe('own');
      held.delete(userId);
      duringRemoval();
      return true;
    },
  },
}));
vi.mock('./employee-task-people', () => ({ itStaffLogins: async () => [...staff] }));
vi.mock('./employee-task.repository', () => ({
  itEmployeeTaskRepository: { peopleOnOpenTasks: async () => [...onOpenTasks] },
}));

const { syncEmployeeTaskGrants } = await import('./employee-task-grants');

const holders = async (): Promise<string[]> => {
  await syncEmployeeTaskGrants();
  return [...held].sort();
};

beforeEach(() => {
  employees = ['clerk', 'driver', 'manager', 'technician'];
  staff = ['technician'];
  assigners = ['manager'];
  onOpenTasks = [];
  held = new Set();
  broken = new Set();
  runs = 0;
  duringRemoval = () => undefined;
});

describe('who holds the page’s key', () => {
  it('is IT staff and whoever gives tasks — no other employee', async () => {
    expect(await holders()).toEqual(['manager', 'technician']);
  });

  it('is also whoever is on an open task, until it closes', async () => {
    onOpenTasks = ['clerk'];
    expect(await holders()).toEqual(['clerk', 'manager', 'technician']);
    onOpenTasks = [];
    expect(await holders()).toEqual(['manager', 'technician']);
  });

  it('is nobody without self-service: an account confined to HR, an administrator’s own', async () => {
    staff = ['technician', 'confined'];
    assigners = ['manager', 'administrator'];
    onOpenTasks = ['confined'];
    expect(await holders()).toEqual(['manager', 'technician']);
  });

  it('is taken from somebody who left IT', async () => {
    held = new Set(['technician', 'driver']);
    expect(await holders()).toEqual(['manager', 'technician']);
  });

  it('is put back when they were given a reason to hold it as it was being taken', async () => {
    held = new Set(['driver']);
    duringRemoval = () => {
      onOpenTasks = ['driver'];
    };
    expect(await holders()).toEqual(['driver', 'manager', 'technician']);
  });
});

describe('a run', () => {
  it('answers whether the whole set is in line, and one failure stops nobody else', async () => {
    expect(await syncEmployeeTaskGrants()).toBe(true);
    held = new Set();
    broken = new Set(['manager']);
    expect(await syncEmployeeTaskGrants()).toBe(false);
    expect([...held]).toEqual(['technician']);
  });

  it('is shared by everybody who asks while another is under way', async () => {
    const answers = await Promise.all(Array.from({ length: 50 }, () => syncEmployeeTaskGrants()));
    expect(new Set(answers)).toEqual(new Set([true]));
    expect(runs).toBe(2);
  });
});

describe('the module asks for a run', () => {
  const manifest = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../it.module.ts'),
    'utf8',
  );

  it.each([
    'HrEmployeeEvents.EmployeeActionApplied',
    'HrEmployeeEvents.EmployeeRosterApplied',
    'HrEmployeeEvents.EmployeeLoginLinked',
    'PlatformEvents.RoleChanged',
    'PlatformEvents.RoleAssignmentChanged',
  ])('after %s', (event) => {
    expect(manifest).toMatch(new RegExp(`\\[${event.replace('.', '\\.')}, 'On[A-Za-z]+'\\]`));
  });

  it('every ten minutes, for what no event tells', () => {
    expect(manifest).toMatch(
      /key: 'it\.employeeTaskGrantsSweep',[\s\S]{0,300}cron: '\*\/10 \* \* \* \*',[\s\S]{0,120}await syncEmployeeTaskGrants\(\);/,
    );
  });

  it('after the IT departments are chosen again', () => {
    expect(manifest).toMatch(
      /event: PlatformEvents\.SettingsChanged,[\s\S]{0,200}ItSettingKeys\.TechnicianDepartmentIds\) \{\s*await syncEmployeeTaskGrants\(\);/,
    );
  });
});
