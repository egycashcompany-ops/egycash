// The employee tasks' shared rule and request shapes (docs/12-planning/it-employee-tasks-design.md
// §2.2, §7.2). The derived status is the one thing both the API and the board compute, so its
// precedence is pinned case by case here.
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '../errors/index.js';
import {
  CancelItEmployeeTaskSchema,
  CreateItEmployeeTaskCommentSchema,
  CreateItEmployeeTaskSchema,
  IT_EMPLOYEE_TASK_ASSIGNEES_MAX,
  IT_EMPLOYEE_TASK_COMMENT_MAX,
  IT_EMPLOYEE_TASK_DESCRIPTION_MAX,
  ItEmployeeTaskImageFieldsSchema,
  ItEmployeeTaskPersonParamSchema,
  ListItEmployeeTaskPeopleQuerySchema,
  ListItEmployeeTaskThreadQuerySchema,
  IT_EMPLOYEE_TASK_NOTE_MAX,
  IT_EMPLOYEE_TASK_SEARCH_MAX,
  IT_EMPLOYEE_TASK_TITLE_MAX,
  ListItEmployeeTasksQuerySchema,
  ReportItEmployeeTaskStepSchema,
  ReturnItEmployeeTaskSchema,
  UpdateItEmployeeTaskSchema,
  deriveItEmployeeTaskStatus,
  isItEmployeeTaskClosed,
  type ItEmployeeTaskPeoplePageDto,
  type ItEmployeeTaskStep,
} from './it-employee-tasks';

const ID = (n: number): string => n.toString(16).padStart(24, '0');
const UUID = '6f1c2b8e-3a4d-4c5e-9f60-7a8b9c0d1e2f';

describe('deriveItEmployeeTaskStatus — the first case that holds wins', () => {
  const cases: [ItEmployeeTaskStep[], string][] = [
    [['pending'], 'new'],
    [['pending', 'pending'], 'new'],
    [['received', 'pending'], 'received'],
    [['received', 'received'], 'received'],
    [['working', 'pending'], 'inProgress'],
    [['working', 'postponed'], 'inProgress'],
    [['finished', 'pending'], 'inProgress'],
    [['finished', 'received'], 'inProgress'],
    [['postponed', 'pending'], 'postponed'],
    // Waiting on someone: one finished, the other stopped.
    [['finished', 'postponed'], 'postponed'],
    [['finished'], 'awaitingConfirmation'],
    [['finished', 'finished', 'finished'], 'awaitingConfirmation'],
  ];
  it.each(cases)('%j → %s', (steps, status) => {
    expect(deriveItEmployeeTaskStatus(steps)).toBe(status);
  });

  it('reads an empty list as new (never stored: a task keeps one assignee)', () => {
    expect(deriveItEmployeeTaskStatus([])).toBe('new');
  });

  it('never derives a final status', () => {
    const all: ItEmployeeTaskStep[] = ['pending', 'received', 'working', 'postponed', 'finished'];
    for (const a of all)
      for (const b of all) {
        const status = deriveItEmployeeTaskStatus([a, b]);
        expect(isItEmployeeTaskClosed(status)).toBe(false);
      }
  });
});

