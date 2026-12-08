// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ListOperationsCrewRequirementsQuery,
  type OperationsCrewBoardQuery,
  type OperationsCrewContextDto,
  type OperationsCrewAttendanceQuery,
  type OperationsCrewDirectoryQuery,
  type PlanOperationsCrew,
  type SetOperationsCrewRequirements,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { branchChoices } from '../../../shared/base/branch-scope';
import { operationsCrewService } from './crew.service';
import {
  cashCrewPlansInBranch,
  crewActiveBranches,
  crewReadableBranches,
  requireCrewPlannable,
  requireCrewReadable,
  resolvePlanBranch,
  seesUnattributed,
} from './crew-branch';
import { operationsCrewRequirementsService, toRequirementsDto } from './crew-requirements.service';

/**
 * The branches the board — and the three crew-picking screens (§17) — may be read for, and where
 * the page opens (docs/12-planning/atm-crew-board.md §7.3, §19): decided here from the caller's
 * grants, the top bar's branch and his own HR branch, else the first listed — a branch the browser
 * sends later is only ever checked against this. The default is chosen among the branches the
 * answer names, in the order it names them, so it is always the select's own entry.
 */
export const getCrewContext = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const [readable, active] = await Promise.all([crewReadableBranches(ctx), crewActiveBranches()]);
  const names = new Map(active.map((branch) => [branch.id, branch.name]));
  const named = readable.filter((id) => names.has(id));
  const choices = branchChoices(ctx, named, (id) => cashCrewPlansInBranch(ctx, id));
  const dto: OperationsCrewContextDto = {
    branches: choices.branches.flatMap((branch) => {
      const name = names.get(branch.id);
      return name === undefined ? [] : [{ id: branch.id, name, canPlan: branch.canPlan }];
    }),
    defaultBranchId: choices.defaultBranchId,
  };
  ok(res, dto);
};

/**
 * The branches the board read that names none answers (§17, G-4 closed): null — the whole company,
 * as before — for an organization-wide holder of `operationsCrew.view` (before the top bar narrows
 * him: this read was never a page's view); anyone else, only the branches his crew grant reads, so
 * leaving `branchId` out never shows another branch's crew rows. The pool and «حضور الطاقم» are not
 * narrowed (CP-11): the owner was asked about the three crew-picking screens only.
 */
const unbranchedReach = async (req: Request): Promise<ReadonlySet<string> | null> => {
  const ctx = authContext(req);
  return seesUnattributed(ctx) ? null : new Set(await crewReadableBranches(ctx));
};

/**
 * With `branchId`: that branch's board, the branch checked against the caller's reach first (400
 * `OUT_OF_REACH`). Without it: the company-wide board for an organization-wide reader, as before;
 * anyone else's rows of his own branches only (§17) — the crew-picking screens read the branched
 * board since §17, so this is the read of a tab opened before.
 */
export const getCrewBoard = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, OperationsCrewBoardQuery>(req);
  if (query.branchId === undefined) {
    const reach = await unbranchedReach(req);
    ok(
      res,
      reach === null
        ? await operationsCrewService.board(query.date)
        : await operationsCrewService.boardWithin(query.date, reach),
    );
    return;
  }
  const ctx = authContext(req);
  await requireCrewReadable(ctx, query.branchId, 'query.branchId');
  ok(res, await operationsCrewService.boardForBranch(query.date, query.branchId, ctx));
};

export const planCrew = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PlanOperationsCrew>(req);
  const ctx = authContext(req);
  // «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» — the branch the body names (or, from
  // a tab opened before the board was split, the caller's one plannable branch) must be one the
  // caller reads (400) and plans (403) before anything is read for the save (DC-1, DC-5).
  const branchId = await resolvePlanBranch(ctx, body.branchId);
  await requireCrewPlannable(ctx, branchId);
  const { changedCount } = await operationsCrewService.plan({ ...body, branchId }, ctx);
  // A write answers with the refreshed board in the same round-trip (the roster convention) — the
  // branch's, which extends the company board's shape, so a tab opened before reads it too.
  ok(res, {
    ...(await operationsCrewService.boardForBranch(body.date, branchId, ctx)),
    changedCount,
  });
};

/**
 * The board's pool for a day — who is on the roster, their flags, and who is already taken. With
 * `branchId`: that branch's pool, the branch checked first; without it: the company-wide pool, which
 * the crew list («كشف الأطقم», «الطاقم الثابت»'s people, «إدارات العمليات»'s count) and the vault's
 * captain card read, unchanged by §17 (CP-11; K-12 and G-4 stay open for it, §14.3). Either never
 * holds ATM's staff list (S8, §16).
 */
export const getCrewDirectory = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, OperationsCrewDirectoryQuery>(req);
  if (query.branchId === undefined) {
    ok(res, await operationsCrewRequirementsService.directory(query.date));
    return;
  }
  const ctx = authContext(req);
  await requireCrewReadable(ctx, query.branchId, 'query.branchId');
  ok(
    res,
    await operationsCrewRequirementsService.directoryForBranch(query.date, query.branchId, ctx),
  );
};

/** «حضور الطاقم» — the company-wide pool's people with the day's attendance (unchanged by §17, CP-11; F-3). */
export const getCrewAttendance = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, OperationsCrewAttendanceQuery>(req);
  ok(res, await operationsCrewRequirementsService.attendance(query.date));
};

export const listCrewRequirements = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListOperationsCrewRequirementsQuery>(req);
  okPage(res, await operationsCrewRequirementsService.list(query), toRequirementsDto);
};

export const setCrewRequirements = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SetOperationsCrewRequirements, never, { employeeId: string }>(
    req,
  );
  const doc = await operationsCrewRequirementsService.set(
    params.employeeId,
    body,
    authContext(req).userId,
  );
  ok(res, toRequirementsDto(doc));
};
