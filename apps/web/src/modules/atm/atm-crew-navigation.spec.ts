// The crew board, «الطاقم الثابت للصراف الآلي» (§22.10.2) and «القادة والأخصائيون» are reachable,
// each behind `atmCrew.view` alone (docs/12-planning/atm-crew-board.md §10.5, §11.1, §12.7) — read
// as source, the
// `settlements-navigation.spec.ts` join: the routes this module serves, the guard on each, the header
// list naming them, the overview cards pointing at them, and the API's nav rows asking the same key
// the route guard asks. Editing a role needs `atmCrew.plan`, which the screen asks, not the route.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BadgeIcon, LinkIcon, UsersIcon } from '../../shared/ui/icons';
import { ATM_SHORTCUTS } from './pages/AtmOverviewPage';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, './routes.tsx'), 'utf8');
const SEED = readFileSync(resolve(HERE, '../../../../api/src/seed-navigation.ts'), 'utf8');

/** The JSX of one `<Route path="…">`, up to the route after it. */
const routeBlock = (path: string): string => {
  const start = ROUTES.indexOf(`path="${path}"`);
  if (start < 0) return '';
  const next = ROUTES.indexOf('<Route', start);
  return ROUTES.slice(start, next < 0 ? undefined : next);
};

/** The keys a route's guards ask, outermost first. */
const keysOf = (block: string): string[] =>
  [...block.matchAll(/<RequirePermission permission="([^"]+)">/g)].map((m) => m[1] as string);

/** The nav row of a route in the API's seed: its `permission`. */
const navPermission = (route: string): string | null => {
  const at = SEED.indexOf(`route: '${route}'`);
  if (at < 0) return null;
  const tail = SEED.slice(at, SEED.indexOf('}', at));
  return /permission: '([^']+)'/.exec(tail)?.[1] ?? null;
};

/** The three screens: path under /atm, page, card name, card icon. */
const SCREENS = [
  ['crew-board', 'AtmCrewBoardPage', 'crewBoard', UsersIcon],
  ['standing-crew', 'AtmStandingCrewPage', 'standingCrew', LinkIcon],
  ['crew-roles', 'AtmCrewRolesPage', 'crewRoles', BadgeIcon],
] as const;

// «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.1) has a key of its own.
describe('/atm/crew-lists', () => {
  it('is served, carded and in the sidebar behind atmCrewLists.view alone, after the roles', () => {
    const block = routeBlock('crew-lists');
    expect(block).toContain('<AtmCrewListsPage />');
    expect(keysOf(block)).toEqual(['atmCrewLists.view']);
    expect(navPermission('/atm/crew-lists')).toBe('atmCrewLists.view');
    expect(ROUTES.indexOf('path="crew-lists"')).toBeGreaterThan(
      ROUTES.indexOf('path="crew-roles"'),
    );
    const cards = ATM_SHORTCUTS.map((card) => card.to);
    expect(cards.indexOf('/atm/crew-lists')).toBe(cards.indexOf('/atm/crew-roles') + 1);
    expect(ATM_SHORTCUTS.find((card) => card.to === '/atm/crew-lists')?.permission).toBe(
      'atmCrewLists.view',
    );
  });
});

describe('routes.tsx serves the crew screens', () => {
  it.each(SCREENS.map(([path, page]) => ({ path, page })))(
    '/atm/$path renders $page behind atmCrew.view alone',
    ({ path, page }) => {
      const block = routeBlock(path);
      expect(block).toContain(`<${page} />`);
      expect(keysOf(block)).toEqual(['atmCrew.view']);
    },
  );

  it('names every crew screen in its header list, with their guard', () => {
    for (const [path] of SCREENS) {
      const escaped = `/atm/${path}`.replaceAll('/', '\\/');
      expect(ROUTES).toMatch(new RegExp(`// {3}${escaped} {2,}atmCrew\\.view {2,}\\(`));
    }
  });

  it('puts them after Control and before the settings, the standing crew after the board (§10.5, §22.10.2)', () => {
    const control = ROUTES.indexOf('path="control"');
    const board = ROUTES.indexOf('path="crew-board"');
    const standing = ROUTES.indexOf('path="standing-crew"');
    const roles = ROUTES.indexOf('path="crew-roles"');
    expect(control).toBeGreaterThan(-1);
    expect(board).toBeGreaterThan(control);
    expect(standing).toBeGreaterThan(board);
    expect(roles).toBeGreaterThan(standing);
    expect(ROUTES.indexOf('path="settings"')).toBeGreaterThan(roles);
  });
});

describe('the overview cards and the nav rows', () => {
  it.each(SCREENS.map(([path, , name, icon]) => ({ to: `/atm/${path}`, name, icon })))(
    'a card points at $to, shown to an atmCrew.view holder',
    ({ to, name, icon }) => {
      expect(ATM_SHORTCUTS.find((s) => s.to === to)).toMatchObject({
        titleKey: `atm.nav.${name}`,
        descKey: `atm.cards.${name}`,
        icon,
        permission: 'atmCrew.view',
      });
    },
  );

  it('the three cards come right after Control’s — board, standing crew, roles', () => {
    const order = ATM_SHORTCUTS.map((s) => s.to);
    const control = order.indexOf('/atm/control');
    expect(order.slice(control + 1, control + 4)).toEqual([
      '/atm/crew-board',
      '/atm/standing-crew',
      '/atm/crew-roles',
    ]);
  });

  it('the standing crew’s nav row comes right after the board’s, with the link icon (§22.10.2)', () => {
    const board = SEED.indexOf("route: '/atm/crew-board'");
    const standing = SEED.indexOf("route: '/atm/standing-crew'");
    const roles = SEED.indexOf("route: '/atm/crew-roles'");
    expect(standing).toBeGreaterThan(board);
    expect(roles).toBeGreaterThan(standing);
    const row = SEED.slice(SEED.lastIndexOf('{', standing), SEED.indexOf('}', standing) + 1);
    expect(row).toContain("ar: 'الطاقم الثابت للصراف الآلي'");
    expect(row).toContain("en: 'ATM Standing Crew'");
    expect(row).toContain("icon: 'link'");
  });

  it('every overview card is a route this module serves', () => {
    const served = new Set([
      '/atm',
      ...[...ROUTES.matchAll(/path="([^"*]+)"/g)].map((m) => `/atm/${m[1] as string}`),
    ]);
    expect(ATM_SHORTCUTS.map((s) => s.to).filter((to) => !served.has(to))).toEqual([]);
  });

  it.each(SCREENS.map(([path]) => ({ to: `/atm/${path}` })))(
    'the nav row of $to asks the key its route guard asks',
    ({ to }) => {
      const guard = keysOf(routeBlock(to.replace('/atm/', '')));
      expect(guard).toEqual(['atmCrew.view']);
      expect(navPermission(to)).toBe(guard[0]);
    },
  );
});
