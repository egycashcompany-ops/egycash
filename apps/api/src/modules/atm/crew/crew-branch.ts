// The ATM crew board's branch (docs/12-planning/atm-crew-board.md §8.5, App. B.6, R-2, DA-2, DA-23).
//
// Q-scope «نقل الاموال و ATM كل فرع لوحده»: the board — and «القادة والأخصائيون» — show ONE branch,
// and «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: the branches a caller may read are
// decided here from his grants; a branch the browser sends only selects inside that reach, and one
// outside it is refused (400 `OUT_OF_REACH`), never widened, never answered with an empty board.
//
// ATM's branch links (`atm.branchLinks`): a linked SOURCE works as its TARGET, so a source is never
// offered — its target is — and a source id a request names is resolved to its target BEFORE the
// reach check. The module's refiner has already moved every reach a caller holds in a source to its
// target (branch-links/link-context.ts), so the target is the one branch asked.
//
// Plan = the shared write rule, `keyReachesBranch(ctx, 'atmCrew.plan', b)` (R-2), as ATM settlements
// write: `atmCrew.*` are new keys with no grants, so no planner loses anything, and a department-,
// section- or own-scoped holder plans no branch (a department copy is not the whole branch). Reads:
// `own` reads nothing (the map's DM-10).
import { type LocalizedString } from '@ecms/contracts';
import { branchService } from '../../../platform/organization';
import { branchScopeBranches } from '../../../shared/base/branch-scope';
import { ForbiddenError, ValidationError } from '../../../shared/errors';
import { keyReachesBranch, scopeSelector, type AuthContext } from '../../../shared/types';
import { linkedBranchOf, loadAtmBranchLinks } from '../shared/atm-context';

const VIEW_KEY = 'atmCrew.view';
const PLAN_KEY = 'atmCrew.plan';

/** The stored links, source → target, as one lookup. */
export type AtmBranchLinks = ReadonlyMap<string, string>;

/** The company's active branches, by code — the top bar's own list (`branchService.options()`). */
export const atmCrewActiveBranches = async (): Promise<{ id: string; name: LocalizedString }[]> =>
  (await branchService.options()).map((branch) => ({ id: branch.id, name: branch.name }));

/**
 * App. B.6: the branches the board may be read for, as ATM files them, in the top bar's order;
 * `own` → `[]` (R-2). A linked source is its target.
 */
export const atmCrewReadableBranches = async (
  ctx: AuthContext,
  given?: AtmBranchLinks,
): Promise<string[]> => {
  const covered = branchScopeBranches(scopeSelector(ctx, VIEW_KEY));
  const [all, links] = await Promise.all([
    atmCrewActiveBranches(),
    given === undefined ? loadAtmBranchLinks() : Promise.resolve(given),
  ]);
  const ids = covered === 'all' ? all.map((b) => b.id) : covered;
  const filed = new Set(ids.map((id) => linkedBranchOf(links, id)));
  return all.map((b) => b.id).filter((id) => filed.has(id));
};

/** A branch the board works in: resolved through the links, named, and the links it was read with. */
export interface AtmCrewBranch {
  branchId: string;
  name: LocalizedString;
  links: AtmBranchLinks;
}

/**
 * §8.5: the branch a request names, resolved through the links (one read of them for the request),
 * then 400 `OUT_OF_REACH` under the field it came in, outside the readable list.
 */
export const requireAtmCrewReadable = async (
  ctx: AuthContext,
  branchId: string,
  field: 'query.branchId' | 'body.branchId',
): Promise<AtmCrewBranch> => {
  const links = await loadAtmBranchLinks();
  const resolved = linkedBranchOf(links, branchId);
  const [readable, active] = await Promise.all([
    atmCrewReadableBranches(ctx, links),
    atmCrewActiveBranches(),
  ]);
  const name = active.find((branch) => branch.id === resolved)?.name;
  if (!readable.includes(resolved) || name === undefined) {
    throw new ValidationError([
      { field, code: 'OUT_OF_REACH', message: 'the branch is outside your reach' },
    ]);
  }
  return { branchId: resolved, name, links };
};

/** DA-23: whether the caller plans the branch — the shared write rule on the plan key (R-2). */
export const atmCrewPlans = (ctx: AuthContext, branchId: string): boolean =>
  keyReachesBranch(ctx, PLAN_KEY, branchId);

/** A write's branch (DA-2): read reach (400 under `body.branchId`), then the plan rule (403). */
export const requireAtmCrewPlannable = async (
  ctx: AuthContext,
  branchId: string,
): Promise<AtmCrewBranch> => {
  const branch = await requireAtmCrewReadable(ctx, branchId, 'body.branchId');
  if (!atmCrewPlans(ctx, branch.branchId)) {
    throw new ForbiddenError('the ATM crew board of this branch is not yours to plan');
  }
  return branch;
};
