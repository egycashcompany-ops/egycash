// The ATM crew board's branch (docs/12-planning/atm-crew-board.md §8.5, App. B.6, R-2, DA-2, DA-23).
//
// Q-scope «نقل الاموال و ATM كل فرع لوحده»: the board — and «القادة والأخصائيون» — show ONE branch,
// and «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: the branches a caller may read are
// decided here from his grants; a branch the browser sends only selects inside that reach, and one
// outside it is refused (400 `OUT_OF_REACH`), never widened, never answered with an empty board.
//
// ATM's branch links (`atm.branchLinks`) are NOT read here, nor anywhere on the crew screens: the
// owner, 2026-12-22, «أكتوبر لوحده» — October works as Mohandessin on the machines' pages and has a
// crew board of its own. The module's refiner leaves the crew routes alone for the same reason
// (`ATM_CREW_ROUTES`, atm-crew-lists.md CL-1), so the context these functions get is the caller's own.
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

const VIEW_KEY = 'atmCrew.view';
const PLAN_KEY = 'atmCrew.plan';

/** The company's active branches, by code — the top bar's own list (`branchService.options()`). */
export const atmCrewActiveBranches = async (): Promise<{ id: string; name: LocalizedString }[]> =>
  (await branchService.options()).map((branch) => ({ id: branch.id, name: branch.name }));

/**
 * App. B.6: the branches a crew screen may be read for, in the top bar's order; `own` → `[]` (R-2).
 * `key` is the screen's: the board's unless another is named («القطاعات والخطوط» has its own).
 */
export const atmCrewReadableBranches = async (
  ctx: AuthContext,
  key: string = VIEW_KEY,
): Promise<string[]> => {
  const covered = branchScopeBranches(scopeSelector(ctx, key));
  const all = (await atmCrewActiveBranches()).map((branch) => branch.id);
  if (covered === 'all') return all;
  const reached = new Set(covered.map((id) => id.toLowerCase()));
  return all.filter((id) => reached.has(id));
};

/** A branch the board works in, checked and named. */
export interface AtmCrewBranch {
  branchId: string;
  name: LocalizedString;
}

/** §8.5: the branch a request names — 400 `OUT_OF_REACH` under its field, outside the readable list. */
export const requireAtmCrewReadable = async (
  ctx: AuthContext,
  branchId: string,
  field: 'query.branchId' | 'body.branchId',
): Promise<AtmCrewBranch> => {
  const id = branchId.toLowerCase();
  const [readable, active] = await Promise.all([
    atmCrewReadableBranches(ctx),
    atmCrewActiveBranches(),
  ]);
  const name = active.find((branch) => branch.id === id)?.name;
  if (!readable.includes(id) || name === undefined) {
    throw new ValidationError([
      { field, code: 'OUT_OF_REACH', message: 'the branch is outside your reach' },
    ]);
  }
  return { branchId: id, name };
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
