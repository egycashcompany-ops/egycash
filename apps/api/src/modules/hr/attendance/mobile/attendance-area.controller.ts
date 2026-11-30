// Thin HTTP mapping only (ADR-003): the areas HR draws («مناطق الحضور»).
import { type Request, type Response } from 'express';
import { type CreateAttendanceArea, type UpdateAttendanceArea } from '@ecms/contracts';
import { created, noContent, ok, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { attendanceAreaService } from './attendance-area.service';

type IdParam = { id: string };

export const listAttendanceAreas = async (req: Request, res: Response): Promise<void> => {
  ok(res, await attendanceAreaService.list(authContext(req)));
};

export const createAttendanceArea = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateAttendanceArea, never, never>(req);
  const area = await attendanceAreaService.create(authContext(req), body);
  created(res, area, `/api/v1/hr/attendance/areas/${area.id}`);
};

export const updateAttendanceArea = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAttendanceArea, never, IdParam>(req);
  ok(res, await attendanceAreaService.update(authContext(req), params.id, body));
};

export const deleteAttendanceArea = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await attendanceAreaService.remove(authContext(req), params.id);
  noContent(res);
};
