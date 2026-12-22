// «شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس» (the owner, 2026-12-14 and 2026-12-20) — where a
// Fleet key reaches, as the BROWSER can tell it. The server decides every row (`fleet-reach.ts`);
// this decides what the screens OFFER: the «الفرع» filter's branches (hidden when there is one),
// the driver pickers' people, the vehicle form's branches, and the branches a header figure that
// "counts what the dashboard counts" asks for.
//
// Design: docs/12-planning/fleet-module-design.md, «Every Fleet screen by the reader's branch» (A7).
//
// THE ANSWER is `null` — every branch (an organization-wide grant) — or the branch ids the grant
// reaches; `[]` for `own`, `section` or a key not held, which reach no branch at all. The command
// bar's branch (`X-Active-Branch`, `getActiveBranch()`) is folded in exactly as the server folds it:
// an organization grant narrows to it, a multi-branch reach narrows to it when it is one of its own,
// and a choice outside the reach is ignored.
//
// KNOWN LIMIT (the plan's): the browser knows ONE reach for every key (`MeDto.branchIds`), so a
// reader whose keys reach different branches is offered the account's branches; the server still
// answers each key's own reach, so an extra branch offered here reads an empty page, never another
// branch's rows.
import {
  FLEET_DASHBOARD_SCOPE_KEYS,
  FLEET_DASHBOARD_UNSCOPED_KEYS,
  type MeDto,
} from '@ecms/contracts';

/** The parts of `MeDto` a reach is read from. */
export type FleetReader = Pick<MeDto, 'permissions' | 'branchId' | 'branchIds'>;

/** `null` — every branch; otherwise exactly these branches (`[]`: none). */
export type ReaderBranches = readonly string[] | null;

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/**
 * The branches `key`'s grant reaches before the command bar narrows it (the server's
 * `grantBranches`):
 * - `organization` → `null`;
 * - `branch` → the home branch and every branch the account's grants reach (`MeDto.branchIds`);
 * - `department` → the branches the account's grants reach — a department copy's branch (A6: for
 *   Fleet a department grant is its WHOLE branch) — or, with none listed, the home branch;
 * - `own`, `section`, not held → `[]`.
 */
export const grantBranchesFor = (
  reader: FleetReader | null | undefined,
  key: string,
): ReaderBranches => {
  const held = reader?.permissions[key];
  if (reader == null || held === undefined || held === 'own' || held === 'section') return [];
  if (held === 'organization') return null;
  const home = reader.branchId === null ? [] : [reader.branchId];
  const reach = reader.branchIds ?? [];
  if (held === 'department') return reach.length > 0 ? unique(reach) : home;
  return unique([...home, ...reach]);
};

/** The command bar's branch folded into a reach — it only ever narrows (`foldActive`). */
export const foldActiveBranch = (
  branches: ReaderBranches,
  active: string | null,
): ReaderBranches => {
  if (active === null) return branches;
  if (branches === null) return [active];
  return branches.includes(active) ? [active] : branches;
};

/**
 * Where `key` lets this reader read, with the command bar's branch folded in (`fleetReadBranches`).
 * `active` is the switcher's branch — `getActiveBranch()`; `useReaderBranches` passes it.
 */
export const readerBranchesFor = (
  reader: FleetReader | null | undefined,
  key: string,
  active: string | null = null,
): ReaderBranches => foldActiveBranch(grantBranchesFor(reader, key), active);

/**
 * The UNION over the keys the reader HOLDS (`fleetReadBranchesAny`) — for a board several keys
 * open. A key not held adds nothing.
 */
export const readerBranchesForAny = (
  reader: FleetReader | null | undefined,
  keys: readonly string[],
  active: string | null = null,
): ReaderBranches => {
  const grants = keys
    .filter((key) => reader?.permissions[key] !== undefined)
    .map((key) => grantBranchesFor(reader, key));
  if (grants.some((g) => g === null)) return foldActiveBranch(null, active);
  return foldActiveBranch(unique(grants.flatMap((g) => g ?? [])), active);
};

/**
 * The branches the dashboard's figures cover (the server's `dashboardBranches`): the branches EVERY
 * dashboard key the reader holds reaches — the NARROWEST, never the widest — `null` when each is
 * organization-wide and the command bar is at «الشركة كلها». A key held at `own` or `section`
 * reaches no branch, so the figures count nobody, as its boards show nobody.
 */
export const dashboardBranchesFor = (
  reader: FleetReader | null | undefined,
  active: string | null = null,
): ReaderBranches => {
  let shared: ReaderBranches = null;
  for (const key of FLEET_DASHBOARD_SCOPE_KEYS) {
    if (reader?.permissions[key] === undefined) continue;
    const branches = readerBranchesFor(reader, key, active);
    if (branches === null) continue;
    shared = shared === null ? [...branches] : shared.filter((id) => branches.includes(id));
  }
  return shared;
};

/** Whether a board's «الفرع» filter has anything to choose between — hidden for one branch. */
export const offersBranchFilter = (branches: ReaderBranches): boolean =>
  branches === null || branches.length > 1;

/**
 * The branches a board's address (or the filters remembered from an earlier visit) picks, kept to
 * the reach: a pick outside it would read an empty page with no control left to clear it (the
 * filter is hidden for one branch), so it is dropped and the board reads the reach itself.
 */
export const pickedInReach = (picked: readonly string[], branches: ReaderBranches): string[] =>
  branches === null ? [...picked] : picked.filter((id) => branches.includes(id));

/** Is `branchId` inside the reach? A person or car of no branch is inside `null` only. */
export const inReach = (branches: ReaderBranches, branchId: string | null | undefined): boolean =>
  branches === null || (branchId != null && branches.includes(branchId));

/**
 * The people (or cars) of the reach — what a driver PICKER offers (A5): his branches' drivers
 * only. The NAMES stay whole elsewhere, so another branch's driver on one of his rows is still
 * named.
 */
export const onlyInReach = <T extends { branchId: string | null }>(
  rows: Iterable<T>,
  branches: ReaderBranches,
): T[] => [...rows].filter((row) => inReach(branches, row.branchId));

/**
 * A company-wide tool's key held ORGANIZATION-wide (A2) — the custody fund and its memos, the
 * licence expenses, the fuel-sheet reconcile, the card-number repair, the go-live log. The server
 * answers 403 (and writes a `permissionDenied` row) to anyone else, so these screens and the links
 * to them are offered to organization-wide holders only. The command bar does not narrow it.
 */
export const holdsOrgWide = (reader: FleetReader | null | undefined, key: string): boolean =>
  reader?.permissions[key] === 'organization';

/**
 * What the dashboard may draw under `key` (the server's `permitsKey`): the custody fund's and the
 * licence expenses' keys organization-wide only (their sections are company-wide tools, A2); every
 * other key, held at any scope.
 */
export const dashboardPermits = (reader: FleetReader | null | undefined, key: string): boolean =>
  FLEET_DASHBOARD_UNSCOPED_KEYS.includes(key)
    ? holdsOrgWide(reader, key)
    : reader != null && key in reader.permissions;
