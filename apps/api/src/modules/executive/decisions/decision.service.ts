// «بانتظار القرار» (docs/12-planning/executive-module-design.md §5): what waits on management in
// every module, on one page. Nothing here decides: a decision is handed to the desk of the module
// that owns the request, which holds the reader to its own permission and records it as its own.
import {
  ExecutiveTemplates,
  type CreateExecutiveDecisionNote,
  type DecideExecutiveDecision,
  type ExecutiveDecisionDto,
  type ExecutiveDecisionNoteDto,
  type ExecutiveDecisionParam,
  type ListExecutiveDecisionsQuery,
  type Paginated,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { decisionDesk, decisionDesks, type DecisionDesk } from '../../../platform/approvals';
import { auditService } from '../../../platform/audit';
import { notificationsService } from '../../../platform/notifications';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { type ExecutiveDecisionNoteDoc } from './decision-note.model';
import { executiveDecisionNoteRepository } from './decision-note.repository';

const entityRef = (id: string) => ({
  moduleId: 'executive',
  entityType: 'decision',
  entityId: id,
});

const toNoteDto = (doc: ExecutiveDecisionNoteDoc): ExecutiveDecisionNoteDto => ({
  id: String(doc._id),
  note: doc.note,
  byName: doc.byName,
  at: doc.createdAt.toISOString(),
});

const deskOf = (requestType: string): DecisionDesk => {
  const desk = decisionDesk(requestType);
  if (desk === null) throw new NotFoundError('no request of this type is decided here');
  return desk;
};

export interface ExecutiveDecisionPage extends Paginated<ExecutiveDecisionDto> {
  /** Request types whose module could not answer: said on the page, never read as «none». */
  unavailable: string[];
}

export const executiveDecisionService = {
  /** Every desk's waiting requests, the longest wait first. */
  async list(query: ListExecutiveDecisionsQuery, ctx: AuthContext): Promise<ExecutiveDecisionPage> {
    const desks = decisionDesks();
    const answers = await Promise.allSettled(desks.map((desk) => desk.waiting(ctx)));
    const unavailable: string[] = [];
    const all = answers.flatMap((answer, index) => {
      const requestType = desks[index]?.requestType ?? '';
      if (answer.status === 'fulfilled') {
        return answer.value.map((request) => ({ ...request, requestType }));
      }
      unavailable.push(requestType);
      logger.error(
        { err: answer.reason as unknown, requestType },
        'executive: a module could not list its waiting requests',
      );
      return [];
    });
    all.sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));

    const { page, pageSize } = query;
    const shown = all.slice((page - 1) * pageSize, page * pageSize);
    const notes = new Map<string, ExecutiveDecisionNoteDto[]>();
    for (const doc of await executiveDecisionNoteRepository.forSubjects(shown.map((r) => r.id))) {
      const id = String(doc.subjectId);
      notes.set(id, [...(notes.get(id) ?? []), toNoteDto(doc)]);
    }
    return {
      items: shown.map((request) => ({ ...request, notes: notes.get(request.id) ?? [] })),
      meta: {
        page,
        pageSize,
        totalItems: all.length,
        totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
      },
      unavailable,
    };
  },

  async decide(
    { requestType, id }: ExecutiveDecisionParam,
    input: DecideExecutiveDecision,
    ctx: AuthContext,
  ): Promise<void> {
    await deskOf(requestType).decide(id, input, ctx);
  },

  /** Kept beside the request, and told to whoever it waits on. */
  async addNote(
    { requestType, id }: ExecutiveDecisionParam,
    input: CreateExecutiveDecisionNote,
    ctx: AuthContext,
  ): Promise<ExecutiveDecisionNoteDto> {
    const desk = deskOf(requestType);
    const waitsOn = await desk.waitsOn(id);
    if (waitsOn === null) throw new BusinessRuleError('the request is no longer waiting');
    const byName = ctx.identity?.displayName.ar.trim() || ctx.identity?.displayName.en.trim() || '';
    const doc = await executiveDecisionNoteRepository.create(
      { requestType, subjectId: new Types.ObjectId(id), note: input.note, byName },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'create',
      changes: [{ field: 'note', old: null, new: input.note }],
    });
    const others = waitsOn.filter((userId) => userId !== ctx.userId);
    if (others.length > 0) {
      await notificationsService
        .notify({
          template: ExecutiveTemplates.DecisionNote,
          to: { userIds: others },
          data: { byName, note: input.note },
          entityRef: desk.recordOf?.(id) ?? entityRef(id),
        })
        // The note is kept and shown on the page whether or not anybody could be told of it.
        .catch((err: unknown) => {
          logger.warn({ err, requestType, id }, 'executive: a note was not announced');
        });
    }
    return toNoteDto(doc);
  },
};
