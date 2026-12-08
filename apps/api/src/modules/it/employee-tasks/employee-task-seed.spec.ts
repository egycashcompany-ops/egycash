// Every notice this feature SENDS has a template the seed ensures (design §7.5), the templates obey
// the rule the template screen enforces (G-2), and the self-service widening actually RUNS — in the
// `administration.seed.spec.ts` shape.
//
// The failure it prevents is silent: a send whose template nobody seeded is logged and tells
// nobody, and no test fails. The send sites and the seed live in different files; this connects
// them by reading the source, so a notice no test happens to trigger is checked too.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CreateNotificationTemplateSchema, ItEmployeeTaskTemplates } from '@ecms/contracts';

const ensured: { key: string }[] = [];
const widened: { role: string; keys: string[] }[] = [];

vi.mock('../../../platform/notifications', () => ({
  notificationTemplateService: {
    ensure: async (input: { key: string }) => {
      ensured.push(input);
      return input;
    },
  },
}));
vi.mock('../../../platform/rbac', () => ({
  rbacService: {
    addSystemRoleGrants: async (role: string, keys: string[]) => {
      widened.push({ role, keys });
      return keys.length;
    },
  },
}));

const { seedItEmployeeTasks, ESS_EMPLOYEE_TASK_GRANTS } = await import('./employee-task.seed');
const { EMPLOYEE_TASK_TEMPLATES } = await import('./employee-task-templates');

await seedItEmployeeTasks();

const HERE = dirname(fileURLToPath(import.meta.url));

/** Code only — prose naming a template must not be what satisfies "this template is sent". */
const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const NOTICES = code(readFileSync(resolve(HERE, 'employee-task-notices.ts'), 'utf8'));

/** The members of `ItEmployeeTaskTemplates` the notices file sends. */
const sent = (): string[] =>
  [
    ...new Set(
      [...NOTICES.matchAll(/ItEmployeeTaskTemplates\.([A-Za-z]+)/g)].map((match) => match[1] ?? ''),
    ),
  ].sort();

describe('the employee tasks’ notification templates', () => {
  it('finds send sites at all — a scanner that matches nothing proves nothing', () => {
    expect(sent()).toEqual(['Assigned', 'AwaitingConfirmation', 'Commented', 'Returned']);
  });

  it('are every one of them ensured by the seed', () => {
    const keys = ensured.map((template) => template.key);
    for (const member of sent()) {
      expect(keys, member).toContain(
        ItEmployeeTaskTemplates[member as keyof typeof ItEmployeeTaskTemplates],
      );
    }
  });

  it('are exactly the contracts’ four, keyed by the constant', () => {
    expect(EMPLOYEE_TASK_TEMPLATES.map((template) => template.key).sort()).toEqual(
      Object.values(ItEmployeeTaskTemplates).sort(),
    );
  });

  // The rule the template screen enforces, applied to the wording this repository ships: a seeded
  // template that broke it would boot fine and refuse to be edited afterwards.
  it.each(EMPLOYEE_TASK_TEMPLATES.map((template) => [template.key, template] as const))(
    '%s satisfies G-2',
    (key, template) => {
      const result = CreateNotificationTemplateSchema.safeParse(template);
      const detail = result.success ? '' : JSON.stringify(result.error.issues);
      expect(result.success, `${key}: ${detail}`).toBe(true);
    },
  );

  it('are workflow notices, in-app — and on the phone, but the comment’s — never email', () => {
    for (const template of EMPLOYEE_TASK_TEMPLATES) {
      expect(template.category, template.key).toBe('workflow');
      expect(template.defaultExpiryHours, template.key).toBeNull();
      expect(template.channels, template.key).not.toContain('email');
      expect(template.channels, template.key).toEqual(
        template.key === ItEmployeeTaskTemplates.Commented ? ['inApp'] : ['inApp', 'push'],
      );
    }
  });
});

describe('the self-service widening (design §5.1)', () => {
  it('adds the view key, and only it, to Employee Self-Service', () => {
    expect(ESS_EMPLOYEE_TASK_GRANTS).toEqual(['itEmployeeTask.view']);
    expect(widened).toEqual([{ role: 'employee-self-service', keys: ['itEmployeeTask.view'] }]);
  });

  it('RUNS — the IT manifest’s seed calls it; a grant nobody calls is not a grant', () => {
    const manifest = code(readFileSync(resolve(HERE, '../it.module.ts'), 'utf8'));
    expect(manifest).toMatch(/seed:\s*async\s*\(\)\s*=>\s*\{\s*await seedItEmployeeTasks\(\);/);
  });
});
