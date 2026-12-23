// `/executive/appointments` — validation, permission, and one service call per route.
import { Router, type Request, type Response } from 'express';
import {
  CreateExecutiveAppointmentSchema,
  ExecutiveIdParamSchema,
  ListExecutiveAppointmentsQuerySchema,
  UpdateExecutiveAppointmentSchema,
  type CreateExecutiveAppointment,
  type ListExecutiveAppointmentsQuery,
  type UpdateExecutiveAppointment,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { asyncHandler, created, noContent, ok, validate, validated } from '../../../platform/web';
import { companyWide } from '../shared/company-wide';
import { executiveAppointmentService } from './appointment.service';

type IdParam = { id: string };

const list = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListExecutiveAppointmentsQuery>(req);
  const page = await executiveAppointmentService.list(query);
  ok(res, page.items, page.meta);
};

const create = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateExecutiveAppointment>(req);
  created(res, await executiveAppointmentService.create(body, authContext(req).userId));
};

const update = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateExecutiveAppointment, never, IdParam>(req);
  ok(res, await executiveAppointmentService.update(params.id, body, authContext(req).userId));
};

const remove = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await executiveAppointmentService.remove(params.id, authContext(req).userId);
  noContent(res);
};

export const buildExecutiveAppointmentsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('executiveDiary.view'),
    validate({ query: ListExecutiveAppointmentsQuerySchema }),
    asyncHandler(list),
  );
  router.post(
    '/',
    ...companyWide('executiveDiary.create'),
    validate({ body: CreateExecutiveAppointmentSchema }),
    asyncHandler(create),
  );
  router.patch(
    '/:id',
    ...companyWide('executiveDiary.edit'),
    validate({ params: ExecutiveIdParamSchema, body: UpdateExecutiveAppointmentSchema }),
    asyncHandler(update),
  );
  router.delete(
    '/:id',
    ...companyWide('executiveDiary.delete'),
    validate({ params: ExecutiveIdParamSchema }),
    asyncHandler(remove),
  );
  return router;
};
