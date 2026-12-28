// A menu under a button in the page header opens onto the screen («بص الإجرائات بتظهر ازاى ؟ على
// الموبايل», 2026-12-28). A header without a toolbar puts its buttons at the start of their
// own line below `sm` and at the end from there up, so the menu is held at the same side. Held at the
// end on a phone, «الإجراءات» on the employee's profile grew off the screen, in both languages.
//
// Pinned at the source: the menus open on a click, which a static render cannot make.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (path: string): string => readFileSync(join(HERE, path), 'utf8');

const MENUS: Record<string, string> = {
  'employee profile, «الإجراءات»':
    '../../modules/hr/employee-management/employees/components/actions/ActionsMenu.tsx',
  'gold dashboard, «يحتاج انتباهك»': '../../modules/gold/pages/GoldDashboardPage.tsx',
};

/** The classes of the panel a file hangs under its button. */
const panel = (source: string): string[] => {
  const found = [...source.matchAll(/className="(absolute [^"]*\btop-full\b[^"]*)"/gu)];
  expect(found).toHaveLength(1);
  return found[0]?.[1]?.split(' ') ?? [];
};

describe('a menu in the page header', () => {
  it('has its button at the start below sm, and at the end from there up', () => {
    const header = read('PageContainer.tsx');
    expect(header).toContain('<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap');
    expect(header).toContain('gap-2 sm:ms-auto sm:justify-end">');
  });

  it.each(Object.entries(MENUS))('is held at its button’s side: %s', (_name, path) => {
    const classes = panel(read(path));
    expect(classes).toContain('start-0');
    expect(classes).toContain('sm:end-0');
    expect(classes).toContain('sm:start-auto');
    expect(classes).not.toContain('end-0');
  });
});
