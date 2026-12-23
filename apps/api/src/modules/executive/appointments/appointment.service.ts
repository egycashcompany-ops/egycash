// The general manager's appointments: whoever keeps the diary writes them, whoever may open the
// page reads them. One diary for the company, so there is no scope to narrow by.
import {
  type AuditChange,
  type CreateExecutiveAppointment,
  type ExecutiveAppointmentDto,
  type ListExecutiveAppointmentsQuery,
  type Paginated,
  type UpdateExecutiveAppointment,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { executiveAppointmentRepository } from './appointment.repository';
import { type ExecutiveAppointmentDoc } from './appointment.model';

const entityRef = (id: string) => ({
  moduleId: 'executive',
  entityType: 'executiveAppointment',
  entityId: id,
});

const toDto = (doc: ExecutiveAppointmentDoc): ExecutiveAppointmentDto => ({
  id: String(doc._id),
  day: doc.day,
  time: doc.time,
  title: doc.title,
  detail: doc.detail,
  done: doc.done,
  version: doc.__v ?? 0,
});

const FIELDS = ['day', 'time', 'title', 'detail', 'done'] as const;

export const executiveAppointmentService = {
  async list(query: ListExecutiveAppointmentsQuery): Promise<Paginated<ExecutiveAppointmentDto>> {
    const page = await executiveAppointmentRepository.listDay(query);
    return { items: page.items.map(toDto), meta: page.meta };
  },

  async create(input: CreateExecutiveAppointment, by: string): Promise<ExecutiveAppointmentDto> {
    const doc = await executiveAppointmentRepository.create({ ...input, done: false }, { by });
    const id = String(doc._id);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'create',
      changes: [{ field: 'appointment', old: null, new: `${doc.day} ${doc.time} ${doc.title}` }],
    });
    return toDto(doc);
  },

  async update(
    id: string,
    input: UpdateExecutiveAppointment,
    by: string,
  ): Promise<ExecutiveAppointmentDto> {
    const { version, ...rest } = input;
    const before = await executiveAppointmentRepository.getById(id);
    const changes: AuditChange[] = FIELDS.filter(
      (field) => rest[field] !== undefined && rest[field] !== before[field],
    ).map((field) => ({ field, old: before[field], new: rest[field] }));
    const updated = await executiveAppointmentRepository.updateById(id, rest, { by, version });
    await auditService.record({ entityRef: entityRef(id), action: 'update', changes });
    return toDto(updated);
  },

  async remove(id: string, by: string): Promise<void> {
    const gone = await executiveAppointmentRepository.softDeleteById(id, { by });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: [{ field: 'appointment', old: `${gone.day} ${gone.time} ${gone.title}`, new: null }],
    });
  },

  countDay: (day: string): Promise<{ all: number; done: number }> =>
    executiveAppointmentRepository.countDay(day),
};
