// Three structural invariants for the Security surface. All three guard mistakes no render test
// catches, because the broken version renders perfectly well.
//
// 1. **Every Security route is permission-gated.** A page reachable without its permission is not
//    a cosmetic bug: the API refuses the data anyway, so the user gets a screen of errors instead
//    of a clean "no access", and a reviewer reading the routes cannot tell which surfaces are
//    protected.
//
// 2. **Navigation never links to a route that does not exist.** The nav catalog lives in the API
//    seed, so this reads that file and checks every `/security/...` row against the routes
//    actually declared here. The mirror failure — a shipped screen with no way to reach it — is
//    caught by the same comparison from the other side.
//
// 3. **The icons the seed names exist.** `resolveNavIcon` falls back to a building for an unknown
//    name, so a typo is invisible: the sidebar just quietly shows the wrong glyph. `lock` was the
//    first name tried here and is not in the set.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveNavIcon } from '../../platform/navigation/app-icon';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, 'routes.tsx'), 'utf8');
const SEED = readFileSync(resolve(HERE, '../../../../api/src/seed-navigation.ts'), 'utf8');

/** `path="x"` → the declared child paths of the Security subtree. */
const declaredPaths = (): string[] =>
  [...ROUTES.matchAll(/path="([^"*]+)"/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));

/** Every `/security/...` route the navigation seed links to. */
const seededRoutes = (): string[] => [
  ...new Set(
    [...SEED.matchAll(/route: '(\/security\/[^']+)'/g)].flatMap((m) =>
      m[1] === undefined ? [] : [m[1]],
    ),
  ),
];

/** The icon names the Security block of the seed uses — the category's and its apps'. */
const seededIcons = (): string[] => {
  const block = /ar: 'إدارة الأمن',([\s\S]*?)\n {2}},/.exec(SEED)?.[1] ?? '';
  return [...block.matchAll(/icon: '([a-z-]+)'/g)].flatMap((m) =>
    m[1] === undefined ? [] : [m[1]],
  );
};

const SENTINEL = (): null => null;

describe('Security routes', () => {
  const paths = declaredPaths();

  it('declares the screens that have shipped, and only those', () => {
    // SEC-1b: «بيانات الموظفين». SEC-2: «رخص مزاولة المهنة». SEC-2a: «أوراق الترخيص». SEC-2b:
    // «نموذج الأقارب». SEC-3w: «رخص السلاح». SEC-4: «مستندات الموظف». SEC-5: «حركة الزوار» and
    // «حركة الأجهزة». SEC-5b: «المواقف الأمنية». SEC-6: «لوحة المتابعة والتقارير». SEC-7:
    // «عهدة السلاح». A screen reaches
    // navigation only when it ships (the owner's rule), so a new path here is a new row in
    // `seed-navigation.ts` too.
    expect(paths.sort()).toEqual([
      'attachments',
      'dashboard',
      'employees',
      'equipment',
      'incidents',
      'licence-letters',
      'licence-relatives',
      'professional-licences',
      'visitors',
      'weapon-licenses',
      'weapons',
    ]);
  });

  it('gates every declared route with a permission', () => {
    // One `RequirePermission` per `path=` — the index is a redirect and declares no path.
    const gates = [...ROUTES.matchAll(/<RequirePermission\b/g)].length;
    expect(gates).toBe(paths.length);
  });

  it('links the navigation only at routes that exist', () => {
    const declared = new Set(paths.map((p) => `/security/${p}`));
    for (const route of seededRoutes()) expect(declared, route).toContain(route);
  });

  it('ships no screen the navigation cannot reach', () => {
    const seeded = new Set(seededRoutes());
    for (const path of paths) expect(seeded, path).toContain(`/security/${path}`);
  });

  it('names icons that exist — an unknown one silently becomes a building', () => {
    const icons = seededIcons();
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) expect(resolveNavIcon(icon, SENTINEL), icon).not.toBe(SENTINEL);
  });
});
