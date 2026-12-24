// Follow-ups: who was asked to do what, by when. The register records; it notifies nobody.
import {
  cairoYmd,
  daysBetweenYmd,
  type AuditChange,
  type CreateExecutiveFollowUp,
  type ExecutiveAlertSource,
  type ExecutiveFollowUpDto,
  type ListExecutiveFollowUpsQuery,
  type LocalizedString,
  type Paginated,
  type UpdateExecutiveFollowUp,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../platform/audit';
import { departmentCatalogRepository } from '../../../platform/organization';
import { BusinessRuleError } from '../../../shared/errors';
import { executiveFollowUpRepository } from './follow-up.repository';
import { type ExecutiveFollowUpDoc } from './follow-up.model';

const entityRef = (id: string) => ({
  moduleId: 'executive',
  entityType: 'executiveFollowUp',
  entityId: id,
});

const departmentNames = async (): Promise<Map<string, LocalizedString>> =>
  new Map((await departmentCatalogRepository.allSystem()).map((d) => [String(d._id), d.name]));

const sourceOf = (source: NonNullable<ExecutiveFollowUpDoc['source']>): ExecutiveAlertSource => ({
  figure: source.figure,
  branchId: source.branchId === null ? null : String(source.branchId),
});

const toDto = (
  doc: ExecutiveFollowUpDoc,
  names: Map<string, LocalizedString>,
  today: string,
): ExecutiveFollowUpDto => ({
  id: String(doc._id),
  title: doc.title,
  departmentId: String(doc.departmentId),
  departmentName: names.get(String(doc.departmentId)) ?? null,
  responsible: doc.responsible,
  dueOn: doc.dueOn,
  status: doc.status,
  daysLate: doc.status === 'done' ? 0 : Math.max(0, daysBetweenYmd(doc.dueOn, today)),
  source: doc.source === null ? null : sourceOf(doc.source),
  completedAt: doc.completedAt === null ? null : doc.completedAt.toISOString(),
  createdAt: doc.createdAt.toISOString(),
  version: doc.__v ?? 0,
});

/** A follow-up may only be given to a department the company has. */
const assertDepartment = async (id: string): Promise<void> => {
  const found = await departmentCatalogRepository.findById(id);
  if (found === null || found.status !== 'active') {
    throw new BusinessRuleError('a follow-up needs a department that is in use');
  }
};

export const executiveFollowUpService = {
  async list(query: ListExecutiveFollowUpsQuery): Promise<Paginated<ExecutiveFollowUpDto>> {
    const today = cairoYmd(new Date());
    const [page, names] = await Promise.all([
      executiveFollowUpRepository.listPage(query, today),
      departmentNames(),
    ]);
    return { items: page.items.map((doc) => toDto(doc, names, today)), meta: page.meta };
  },

  async create(input: CreateExecutiveFollowUp, by: string): Promise<ExecutiveFollowUpDto> {
    await assertDepartment(input.departmentId);
    const doc = await executiveFollowUpRepository.create(
      {
        title: input.title,
        departmentId: new Types.ObjectId(input.departmentId),
        responsible: input.responsible,
        dueOn: input.dueOn,
        status: 'notStarted',
        completedAt: null,
        source:
          input.source === null
            ? null
            : {
                figure: input.source.figure,
                branchId:
                  input.source.branchId === null ? null : new Types.ObjectId(input.source.branchId),
              },
      },
      { by },
    );
    const id = String(doc._id);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'create',
      changes: [{ field: 'followUp', old: null, new: `${doc.dueOn} ${doc.title}` }],
    });
    return toDto(doc, await departmentNames(), cairoYmd(new Date()));
  },

  async update(
    id: string,
    input: UpdateExecutiveFollowUp,
    by: string,
  ): Promise<ExecutiveFollowUpDto> {
    const { version, ...rest } = input;
    const before = await executiveFollowUpRepository.getById(id);
    if (rest.departmentId !== undefined && rest.departmentId !== String(before.departmentId)) {
      await assertDepartment(rest.departmentId);
    }
    const now = new Date();
    const updated = await executiveFollowUpRepository.updateById(
      id,
      {
        ...(rest.title === undefined ? {} : { title: rest.title }),
        ...(rest.departmentId === undefined
          ? {}
          : { departmentId: new Types.ObjectId(rest.departmentId) }),
        ...(rest.responsible === undefined ? {} : { responsible: rest.responsible }),
        ...(rest.dueOn === undefined ? {} : { dueOn: rest.dueOn }),
        ...(rest.status === undefined ? {} : { status: rest.status }),
        // Finished once: saving a finished follow-up again keeps the day it was finished.
        ...(rest.status === undefined || rest.status === before.status
          ? {}
          : { completedAt: rest.status === 'done' ? now : null }),
      },
      { by, version },
    );
    const changes: AuditChange[] = (
      ['title', 'departmentId', 'responsible', 'dueOn', 'status'] as const
    )
      .map((field) => ({
        field,
        old: before[field] === null ? null : String(before[field]),
        new: updated[field] === null ? null : String(updated[field]),
      }))
      .filter((change) => change.old !== change.new);
    const moved = updated.status !== before.status;
    await auditService.record({
      entityRef: entityRef(id),
      action: moved ? 'statusChange' : 'update',
      changes,
    });
    return toDto(updated, await departmentNames(), cairoYmd(now));
  },

  async remove(id: string, by: string): Promise<void> {
    const gone = await executiveFollowUpRepository.softDeleteById(id, { by });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: [{ field: 'followUp', old: `${gone.dueOn} ${gone.title}`, new: null }],
    });
  },

  async counts(today: string): Promise<{ open: number; late: number }> {
    const [open, late] = await Promise.all([
      executiveFollowUpRepository.countView('open', today),
      executiveFollowUpRepository.countView('late', today),
    ]);
    return { open, late };
  },

  /** The alerts that already have an open follow-up. */
  async alertsBeingFollowed(): Promise<ExecutiveAlertSource[]> {
    return (await executiveFollowUpRepository.openFromAlerts()).flatMap((row) =>
      row.source === null ? [] : [sourceOf(row.source)],
    );
  },

  /** The departments a follow-up may be given to, for the form. */
  async departmentOptions(): Promise<{ id: string; name: LocalizedString }[]> {
    return (await departmentCatalogRepository.allSystem())
      .filter((d) => d.status === 'active')
      .map((d) => ({ id: String(d._id), name: d.name }));
  },
};
