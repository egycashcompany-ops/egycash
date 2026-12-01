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
} from './crew-branch';
import { operationsCrewRequirementsService, toRequirementsDto } from './crew-requirements.service';

/**
 * The branches the board may be read for, and where the page opens (docs/12-planning/atm-crew-board.md
 * §7.3): decided here from the caller's grants and the top bar's branch — a branch the browser
 * sends later is only ever checked against this.
 */
export const getCrewContext = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const [readable, active] = await Promise.all([crewReadableBranches(ctx), crewActiveBranches()]);
  const choices = branchChoices(ctx, readable, (id) => cashCrewPlansInBranch(ctx, id));
  const names = new Map(active.map((branch) => [branch.id, branch.name]));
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
 * With `branchId`: that branch's board, the branch checked against the caller's reach first (400
 * `OUT_OF_REACH`). Without it: today's company-wide board, unchanged — «تعيين طاقم التسليم» and the
 * shipment form read it (§7.2, DC-1).
 */
export const getCrewBoard = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, OperationsCrewBoardQuery>(req);
  if (query.branchId === undefined) {
    ok(res, await operationsCrewService.board(query.date));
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
 * `branchId`: that branch's pool, the branch checked first; without it: today's company-wide pool,
 * which the dialogs and the screens after the board read (§7.2, DC-1) — or, with `withoutAtm`, the
 * same pool less ATM's staff list (S8, §16).
 */
export const getCrewDirectory = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, OperationsCrewDirectoryQuery>(req);
  if (query.branchId === undefined) {
    // `withoutAtm` (S8): the crew list «كشف الأطقم», «الطاقم الثابت» and «إدارات العمليات» read —
    // today's pool less ATM's staff list. Absent: today's pool, unchanged.
    ok(
      res,
      await operationsCrewRequirementsService.directory(query.date, {
        withoutAtm: query.withoutAtm === true,
      }),
    );
    return;
  }
  const ctx = authContext(req);
  await requireCrewReadable(ctx, query.branchId, 'query.branchId');
  ok(
    res,
    await operationsCrewRequirementsService.directoryForBranch(query.date, query.branchId, ctx),
  );
};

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