describe('the request shapes', () => {
  const create = {
    clientRequestId: UUID,
    title: 'Install the new antivirus',
    assigneeUserIds: [ID(1), ID(2)],
  };

  it('creates with defaults for the optional fields', () => {
    const parsed = CreateItEmployeeTaskSchema.parse(create);
    expect(parsed).toMatchObject({ description: null, programId: null, dueDate: null });
  });

  it('refuses a blank or long title, no assignee, too many, or the same person twice', () => {
    expect(CreateItEmployeeTaskSchema.safeParse({ ...create, title: '   ' }).success).toBe(false);
    expect(
      CreateItEmployeeTaskSchema.safeParse({
        ...create,
        title: 'x'.repeat(IT_EMPLOYEE_TASK_TITLE_MAX + 1),
      }).success,
    ).toBe(false);
    expect(CreateItEmployeeTaskSchema.safeParse({ ...create, assigneeUserIds: [] }).success).toBe(
      false,
    );
    const many = Array.from({ length: IT_EMPLOYEE_TASK_ASSIGNEES_MAX + 1 }, (_, i) => ID(i + 1));
    expect(CreateItEmployeeTaskSchema.safeParse({ ...create, assigneeUserIds: many }).success).toBe(
      false,
    );
    expect(
      CreateItEmployeeTaskSchema.safeParse({ ...create, assigneeUserIds: [ID(1), ID(1)] }).success,
    ).toBe(false);
  });

  it('refuses a day that is not a real calendar day, and unknown fields', () => {
    expect(CreateItEmployeeTaskSchema.safeParse({ ...create, dueDate: '2026-02-30' }).success).toBe(
      false,
    );
    expect(CreateItEmployeeTaskSchema.safeParse({ ...create, priority: 'high' }).success).toBe(
      false,
    );
  });

  it('needs the version on an edit, and takes null to clear', () => {
    expect(UpdateItEmployeeTaskSchema.safeParse({ title: 'x' }).success).toBe(false);
    const parsed = UpdateItEmployeeTaskSchema.parse({ version: 3, programId: null, dueDate: null });
    expect(parsed).toEqual({ version: 3, programId: null, dueDate: null });
  });

  it('never lets an assignee report the starting step', () => {
    expect(ReportItEmployeeTaskStepSchema.safeParse({ step: 'pending' }).success).toBe(false);
    expect(ReportItEmployeeTaskStepSchema.safeParse({ step: 'working' }).success).toBe(true);
    expect(
      ReportItEmployeeTaskStepSchema.safeParse({
        step: 'postponed',
        note: 'x'.repeat(IT_EMPLOYEE_TASK_NOTE_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it('needs a note to return', () => {
    expect(ReturnItEmployeeTaskSchema.safeParse({}).success).toBe(false);
    expect(ReturnItEmployeeTaskSchema.safeParse({ note: '  ' }).success).toBe(false);
    expect(ReturnItEmployeeTaskSchema.safeParse({ note: 'The report is missing' }).success).toBe(
      true,
    );
  });

  it('needs a comment to have text, within the limit', () => {
    expect(
      CreateItEmployeeTaskCommentSchema.safeParse({ clientRequestId: UUID, body: '  ' }).success,
    ).toBe(false);
    expect(
      CreateItEmployeeTaskCommentSchema.safeParse({ clientRequestId: UUID, body: 'Done' }).success,
    ).toBe(true);
    expect(
      CreateItEmployeeTaskCommentSchema.safeParse({
        clientRequestId: UUID,
        body: 'x'.repeat(IT_EMPLOYEE_TASK_COMMENT_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it('caps the people and thread pages, and checks the image fields', () => {
    expect(ListItEmployeeTaskPeopleQuerySchema.safeParse({ pageSize: '21' }).success).toBe(false);
    expect(ListItEmployeeTaskPeopleQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(ListItEmployeeTaskThreadQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(ItEmployeeTaskImageFieldsSchema.safeParse({ clientFileId: UUID }).success).toBe(true);
    expect(ItEmployeeTaskImageFieldsSchema.safeParse({ clientFileId: 'x' }).success).toBe(false);
    expect(
      ItEmployeeTaskImageFieldsSchema.safeParse({ clientFileId: UUID, commentId: 'nope' }).success,
    ).toBe(false);
  });

  it('caps the description and needs a note to cancel', () => {
    expect(
      CreateItEmployeeTaskSchema.safeParse({
        clientRequestId: UUID,
        title: 'T',
        assigneeUserIds: [ID(1)],
        description: 'x'.repeat(IT_EMPLOYEE_TASK_DESCRIPTION_MAX + 1),
      }).success,
    ).toBe(false);
    expect(CancelItEmployeeTaskSchema.safeParse({ note: '' }).success).toBe(false);
    expect(CancelItEmployeeTaskSchema.safeParse({ note: 'Not needed any more' }).success).toBe(
      true,
    );
  });

  it('runs a search of two characters or more only', () => {
    expect(ListItEmployeeTasksQuerySchema.safeParse({ search: 'a' }).success).toBe(false);
    expect(ListItEmployeeTasksQuerySchema.safeParse({ search: 'ab' }).success).toBe(true);
    // At most IT_EMPLOYEE_TASK_SEARCH_MAX: the board's own box cuts a longer one to it.
    const longest = 'x'.repeat(IT_EMPLOYEE_TASK_SEARCH_MAX);
    expect(ListItEmployeeTasksQuerySchema.safeParse({ search: longest }).success).toBe(true);
    expect(ListItEmployeeTasksQuerySchema.safeParse({ search: `${longest}x` }).success).toBe(false);
    expect(ListItEmployeeTasksQuerySchema.parse({ includeCancelled: 'true' })).toEqual({
      includeCancelled: true,
    });
  });
});

describe('IT staff only, and photos (design §13.1, §13.2)', () => {
  it('the picker answers whether IT is configured beside its page', () => {
    // A type-level pin as much as a runtime one: `npm run typecheck` fails if the shape drifts.
    const unconfigured: ItEmployeeTaskPeoplePageDto = {
      configured: false,
      items: [],
      meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
    };
    const offered: ItEmployeeTaskPeoplePageDto = {
      configured: true,
      items: [{ userId: ID(1), name: { ar: 'عمر نصار', en: 'Omar Nassar' }, code: 'e-x1' }],
      meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
    };
    expect(Object.keys(unconfigured).sort()).toEqual(['configured', 'items', 'meta']);
    expect(offered.items).toHaveLength(1);
  });

  it('refuses an assignee outside IT with its own code', () => {
    expect(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF).toBe('IT_EMPLOYEE_TASK_NOT_IT_STAFF');
  });

  it('names a person by their login id on the photo route', () => {
    expect(ItEmployeeTaskPersonParamSchema.parse({ userId: ID(7) })).toEqual({ userId: ID(7) });
    expect(ItEmployeeTaskPersonParamSchema.safeParse({ userId: 'not-an-id' }).success).toBe(false);
    expect(ItEmployeeTaskPersonParamSchema.safeParse({ userId: ID(7), id: ID(8) }).success).toBe(
      false,
    );
  });
});
