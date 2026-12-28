// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type HrDashboardQuery } from '@ecms/contracts';
import { ok, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { scopeSelector, type ScopeSelector } from '../../../shared/types';
import { hrDashboardService } from './dashboard.service';

type Handler = (req: Request, res: Response) => Promise<void>;

/** A panel read with one grant, narrowed by its reach and by the department asked for. */
const panel =
  <T>(
    permission: string,
    read: (query: HrDashboardQuery, scope: ScopeSelector) => Promise<T>,
  ): Handler =>
  async (req, res) => {
    const { query } = validated<never, HrDashboardQuery>(req);
    ok(res, await read(query, scopeSelector(authContext(req), permission)));
  };

export const getHrDashboardToday = panel('attendance.view', (query, scope) =>
  hrDashboardService.today(query, scope),
);
export const getHrDashboardPeople = panel('employee.view', (query, scope) =>
  hrDashboardService.people(query, scope),
);
export const getHrDashboardTurnover = panel('employee.view', (query, scope) =>
  hrDashboardService.turnover(query, scope),
);
export const getHrDashboardMoves = panel('employee.view', (query, scope) =>
  hrDashboardService.moves(query, scope),
);

export const getHrDashboardWaiting: Handler = async (req, res) => {
  ok(res, await hrDashboardService.waiting(authContext(req)));
};
export const getHrDashboardRecruitment: Handler = async (req, res) => {
  ok(res, await hrDashboardService.recruitment(authContext(req)));
};
export const getHrDashboardUnknownFingerprints: Handler = async (_req, res) => {
  ok(res, await hrDashboardService.unknownFingerprints());
};
