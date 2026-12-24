// The Marketing and Contracts surface, checked as source (design §10), after Administrative Affairs'
// `administration-routes.spec.ts`: every route is gated on the key its endpoints take, the header
// comment is the route table, the mount sits inside `RequireAuth`, and each sidebar row points at a
// route that exists, on its guard, under the page's own title in both languages.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../platform/localization/i18n';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, 'routes.tsx'), 'utf8');
const APP = readFileSync(resolve(HERE, '../../platform/app/App.tsx'), 'utf8');
const SEED = readFileSync(resolve(HERE, '../../../../api/src/seed-navigation.ts'), 'utf8');

/** The module's screens; its API layer names the server's paths, which are not these. */
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'api' ? [] : sources(full);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.spec.') ? [full] : [];
  });

const GUARDS = {
  clients: 'marketingClient.view',
  'clients/:id': 'marketingClient.view',
  contracts: 'marketingContract.view',
  'contracts/:id': 'marketingContract.view',
  'contracts/annexes/:id': 'marketingContract.view',
  'contracts/:id/prices/:tableId': 'marketingContract.view',
  'branch-areas': 'marketingCatalog.view',
  setup: 'marketingCatalog.view',
} as const;

const NAV_ROWS = ((): { en: string; ar: string; route: string; permission: string }[] => {
  const start = SEED.indexOf("en: 'Marketing and Contracts',");
  expect(start, 'the category').toBeGreaterThan(-1);
  const block = SEED.slice(start, SEED.indexOf('\n  },\n', start));
  return [
    ...block.matchAll(
      /\{\s*en: '([^']+)',\s*ar: '([^']+)',\s*route: '([^']+)',\s*icon: '[^']+',\s*permission: '([^']+)',\s*\}/gu,
    ),
  ].map(([, en = '', ar = '', route = '', permission = '']) => ({ en, ar, route, permission }));
})();

describe('the marketing routes', () => {
  it('are these eight, each on the key its endpoints take, and the 404', () => {
    const declared = [
      ...ROUTES.matchAll(
        /path="([^"*]+)"\s*element=\{\s*<RequirePermission permission="([^"]+)">/gu,
      ),
    ].map(([, path, key]) => [path, key]);
    expect(Object.fromEntries(declared)).toEqual(GUARDS);
    expect([...ROUTES.matchAll(/path="/gu)]).toHaveLength(declared.length + 1);
    expect(ROUTES).toContain('<Route path="*" element={<NotFoundPage />} />');
  });

  it('are named in the header table, each with its guard', () => {
    for (const [path, key] of Object.entries(GUARDS)) {
      const line = `/marketing/${path}`.replaceAll('/', '\\/');
      expect(ROUTES, path).toMatch(new RegExp(`// {3}${line} {2,}${key.replace('.', '\\.')}`, 'u'));
    }
  });

  it('are the only places the module’s own links and rows lead to', () => {
    const shapes = Object.keys(GUARDS).map(
      (path) => new RegExp(`^${path.replaceAll(/:\w+/gu, '\\$')}$`, 'u'),
    );
    const led = sources(HERE).flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /(?:navigate\(|to[=:]\s*\{?|\? |: )[`'"]\/marketing\/([^`'"?]+)[`'"?]/gu,
        ),
      ].map((m) => (m[1] ?? '').replaceAll(/\$\{[^}]+\}/gu, '$')),
    );
    expect(led.length).toBeGreaterThan(8);
    expect(led.filter((path) => !shapes.some((shape) => shape.test(path)))).toEqual([]);
  });

  it('are mounted lazily, inside RequireAuth, above the platform’s `/` and the catch-all', () => {
    expect(APP).toContain(
      "const MarketingRoutes = lazy(() => import('../../modules/marketing/routes'));",
    );
    const at = APP.indexOf('path="/marketing/*"');
    expect(at).toBeGreaterThan(-1);
    const block = APP.slice(at, APP.indexOf('</RequireAuth>', at));
    expect(block).toContain('<RequireAuth>');
    expect(block).toContain('<MarketingRoutes />');
    expect(at).toBeLessThan(APP.indexOf('path="/"'));
    expect(at).toBeLessThan(APP.indexOf('path="/*"'));
  });
});

describe('the sidebar rows', () => {
  it('are the module’s four pages, each on its route’s guard', () => {
    expect(NAV_ROWS.map(({ route, permission }) => [route, permission])).toEqual([
      ['/marketing/clients', GUARDS.clients],
      ['/marketing/contracts', GUARDS.contracts],
      ['/marketing/branch-areas', GUARDS['branch-areas']],
      ['/marketing/setup', GUARDS.setup],
    ]);
  });

  it('are called what their pages are, in both languages, as the category is the module', () => {
    const titles = ['clients', 'contracts', 'branchAreas', 'setup'].map(
      (page) => `marketing.nav.${page}`,
    );
    expect(NAV_ROWS.map((row) => row.ar)).toEqual(titles.map((key) => translate('ar', key)));
    expect(NAV_ROWS.map((row) => row.en)).toEqual(titles.map((key) => translate('en', key)));
    expect(SEED).toContain(`en: '${translate('en', 'marketing.module.title')}',`);
    expect(SEED).toContain(`ar: '${translate('ar', 'marketing.module.title')}',`);
  });
});
