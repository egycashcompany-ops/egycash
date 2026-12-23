// `/executive/diary-summary` — the three figures over «المواعيد والمتابعات».
import { Router, type Request, type Response } from 'express';
import { cairoYmd, type ExecutiveDiarySummaryDto } from '@ecms/contracts';
import { asyncHandler, ok } from '../../platform/web';
import { executiveAppointmentService } from './appointments/appointment.service';
import { executiveFollowUpService } from './follow-ups/follow-up.service';
import { companyWide } from './shared/company-wide';

const summary = async (_req: Request, res: Response): Promise<void> => {
  const today = cairoYmd(new Date());
  const [appointments, followUps] = await Promise.all([
    executiveAppointmentService.countDay(today),
    executiveFollowUpService.counts(today),
  ]);
  const dto: ExecutiveDiarySummaryDto = {
    appointmentsToday: appointments.all,
    appointmentsDoneToday: appointments.done,
    followUpsOpen: followUps.open,
    followUpsLate: followUps.late,
  };
  ok(res, dto);
};

export const buildExecutiveDiarySummaryRouter = (): Router => {
  const router = Router();
  router.get('/', ...companyWide('executiveDiary.view'), asyncHandler(summary));
  return router;
};
