// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateStatusOfficerGroup,
  type ListStatusOfficerPeopleQuery,
  type PreviewStatusOfficerGroup,
  type UpdateStatusOfficerGroup,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { statusOfficerGroupService } from './group.service';
import { statusOfficerPeopleService } from './people';

export const listStatusOfficerGroups = async (req: Request, res: Response): Promise<void> => {
  ok(res, await statusOfficerGroupService.list(authContext(req)));
};

export const getStatusOfficerGroup = async (req: Request, res: Response): Promise<void> => {
  ok(res, await statusOfficerGroupService.get(authContext(req), String(req.params.id)));
};

export const createStatusOfficerGroup = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateStatusOfficerGroup>(req);
  const dto = await statusOfficerGroupService.create(authContext(req), body);
  created(res, dto, `/api/v1/hr/attendance/status-officers/groups/${dto.id}`);
};

export const updateStatusOfficerGroup = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<UpdateStatusOfficerGroup>(req);
  ok(res, await statusOfficerGroupService.update(authContext(req), String(req.params.id), body));
};

export const deleteStatusOfficerGroup = async (req: Request, res: Response): Promise<void> => {
  await statusOfficerGroupService.remove(authContext(req), String(req.params.id));
  noContent(res);
};

export const previewStatusOfficerGroup = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PreviewStatusOfficerGroup>(req);
  ok(res, await statusOfficerGroupService.preview(body));
};

/** Where employed people hold each job — the editor's lists, once branches are chosen. */
export const listStatusOfficerJobHoldings = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await statusOfficerGroupService.jobHoldings());
};

/** The include and exclude pickers: employed staff, company-wide, for the text typed. */
export const listStatusOfficerEmployees = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<unknown, ListStatusOfficerPeopleQuery>(req);
  okPage(res, await statusOfficerGroupService.searchEmployees(query), (dto) => dto);
};

export const listStatusOfficerPeople = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<unknown, ListStatusOfficerPeopleQuery>(req);
  okPage(
    res,
    await statusOfficerPeopleService.picker(query, authContext(req).userId),
    (dto) => dto,
  );
};

/** The officers picker: every serving employee, with or without an account (§4.1). */
export const listStatusOfficerOfficers = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<unknown, ListStatusOfficerPeopleQuery>(req);
  okPage(res, await statusOfficerPeopleService.officerCandidates(query), (dto) => dto);
};
