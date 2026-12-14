// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ListStatusOfficerDaysQuery,
  type ListStatusOfficerLeaveTypesQuery,
  type RecordStatusOfficerOutcome,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, ok, okPage, validated } from '../../../../platform/web';
import { statusOfficerService } from './officer.service';

export const listMyStatusOfficerGroups = async (req: Request, res: Response): Promise<void> => {
  ok(res, await statusOfficerService.myGroups(authContext(req)));
};

export const listMyStatusOfficerDays = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<unknown, ListStatusOfficerDaysQuery>(req);
  okPage(res, await statusOfficerService.myDays(authContext(req), query), (dto) => dto);
};

export const listStatusOfficerLeaveTypes = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<
    unknown,
    ListStatusOfficerLeaveTypesQuery,
    { employeeId: string }
  >(req);
  ok(res, await statusOfficerService.leaveTypes(authContext(req), params.employeeId, query.date));
};

export const recordStatusOfficerOutcome = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<RecordStatusOfficerOutcome>(req);
  created(res, await statusOfficerService.record(authContext(req), body));
};
