// «لوحة تحكم الحركة» — what one dashboard read knows about itself (plan §5.2).
//
// ONE clock per request. The controller reads `new Date()` once and hands it in; every "today" the
// sections use is that instant's Cairo calendar day (R-01), so a read that straddles midnight cannot
// answer half its figures for one day and half for the next, and a spec can pin the clock at
// 2026-10-31T23:30Z and get 2026-11-01 everywhere.
//
// Per-request memo only — no server cache (§5.6): the settings, the catalogs and the vehicle set
// are each read at most once per request however many sections ask for them.
//
// WHAT THE FIGURES COVER is ONE answer per request (`branchIds`): the branches EVERY one of the two
// reads' keys the reader holds reaches (`fleetReadBranches`, the rule every Fleet register uses —
// «انا عاوز شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس», the owner, 2026-12-14): the whole
// company (`null`) only when each is organization-wide, else the branches they share (several =
// «كل فروعي»), so no card counts a branch its own register would not show. The branch switcher only
// narrows INSIDE that answer, so a stale header (a branch the reader cannot see) is ignored instead
// of widening or moving the figures. Two keys of the R2 union never decide it
// (`FLEET_DASHBOARD_UNSCOPED_KEYS`): the custody fund's and the licence expenses' — company-wide
// tools (A2), whose sections are permitted to an organization-wide holder of the key only.
import {
  FLEET_DASHBOARD_SCOPE_KEYS,
  FLEET_DASHBOARD_UNSCOPED_KEYS,
  cairoYmd,
  fleetDashboardGateKeys,
  type FleetDashboardNamedDto,
  type FleetDashboardSection,
  type LocalizedString,
} from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { branchRepository } from '../../../platform/organization/branches/branch.repository';
import { settingsService } from '../../../platform/settings';
import { hasPermission, type AuthContext, type ScopeSelector } from '../../../shared/types';
import { fleetReadBranches, fleetScope } from '../fleet-reach';

export interface DashboardContext {
  readonly ctx: AuthContext;
  /** The request's clock — the only instant any section may use. */
  readonly now: Date;
  /** `cairoYmd(now)`: the Cairo calendar day every figure is counted on. */
  readonly today: string;
  /**
   * The switcher's branch (`X-Active-Branch` → `ctx.activeBranchId`), honoured only inside the
   * reader's branches (`branchIds`); NEVER the reader's home branch: «الشركة كلها» with a home
   * branch is the whole company. `branchIds` is what the figures cover.
   */
  readonly branchId: string | null;
  /**
   * What the figures cover: `null` = the whole company; else the reader's branches (one = a
   * branch view, several = «كل فروعي»). `[]` — a branch reach with no branch — narrows to nothing.
   */
  readonly branchIds: readonly string[] | null;
  /**
   * A section is permitted when the reader holds EVERY key of its gate (api ∪ page, R-28) — and a
   * company-wide tool's key (`FLEET_DASHBOARD_UNSCOPED_KEYS`) organization-wide (A2).
   */
  readonly permits: (section: FleetDashboardSection) => boolean;
  /**
   * The reader's registry selector for one permission — for the branch-scoped screens only (R-27):
   * `fleetScope`, the one their own boards ask.
   */
  readonly scope: (permissionKey: string) => ScopeSelector;
  /** One read per request for each key, however many sections ask. */
  readonly memo: <T>(key: string, load: () => Promise<T>) => Promise<T>;
  /** An organization-level setting, memoised. */
  readonly setting: <T>(key: string) => Promise<T>;
}

/**
 * The two reads' keys that decide what the dashboard's figures cover (`dashboardBranches`) — the
 * contracts' list, so the screens that count "what the dashboard counts" fold the same keys.
 */
export const DASHBOARD_KEYS: readonly string[] = FLEET_DASHBOARD_SCOPE_KEYS;

