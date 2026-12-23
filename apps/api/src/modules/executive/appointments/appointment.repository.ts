// The appointments' data layer — the only place that reads or writes `executive_appointments`.
import { type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { ExecutiveAppointmentModel, type ExecutiveAppointmentDoc } from './appointment.model';

class ExecutiveAppointmentRepository extends BaseRepository<ExecutiveAppointmentDoc> {
  constructor() {
    super(ExecutiveAppointmentModel);
  }

  /** One day's appointments, earliest first. */
  async listDay(query: {
    day: string;
    page: number;
    pageSize: number;
  }): Promise<Paginated<ExecutiveAppointmentDoc>> {
    return this.list({
      filter: { day: query.day },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'time',
      sortDir: 'asc',
      sortableFields: ['time'],
    });
  }

  async countDay(day: string): Promise<{ all: number; done: number }> {
    const [all, done] = await Promise.all([
      this.model.countDocuments(this.baseFilter(undefined, { day })).exec(),
      this.model.countDocuments(this.baseFilter(undefined, { day, done: true })).exec(),
    ]);
    return { all, done };
  }
}

export const executiveAppointmentRepository = new ExecutiveAppointmentRepository();
