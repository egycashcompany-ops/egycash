// The CIT crew board's branch rule (docs/12-planning/atm-crew-board.md §7.1, R-2, DC-1–DC-6).
//
// Q-scope «نقل الاموال و ATM كل فرع لوحده»: the board shows one branch, and «لا تعتمد على إدخال
// branchId من الـfrontend كحقيقة أمنية» — the server decides which branches a caller may read and
// plan; a branch the browser sends only selects inside that reach. One outside it is refused (400
// `OUT_OF_REACH`), never widened, and never answered with an empty board.
//
// Built only from `shared/` and `platform/`. The repositories stay organization-wide: the branch is
// applied in the crew services, so every other Operations screen and every reader after the board
// is untouched (D2).
//
// The plan rule is CIT's own, not a shared one (R-2): before this work every `operationsCrew.plan`
// holder planned the whole company (X-3), so a department-, section- or own-scoped holder keeps
// planning his home branch, and a delegate the branches his department copies sit in. The shared
// write rule (`keyReachesBranch`, shared/base/branch-scope.ts) is not changed by it.
import { ErrorCodes, type LocalizedString } from '@ecms/contracts';
import { branchService } from '../../../platform/organization';
import { branchChoices, branchScopeBranches } from '../../../shared/base/branch-scope';
import { AppError, ForbiddenError, ValidationError } from '../../../shared/errors';
import {
  keyReachesBranch,
  reachOfKey,
  scopeSelector,
  type AuthContext,
} from '../../../shared/types';

const VIEW_KEY = 'operationsCrew.view';
const PLAN_KEY = 'operationsCrew.plan';

/**
 * CIT's plan rule (R-2, DC-4; App. B.1): `operationsCrew.plan` held, and (1) it reaches the whole
 * branch; or (2) one of its delegated department copies sits in the branch — a delegate holding
 * copies in A and B plans A and B; or (3) it is held at `department`, `section` or `own` with no
 * reach list and the branch is the holder's home (the act-at-home clause of ATM's
 * `manageActsInBranch`, atm/shared/atm-context.ts, which is not changed).
 */
export const cashCrewPlansInBranch = (ctx: AuthContext, branchId: string): boolean => {
  const scope = ctx.permissions[PLAN_KEY];
  if (scope === undefined) return false;
  if (keyReachesBranch(ctx, PLAN_KEY, branchId)) return true;
  const reach = reachOfKey(ctx, PLAN_KEY);
  if (reach.departments.some((copy) => copy.branchId === branchId)) return true;
  return (
    (scope === 'department' || scope === 'section' || scope === 'own') &&
    reach.branchIds.length === 0 &&
    reach.departments.length === 0 &&
    ctx.branchId !== null &&
    branchId === ctx.branchId
  );
};

/** The company's active branches, by code — the top bar's own list (`branchService.options()`). */
export const crewActiveBranches = async (): Promise<{ id: string; name: LocalizedString }[]> =>
  (await branchService.options()).map((branch) => ({ id: branch.id, name: branch.name }));

/**
 * DC-3 (App. B.4): the branches the board may be read for, in code order; `[]` = none.
 * `organization` → every active branch, or the top bar's only; `branch` / `department` → the key's
 * reach lists, else home; `section` → home; `own` → home (X-3: today's `own` holders plan the whole
 * company, so they keep reading their own branch). Every path goes through the active branches.
 */
export const crewReadableBranches = async (ctx: AuthContext): Promise<string[]> => {
  const s = scopeSelector(ctx, VIEW_KEY);
  const all = (await crewActiveBranches()).map((branch) => branch.id);
  if (s.scope === 'own') return all.filter((id) => id === ctx.branchId);
  const covered = branchScopeBranches(s);
  return covered === 'all' ? all : all.filter((id) => covered.includes(id));
};

/** DC-5: a branch outside read reach → 400 `OUT_OF_REACH` under the field it came in. */
export const requireCrewReadable = async (
  ctx: AuthContext,
  branchId: string,
  field: 'query.branchId' | 'body.branchId',
): Promise<void> => {
  if ((await crewReadableBranches(ctx)).includes(branchId)) return;
  throw new ValidationError([
    { field, code: 'OUT_OF_REACH', message: 'the branch is outside your reach' },
  ]);
};

/** A save's branch: read reach (400), then CIT's plan rule (403). */
export const requireCrewPlannable = async (ctx: AuthContext, branchId: string): Promise<void> => {
  await requireCrewReadable(ctx, branchId, 'body.branchId');
  if (!cashCrewPlansInBranch(ctx, branchId)) {
    throw new ForbiddenError('the crew board of this branch is not yours to plan');
  }
};

/** The page's words for a save that names no branch (App. A.1), in the caller's language. */
const BRANCH_REQUIRED_MESSAGE = {
  ar: 'حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.',
  en: 'Refresh the page, choose the branch, then save again.',
} as const;

/**
 * DC-1: the branch a save is filed under — the one it sends, or, absent (a tab opened before the
 * board was split per branch), the caller's ONE plannable branch. None or several → 400
 * `OPERATIONS_CREW_BRANCH_REQUIRED`, whose message the old page shows as it is (it has no words for
 * the code), so it is in the caller's language.
 */
export const resolvePlanBranch = async (
  ctx: AuthContext,
  sent: string | undefined,
): Promise<string> => {
  if (sent !== undefined) return sent;
  const plannable = branchChoices(ctx, await crewReadableBranches(ctx), (id) =>
    cashCrewPlansInBranch(ctx, id),
  ).branches.filter((branch) => branch.canPlan);
  const only = plannable[0];
  if (plannable.length === 1 && only !== undefined) return only.id;
  const message = BRANCH_REQUIRED_MESSAGE[ctx.locale === 'ar' ? 'ar' : 'en'];
  throw new AppError(ErrorCodes.OPERATIONS_CREW_BRANCH_REQUIRED, 400, message, {
    details: [{ field: 'body.branchId', code: 'REQUIRED', message }],
  });
};

/**
 * DC-6: a row with no branch (one the boot back-fill could not attribute, G-2) is shown only to an
 * organization-wide holder of `operationsCrew.view`, on whichever branch board he opens; his save
 * files it under that branch.
 */
export const seesUnattributed = (ctx: AuthContext): boolean =>
  ctx.permissions[VIEW_KEY] === 'organization';

/**
 * Is this row ON the branch's board — filed under it, or (for an organization-wide reader) filed
 * under none? `== null`: a `.lean()` row the back-fill has not reached has no field at all. The
 * board's rule, and «توزيع المحصنات»'s read per branch (§17, CP-3).
 */
export const onBranchBoard = (
  row: { branchId?: unknown },
  branchId: string,
  unattributed: boolean,
): boolean => (row.branchId == null ? unattributed : String(row.branchId) === branchId);