/**
 * The branches EVERY dashboard key the reader holds reaches — `null` for the whole company (each
 * organization-wide) — with the switcher folded in as every Fleet board folds it
 * (`fleetReadBranches`): an organization grant narrows to the chosen branch, a multi-branch reach to
 * the chosen one among its own. An `own` or `section` grant reaches no branch (as on the boards).
 *
 * THE NARROWEST, never the widest (A1): ONE list narrows every company+set section, whichever
 * module owns it, so it is the branches all of them share — a reader whose accidents are the
 * company's and whose cars are «طنطا»'s sees «طنطا»'s figures on every card, never another branch's
 * cars counted under a key that does not reach them. A figure can therefore leave out a branch one
 * register would show (plan D9's known limit, now on the safe side).
 */
export const dashboardBranches = (ctx: AuthContext): readonly string[] | null => {
  const held = DASHBOARD_KEYS.filter((key) => ctx.permissions[key] !== undefined);
  let shared: readonly string[] | null = null;
  for (const key of held) {
    const branches = fleetReadBranches(ctx, key);
    if (branches === 'all') continue;
    shared = shared === null ? [...branches] : shared.filter((id) => branches.includes(id));
  }
  // Every held key organization-wide, the switcher left at «الشركة كلها».
  return shared;
};

/** A company-wide tool's key (custody fund, licence expenses) opens its section org-wide only. */
const permitsKey = (ctx: AuthContext, key: string): boolean =>
  FLEET_DASHBOARD_UNSCOPED_KEYS.includes(key)
    ? ctx.permissions[key] === 'organization'
    : hasPermission(ctx, key);

export const dashboardContext = (ctx: AuthContext, now: Date): DashboardContext => {
  const cache = new Map<string, Promise<unknown>>();
  const memo = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = cache.get(key);
    if (hit !== undefined) return hit as Promise<T>;
    const pending = load();
    cache.set(key, pending);
    return pending;
  };
  const branchIds = dashboardBranches(ctx);
  const active = ctx.activeBranchId ?? null;
  return {
    ctx,
    now,
    today: cairoYmd(now),
    branchId: active !== null && branchIds !== null && branchIds.includes(active) ? active : null,
    branchIds,
    permits: (section) => fleetDashboardGateKeys(section).every((key) => permitsKey(ctx, key)),
    scope: (permissionKey) => fleetScope(ctx, permissionKey, 'read'),
    memo,
    setting: <T>(key: string) =>
      memo(`setting:${key}`, () =>
        settingsService.resolve<T>(key, { userId: null, branchId: null }),
      ),
  };
};

/** The organization's branches, read once per request (the matrix, the roster rows, the echo). */
export const branchList = (d: DashboardContext) =>
  d.memo('branches', () => branchRepository.listAll());

/** A branch the list could not name (deleted since, or the read failed): the id, never a made-up name. */
const UNNAMED: LocalizedString = { ar: '—', en: '—' };

/**
 * `branchIds` by name, in the same order — the echo «الفرع: …» is drawn from (`null` = the whole
 * company, one = that branch, several = «كل فروعي»). EVERY id the figures cover is echoed, so the
 * web's links (`branch=`) and its one-branch layout read exactly what the server counted: an id the
 * live branch list does not hold (a soft-deleted branch still in a reader's reach) keeps its place
 * with «—» for a name, as the roster rows draw it. A failure to read the list costs the names, never
 * the read or the count of branches: every id is echoed with «—».
 */
export const scopeBranchesOf = async (
  d: DashboardContext,
): Promise<FleetDashboardNamedDto[] | null> => {
  if (d.branchIds === null) return null;
  if (d.branchIds.length === 0) return [];
  try {
    const names = new Map(
      (await branchList(d)).map((b) => [String(b._id), b.name as LocalizedString]),
    );
    return d.branchIds.map((id) => ({ id, name: names.get(id) ?? UNNAMED }));
  } catch (err) {
    logger.error({ err }, 'fleet dashboard branch names failed');
    return d.branchIds.map((id) => ({ id, name: UNNAMED }));
  }
};
