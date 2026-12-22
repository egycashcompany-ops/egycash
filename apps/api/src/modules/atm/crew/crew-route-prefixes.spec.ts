// CL-1 (docs/12-planning/atm-crew-lists.md): «أكتوبر لوحده». The manifest mounts every crew route
// from `ATM_CREW_ROUTES`, and the module's refiner leaves exactly those alone — read here off the
// registered refiner itself, with a link stored.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../../infrastructure/config/env';
import { type AuthContext } from '../../../shared/types';

const OCTOBER = '64f100000000000000000003';
const MOHANDESSIN = '64f100000000000000000001';

vi.mock('../../../platform/settings', async (importOriginal) => {
  const real = await importOriginal<{ settingsService: object }>();
  return {
    ...real,
    settingsService: Object.assign(Object.create(real.settingsService) as object, {
      resolve: vi.fn(async () => [{ branchId: OCTOBER, actsAsBranchId: MOHANDESSIN }]),
    }),
  };
});

const { atmModule } = await import('../atm.module');
const { ATM_CREW_ROUTES } = await import('./crew-route-prefixes');
const { clearAuthContextRefiners, refineAuthContext } =
  await import('../../../platform/auth/context-refiners');

const october: AuthContext = {
  userId: 'u1',
  sessionId: 's1',
  branchId: OCTOBER,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {},
  permissionVersion: 1,
  isPrivileged: false,
};
const branchOn = async (prefix: string): Promise<string | null> =>
  (await refineAuthContext(october, `${env.BASE_PATH}/api/v1${prefix}`)).branchId;

afterAll(() => {
  clearAuthContextRefiners();
});

describe('ATM_CREW_ROUTES — the crew screens read a caller in his own branch', () => {
  it('October is October on every crew route, and Mohandessin on every other ATM route', async () => {
    const crew = new Set<string>(Object.values(ATM_CREW_ROUTES));
    const read = await Promise.all(
      (atmModule.routes ?? []).map(async ({ prefix }) => [prefix, await branchOn(prefix)] as const),
    );
    expect(read.filter(([, branch]) => branch === OCTOBER).map(([prefix]) => prefix)).toEqual(
      read.filter(([prefix]) => crew.has(prefix)).map(([prefix]) => prefix),
    );
    expect(read.some(([, branch]) => branch === MOHANDESSIN)).toBe(true);
  });

  it('names every mounted route whose path says crew, but the settings card', () => {
    const mounted = (atmModule.routes ?? []).map(({ prefix }) => prefix);
    // `/atm/crew-job-titles` is one organization-wide setting: it reads no branch.
    expect(
      mounted.filter((p) => p.includes('crew') && p !== '/atm/crew-job-titles').sort(),
    ).toEqual(
      mounted.filter((p) => (Object.values(ATM_CREW_ROUTES) as string[]).includes(p)).sort(),
    );
  });
});
